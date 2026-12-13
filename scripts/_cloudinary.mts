/**
 * Minimal Cloudinary uploader for the Node scripts (seed / migrate). Signs requests with the
 * API secret and posts ONE original per asset — every size/format is generated on delivery.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? process.env.CLOUDINARY_CLOUD_NAME ?? "";
export const apiKey = process.env.CLOUDINARY_API_KEY ?? "";
export const apiSecret = process.env.CLOUDINARY_API_SECRET ?? "";

export const hasCloudinary = () => Boolean(cloud && apiKey && apiSecret);

export function requireCloudinary() {
  if (hasCloudinary()) return;
  console.error(
    [
      "",
      "✗ Missing Cloudinary settings in website/.env.local:",
      "    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=your-cloud-name",
      "    CLOUDINARY_API_KEY=...",
      "    CLOUDINARY_API_SECRET=...",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

const MIME: Record<string, string> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
};

function sign(params: Record<string, string | number>) {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

export type UploadResult = { public_id: string; resource_type: string; secure_url: string };

/** Uploads `filePath` as the Cloudinary asset `publicId` (no extension). `force` overwrites + purges the CDN. */
export async function uploadToCloudinary(
  filePath: string,
  publicId: string,
  opts?: { force?: boolean },
): Promise<UploadResult> {
  const buffer = await fs.readFile(filePath);
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const timestamp = Math.floor(Date.now() / 1000);
  const params: Record<string, string | number> = { public_id: publicId, timestamp };
  if (opts?.force) {
    params.overwrite = "true";
    params.invalidate = "true";
  }

  const form = new FormData();
  form.append("file", new Blob([buffer], { type: MIME[ext] ?? "application/octet-stream" }), path.basename(filePath));
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("public_id", publicId);
  if (opts?.force) {
    form.append("overwrite", "true");
    form.append("invalidate", "true");
  }
  form.append("signature", sign(params));

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/auto/upload`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`${publicId}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as UploadResult;
}
