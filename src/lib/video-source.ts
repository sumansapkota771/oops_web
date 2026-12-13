import type { VideoData } from "@/lib/types";

type NetworkInformation = { saveData?: boolean; effectiveType?: string; addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
const connection = (): NetworkInformation | undefined =>
  typeof navigator === "undefined" ? undefined : (navigator as Navigator & { connection?: NetworkInformation }).connection;

/** True when the visitor asked to save data or is on a slow (2G/3G) connection: don't autoplay video for them. */
export function isLightConnection() {
  const c = connection();
  return Boolean(c && (c.saveData || /^(slow-2g|2g|3g)$/.test(c.effectiveType ?? "")));
}

/** For useSyncExternalStore. */
export function subscribeConnection(onChange: () => void) {
  const c = connection();
  c?.addEventListener?.("change", onChange);
  return () => c?.removeEventListener?.("change", onChange);
}

/** Phones and slow connections get the small file; everyone else the standard web rendition. */
export function pickVideoSrc(video: VideoData) {
  if (!video.srcSmall) return video.src;
  const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  return phone || isLightConnection() ? video.srcSmall : video.src;
}
