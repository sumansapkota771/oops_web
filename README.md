# OOPS! Nepal website

Next.js 16 (App Router, Cache Components) · Tailwind CSS 4 · Cloudinary (images + video) · Supabase (database) · built-in admin login.
Every piece of content — text, prices, offers, photos, videos, menus, SEO — is stored in Supabase and edited from `/admin`; photos and videos are served by Cloudinary.

> **Staff:** the full admin user guide is in [`docs/userguide/`](docs/userguide/README.md).

## Run it

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Before Supabase is connected the site renders the same content from `src/content/seed/`. The admin needs Supabase
(it stores its users and content there) — see the two sections below.

## Connect Supabase (≈5 minutes)

1. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` and the anon/publishable key (Supabase dashboard → Project Settings → API)
   - `SUPABASE_SERVICE_ROLE_KEY` — **required for the admin to save changes**
   - optionally `SUPABASE_DB_URL` (dashboard → Connect) so the SQL is applied automatically. With only the database URL
     (no service-role key) `pnpm db:setup` and `pnpm db:seed` still work, and the site can read everything, but the admin stays read-only.
   - the Cloudinary values (`NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) — see below.
2. Create the tables, row level security and the private **`data`** bucket:
   ```bash
   pnpm db:setup
   ```
   Without `SUPABASE_DB_URL` the script tells you to paste `supabase/migrations/0001_init.sql` into the Supabase
   SQL Editor once, then run `pnpm db:setup` again to create the bucket and verify.
3. Upload the media to Cloudinary and load all the content:
   ```bash
   pnpm media              # only if public/media is missing: converts the original photos/videos
   pnpm cloudinary:upload  # pushes one original per file to Cloudinary (sizes generated on delivery)
   pnpm db:seed --no-media # inserts every content + media-library row (files are already on Cloudinary)
   ```
   `db:seed` never overwrites edits. `--reset` re-seeds from scratch, `--force` re-uploads files, `--no-media` skips the upload.
   If Cloudinary is configured, a plain `pnpm db:seed` uploads to Cloudinary instead of Supabase Storage.
4. Restart `pnpm dev` — the site now reads content from Supabase and media from Cloudinary.

## Host photos & videos on Cloudinary

Everything public (images **and** video) is delivered from Cloudinary; only the private `data` bucket (backups, enquiry exports) stays on Supabase.

- URLs are built at request time: `f_auto,q_auto,w_<size>` for images and `q_auto` for video, so one upload serves every size/format.
- Each media-library `path` (e.g. `attractions/bowling/lane-01`) is the Cloudinary **public id** — no database change is needed.
- Admin uploads resize nothing: the browser uploads the original with a server signature (`src/lib/cloudinary.server.ts`); Cloudinary does the rest. Video posters are extracted from the video.
- Run `pnpm cloudinary:upload --force` after re-processing `public/media` to overwrite + purge the CDN.

## Move to a new Supabase account

The database is portable — all rows (including admin users and enquiries) can be copied to a new project/account:

1. Create the new project, then update `.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`/`_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL` to the **new** project.
2. Keep the old project's connection string temporarily as `OLD_SUPABASE_DB_URL`.
3. Create the schema on the new (empty) project, then copy the rows:
   ```bash
   pnpm db:setup      # tables, RLS, data bucket on the new project
   pnpm db:migrate    # logical dump & restore, old → new (idempotent)
   pnpm cloudinary:upload --force
   ```
4. Remove `OLD_SUPABASE_DB_URL` and restart. Old admin logins keep working because `admin_users` is copied.

> The copy includes content, the media-library rows, enquiries and admin users. Files in the old private `data` bucket
> (one-off enquiry CSV exports / content backups) are not copied — regenerate them from the admin if you still need them.

## Admin sign-in

The admin has its own login (email + password) — no outside service needed.

1. Put a random `ADMIN_SESSION_SECRET` (32+ characters) in `.env.local` (see `.env.example`).
2. Create the first admin: `pnpm admin:create you@gmail.com "Your Name"` — it prints a temporary password once.
3. Sign in at `/admin` and choose your own password under **My account**.
4. Admins add more people at **Users**: give them the **Editor** role (edits content only) or **Admin** (everything, including adding users and promoting others). Admins can also reset passwords, disable and delete users. There is always at least one active admin.

Security: passwords are stored as salted scrypt hashes; five wrong passwords lock an account for 15 minutes; changing or resetting a password signs that user out everywhere; every page and every save is re-checked against the database.

## What staff can edit

| Where | What |
| --- | --- |
| Pages | headings, text, buttons, photos and videos of all 9 pages, plus each page's Google title/description/share image |
| Content | attractions (+ categories), offers (+ the 3 “other offers” slots and end dates), Powerplay table, upcoming events (3 slots or more), event types, gallery, reviews, FAQ, rules & policies |
| Site settings | phones, emails, hours, address & map, social links, header menu, footer, big numbers, announcement bar, SEO defaults |
| Media library | upload / replace / describe / delete photos and videos (originals go to Cloudinary) |
| Enquiries | Book Now & Contact messages, status, CSV export and full backup to the private `data` bucket |
| Users | add staff, set Editor/Admin roles, reset passwords (admins only) |

Wrap words in `*asterisks*` in any title to give them the colourful gradient. Saving an item refreshes the public site immediately.

## Enquiry emails (optional)

Enquiries are always saved in Supabase. To also email them, set `SMTP_USER` (a Gmail address), `SMTP_PASS` (a Google [app password](https://myaccount.google.com/apppasswords)) and `ENQUIRY_TO_EMAIL` (comma-separated list of inboxes).

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` / `build` / `start` | run, build and serve the site |
| `pnpm typecheck` / `lint` | checks |
| `pnpm media` | convert the original photos/videos in the parent folders into `public/media` |
| `pnpm db:setup` | create tables, row level security, the private `data` bucket |
| `pnpm db:seed` | upload media (Cloudinary when configured) and insert content |
| `pnpm db:migrate` | copy all rows from `OLD_SUPABASE_DB_URL` to `SUPABASE_DB_URL` |
| `pnpm cloudinary:upload` | upload every file in `public/media` to Cloudinary (`--force` to overwrite) |
| `pnpm admin:create email` | create (or reset) an admin account |

## How it fits together

- `src/lib/data.ts` — cached public reads (`"use cache"`, tag `content`); falls back to `src/content/seed` until Supabase is connected.
- `src/lib/media.ts` + `src/lib/cloudinary.ts` — turn a media-library path into Cloudinary image/video URLs and srcsets (falls back to Supabase Storage/local `public/media` when Cloudinary isn't set).
- `src/app/admin/actions.ts` — every write: signed-in-user-verified, validated against `src/lib/admin/*` field definitions, then `updateTag("content")`.
- `src/lib/admin/collections.ts`, `page-schemas.ts` — one definition per editable thing drives the admin form, validation and defaults.
- Row level security: the public can only read rows marked visible; enquiries are never public; all writes use the server-side service key.

## Content to confirm with OOPS!

- 30 Taps Thrill: the folder says “Every Tuesday”, the poster says “Every Tuesday & Thursday” (poster used).
- Stats (25,000+ monthly footfall, 100,000+ customers) — confirm the numbers.
- Descriptions for attractions without supplied copy were drafted — review them under Content → Attractions.
- Hall of Fame photos without a person's name have no caption yet; `About US/IMG_0366.CR2` is a camera RAW and needs a JPG export.
- The videos are compressed (the original 346 MB film is 31 MB at 720p); for the full-quality film, paste a YouTube link in Pages → Homepage → Video section.


media :cloudinary. su*******1@gmail.com
supabase :su*********jii@gmail.com