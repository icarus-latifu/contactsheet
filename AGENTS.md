# AGENTS.md — Contact Sheet context guide

This file is the shared context for any coding assistant (Claude Code, Cursor, Codex, Gemini, Copilot, etc.) working in this repository. Everything below is derived from `worker.js`, `lib/`, `ui/`, `schema.sql` and `scripts/`; when in doubt, the code wins. Keep this file current when behaviour changes.

## 1. What this is

Contact Sheet is a **private, single-owner library for social posts, uploaded images, SREF Atlas references and saved prompts**: one Cloudflare Worker (`worker.js`, ES module, no build step) + one D1 database (`DB`) + one R2 bucket (`IMAGES_BUCKET`). The Worker serves the HTML/CSS/JS, the JSON API, and the images. There is exactly one gallery passphrase, one HMAC-signed session cookie, and one bearer `INGEST_TOKEN` for automation.

## 2. Repository layout

```
worker.js                      # Worker entry: crypto, http, auth, gallery, curation, ingest, media, pages, router
lib/references.js, library.js   # shared validation, reference schema, storage and import batches
ui/gallery.js, ui/styles.js     # inline script and styles assembled from the other UI modules
ui/shell.js, ui/dialogs.js      # header, gallery controls, lightbox and dialogs
ui/library.js, ui/selection.js  # catalogue, filters, multi-select, contact sheets and collections
ui/upload.js                    # paste, drop, upload and edit
ui/composer.js, ui/prompt.js    # style extraction, draft assembly, saving and copying
scripts/import-atlas.mjs        # private export preflight and resumable import
tests/*.mjs                     # browser logic, Worker, SQLite, storage and CLI tests
schema.sql                     # D1 schema (images + FTS5 + triggers, curation, references, prompts, indexes)
wrangler.toml.example          # template; real wrangler.toml is git-ignored
scripts/rebuild_visual_index.py# thumbnails, sprites, CLIP embeddings, visual index, upload to R2 via the Worker
scripts/requirements.txt       # numpy, pillow, onnxruntime, scikit-learn>=1.5
README.md                      # user-facing overview, setup, roadmap
AGENTS.md / CLAUDE.md          # this guide / pointer to it
```

`worker.js` retains the original bundle’s section markers with `// src/<name>.ts` comments (`crypto`, `http`, `auth`, `gallery`, `curation`, `ingest`, `media`, `ui-css`, `pages`, `index`). The browser script in `ui/gallery.js` is a raw template literal. Use ordinary JavaScript escapes inside it. The styles in `ui/styles.js` use a regular template literal. Keep the inline browser modules as raw JavaScript strings. Wrangler bundles all imports without a separate build step.

### Verification commands

```bash
npm run check                                            # Node 22.13+ built-ins, no credentials
python3 -m py_compile scripts/rebuild_visual_index.py    # syntax of the script
npx wrangler deploy --dry-run                            # bundle/config check (needs wrangler.toml)
npx wrangler d1 execute <DB_NAME> --local --file=schema.sql && npx wrangler dev   # local run
```

Secret-hygiene grep that must return nothing before every commit (see §9):

```bash
git grep -n -i -E 'workers[.]dev|secrets[.]json|database_id *= *"[0-9a-f]{8}-|Bearer [A-Za-z0-9._-]{16,}|pbkdf2_sha256:[0-9]+:[0-9a-f]+:[0-9a-f]+'
```

Also grep for your own account ID, handles, e-mail addresses, live hostnames and absolute local paths (home or project directories) before pushing.

## 3. Constants and limits

| Name | Value | Meaning |
| --- | --- | --- |
| `SESSION_COOKIE` | `cs_session` | HttpOnly; Secure; SameSite=Lax; Path=/ |
| `SESSION_MAX_AGE` | 30 days | cookie `Max-Age` and token `exp` |
| `PAGE_SIZE` / `MAX_PAGE_SIZE` | 48 / 96 | `GET /api/images` default and maximum `limit` |
| `MAX_ATLAS_BATCH` / `MAX_PREVIEW_BYTES` | 20 / 256 KiB | one import request / each lossy WebP |
| `MAX_PROMPT_REFS` | 24 | distinct images in the builder |
| Gallery upload | 50 images per selection | individual POST requests, 20 MiB each |
| `MAX_INGEST_BATCH` | 50 | max `items` per `POST /api/ingest` |
| `INGEST_CONCURRENCY` | 8 | parallel fetch/store workers inside one ingest call |
| `MAX_IMAGE_BYTES` | 20 MiB (20 × 1024 × 1024) | cap on fetched or base64 image bytes |
| `CACHE_CONTROL` (media) | `private, max-age=31536000, immutable` | `/media/*` and non-dynamic `/thumb|visual|clip/*` |
| dynamic visual keys | `visual/index.json`, `clip/manifest.json`, `clip/img.wasm`, `clip/img_s.wasm` | served with `private, max-age=60` |
| PBKDF2 minimum | 10 000 iterations, SHA-256, 256-bit key | `verifyPassphraseHash` |
| tag rules | ≤ 40 chars each, ≤ 60 per image, lower-cased, whitespace collapsed | `normalizeTagList` |
| collection rules | name ≤ 80 chars (unique, case-insensitive), description ≤ 500 | `validateCollectionName/Description` |
| add-to-collection | ≤ 500 `image_ids` per request | `handleAddCollectionItems` |

## 4. Authentication model

`readAuth(request, env)` returns `"ingest"`, `"session"` or `null`:

1. `Authorization: Bearer <token>` compared in constant time against `env.INGEST_TOKEN` → `"ingest"`.
2. Otherwise the `cs_session` cookie is verified with `env.SESSION_SECRET` → `"session"`.

Token format: `base64url(JSON{v:1, iat, exp})` + `.` + `base64url(HMAC-SHA256(secret, body))`; valid while `exp` is in the future. There is no server-side session store — rotating `SESSION_SECRET` signs everyone out.

Three auth modes are used by routes:

- **gallery** (`requireGalleryAuth`): session **or** ingest bearer. Read-only gallery data and media.
- **session** (`requireSessionAuth`): session cookie **only**. Curation, user uploads, notes and all saved prompt routes.
- **ingest** (`requireIngestAuth`): bearer **only**. Social ingest, Atlas import, image deletion and visual-asset upload.

Login (`handleLogin`): if `GALLERY_PASSPHRASE_HASH` is set it is verified as `pbkdf2_sha256:<iterations>:<salt_hex>:<key_hex>`; otherwise the legacy plaintext `GALLERY_PASSPHRASE` is compared in constant time. If neither is set, or `SESSION_SECRET` is missing, login returns `500 {"error":"Server is not configured"}`.

## 5. Complete API inventory

All JSON responses carry `content-type: application/json; charset=utf-8` and `cache-control: no-store`. Errors are `{ "error": "<message>" }`. Wrong method → `405` with an `Allow` header. Unknown `/api/*` → `404 {"error":"Not found"}`. Any other unknown path → the login page with status 404. Unhandled exceptions → `500 {"error":"Internal server error"}` and a JSON line on `console.error`.

### Pages and auth

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/` | none | Gallery page if `readAuth` succeeds, otherwise the sign-in page (always `200`). |
| POST | `/api/auth/login` | none | Body `{"passphrase": "..."}`. `200 {"ok":true}` + `Set-Cookie: cs_session=…`; `401 Invalid passphrase`; `400 Invalid JSON`; `500` if unconfigured. |
| POST | `/api/auth/logout` | none | Clears the cookie (`Max-Age=0`). `{"ok":true}`. |
| GET | `/api/auth/me` | gallery | `{"authenticated":true,"via":"session"\|"ingest"}` or `401`. |
| GET | `/favicon.ico` | none | `204`. |

### Gallery reads

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/images` | gallery | Paged list. Query: `q` (FTS), `author` (case-insensitive, leading `@` stripped), `year` (see quirk in §11), `tag` (repeatable and/or comma-separated), `tag_mode=and\|or` (default `and`), `sort=newest\|oldest\|added\|author` (default `newest`), `page` (1–10000), `limit` (1–96, default 48). Response `{images, total, page, page_size, has_more}`. |
| GET | `/api/images/:id` | gallery | `{image}` or `404`. |
| GET | `/api/tags` | gallery | `{tags:[{tag,count}]}` from `json_each(images.topic_tags)`, ordered by count desc then name. |
| GET | `/api/authors` | gallery | `{authors:[{handle,count}]}`. |
| GET | `/api/years` | gallery | `{years:[{year,count}]}` from `substr(post_date,1,4)`, newest first. |
| GET | `/api/stats` | gallery or ingest | `{total_images,total_tags,total_authors,latest_post_date,total_liked,total_collections}`. |
| GET | `/api/catalogue` | gallery | One unpaged response `{collections, visual, pictures, images}` streamed from D1 in 500-row chunks, ordered by `post_date DESC, created_at DESC, id DESC`. Each image includes `collection_ids`. The two booleans indicate an optional visual index and CLIP manifest in R2. |
| GET | `/api/catalogue?part=index` | gallery | Collections, search availability and non-empty rowid windows as `parts:[{part,size}]`. D1 binds numbers as reals, so the window division must be cast to an integer. |
| GET | `/api/catalogue?part=<n>` | gallery | `{images}` for the requested window of up to 320 rowids. Include collection memberships. Require a non-negative integer part. |

Image object shape (`toGalleryImage`): `id, title, visual_description, topic_tags[], author_handle, post_text, post_url, image_url, r2_key, content_type, width, height, post_date, created_at, media_url ("/media/<r2_key>" or null), reference, liked (bool), liked_at (ISO or null)`. The full catalogue omits `image_url` and `content_type`. An untouched social post has `reference: null`. Other entries carry `{kind, atlasId, source, collection, category, imageCount, sref, profile, prompt, notes}`. The reference’s source collection is distinct from personal collection memberships.

FTS query construction (`toFtsQuery`): whitespace-split, strip `" * ^ : ( )`, wrap each token as `"token"*`, join with spaces (implicit AND, prefix match). The query also searches a literal substring of the joined reference fields, including notes. Tag filters use `EXISTS (SELECT 1 FROM json_each(images.topic_tags) WHERE LOWER(value) = LOWER(?))` (AND) or `IN (...)` (OR).

### Curation (session cookie only)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/references` | Multipart `file` plus JSON string `metadata`. Required title, optional tags, notes, source, sourceUrl, category, prompt, sref, profile, dimensions and collectionId. Returns `{image, duplicate}`. Repeated uploads can add a collection membership without overwriting edits. |
| PATCH | `/api/images/:id/reference` | Edit uploaded details, attach notes and style metadata to an old post, or update only personal notes on an Atlas record. Returns `{image}`. |
| GET / POST | `/api/prompts` | List summaries newest first, or create a named `{name,draft}`. Draft fields are `ids, subject, sref, profile, weight, ratio, extra`. |
| GET / PUT / DELETE | `/api/prompts/:id` | Read, update or delete one named draft. Deleting a draft leaves the images in place. |
| POST | `/api/images/:id/like` | Optional body `{"liked": true\|false}`; empty body toggles. `{id, liked, liked_at, total_liked}`. `404` if unknown. |
| PATCH / PUT | `/api/images/:id/tags` | Body either `{"topic_tags":[…]}` (replace) or `{"add":[…],"remove":[…]}`. Tags normalised (lower-case, collapsed whitespace, ≤ 40 chars, deduplicated, ≤ 60 total). `{id, topic_tags, total_tags}`. |
| GET | `/api/collections` | `{collections:[{id,name,description,created_at,updated_at,image_count}]}` ordered by name (NOCASE). |
| POST | `/api/collections` | `{"name","description"?}` → `201 {collection}`; `409` on duplicate name (case-insensitive). |
| GET | `/api/collections/:id` | `{collection, image_ids:[…]}` ordered by `added_at`. |
| PATCH | `/api/collections/:id` | Partial `{name?, description?}`; `409` on duplicate name. |
| DELETE | `/api/collections/:id` | Deletes items then the collection. `{ok:true,id}`. |
| POST | `/api/collections/:id/items` | `{"image_id"}` or `{"image_ids":[…]}` (≤ 500). `INSERT OR IGNORE`. `{collection, added:[…], missing:[…]}`; `404 Image not found` if none exist. |
| DELETE | `/api/collections/:id/items/:imageId` | `{collection, removed}`. |

Every curation route awaits `ensureCurationSchema(env)` first (see §6).

### Ingest and administration (bearer token only)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/atlas/import` | `{items}` with source metadata plus `previewBase64` or an explicit `previewMissing: true`. Returns `{inserted, repaired, skipped}`. Replays only fill missing previews. See the README for the local preflight and remote opt-in. |
| POST | `/api/check-existing` | `{"items":[{post_url,image_url},…]}` → `{existing:[{post_url,image_url}]}`; queried in D1 batches of 50. |
| POST | `/api/ingest` | `{"items":[…≤50], "upsert"?: boolean}` → `{inserted, updated, skipped, errors:[{post_url,image_url,error}]}`. Details below. |
| DELETE | `/api/images/:id` | Removes collection memberships, the D1 row (FTS trigger keeps the index in sync) and the R2 object. `{ok:true,id}`. |
| PUT | `/api/visual/upload/<key>` | Raw body stored in R2 at `<key>` with the request `content-type`. `<key>` must match `^(thumbs|visual|clip)/[A-Za-z0-9._/-]+$` and contain no `..`. `{ok:true,key}`. |

**Ingest item contract** (`parseItem`): required strings `title`, `visual_description`, `author_handle` (leading `@` stripped), `post_text` (may be empty but must be present), `post_url` and `image_url` (valid http/https URLs), `post_date` (`YYYY-MM-DD`), and `topic_tags` (array of strings, deduplicated case-insensitively, order preserved). Optional: `width`, `height` (positive ints), `content_type`, `image_base64` (data-URL prefix tolerated).

**Ingest behaviour** (`handleIngest`): items are processed with a pool of 8. For each item the existing row is looked up by `(post_url, image_url)`; an existing row without `upsert` is counted as `skipped`. Bytes come from `image_base64` or by fetching `image_url` — first with `?name=orig` appended, then the URL as given — with a 20 MiB cap enforced on both `content-length` and the body. Content type is sniffed from magic bytes (JPEG/PNG/GIF/WebP) before trusting any hint. Objects are stored as `images/<uuid>.<ext>` with `private, max-age=31536000, immutable`. Inserts use the D1 defaults for `created_at`, `liked`, `liked_at`. Updates keep the same `id`, rewrite metadata/`r2_key`/`content_type`/dimensions/`post_date` only, delete the previous R2 object if the key changed, and therefore **preserve `liked`, `liked_at` and collection membership**. A UNIQUE violation during insert is counted as `skipped`, not an error. The call logs one JSON line `{"message":"ingest complete",…}`.

### Media and visual assets (gallery auth)

| Method | Path | Notes |
| --- | --- | --- |
| GET / HEAD | `/media/<r2_key>` | Key must start with `images/`; rejects `..`, `\`, NUL. Supports `If-None-Match` → `304`; HEAD returns `content-length`. |
| GET / HEAD | `/thumb/<rel>` | Serves R2 `thumbs/<rel>` (the script writes `thumbs/<image id>.jpg`). |
| GET / HEAD | `/visual/<rel>` | Serves R2 `visual/<rel>` (`index.json`, `sprite-N.jpg`, `sprite-lo.jpg`). |
| GET / HEAD | `/clip/<rel>` | Serves R2 `clip/<rel>` (Web Worker, engine, tokenizer, text-encoder wasm, `img.wasm`, `img_s.wasm`, `manifest.json`). |

Content types are taken from the R2 object, falling back on extension (`.json`, `.js`, `.jpg`, `.webp`, else `application/octet-stream`). `etag` and `x-content-type-options: nosniff` are always set.

## 6. D1 schema notes (`schema.sql`)

- `images`: `id TEXT PK`, required text columns (`title`, `visual_description`, `topic_tags` as a JSON array string, `author_handle`, `post_text`, `post_url`, `image_url`, `r2_key`), `content_type` default `image/jpeg`, nullable `width`/`height`, `post_date` (`YYYY-MM-DD`), `created_at` default `datetime('now')`, `liked INTEGER NOT NULL DEFAULT 0`, `liked_at TEXT`, and `UNIQUE (post_url, image_url)`.
- Indexes: `author_handle`, `created_at`, `post_date`, `(post_url, image_url)`.
- `images_fts`: FTS5 **external-content** table (`content='images'`, `content_rowid='rowid'`) over `title, visual_description, topic_tags, author_handle, post_text`, kept in sync by triggers `images_ai` (insert), `images_ad` (delete) and `images_au` (update = delete + insert). If rows are ever modified outside SQL triggers (e.g. a bulk import tool), run `INSERT INTO images_fts(images_fts) VALUES('rebuild');`.
- `collections`: `id TEXT PK, name, description default '', created_at, updated_at` with `UNIQUE INDEX … (name COLLATE NOCASE)`.
- `collection_items`: `PRIMARY KEY (collection_id, image_id)`, `added_at`, index on `image_id`. No foreign keys — deletes are done explicitly in the Worker.
- `image_references` has one row per attached reference. `image_id` is a cascading foreign key and `atlas_id` is unique. IDs for Atlas entries use `atlas-` plus the original ID, uploads use `upload-` plus the SHA-256 of the file. Both put their ID in `image_url`. Atlas dates are empty strings because the source has no post date. An empty R2 key denotes a missing preview. Preserve raw prompts and never download the attribution URL during reference import.
- `saved_prompts` stores the name, validated draft JSON and update time. Deleting an image does not erase a saved draft. Keep the text editable if an image is absent.
- `idx_catalogue_order` supports the tuple cursor. Keep `lib/references.js` and `schema.sql` in sync. Image and reference rows are inserted together with `DB.batch`. Check D1 before cleaning up staged R2 files after an ambiguous failure.
- **Idempotent runtime migration**: `ensureCurationSchema(env)` (cached per isolate; the cache is cleared if it throws) runs `PRAGMA table_info(images)`, adds `liked` / `liked_at` if absent (tolerating "duplicate column"), and `CREATE … IF NOT EXISTS` the collections, reference and prompt tables and indexes. It runs before catalogue and image reads, reference imports, curation, stats and image deletion. It does **not** create `images` or the FTS table, so a fresh environment must have `schema.sql` applied first.
- Everything in `schema.sql` is `IF NOT EXISTS`; re-applying it is safe.

## 7. Browser UI (in `UI_JS`) — behaviour to preserve

- Initial load uses `/api/catalogue?part=index`, then loads at most five windows in parallel with the optional visual index. Show one placeholder grid while waiting, retry once if a window changes size and offer Try again on failure. Keep the unpaged endpoint for other clients. Derive facets from the full list in memory. `/#atlas` opens the Atlas and `/#ref=<id>` opens an item using the original Atlas ID or the gallery ID. A library containing only Atlas entries opens there by default.
- The view menu keeps Grid, List, Cards, Headlines and Moodboard. Grid justifies rows at natural aspect ratios. List, Cards and Headlines open across the row except on controls or selected text. Persist layout in `cs-layout` and theme in `cs-theme`. Light is the default.
- Only show the Map, Look, Content and Links canvas views when `visual/index.json` loads successfully. Reveal Pictures search when R2 has `clip/manifest.json`. The CLIP worker uses `/clip/worker.js`. Ignore late matches after clearing a search or switching back to Words. Fetch the overview sprite on first canvas use. Append the index generation time to sprite URLs so cached sheets match the active slots. Collection names wrap in the rail. Browsing and Words search work without either asset. Atlas previews load directly from private media. Indexed thumbnails fall back to the media URL.
- Words search matches all query terms across the catalogue, including prompt snippets, codes, profiles and notes. Sort by newest, oldest, author or seeded shuffle. The sidebar covers library, collections, source, category, tags and applicable years or authors. Suggestions are global while tag counts follow the active library, source and category. Below 900 px use the filter drawer.
- The lightbox retains likes, tags, collection editing, source link and optional visual traits and neighbours. Preserve arrow navigation, Escape, `L` to like, `/` and Cmd/Ctrl K to search. Only copy original snippets verbatim. Compose edited prompts on a separate draft. Never interpolate private image URLs or notes into prompts.
- Selection persists across filters and regular layouts. Limit to 500 images per selection and 24 distinct references per prompt. Collection inserts use batches of 80. Print only the selected images with searchable Atlas IDs or ordinary image titles. Include the active collection name only when all the selected images belong to it. Omit hidden gallery controls and notes. Keep print presentation independent of the theme.
- File selection supports drop, paste and browse. After partial failure leave only failed uploads queued. Use native modal dialogs and ignore gallery shortcuts while a dialog is open. Keep one dialog visible. Edit details returns to the viewer. Name, save, update or copy a draft inside the builder. Confirm discards and deletions inline. Prompt copy and save are separate actions. Keep pasted flags, editable codes and saved text intact.

### Picture-search Web Worker protocol

The page sends `{type:"load"}` once, then `{type:"query", q, top: 300}` per search. It expects messages `{type:"progress", done, total}`, `{type:"ready"}`, `{type:"result", q, ids:[…], scores:[…], ms}` (ids in descending score order) and `{type:"error", message}`. From a result the page keeps the first 48 ids, then continues up to 250 while `score >= topScore − 0.06`. The worker is expected to load `/clip/manifest.json` (which carries `img.ids`), `/clip/img.wasm` (int8 `N × 512`, row-major), `/clip/img_s.wasm` (float32 per-row dequantisation scales) and the text-encoder files listed in the script's `SEARCH_FILES`. All of these sit under R2 `clip/` and are served same-origin, which is why the CSP has `worker-src 'self' blob:` and `connect-src 'self'`.

### `visual/index.json` contract (written by the script, read by `initVisualIndex`)

```
{ version:1, count, generated_at,
  sprite:{cols:16, rows:16, cw:120, ch:150, lo_cw:20, lo_ch:25, sheets:["/visual/sprite-0.jpg",…], lo:"/visual/sprite-lo.jpg"},
  dims:{<id>:[w,h]}, slot:{<id>:<global sprite index>},
  fields:{look, lookL, lookP, lookc, lookcL, lookcP : {c:<columns>, ids:[…]}},   // L = landscape, P = portrait viewports
  map:[{name, c, content:[ids], colour:[ids], newest:[ids]}],                  // top-11 tags + "Other"
  links:{families:[{name,angle,traits:[…]}], traits:[{name,family,angle,n}], R:[r0,r1,r2,r3],
         ids:[…], mem:[[traitIdx…]], z:[[zscore…]], nn:[[neighbourIdx×8]], pos:[[x,y]]} }
```

## 8. Visual design invariants

- **Light mode is the default** (`<html data-theme="light">`); dark mode is `html[data-theme="dark"]` via CSS custom properties only. Never ship a dark default.
- **Type**: `Unbounded` (display, weights 800/900, uppercase, tight tracking) for wordmark and headings; `Fraunces` (300/400 + italic 300) for body copy; `DM Mono` (300/400, uppercase, `letter-spacing: 0.02em`) for all UI labels, counts, buttons and metadata. Loaded from Google Fonts with system fallbacks.
- **Zero border radius** everywhere (inputs, buttons, tiles, menus, popovers). Hairline `1px` rules (`--hair`) and solid `1px` ink rules; use a solid translucent background for tile captions. The sign-in page uses the same mark as the gallery.
- **Natural aspect ratios, no cropping** in the image views: grid tiles use justified rows with `object-fit: contain`; Cards and Moodboard use `height: auto`; the lightbox stage uses `max-height: calc(100vh − 56px)` with `object-fit: contain`. Square crops are only used for 40–64 px row thumbnails and the 3-up "Similar" grid.
- **CSP** (set in `html()` for every HTML response) — any new feature must fit inside it:
  `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
  plus `x-frame-options: DENY`, `referrer-policy: no-referrer`, `x-content-type-options: nosniff`, `cache-control: no-store`, and `<meta name="robots" content="noindex, nofollow">`. No third-party scripts, analytics, CDNs or cross-origin fetches.
- **Lightbox drawer is a flex column**: `.lb-drawer-body` scrolls (`flex: 1 1 auto; overflow-y: auto`), `.lb-drawer-foot` (the source link) is `flex: 0 0 auto` with a top hairline — it must never overlap the body. Below 900 px the lightbox stacks vertically with a collapsible "Details" sheet (`.sheet-collapsed`) and honours `env(safe-area-inset-bottom)`.
- **Clean touch thumbnails**: on `(max-width: 640px), (hover: none)` the hover tool pills are hidden on Grid and Moodboard; only a small white heart with a drop shadow shows on liked tiles, and it is non-interactive. Captions show permanently on `(hover: none)` devices.
- Reduced motion is respected (`prefers-reduced-motion: reduce` disables tile/rail transitions).
- Copy is en-GB (`Colour`, `catalogue`).

## 9. Curation rules (what belongs in the archive)

- Visually driven **still images only**: photography, illustration, painting, 3-D renders, collage, typography, product, architecture, interiors, landscape, diagrams and drawing sets where the visual is the point.
- **Exclude**: screenshots of text, email, chat, documents or terminals; GitHub repository cards and similar link previews; text-only slides; memes whose content is only the caption; video frames unless the frame itself is the reference.
- For curated posts, provide an honest `visual_description` and a small set of lower-case `topic_tags`. Uploads use the title, Atlas imports use source category and title, and the importer preserves the supplied tags after normalisation. Generally, tags are for retrieval, not commentary.
- Use a separate row for each image in a social post. An Atlas preview can itself be a mosaic. Store the supplied preview once with its source image count.

## 10. Deployment safety checklist

1. `npm run check` passes.
2. `wrangler.toml` still declares **all three** of: `[[d1_databases]] binding = "DB"`, `[[r2_buckets]] binding = "IMAGES_BUCKET"`, and `main = "worker.js"`. Never deploy with a binding removed — the Worker has no fallbacks and every request will 500.
3. Secrets `GALLERY_PASSPHRASE_HASH`, `SESSION_SECRET`, `INGEST_TOKEN` exist in the target environment (`wrangler secret list`). Uploading a Worker does not delete secrets, but a new environment name starts with none.
4. On a **fresh** database apply `schema.sql` in full before the first request (`wrangler d1 execute <DB> --remote --file=schema.sql`). The runtime migration requires the base images and FTS schema.
5. After schema changes, re-run `schema.sql` (it is idempotent) and, if FTS columns changed, rebuild the FTS index.
6. After an ingest or tag edit that should be reflected in the canvases, re-run `scripts/rebuild_visual_index.py`; dynamic keys refresh within 60 s, everything else is content-addressed by filename and uploaded only when its SHA-256 changes.
7. Verify with `GET /api/auth/me` (bearer) and `GET /api/stats` before announcing a deploy.
8. Never `wrangler delete`, never drop or recreate the D1 database or the R2 bucket as part of a deploy.

## 11. Known quirks (document, do not silently "fix" in unrelated PRs)

- `readFilters` validates `year` with `/^d{4}$/` (missing backslash), so the server-side `year` filter never matches and is ignored. The UI filters years client-side from the catalogue, so users are unaffected. Fixing it is a one-character change but should ship as its own PR with a test.
- `.tile img { opacity: 1 !important; }` near the end of `UI_CSS` overrides the fade-in defined earlier; it is intentional (prevents blank tiles when `onload` is missed).
- `GET /api/stats` checks gallery auth and then ingest auth, but gallery auth already accepts the ingest bearer; the second check is redundant but harmless.
- `GALLERY_PASSPHRASE` (plaintext) still works when `GALLERY_PASSPHRASE_HASH` is unset; it is legacy and due for removal.

## 12. Security invariants

- **Never commit** `wrangler.toml`, `.dev.vars`, `.env*`, any `*secrets*.json`, account IDs, D1 database UUIDs, bucket names, live hostnames, passphrases, passphrase hashes, session secrets or ingest tokens. `wrangler.toml.example` uses `<YOUR_...>` placeholders only.
- **Never print or log** passphrases, hashes, tokens or cookies — in the Worker, in scripts, in tests, or in chat/PR descriptions. Existing logs are structured JSON with counts only.
- **Every route stays behind auth** except `/`, `/api/auth/login`, `/api/auth/logout` and `/favicon.ico`. New read routes use `requireGalleryAuth`; anything that mutates user data uses `requireSessionAuth`; anything automation-facing uses `requireIngestAuth`. Media and visual assets are private (`private` cache-control, auth required) — do not make R2 public.
- Keep the constant-time comparisons (`timingSafeEqualString`) for token and hash checks; keep PBKDF2 ≥ 10 000 iterations.
- Keep the CSP and security headers; do not add `unsafe-eval`, remote script sources or wildcard `connect-src`.
- Keep path sanitisation in `decodeKey` / `handleVisualAsset` / `handleVisualUpload` (prefix allow-lists, `..` rejection) when touching media routes.
- The visual-index script reads its configuration only from `CONTACT_SHEET_*` environment variables (or an explicitly pointed-to, git-ignored secrets JSON); never reintroduce hard-coded URLs, paths or tokens. Keep private Atlas directories, exports, screenshots and images outside the repository. Use synthetic fixtures for tests.
- Commit messages must be free of personal handles, emails, hostnames and secrets, just like the tree.
