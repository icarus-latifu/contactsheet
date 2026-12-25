# Contact Sheet

Contact Sheet is a private, single-owner inspiration library. Keep uploads, images from social posts and SREF Atlas references together. Select images to make a collection, print a contact sheet or compose a Midjourney prompt.

A Cloudflare Worker serves the gallery, API and private media. D1 stores metadata, collections and saved prompts. R2 stores images and any optional search assets. Wrangler bundles the modules with no separate frontend build.

## Using the library

1. **Collect images.** Choose **Add image**, drop files on the gallery or paste an image. JPEG, PNG, GIF and WebP are supported up to 20 MiB each. Choose up to 50 at a time. Add tags, a source link, a note and an optional collection. Under **Midjourney details**, add the original prompt, codes and category. Repeated uploads of the same bytes reuse the saved upload and keep your edits.
2. **Find a reference.** Press ⌘ K, Ctrl K or `/` and search by text, notes, tags, source, style code or profile. Narrow the results by source, category or tag. Open any image for details. The arrow keys step through results, `L` toggles a like and Escape closes the viewer.
3. **Make a board.** Choose **Select** and pick images across filters or layouts. **Select shown** adds the currently loaded results. **Add to collection** creates or updates a collection. **Print** opens the browser print dialog, where you can save a PDF. Each A4 page fits up to nine uncropped images in selection order. Atlas entries show their searchable Atlas ID. Other images show their title. If all selected images belong to the open collection, its name appears in the header. The sheet omits notes, prompt text and source links.
4. **Make a prompt.** **Copy prompt** on a reference copies the original snippet. **Use prompt** opens an editable copy. **Add to builder** adds a reference to your draft. For a mix, select up to 24 images and choose **Build prompt**. You can also start from **Prompt** in the header and paste an existing prompt into Subject.
5. **Refine and save.** Remove individual codes, edit the full list or adjust weight, aspect ratio and other parameters. A reference without codes stays visible in the draft. Contact Sheet never appends your private media links to the prompt. Enter a **Prompt name** or keep the suggested name. **Save prompt** stores the draft with its references. Reopen it from **Saved prompts** and choose **Update prompt** or **Save a copy**. **Copy prompt** puts the text on your clipboard. Nothing is submitted to Midjourney.

The builder supports weighted style codes, profiles, public image URLs you enter yourself, and extra parameters such as model versions. Model compatibility varies. See Midjourney’s [style reference](https://docs.midjourney.com/hc/en-us/articles/32180011136653-Style-Reference) and [personalisation](https://docs.midjourney.com/hc/en-us/articles/32433330574221-Personalization) guides.

## Gallery features

- Browse Grid, List, Cards, Headlines or Moodboard in light or dark mode. Click anywhere on a row to open the image. Tags and buttons keep their own actions. Grid and Moodboard keep natural aspect ratios.
- The gallery loads the catalogue in parallel batches. Search the entire loaded catalogue in the browser. The paginated API supports SQLite FTS5 plus reference metadata search.
- With the optional index installed, Map, Look, Content and Links show visual relationships. Pictures search uses a local CLIP text encoder and embeddings served from R2.
- A passphrase with a PBKDF2-SHA256 hash protects the gallery. A signed session cookie grants access to curation tools. A separate bearer token authorises automated imports.
- Content Security Policy restricts images, scripts and connections to the app, with Google Fonts for typography. Keep source archives, configuration and secrets out of Git.

## Repository layout

| Path | Purpose |
| --- | --- |
| `worker.js` | Worker entry point, authentication, API, private media and page assembly. |
| `lib/` | Reference metadata, validation, D1 writes and R2 staging. |
| `ui/` | Gallery shell, styles, lightbox, selection, uploads, prompt editor and browser code. |
| `schema.sql` | Images and search triggers, collections, reference metadata, saved prompts and indexes. |
| `scripts/import-atlas.mjs` | Private Atlas directory validator and resumable importer. |
| `tests/` | Node tests with an in-memory SQLite database, an R2 adapter and synthetic data. |
| `wrangler.toml.example` | Template configuration. Copy to `wrangler.toml` and fill in your own bindings. |
| `scripts/rebuild_visual_index.py` | Builds thumbnails, sprite sheets, the visual index and CLIP search artefacts, then uploads them to the Worker. |
| `scripts/requirements.txt` | Python dependencies for the script. |
| `AGENTS.md` / `CLAUDE.md` | Context guide for coding assistants (full API inventory, invariants, checklists). |

## Requirements

- A Cloudflare account with Workers, D1 and R2 enabled for deployment. Tests run locally without a Cloudflare account.
- Node.js 22.13+ and `wrangler` (`npm i -g wrangler` or `npx wrangler`).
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

   Open the Worker URL and enter the passphrase. A fresh library starts empty. You can add images from the gallery or import a private archive.

### Local development

```bash
wrangler d1 execute <YOUR_D1_DATABASE_NAME> --local --file=schema.sql
wrangler dev
```

`wrangler dev` reads secrets from a git-ignored `.dev.vars` file (`KEY=value` per line). Browsers treat `localhost` as a secure context, so the `Secure` cookie flag works locally.

## Importing an SREF Atlas

Keep the Atlas export outside this repository. Point the importer at its `public` directory, containing `data/references.json` and `previews/<source>/<id>.webp`. Each item in `references` supplies an ID, title, source, category, tags, image count and preview path. The importer also preserves the source collection, link, SREF, profile and original prompt when present. One entry can represent several source images in a single preview.

First run a local check. The validator checks the complete index and the expected lossy WebP headers and sizes before sending any records.

```bash
node scripts/import-atlas.mjs /path/to/atlas/public --dry-run
```

The default is to stop on missing or zero-byte previews. Add `--allow-missing` if you want to keep those records as searchable, prompt-only entries. This flag still rejects malformed non-empty files. Each preview must fit within 256 KiB.

For a local import, apply the schema, run `wrangler dev` and supply `CONTACT_SHEET_INGEST_TOKEN` through your local environment. Set `CONTACT_SHEET_URL` to the exact origin printed by Wrangler. A dry run needs neither variable.

```bash
export CONTACT_SHEET_URL="http://127.0.0.1:8787"
node scripts/import-atlas.mjs /path/to/atlas/public --allow-missing
```

Remote imports require an HTTPS origin and an explicit `--remote` flag. Verify the target before using it. Only a local loopback origin is accepted without the flag. Redirects are refused. URLs in the archive are attribution only.

The importer sends batches of 20 to `POST /api/atlas/import`. Re-run after a failure to resume. Matching IDs are skipped, preserving existing metadata, likes, notes, tags and collections. Restoring an absent preview and re-running fills its empty media slot. Open `/#atlas` to browse the results or `/#ref=<atlas-id>` to go directly to an entry.

## Ingesting social posts

Ingestion is done with the bearer token. Each item needs `title`, `visual_description`, `topic_tags` (array), `author_handle`, `post_text`, `post_url`, `image_url` and `post_date` (`YYYY-MM-DD`); `width`, `height`, `content_type` and `image_base64` are optional.

```bash
curl -X POST "$CONTACT_SHEET_URL/api/ingest" \
  -H "Authorization: Bearer $CONTACT_SHEET_INGEST_TOKEN" \
  -H "content-type: application/json" \
  -d '{"items":[{"title":"Red poster on a grey wall","visual_description":"A single red poster pasted on a concrete wall, shot head-on.","topic_tags":["poster","typography"],"author_handle":"example","post_text":"…","post_url":"https://example.com/post/1","image_url":"https://example.com/post/1/image.jpg","post_date":"2025-01-15"}]}'
```

Re-sending an existing `(post_url, image_url)` pair is skipped unless `"upsert": true` is included, in which case the metadata and stored image are refreshed while likes and collection membership are preserved. `POST /api/check-existing` lets a client pre-filter a batch. The full endpoint list is in `AGENTS.md`.

## Rebuilding the visual index

The canvases (Map / Look / Content / Links), the lightbox's "Similar" and "Visual traits" blocks, and Pictures search all depend on artefacts produced by `scripts/rebuild_visual_index.py`. The script skips records without media, downloads each available image through the Worker, builds 420 px thumbnails and 16×16 sprite sheets, computes CLIP image embeddings with ONNX Runtime, lays out the 2-D fields with PCA/t-SNE, and uploads everything to R2 via `PUT /api/visual/upload/<key>`.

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
npm run check
python3 -m py_compile scripts/rebuild_visual_index.py
npx wrangler deploy --dry-run
```

The Node tests use built-in modules and need no installation or credentials. They exercise authentication boundaries, migration of existing galleries, imports, retry safety, uploads, drafts, prompt composition and catalogue pagination. Bundle verification requires a local `wrangler.toml`.

## Roadmap

- Group images from one post into a carousel.
- Add dominant colour swatches and colour filtering.
- Detect visually similar uploads beyond exact byte matches.
- Support additional bulk curation actions.
- Retire the legacy plaintext passphrase binding.

## Licence

No licence has been chosen yet; all rights reserved until one is added.
