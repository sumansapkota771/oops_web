import { cloudinaryCloud } from "@/lib/env";

/** Breakpoints used for Cloudinary responsive srcset (independent of how many files were uploaded). */
export const CLOUDINARY_WIDTHS = [480, 960, 1600, 2400];

const origin = () => `https://res.cloudinary.com/${cloudinaryCloud}`;

/**
 * A Cloudinary delivery URL for one image. Formats/sizes are generated on the fly, so only the
 * original is uploaded. `f_auto` returns AVIF/WebP to modern browsers; `c_limit` never upscales.
 */
export function cloudinaryImageUrl(publicId: string, width?: number, ext?: string) {
  if (ext === "svg") return `${origin()}/image/upload/${publicId}.svg`;
  const transform = ["f_auto", "q_auto", width ? `w_${width}` : "", "c_limit"].filter(Boolean).join(",");
  return `${origin()}/image/upload/${transform}/${publicId}`;
}

export function cloudinarySrcSet(publicId: string, widths: number[]) {
  return widths.map((w) => `${cloudinaryImageUrl(publicId, w)} ${w}w`).join(", ");
}

/**
 * A playable video file (Cloudinary transcodes to MP4/H.264 for the <video> element).
 * Video is the biggest bandwidth cost, so it is never delivered at full size:
 *  - "web":    fits inside 960x960, q_auto:eco  (≈ 40% smaller than plain q_auto)
 *  - "mobile": fits inside 640x640, q_auto:low  (≈ 70% smaller)
 * c_limit never upscales and keeps portrait videos portrait.
 */
export type VideoSize = "web" | "mobile";
const VIDEO_TRANSFORM: Record<VideoSize, string> = {
  web: "c_limit,h_960,w_960,q_auto:eco",
  mobile: "c_limit,h_640,w_640,q_auto:low",
};
export function cloudinaryVideoUrl(publicId: string, ext = "mp4", size: VideoSize = "web") {
  return `${origin()}/video/upload/${VIDEO_TRANSFORM[size]}/${publicId}.${ext}`;
}

/** A poster frame extracted from the video itself, so no separate poster file is needed. */
export function cloudinaryVideoPoster(publicId: string, width = 960) {
  return `${origin()}/video/upload/so_0,w_${width},q_auto/${publicId}.jpg`;
}
