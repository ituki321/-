/**
 * メディア ID 単位の重複通知防止。
 *
 * Meta は同じイベントを複数回配信することがあるため、通知済みの media_id を記録する。
 * - Upstash Redis (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) が設定されていれば
 *   REST API 経由で永続的に重複排除する（Vercel の Marketplace からも接続可能）。
 * - 未設定の場合はプロセス内メモリで best-effort に重複排除する
 *   （サーバーレスではインスタンスをまたぐ重複を防げない点に注意）。
 */

const TTL_SECONDS = 60 * 60 * 24 * 3; // 3日

const memorySeen = new Map<string, number>();

function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

/**
 * media_id を「通知済み」として記録する。
 * すでに記録済み（= 重複イベント）なら false、初回なら true を返す。
 */
export async function markIfFirst(mediaId: string): Promise<boolean> {
  const upstash = upstashConfig();
  if (upstash) {
    try {
      // SET key value NX EX ttl — 既存キーなら null が返る
      const res = await fetch(
        `${upstash.url}/set/${encodeURIComponent(`ig_media:${mediaId}`)}/1?NX=true&EX=${TTL_SECONDS}`,
        { headers: { Authorization: `Bearer ${upstash.token}` } }
      );
      if (res.ok) {
        const body = (await res.json()) as { result: string | null };
        return body.result === "OK";
      }
      console.warn(`Upstash 応答異常 (${res.status})。メモリ内重複排除にフォールバックします`);
    } catch (err) {
      console.warn("Upstash への接続に失敗。メモリ内重複排除にフォールバックします", err);
    }
  }

  // メモリ内フォールバック
  const now = Date.now();
  for (const [key, expires] of memorySeen) {
    if (expires < now) memorySeen.delete(key);
  }
  if (memorySeen.has(mediaId)) return false;
  memorySeen.set(mediaId, now + TTL_SECONDS * 1000);
  return true;
}

/**
 * 通知送信に失敗したとき「通知済み」記録を取り消す。
 * これにより Meta の再送イベントで再度通知を試行できる。
 */
export async function unmark(mediaId: string): Promise<void> {
  const upstash = upstashConfig();
  if (upstash) {
    try {
      await fetch(`${upstash.url}/del/${encodeURIComponent(`ig_media:${mediaId}`)}`, {
        headers: { Authorization: `Bearer ${upstash.token}` },
      });
    } catch (err) {
      console.warn("Upstash の重複排除キー削除に失敗", err);
    }
  }
  memorySeen.delete(mediaId);
}
