/**
 * Uploads every processed file in public/media to Cloudinary (one original per asset).
 * Cloudinary then generates all responsive sizes/formats on delivery, so this replaces the
 * old Supabase "media" bucket.
 *
 *   pnpm cloudinary:upload            # upload files that aren't there yet
 *   pnpm cloudinary:upload --force    # overwrite + purge the CDN (safe to re-run)
 *
 * Run `pnpm media` first if public/media is empty. The database `media` table keeps the same
 * `path` values — those paths are used as Cloudinary public ids, so no DB change is needed.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { requireCloudinary, uploadToCloudinary } from "./_cloudinary.mts";

requireCloudinary();

const FORCE = process.argv.includes("--force");
const ROOT = path.resolve(import.meta.dirname, "..");
const MEDIA_DIR = path.join(ROOT, "public", "media");
const MANIFEST = path.join(ROOT, "src", "content", "seed", "media.generated.json");

type Record = {
  path: string;
  kind: "image" | "svg" | "video";
  ext: string;
  widths: number[];
};

const exists = async (file: string) => {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
};

/** The single file we upload for a record: the largest WebP rendition, the SVG, or the MP4. */
async function sourceFile(m: Record): Promise<string | undefined> {
  if (m.kind === "video") {
    const file = path.join(MEDIA_DIR, `${m.path}.${m.ext || "mp4"}`);
    return (await exists(file)) ? file : undefined;
  }
  if (m.kind === "svg" || !m.widths?.length) {
    const file = path.join(MEDIA_DIR, `${m.path}.${m.ext}`);
    return (await exists(file)) ? file : undefined;
  }
  const largest = [...m.widths].sort((a, b) => b - a)[0];
  const candidates = [`${m.path}-${largest}.${m.ext}`, `${m.path}.${m.ext}`];
  for (const name of candidates) {
    const file = path.join(MEDIA_DIR, name);
    if (await exists(file)) return file;
  }
  return undefined;
}

async function pool<T>(items: T[], size: number, worker: (item: T) => Promise<void>) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (cursor < items.length) await worker(items[cursor++]);
    }),
  );
}

const records = JSON.parse(await fs.readFile(MANIFEST, "utf8")) as Record[];
console.log(`\nOOPS! Nepal — uploading ${records.length} assets to Cloudinary (${FORCE ? "force" : "incremental"})\n`);

let done = 0;
let uploaded = 0;
let missing = 0;
const failures: string[] = [];

await pool(records, 4, async (m) => {
  try {
    const file = await sourceFile(m);
    if (!file) {
      missing++;
      return;
    }
    await uploadToCloudinary(file, m.path, { force: FORCE });
    uploaded++;
  } catch (error) {
    failures.push(`${m.path}: ${(error as Error).message}`);
  } finally {
    done++;
    if (done % 25 === 0 || done === records.length) process.stdout.write(`\r  ${done}/${records.length}`);
  }
});

console.log(`\n✓ ${uploaded} uploaded, ${missing} missing locally${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) {
  console.error(`\nFirst failures:\n  ${failures.slice(0, 8).join("\n  ")}`);
  process.exit(1);
}
console.log("\nDone. Set NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME in .env.local so the site serves from Cloudinary.\n");
