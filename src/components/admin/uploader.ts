"use client";

import { createUploadAction, registerMediaAction } from "@/app/admin/actions";
import type { MediaItem } from "@/lib/admin/store";

const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

async function canEncodeWebp() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.8));
  return blob?.type === "image/webp";
}

async function encode(source: CanvasImageSource, sw: number, sh: number, width: number, type: string, quality: number) {
  const w = Math.min(width, sw);
  const h = Math.round((sh / sw) * w);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error("Could not process the image in this browser.");
  return { blob, width: w, height: h };
}

async function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** A tiny blurred placeholder — Cloudinary generates every real size on the fly, so this is all the client makes. */
async function blurPlaceholder(source: CanvasImageSource, sw: number, sh: number) {
  const webp = await canEncodeWebp();
  const tiny = await encode(source, sw, sh, 16, webp ? "image/webp" : "image/jpeg", 0.4);
  return blobToDataUrl(tiny.blob);
}

async function videoFrame(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("This video format can't be read by the browser."));
    });
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

type Signed = { apiKey: string; timestamp: number; signature: string; uploadUrl: string; publicId: string; folder: string };

/** Posts the original file straight to Cloudinary using the server's signature. */
async function put(file: File, target: Signed) {
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", target.apiKey);
  form.append("timestamp", String(target.timestamp));
  form.append("public_id", target.publicId);
  form.append("signature", target.signature);
  const res = await fetch(target.uploadUrl, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

const altFrom = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
const extFrom = (file: File, fallback: string) => (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? fallback).toLowerCase();

/** Uploads one original file to Cloudinary (sizes are generated on delivery), then records it in the library. */
export async function uploadFile(file: File, folder: string, onProgress?: (label: string) => void): Promise<MediaItem> {
  const isVideo = file.type.startsWith("video/");
  const isSvg = file.type === "image/svg+xml";
  const isPdf = file.type === "application/pdf";

  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    throw new Error("Videos must be under 100 MB. For longer films, upload to YouTube and paste the link instead.");
  }

  const ext = isVideo
    ? file.type === "video/webm"
      ? "webm"
      : "mp4"
    : isSvg
      ? "svg"
      : isPdf
        ? "pdf"
        : extFrom(file, "jpg");

  const created = await createUploadAction({ name: file.name, folder, ext });
  if (!created.ok) throw new Error(created.error);
  const target: Signed = created;

  if (isVideo) {
    onProgress?.("Reading video…");
    const meta = await videoFrame(file);
    onProgress?.("Uploading video…");
    await put(file, target);
    const result = await registerMediaAction({
      path: target.publicId, kind: "video", ext, widths: [], width: meta.width, height: meta.height, bytes: file.size,
      blur: null, alt: altFrom(file.name), folder: target.folder, name: file.name, poster: null,
      duration: Number.isFinite(meta.duration) ? meta.duration : null,
    });
    if (!result.ok) throw new Error(result.error);
    return result.item;
  }

  if (isSvg || isPdf) {
    onProgress?.("Uploading…");
    await put(file, target);
    const result = await registerMediaAction({
      path: target.publicId, kind: isSvg ? "svg" : "file", ext, widths: [], width: 400, height: 200, bytes: file.size,
      blur: null, alt: altFrom(file.name), folder: target.folder, name: file.name, poster: null, duration: null,
    });
    if (!result.ok) throw new Error(result.error);
    return result.item;
  }

  if (!file.type.startsWith("image/")) throw new Error(`${file.name}: unsupported file type.`);
  onProgress?.("Preparing…");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const blur = await blurPlaceholder(bitmap, bitmap.width, bitmap.height);
  const { width, height } = bitmap;
  bitmap.close();
  onProgress?.("Uploading…");
  await put(file, target);
  const result = await registerMediaAction({
    path: target.publicId, kind: "image", ext, widths: [], width, height, bytes: file.size, blur,
    alt: altFrom(file.name), folder: target.folder, name: file.name, poster: null, duration: null,
  });
  if (!result.ok) throw new Error(result.error);
  return result.item;
}
