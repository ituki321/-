import { NextRequest, NextResponse } from "next/server";
import { loadConfig, resolveAccessToken } from "@/lib/config";
import { verifyMetaSignature } from "@/lib/signature";
import { fetchMediaDetails } from "@/lib/instagram";
import { sendDiscordNotification } from "@/lib/discord";
import { markIfFirst, unmark } from "@/lib/dedupe";

// 署名検証に node:crypto を使うため Node.js ランタイムを明示
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET: Meta Webhook のエンドポイント検証。
 * hub.mode=subscribe かつ hub.verify_token が一致すれば hub.challenge をそのまま返す。
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const verifyToken = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  const config = loadConfig();
  if (mode === "subscribe" && verifyToken === config.metaVerifyToken && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** Meta が送信する Webhook ペイロードの型（必要な部分のみ） */
interface WebhookChange {
  field: string;
  value?: {
    media_id?: string;
    id?: string;
    [key: string]: unknown;
  };
}

interface WebhookEntry {
  id: string; // Instagram ビジネスアカウントの IG User ID
  time?: number;
  changes?: WebhookChange[];
}

interface WebhookBody {
  object?: string;
  entry?: WebhookEntry[];
}

/**
 * POST: Instagram の投稿イベントを受信して Discord へ通知する。
 */
export async function POST(req: NextRequest) {
  const config = loadConfig();

  // 署名検証は必ず「生ボディ」に対して行う
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");
  if (!verifyMetaSignature(rawBody, signature, config.metaAppSecret)) {
    console.warn("署名検証に失敗した Webhook リクエストを拒否しました");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody) as WebhookBody;
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  if (body.object !== "instagram") {
    // instagram 以外のオブジェクト（page 等）は対象外。200 を返して再送を防ぐ
    return NextResponse.json({ status: "ignored", reason: "object is not instagram" });
  }

  const results: Array<{ igUserId: string; mediaId?: string; status: string }> = [];

  for (const entry of body.entry ?? []) {
    const igUserId = entry.id;
    const account = config.accounts.get(igUserId);

    for (const change of entry.changes ?? []) {
      if (change.field !== "media") continue;

      const mediaId = change.value?.media_id ?? change.value?.id;
      if (!mediaId) {
        results.push({ igUserId, status: "skipped: media_id なし" });
        continue;
      }

      if (!account) {
        console.warn(`未登録の IG アカウントからのイベントをスキップ: ${igUserId}`);
        results.push({ igUserId, mediaId, status: "skipped: 未登録アカウント" });
        continue;
      }

      const accessToken = resolveAccessToken(config, account);
      if (!accessToken) {
        console.error(`アクセストークン未設定: ${igUserId} (IG_ACCESS_TOKEN も未設定)`);
        results.push({ igUserId, mediaId, status: "error: アクセストークン未設定" });
        continue;
      }

      try {
        // 同一メディアの重複通知を防止
        const isFirst = await markIfFirst(mediaId);
        if (!isFirst) {
          results.push({ igUserId, mediaId, status: "skipped: 通知済み" });
          continue;
        }

        const media = await fetchMediaDetails(config.graphApiBase, mediaId, accessToken);

        const productType = (media.media_product_type ?? "").toUpperCase();
        if (!config.allowedMediaProductTypes.includes(productType)) {
          results.push({
            igUserId,
            mediaId,
            status: `skipped: 対象外の media_product_type (${productType || "不明"})`,
          });
          continue;
        }

        await sendDiscordNotification(account.discordWebhookUrl, media, account.name);
        console.log(`Discord 通知送信完了: account=${igUserId} media=${mediaId}`);
        results.push({ igUserId, mediaId, status: "notified" });
      } catch (err) {
        console.error(`イベント処理エラー: account=${igUserId} media=${mediaId}`, err);
        // 通知に失敗したメディアは「通知済み」記録を取り消し、Meta の再送で再試行できるようにする
        await unmark(mediaId);
        results.push({ igUserId, mediaId, status: "error" });
      }
    }
  }

  // Meta の再送ストームを避けるため、個別イベントの失敗があっても 200 を返す
  return NextResponse.json({ status: "ok", results });
}
