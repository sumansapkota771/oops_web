/**
 * Full, read-only backup of the current Supabase project into backups/<timestamp>/.
 *
 *   pnpm db:backup
 *
 * Writes:
 *   database/<table>.json     every row of every public table (lossless JSON)
 *   database/_schema.json     columns, constraints, indexes, RLS policies, bucket settings
 *   storage/<bucket>/<path>   every file from every Storage bucket (public and private)
 *   manifest.json             row counts, file counts, sizes and SHA-256 of every file
 *
 * Nothing is modified in Supabase. Needs SUPABASE_DB_URL + NEXT_PUBLIC_SUPABASE_URL +
 * SUPABASE_SERVICE_ROLE_KEY in website/.env.local. The output contains admin password hashes and
 * enquiries (personal data): /backups is git-ignored — keep it private.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pg, requireEnv, serviceKey, url } from "./_supabase.mts";

requireEnv();
if (!serviceKey) {
  console.error("\n✗ SUPABASE_SERVICE_ROLE_KEY is needed to download Storage files.\n");
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT = path.resolve(import.meta.dirname, "..", "backups", `supabase-${stamp}`);
const sql = pg();

const json = (value: unknown) => JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");

type Manifest = {
  taken_at: string;
  project: string;
  tables: Record<string, number>;
  buckets: Record<string, { objects: number; bytes: number; downloaded: number; failed: string[] }>;
  files: Record<string, { bytes: number; sha256: string }>;
};
const manifest: Manifest = { taken_at: new Date().toISOString(), project: url, tables: {}, buckets: {}, files: {} };

console.log(`\nOOPS! Nepal — Supabase backup → ${path.relative(process.cwd(), OUT)}\n`);

try {
  /* ── 1. Database rows ─────────────────────────────────────────────── */
  await fs.mkdir(path.join(OUT, "database"), { recursive: true });
  const tables = await sql<{ table_name: string }[]>`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`;
  for (const { table_name } of tables) {
    const rows = await sql.unsafe(`select * from public."${table_name}"`);
    await fs.writeFile(path.join(OUT, "database", `${table_name}.json`), json(rows));
    manifest.tables[table_name] = rows.length;
    console.log(`  ✓ ${table_name}: ${rows.length} rows`);
  }

  /* ── 2. Schema, policies, bucket config ───────────────────────────── */
  const schema = {
    columns: await sql`select table_name, column_name, data_type, is_nullable, column_default
      from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
    constraints: await sql`select conrelid::regclass::text as table_name, conname, pg_get_constraintdef(oid) as definition
      from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`,
    indexes: await sql`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`,
    policies: await sql`select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
      from pg_policies where schemaname in ('public', 'storage') order by 1, 2, 3`,
    rls: await sql`select relname, relrowsecurity from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`,
    buckets: await sql`select * from storage.buckets order by 1`,
  };
  await fs.writeFile(path.join(OUT, "database", "_schema.json"), json(schema));
  console.log("  ✓ schema, policies, bucket settings");

  /* ── 3. Storage files ─────────────────────────────────────────────── */
  const objects = await sql<{ bucket_id: string; name: string; size: string | null }[]>`
    select bucket_id, name, metadata->>'size' as size from storage.objects order by bucket_id, name`;

  const todo = objects.filter((o) => !o.name.endsWith("/.emptyFolderPlaceholder"));
  for (const o of objects) {
    const b = (manifest.buckets[o.bucket_id] ??= { objects: 0, bytes: 0, downloaded: 0, failed: [] });
    b.objects++;
    b.bytes += Number(o.size ?? 0);
  }

  let cursor = 0;
  let done = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      const o = todo[cursor++];
      const b = manifest.buckets[o.bucket_id];
      const key = `${o.bucket_id}/${o.name}`;
      try {
        const encoded = o.name.split("/").map(encodeURIComponent).join("/");
        let buf: Buffer | undefined;
        for (let attempt = 1; attempt <= 3 && !buf; attempt++) {
          const res = await fetch(`${url}/storage/v1/object/authenticated/${o.bucket_id}/${encoded}`, {
            headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
          });
          if (res.ok) buf = Buffer.from(await res.arrayBuffer());
          else if (attempt === 3) throw new Error(`HTTP ${res.status}`);
        }
        const file = path.join(OUT, "storage", o.bucket_id, ...o.name.split("/"));
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, buf!);
        manifest.files[key] = { bytes: buf!.length, sha256: sha256(buf!) };
        b.downloaded++;
      } catch (error) {
        b.failed.push(`${o.name}: ${(error as Error).message}`);
      } finally {
        done++;
        if (done % 50 === 0 || done === todo.length) process.stdout.write(`\r  storage ${done}/${todo.length}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log("");
  for (const [bucket, b] of Object.entries(manifest.buckets)) {
    console.log(`  ${b.failed.length ? "✗" : "✓"} ${bucket}: ${b.downloaded}/${b.objects} files, ${(b.bytes / 1048576).toFixed(1)} MB`);
  }
} finally {
  await sql.end({ timeout: 5 });
}

await fs.writeFile(path.join(OUT, "manifest.json"), json(manifest));
const failed = Object.values(manifest.buckets).flatMap((b) => b.failed);
if (failed.length) {
  console.error(`\n✗ ${failed.length} file(s) failed:\n  ${failed.slice(0, 10).join("\n  ")}\n`);
  process.exit(1);
}
console.log(`\n✓ Backup complete: ${OUT}\n`);
