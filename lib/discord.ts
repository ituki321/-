import type { InstagramMedia } from "./instagram";

/** Discord Webhook へリール通知を送信する */
export async function sendDiscordNotification(
  webhookUrl: string,
  media: InstagramMedia,
  accountName?: string
): Promise<void> {
  const displayName = accountName ?? media.username ?? "Instagram";
  const caption = media.caption
    ? media.caption.length > 300
      ? `${media.caption.slice(0, 300)}…`
      : media.caption
    : "";

  const embed: Record<string, unknown> = {
    title: `🎬 ${displayName} が新しいリールを投稿しました`,
    description: caption,
    url: media.permalink,
    color: 0xe1306c, // Instagram ブランドカラー
    footer: { text: "Instagram Reels" },
  };
  if (media.timestamp) embed.timestamp = media.timestamp;
  const imageUrl = media.thumbnail_url ?? (media.media_type === "IMAGE" ? media.media_url : undefined);
  if (imageUrl) embed.image = { url: imageUrl };
  if (media.username) {
    embed.author = {
      name: `@${media.username}`,
      url: `https://www.instagram.com/${media.username}/`,
    };
  }

  const payload = {
    content: media.permalink ?? "",
    embeds: [embed],
  };

  let res = await postJson(webhookUrl, payload);

  // Discord のレート制限 (429) は retry_after を待って 1 回だけ再試行する
  if (res.status === 429) {
    const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
    const waitMs = Math.min((body.retry_after ?? 1) * 1000, 5000);
    await new Promise((r) => setTimeout(r, waitMs));
    res = await postJson(webhookUrl, payload);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Discord Webhook エラー (${res.status}): ${body.slice(0, 500)}`);
  }
}

function postJson(url: string, payload: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
