/**
 * Extracts the 11-character video id from any common YouTube link
 * (watch?v=, youtu.be/, /embed/, /shorts/, /live/, /v/). Returns undefined for anything else,
 * so only real YouTube ids can ever end up inside an embed URL.
 */
export function youtubeId(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  const match = /(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/|\/v\/)([\w-]{11})(?![\w-])/.exec(url.trim());
  return match?.[1];
}
