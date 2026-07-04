export const dynamic = "force-dynamic";

export default function Home() {
  let accountCount: number | null = null;
  let configError: string | null = null;
  try {
    // 秘密情報は表示せず、設定済みアカウント数のみを示す
    const raw = process.env.ACCOUNTS_CONFIG ?? "[]";
    const parsed = JSON.parse(raw);
    accountCount = Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    configError = "ACCOUNTS_CONFIG の JSON が不正です";
  }

  const envOk = Boolean(process.env.META_APP_SECRET && process.env.META_VERIFY_TOKEN);

  return (
    <main>
      <h1>Instagram Reels → Discord Notifier</h1>
      <p>
        Instagram ビジネスアカウントのリール投稿を Meta Graph API Webhook で受信し、
        アカウントごとに設定した Discord チャンネルへ自動通知します。
      </p>
      <h2>ステータス</h2>
      <ul>
        <li>必須環境変数 (META_APP_SECRET / META_VERIFY_TOKEN): {envOk ? "✅ 設定済み" : "❌ 未設定"}</li>
        <li>
          登録アカウント数:{" "}
          {configError ? `❌ ${configError}` : accountCount !== null ? `${accountCount} 件` : "-"}
        </li>
      </ul>
      <h2>Webhook エンドポイント</h2>
      <p>
        <code>/api/webhook</code> を Meta アプリの Webhooks 設定（Instagram → media フィールド）に
        登録してください。詳細は README を参照してください。
      </p>
    </main>
  );
}
