# Instagram Reels → Discord Notifier

複数の Instagram ビジネスアカウント（4〜10 個）にリールが投稿されたら、アカウントごとに指定した Discord チャンネルへ自動通知する Next.js (App Router) アプリです。Vercel 上で動作し、Meta Graph API の Webhook を使用します（スクレイピングは使いません）。

## 仕組み

```
Instagram リール投稿
      │
      ▼
Meta Webhook (field: media) ──POST──▶ /api/webhook (Vercel Functions)
                                          │ 1. X-Hub-Signature-256 を App Secret で検証
                                          │ 2. entry.id からアカウントを特定
                                          │ 3. Graph API でメディア詳細を取得
                                          │ 4. media_product_type === "REELS" のみ対象
                                          │ 5. 重複通知を排除（Upstash Redis / メモリ）
                                          ▼
                              アカウント対応の Discord Webhook へ埋め込み通知
```

## ディレクトリ構成

```
app/
  api/webhook/route.ts   # Webhook 受信 (GET: 検証 / POST: イベント処理)
  layout.tsx
  page.tsx               # 設定ステータス確認ページ
lib/
  config.ts              # ACCOUNTS_CONFIG の読み込み・アカウントマッピング
  signature.ts           # X-Hub-Signature-256 の検証 (timingSafeEqual)
  instagram.ts           # Graph API からメディア詳細取得
  discord.ts             # Discord Webhook への埋め込み通知 (429 リトライ付き)
  dedupe.ts              # media_id 単位の重複通知防止
```

## セットアップ手順

### 1. 前提条件

- 各 Instagram アカウントが **プロアカウント（ビジネス or クリエイター）** であること
- 各 Instagram アカウントが **Facebook ページに連携済み** であること
- 対象の Facebook ページ・Instagram アカウントを管理する **Meta Business ポートフォリオ** があること

### 2. Meta アプリの作成

1. [Meta for Developers](https://developers.facebook.com/) で「アプリを作成」→ ユースケースは「その他」→ タイプは「ビジネス」を選択
2. アプリのダッシュボードで **Instagram Graph API**（Facebook ログイン付き）製品を追加
3. 「アプリ設定 > ベーシック」で **アプリシークレット** を控える → `META_APP_SECRET`

### 3. アクセストークンの取得

期限切れしにくい **システムユーザートークン** を推奨します。

1. [Meta Business Suite の設定](https://business.facebook.com/settings) → 「ユーザー > システムユーザー」で管理者システムユーザーを作成
2. 作成したアプリを割り当て、対象の **全 Facebook ページ**（各 Instagram アカウントに紐づくページ）へのアクセス権を付与
3. 「トークンを生成」で以下の権限を付けてトークンを発行 → `IG_ACCESS_TOKEN`
   - `instagram_basic`
   - `instagram_manage_insights`（Webhook 配信に必要）
   - `pages_show_list`
   - `business_management`

> Graph API Explorer で取得したユーザートークンでも動作しますが、約 60 日で失効するためシステムユーザートークンを推奨します。

### 4. IG User ID（17841... 形式）の確認

各アカウントの IG User ID は Webhook の `entry.id` と一致する必要があります。以下で確認できます。

```
GET https://graph.facebook.com/v23.0/me/accounts?fields=name,instagram_business_account&access_token=<TOKEN>
```

レスポンス内の `instagram_business_account.id` が IG User ID です。

### 5. Discord Webhook の作成

通知先の各 Discord チャンネルで
「チャンネル設定 > 連携サービス > ウェブフック > 新しいウェブフック」から URL を作成します。

### 6. Vercel へデプロイ

1. このリポジトリを Vercel にインポート
2. 環境変数を設定（`.env.example` 参照）:

| 変数 | 必須 | 説明 |
|---|---|---|
| `META_APP_SECRET` | ✅ | Meta アプリのアプリシークレット |
| `META_VERIFY_TOKEN` | ✅ | Webhook 検証用の任意のランダム文字列 |
| `ACCOUNTS_CONFIG` | ✅ | アカウント → Discord Webhook のマッピング（下記） |
| `IG_ACCESS_TOKEN` | ▲ | 共通アクセストークン（accessToken を省略したアカウント用） |
| `ALLOWED_MEDIA_PRODUCT_TYPES` | - | 通知対象（既定 `REELS`。`REELS,FEED` などに変更可） |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | - | 重複通知の永続防止（推奨） |

`ACCOUNTS_CONFIG` の例（1 行の JSON にして設定）:

```json
[
  {
    "igUserId": "17841400000000001",
    "name": "ブランドA",
    "discordWebhookUrl": "https://discord.com/api/webhooks/xxx/yyy"
  },
  {
    "igUserId": "17841400000000002",
    "name": "ブランドB",
    "discordWebhookUrl": "https://discord.com/api/webhooks/aaa/bbb",
    "accessToken": "アカウント個別トークン（任意）"
  }
]
```

3. デプロイ後、`https://<your-app>.vercel.app/` を開き、ステータスページで設定を確認

### 7. Webhook の登録

1. Meta アプリのダッシュボード → 「Webhooks」→ オブジェクトで **Instagram** を選択
2. コールバック URL: `https://<your-app>.vercel.app/api/webhook`
3. 確認トークン: `META_VERIFY_TOKEN` と同じ値
4. 「確認して保存」→ フィールド **`media`** を購読
5. **各 Instagram アカウントについて** アプリをページに購読させる:

```
POST https://graph.facebook.com/v23.0/<PAGE_ID>/subscribed_apps?subscribed_fields=feed&access_token=<PAGE_TOKEN>
```

> Webhook はアプリが **ライブモード**（または対象アカウントがアプリのテスターとして追加済みの開発モード）でないと配信されません。`instagram_manage_insights` 等の権限は本番運用ではアプリレビューが必要です。

### 8. 動作確認

1. Meta アプリの Webhooks 設定画面にある「テスト」ボタンで `media` イベントを送信 → Vercel のログ（Functions）で受信を確認
2. 対象アカウントでリールを投稿 → 数秒〜数十秒で Discord に通知が届く

## 通知内容

- アカウント表示名とユーザー名（プロフィールへのリンク付き）
- キャプション（先頭 300 文字）
- リールへのリンクとサムネイル画像
- 投稿日時

## 運用メモ

- **リール以外は通知されません**（`media_product_type === "REELS"` 判定）。フィード投稿も通知したい場合は `ALLOWED_MEDIA_PRODUCT_TYPES=REELS,FEED` を設定してください。
- Meta は同じイベントを複数回配信することがあります。Upstash Redis を設定すると重複通知を確実に防げます（未設定時はインスタンス内メモリで best-effort）。
- 署名検証に失敗したリクエストは 401 で拒否されます。処理中の個別エラーは 200 を返して Meta の再送ストームを防ぎつつ、Vercel のログに記録されます。
- アカウントの追加・削除は `ACCOUNTS_CONFIG` を編集して再デプロイするだけです。

## ローカル開発

```bash
npm install
cp .env.example .env.local  # 値を編集
npm run dev
```

ローカルで Webhook を受けるには `ngrok http 3000` などでトンネルを張り、そのURL を Meta のコールバック URL に設定します。
