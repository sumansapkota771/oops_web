/** Supabase connection details. Supports both the classic (anon / service_role) and the newer (publishable / secret) key names. */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabasePublicKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublicKey);

/**
 * Cloudinary hosts every public image and video. Only the cloud name is public; the API
 * key/secret stay on the server (see lib/cloudinary.server.ts). Videos live on Cloudinary too.
 */
export const cloudinaryCloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? "";
export const isCloudinaryConfigured = Boolean(cloudinaryCloud);

/** Legacy: public base URL of the Supabase "media" bucket, or the local /public/media folder. Used only when Cloudinary is not configured. */
export const mediaBaseUrl = isSupabaseConfigured
  ? `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/media`
  : "/media";
