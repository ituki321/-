/** Instagram Graph API からメディア詳細を取得する */

export interface InstagramMedia {
  id: string;
  caption?: string;
  media_type?: string; // IMAGE | VIDEO | CAROUSEL_ALBUM
  media_product_type?: string; // AD | FEED | STORY | REELS
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
  username?: string;
}

const MEDIA_FIELDS = [
  "id",
  "caption",
  "media_type",
  "media_product_type",
  "media_url",
  "thumbnail_url",
  "permalink",
  "timestamp",
  "username",
].join(",");

export async function fetchMediaDetails(
  graphApiBase: string,
  mediaId: string,
  accessToken: string
): Promise<InstagramMedia> {
  const url = new URL(`${graphApiBase}/${mediaId}`);
  url.searchParams.set("fields", MEDIA_FIELDS);
  url.searchParams.set("access_token", accessToken);

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Graph API エラー (${res.status}) media=${mediaId}: ${body.slice(0, 500)}`);
  }
  return (await res.json()) as InstagramMedia;
}
