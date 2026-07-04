/**
 * アカウント設定の読み込み。
 *
 * 環境変数 ACCOUNTS_CONFIG に JSON 配列で複数の Instagram ビジネスアカウントと
 * 通知先 Discord Webhook のマッピングを定義する。
 *
 * 例:
 * [
 *   {
 *     "igUserId": "17841400000000001",
 *     "name": "ブランドA",
 *     "discordWebhookUrl": "https://discord.com/api/webhooks/xxx/yyy",
 *     "accessToken": "EAAG..." // 省略時は IG_ACCESS_TOKEN を使用
 *   },
 *   {
 *     "igUserId": "17841400000000002",
 *     "name": "ブランドB",
 *     "discordWebhookUrl": "https://discord.com/api/webhooks/aaa/bbb"
 *   }
 * ]
 */

export interface AccountConfig {
  /** Instagram ビジネスアカウントの IG User ID（Webhook の entry.id と一致する値） */
  igUserId: string;
  /** 通知に表示する表示名（任意） */
  name?: string;
  /** このアカウントの通知先 Discord Webhook URL */
  discordWebhookUrl: string;
  /** このアカウント用のアクセストークン。省略時は共通の IG_ACCESS_TOKEN */
  accessToken?: string;
}

export interface AppConfig {
  metaAppSecret: string;
  metaVerifyToken: string;
  /** ACCOUNTS_CONFIG 内で accessToken を省略したアカウントが使う共通トークン */
  defaultAccessToken: string | undefined;
  graphApiBase: string;
  /** 通知対象の media_product_type（既定: REELS のみ） */
  allowedMediaProductTypes: string[];
  accounts: Map<string, AccountConfig>;
}

let cached: AppConfig | null = null;

export function loadConfig(): AppConfig {
  if (cached) return cached;

  const metaAppSecret = process.env.META_APP_SECRET ?? "";
  const metaVerifyToken = process.env.META_VERIFY_TOKEN ?? "";
  if (!metaAppSecret) throw new Error("環境変数 META_APP_SECRET が未設定です");
  if (!metaVerifyToken) throw new Error("環境変数 META_VERIFY_TOKEN が未設定です");

  const raw = process.env.ACCOUNTS_CONFIG ?? "[]";
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("ACCOUNTS_CONFIG が JSON として解析できません");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("ACCOUNTS_CONFIG は配列である必要があります");
  }

  const accounts = new Map<string, AccountConfig>();
  for (const [i, entry] of parsed.entries()) {
    const a = entry as Partial<AccountConfig>;
    if (!a || typeof a.igUserId !== "string" || !a.igUserId) {
      throw new Error(`ACCOUNTS_CONFIG[${i}]: igUserId が必要です`);
    }
    if (typeof a.discordWebhookUrl !== "string" || !a.discordWebhookUrl) {
      throw new Error(`ACCOUNTS_CONFIG[${i}]: discordWebhookUrl が必要です`);
    }
    accounts.set(a.igUserId, {
      igUserId: a.igUserId,
      name: typeof a.name === "string" ? a.name : undefined,
      discordWebhookUrl: a.discordWebhookUrl,
      accessToken: typeof a.accessToken === "string" ? a.accessToken : undefined,
    });
  }

  const allowedMediaProductTypes = (process.env.ALLOWED_MEDIA_PRODUCT_TYPES ?? "REELS")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  cached = {
    metaAppSecret,
    metaVerifyToken,
    defaultAccessToken: process.env.IG_ACCESS_TOKEN || undefined,
    graphApiBase: process.env.GRAPH_API_BASE ?? "https://graph.facebook.com/v23.0",
    allowedMediaProductTypes,
    accounts,
  };
  return cached;
}

/** アカウントに使うアクセストークンを解決する */
export function resolveAccessToken(config: AppConfig, account: AccountConfig): string | undefined {
  return account.accessToken ?? config.defaultAccessToken;
}
