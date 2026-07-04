import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta Webhook の X-Hub-Signature-256 ヘッダーを検証する。
 * signature は "sha256=<hex>" 形式。rawBody は受信したままの生ボディ文字列。
 */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const received = signatureHeader.slice("sha256=".length);
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");

  const receivedBuf = Buffer.from(received, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (receivedBuf.length !== expectedBuf.length || receivedBuf.length === 0) {
    return false;
  }
  return timingSafeEqual(receivedBuf, expectedBuf);
}
