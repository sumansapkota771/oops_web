import "server-only";
import { createHash } from "node:crypto";
import { cloudinaryCloud } from "@/lib/env";

const apiKey = () => process.env.CLOUDINARY_API_KEY ?? "";
const apiSecret = () => process.env.CLOUDINARY_API_SECRET ?? "";

/** True when the server has everything needed to sign uploads/deletes (cloud name, key, secret). */
export function isCloudinaryUploadConfigured() {
  return Boolean(cloudinaryCloud && apiKey() && apiSecret());
}

/** Cloudinary signs the alphabetically sorted `key=value&…` string with the API secret (SHA-1 hex). */
function sign(params: Record<string, string | number>) {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret()).digest("hex");
}

export type SignedUpload = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  publicId: string;
  uploadUrl: string;
  overwrite: boolean;
};

/** Parameters the browser posts alongside the file to Cloudinary's `auto/upload` endpoint. */
export function signedUploadParams(publicId: string, opts?: { overwrite?: boolean }): SignedUpload {
  if (!isCloudinaryUploadConfigured()) {
    throw new Error(
      "Cloudinary upload credentials are missing — add NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET to .env.local.",
    );
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const overwrite = Boolean(opts?.overwrite);
  const params: Record<string, string | number> = { public_id: publicId, timestamp };
  if (overwrite) {
    params.overwrite = "true";
    params.invalidate = "true";
  }
  return {
    cloudName: cloudinaryCloud,
    apiKey: apiKey(),
    timestamp,
    signature: sign(params),
    publicId,
    overwrite,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudinaryCloud}/auto/upload`,
  };
}

/** Deletes one asset from Cloudinary (used by the admin media library). */
export async function destroyCloudinaryAsset(publicId: string, resourceType: "image" | "video" = "image") {
  if (!isCloudinaryUploadConfigured()) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = sign({ public_id: publicId, timestamp });
  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    api_key: apiKey(),
    signature,
  });
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryCloud}/${resourceType}/destroy`, {
    method: "POST",
    body,
  });
  if (!res.ok) throw new Error(`Cloudinary delete failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}
