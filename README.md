# Contact Sheet

Contact Sheet is a private, single-owner visual reference gallery that runs as a single Cloudflare Worker backed by D1 (SQLite metadata and full-text search) and R2 (image originals, thumbnails and search artefacts). It is designed for one person curating a personal archive of still images saved from social posts: there is one passphrase, one session cookie, and one ingest token for automation.

The whole application — API, HTML, CSS and browser JavaScript — is served from `worker.js`. There is no build step.

## Features

All of the following are implemented in `worker.js`:

- **Passphrase sign-in** with a PBKDF2-SHA256 hash, HMAC-signed `cs_session` cookie (HttpOnly, Secure, SameSite=Lax, 30 days).
- **Bearer-token ingest API** for automation: batch upsert of up to 50 items per call, image download (or inline base64), type sniffing, size cap of 20 MiB, duplicate detection on `(post_url, image_url)`.
- **Catalogue browsing**: five layouts (Grid with justified rows, List, Cards, Headlines, Moodboard), sort by newest / oldest / author / shuffle, filters by tag (And/Or), year, author, liked, and collection.
- **Words search** through SQLite FTS5 (title, description, tags, author, post text) with a client-side fallback.
- **Pictures search**: natural-language image search that runs a CLIP text encoder locally in a Web Worker against int8 image embeddings served from R2 — no third-party API calls.
- **Visual canvases**: Map (clustered by tag), Look (colour and tone field), Content (semantic field) and Links (visual-trait ring with nearest neighbours), all rendered on a pannable, zoomable `<canvas>` from sprite sheets.
- **Curation**: likes, named collections, and per-image tag editing with suggestions, available from the grid, the lightbox and the rail.
- **Lightbox** with keyboard navigation (←/→, Esc, `L` to like), similar images, visual traits, full post text and a link back to the source post.
- **Light mode by default with a dark toggle**, persisted in `localStorage`.
- **Strict security headers** on every HTML response, including a Content Security Policy that allows only same-origin scripts, workers and connections (plus Google Fonts for styles and fonts).

## Repository layout

| Path | Purpose |
| --- | --- |
| `worker.js` | The complete Cloudflare Worker (ES module, `export default { fetch }`). |
| `schema.sql` | D1 schema: `images`, `images_fts` (FTS5 external-content table with triggers), `collections`, `collection_items`, indexes. |
| `wrangler.toml.example` | Template configuration. Copy to `wrangler.toml` and fill in your own bindings. |
| `scripts/rebuild_visual_index.py` | Builds thumbnails, sprite sheets, the visual index and CLIP search artefacts, then uploads them to the Worker. |
| `scripts/requirements.txt` | Python dependencies for the script. |
| `AGENTS.md` / `CLAUDE.md` | Context guide for coding assistants (full API inventory, invariants, checklists). |

## Requirements

- A Cloudflare account with Workers, D1 and R2 enabled.
- Node.js 18+ and `wrangler` (`npm i -g wrangler` or `npx wrangler`).
- Python 3.9+ for the optional visual-index script.

## Setup

1. **Create the resources**

   ```bash
   wrangler d1 create <YOUR_D1_DATABASE_NAME>
   wrangler r2 bucket create <YOUR_R2_BUCKET_NAME>
   ```

2. **Configure Wrangler**

   ```bash
   cp wrangler.toml.example wrangler.toml
   ```

   Edit `wrangler.toml` and replace the `<YOUR_...>` placeholders with the values returned above. `wrangler.toml` is git-ignored; keep it that way.

3. **Apply the schema** (idempotent; safe to re-run)

   ```bash
   wrangler d1 execute <YOUR_D1_DATABASE_NAME> --remote --file=schema.sql
   ```

4. **Set the secrets**

   Generate the passphrase hash. The Worker expects `pbkdf2_sha256:<iterations>:<salt_hex>:<derived_key_hex>` with an integer iteration count of at least 10 000 and a 256-bit derived key:

   ```bash
   python3 -c 'import hashlib,os,getpass;p=getpass.getpass("Passphrase: ");s=os.urandom(16);i=310000;print("pbkdf2_sha256:%d:%s:%s"%(i,s.hex(),hashlib.pbkdf2_hmac("sha256",p.encode(),s,i).hex()))'
   ```

   Then store each secret (you will be prompted for the value; nothing is written to disk):

   ```bash
   wrangler secret put GALLERY_PASSPHRASE_HASH
   wrangler secret put SESSION_SECRET      # e.g. openssl rand -base64 48
   wrangler secret put INGEST_TOKEN        # e.g. openssl rand -hex 32
   ```

   `GALLERY_PASSPHRASE` (plaintext) is a legacy fallback that is only consulted when `GALLERY_PASSPHRASE_HASH` is unset. Do not set it on new deployments.

5. **Deploy**

   ```bash
   wrangler deploy
   ```

   Open the Worker URL, enter the passphrase, and you will see an empty gallery until something is ingested.

### Local development

```bash
wrangler d1 execute <YOUR_D1_DATABASE_NAME> --local --file=schema.sql
wrangler dev
```

`wrangler dev` reads secrets from a git-ignored `.dev.vars` file (`KEY=value` per line). Browsers treat `localhost` as a secure context, so the `Secure` cookie flag works locally.

## Ingesting images

Ingestion is done with the bearer token. Each item needs `title`, `visual_description`, `topic_tags` (array), `author_handle`, `post_text`, `post_url`, `image_url` and `post_date` (`YYYY-MM-DD`); `width`, `height`, `content_type` and `image_base64` are optional.

```bash
curl -X POST "$CONTACT_SHEET_URL/api/ingest" \
  -H "Authorization: Bearer $CONTACT_SHEET_INGEST_TOKEN" \
  -H "content-type: application/json" \
  -d '{"items":[{"title":"Red poster on a grey wall","visual_description":"A single red poster pasted on a concrete wall, shot head-on.","topic_tags":["poster","typography"],"author_handle":"example","post_text":"…","post_url":"https://example.com/post/1","image_url":"https://example.com/post/1/image.jpg","post_date":"2025-01-15"}]}'
```

Re-sending an existing `(post_url, image_url)` pair is skipped unless `"upsert": true` is included, in which case the metadata and stored image are refreshed while likes and collection membership are preserved. `POST /api/check-existing` lets a client pre-filter a batch. The full endpoint list is in `AGENTS.md`.

## Rebuilding the visual index

The canvases (Map / Look / Content / Links), the lightbox's "Similar" and "Visual traits" blocks, and Pictures search all depend on artefacts produced by `scripts/rebuild_visual_index.py`. The script downloads every original through the Worker, builds 420 px thumbnails and 16×16 sprite sheets, computes CLIP image embeddings with ONNX Runtime, lays out the 2-D fields with PCA/t-SNE, and uploads everything to R2 via `PUT /api/visual/upload/<key>`.

```bash
python3 -m pip install -r scripts/requirements.txt

export CONTACT_SHEET_URL="https://<your-worker-host>"
export CONTACT_SHEET_INGEST_TOKEN="<your ingest token>"
# optional:
export CONTACT_SHEET_WORK_DIR="./.visual-work"                  # caches + outputs (default)
export CONTACT_SHEET_MODELS_DIR="$CONTACT_SHEET_WORK_DIR/models" # default
export CONTACT_SHEET_CLIP_MODELS_SOURCE="/path/to/clip-assets"   # default: CONTACT_SHEET_MODELS_DIR

python3 scripts/rebuild_visual_index.py               # build + upload
python3 scripts/rebuild_visual_index.py --no-upload   # build only
python3 scripts/rebuild_visual_index.py --upload-only # upload what was built previously
python3 scripts/rebuild_visual_index.py --upload-models  # also re-upload the static model files
```

Instead of `CONTACT_SHEET_INGEST_TOKEN` you may set `CONTACT_SHEET_SECRETS_PATH` to a git-ignored JSON file containing `{"ingest_token": "..."}`.

The script expects these model files, which are **not** part of this repository and must be supplied by you:

- in `CONTACT_SHEET_MODELS_DIR`: `vision_model_fp16.onnx` (a CLIP ViT-B/32 image encoder with a 512-d output) plus the browser-side text-encoder bundle `manifest.json`, `tok.json`, `params.wasm`, `t0.wasm`, `t1.wasm`, `w0.wasm`, `w1.wasm`, `w2.wasm`;
- in `CONTACT_SHEET_CLIP_MODELS_SOURCE` (defaults to the directory above): `traits.npy` (37 × 512 trait text embeddings in the order listed in the script) and the browser search engine `engine.js`, `worker.js`, `tokenizer.js`. The message protocol the page expects from `/clip/worker.js` is documented in `AGENTS.md`.

Runs are incremental: originals, thumbnails and embeddings are cached under the work directory and only changed files are uploaded.

## Verification

```bash
node --check worker.js
python3 -m py_compile scripts/rebuild_visual_index.py
```

## Roadmap

Logical next pull requests, roughly in order:

1. Split `worker.js` into ES modules (`crypto`, `http`, `auth`, `gallery`, `curation`, `ingest`, `media`, `ui-css`, `ui-js`, `pages`, `index`) with a bundling step, keeping the deployed behaviour identical.
2. Add an X / Instagram source filter and update the sign-in copy accordingly.
3. Multi-select with bulk actions (like, tag, add to collection, delete).
4. Carousel grouping so multi-image posts read as one item.
5. Searchable per-image notes.
6. Dominant hex colour swatches per image, with a colour filter.
7. Perceptual-hash duplicate detection at ingest time.
8. Shareable read-only collection links.
9. Masonry packing for the Cards layout.
10. Mobile lightbox polish.
11. Retire the legacy `GALLERY_PASSPHRASE` binding.

## Licence

No licence has been chosen yet; all rights reserved until one is added.
