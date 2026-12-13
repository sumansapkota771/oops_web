/**
 * Copies every content table from the OLD Supabase project to the NEW one (same schema).
 * This is a logical dump & restore using your database connection strings — no pg_dump needed.
 *
 * Setup (temporarily) in website/.env.local:
 *   OLD_SUPABASE_DB_URL=postgresql://...        # the current project (source)
 *   SUPABASE_DB_URL=postgresql://...            # the new account's project (destination)
 *
 * Steps:
 *   1. Point NEXT_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY / SUPABASE_SERVICE_ROLE_KEY at the NEW project.
 *   2. pnpm db:setup          # creates tables, RLS, buckets on the new project (run first, on an empty DB!)
 *   3. pnpm db:migrate        # copies all rows old -> new (idempotent: existing rows are left alone)
 *   4. pnpm cloudinary:upload # pushes media files to Cloudinary
 *   5. Remove OLD_SUPABASE_DB_URL from .env.local.
 *
 * Copies: site_settings, pages, categories, attractions, offers, powerplay_tiers, event_types,
 * events, gallery_albums, gallery_items, reviews, faqs, policy_sections, media, enquiries, admin_users.
 */
import postgres from "postgres";

const source = process.env.OLD_SUPABASE_DB_URL ?? process.env.SOURCE_SUPABASE_DB_URL ?? "";
const target = process.env.SUPABASE_DB_URL ?? "";

if (!source) {
  console.error("\n✗ Missing OLD_SUPABASE_DB_URL in website/.env.local (the project you're moving FROM).\n");
  process.exit(1);
}
if (!target) {
  console.error("\n✗ Missing SUPABASE_DB_URL in website/.env.local (the new project's connection string).\n");
  process.exit(1);
}

// Parents before children so foreign keys are satisfied.
const TABLES = [
  "site_settings",
  "pages",
  "categories",
  "attractions",
  "offers",
  "powerplay_tiers",
  "event_types",
  "events",
  "gallery_albums",
  "gallery_items",
  "reviews",
  "faqs",
  "policy_sections",
  "media",
  "enquiries",
  "admin_users",
] as const;

const options = { max: 1, ssl: "require", connect_timeout: 30, onnotice: () => {} } as const;
const from = postgres(source, options);
const to = postgres(target, options);

type Row = Record<string, unknown>;

console.log("\nOOPS! Nepal — copying database rows to the new account\n");

let grandTotal = 0;
try {
  for (const table of TABLES) {
    const rows = (await from.unsafe(`select * from public."${table}"`)) as Row[];
    if (!rows.length) {
      console.log(`  • ${table}: 0 rows (skipped)`);
      continue;
    }
    const columns = Object.keys(rows[0]);
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100).map((row) =>
        Object.fromEntries(
          columns.map((column) => {
            const value = row[column];
            // jsonb columns come back as objects/arrays; wrap them so Postgres stores real JSON.
            const isJson = value !== null && typeof value === "object" && !(value instanceof Date);
            return [column, value === null || value === undefined ? null : isJson ? to.json(value as never) : value];
          }),
        ),
      );
      await to`insert into ${to(table)} ${to(chunk, ...columns)} on conflict do nothing`;
    }
    grandTotal += rows.length;
    console.log(`  ✓ ${table}: ${rows.length} rows`);
  }
} catch (error) {
  console.error(`\n  ✗ ${(error as Error).message}\n`);
  process.exit(1);
} finally {
  await from.end({ timeout: 5 });
  await to.end({ timeout: 5 });
}

console.log(`\n✓ Copied ${grandTotal} rows across ${TABLES.length} tables.`);
console.log("  Now run `pnpm cloudinary:upload` to move the media files, then remove OLD_SUPABASE_DB_URL.\n");
