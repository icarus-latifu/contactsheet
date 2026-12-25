import { MARK, HEADER, FACETS, TOOLBAR, DETAIL, icon } from "./ui/shell.js";
import { DIALOGS } from "./ui/dialogs.js";
import { InputError, REFERENCE_SCHEMA, REFERENCE_FIELDS, parseMetadata, parseDraft, referenceFromRow } from "./lib/references.js";
import { insertReferences, readAtlasBatch, uploadMetadata } from "./lib/library.js";
import { UI_CSS } from "./ui/styles.js";
import { UI_JS } from "./ui/gallery.js";

// src/crypto.ts
var encoder = new TextEncoder();
function toBase64Url(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64Url(value) {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
async function sha256(value) {
  return crypto.subtle.digest("SHA-256", encoder.encode(value));
}
async function timingSafeEqualString(provided, expected) {
  const [providedHash, expectedHash] = await Promise.all([sha256(provided), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}
async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}
async function hmacSha256(secret, payload) {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(signature);
}
async function verifyHmacSha256(secret, payload, signature) {
  const expected = await hmacSha256(secret, payload);
  return timingSafeEqualString(signature, expected);
}
async function createSessionToken(secret, now = Date.now()) {
  const payload = {
    v: 1,
    iat: Math.floor(now / 1e3),
    exp: Math.floor(now / 1e3) + 60 * 60 * 24 * 30
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, body);
  return `${body}.${signature}`;
}
async function verifySessionToken(secret, token, now = Date.now()) {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [body, signature] = parts;
  if (!body || !signature) return false;
  const valid = await verifyHmacSha256(secret, body, signature);
  if (!valid) return false;
  const bytes = fromBase64Url(body);
  if (!bytes) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    if (payload.v !== 1) return false;
    if (typeof payload.exp !== "number" || typeof payload.iat !== "number") return false;
    return payload.exp * 1e3 > now;
  } catch {
    return false;
  }
}
function decodeBase64(value) {
  const cleaned = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
  const binary = atob(cleaned.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 56) {
    return "image/gif";
  }
  if (bytes.length >= 12 && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) {
    return "image/webp";
  }
  return null;
}
function extensionForType(contentType) {
  switch (contentType) {
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "image/jpeg":
    case "image/jpg":
    default:
      return "jpg";
  }
}

// src/http.ts
var SESSION_COOKIE = "cs_session";
var SESSION_MAX_AGE = 60 * 60 * 24 * 30;
var PAGE_SIZE = 48;
var MAX_PAGE_SIZE = 96;
var MAX_INGEST_BATCH = 50;
var INGEST_CONCURRENCY = 8;
var MAX_IMAGE_BYTES = 20 * 1024 * 1024;
function json(data, status = 200, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}
function unauthorized(message = "Unauthorized") {
  return json({ error: message }, 401);
}
function badRequest(message) {
  return json({ error: message }, 400);
}
function notFound(message = "Not found") {
  return json({ error: message }, 404);
}
function methodNotAllowed(allow) {
  return json({ error: "Method not allowed" }, 405, { Allow: allow });
}
function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    }
  });
}
function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}
function sessionCookie(value, maxAge = SESSION_MAX_AGE) {
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
function clampInt(value, fallback, min, max) {
  if (value == null || value === "") return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
function normalizeHandle(handle) {
  return handle.trim().replace(/^@+/, "");
}
function parseTopicTags(value) {
  if (!Array.isArray(value)) return null;
  const tags = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of value) {
    if (typeof item !== "string") return null;
    const tag = item.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}
function mediaUrl(r2Key) {
  return `/media/${r2Key.split("/").map(encodeURIComponent).join("/")}`;
}

// src/auth.ts
async function readAuth(request, env) {
  const header = request.headers.get("Authorization");
  if (header) {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match?.[1] && env.INGEST_TOKEN) {
      const ok = await timingSafeEqualString(match[1], env.INGEST_TOKEN);
      if (ok) return "ingest";
    }
  }
  const cookies = parseCookies(request.headers.get("Cookie"));
  const token = cookies[SESSION_COOKIE];
  if (token && env.SESSION_SECRET) {
    const ok = await verifySessionToken(env.SESSION_SECRET, token);
    if (ok) return "session";
  }
  return null;
}
async function requireGalleryAuth(request, env) {
  const auth = await readAuth(request, env);
  if (!auth) return unauthorized();
  return auth;
}
async function requireIngestAuth(request, env) {
  const header = request.headers.get("Authorization");
  const match = header ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  if (!match?.[1] || !env.INGEST_TOKEN) return unauthorized();
  const ok = await timingSafeEqualString(match[1], env.INGEST_TOKEN);
  if (!ok) return unauthorized();
  return true;
}
async function verifyPassphraseHash(passphrase, stored) {
  const parts = String(stored).split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isInteger(iterations) || iterations < 10000 || saltHex.length % 2 !== 0) return false;
  const salt = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < salt.length; i++) salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    keyMaterial,
    256
  );
  const actualHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqualString(actualHex, expectedHex);
}
async function handleLogin(request, env) {
  if ((!env.GALLERY_PASSPHRASE_HASH && !env.GALLERY_PASSPHRASE) || !env.SESSION_SECRET) {
    return json({ error: "Server is not configured" }, 500);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const passphrase = body && typeof body === "object" && "passphrase" in body && typeof body.passphrase === "string" ? body.passphrase : "";
  const ok = env.GALLERY_PASSPHRASE_HASH
    ? await verifyPassphraseHash(passphrase, env.GALLERY_PASSPHRASE_HASH)
    : await timingSafeEqualString(passphrase, env.GALLERY_PASSPHRASE);
  if (!ok) return json({ error: "Invalid passphrase" }, 401);
  const token = await createSessionToken(env.SESSION_SECRET);
  return json(
    { ok: true },
    200,
    { "set-cookie": sessionCookie(token) }
  );
}
function handleLogout() {
  return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
}
async function handleMe(request, env) {
  const auth = await readAuth(request, env);
  if (!auth) return unauthorized();
  return json({ authenticated: true, via: auth });
}

// src/gallery.ts
function parseTags(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((tag) => typeof tag === "string");
  } catch {
    return [];
  }
}
function toGalleryImage(row) {
  return {
    id: row.id,
    title: row.title,
    visual_description: row.visual_description,
    topic_tags: parseTags(row.topic_tags),
    author_handle: row.author_handle,
    post_text: row.post_text,
    post_url: row.post_url,
    image_url: row.image_url,
    r2_key: row.r2_key,
    content_type: row.content_type,
    width: row.width,
    height: row.height,
    post_date: row.post_date,
    created_at: row.created_at,
    media_url: row.r2_key ? mediaUrl(row.r2_key) : null,
    reference: referenceFromRow(row),
    liked: !!row.liked,
    liked_at: row.liked_at ?? null
  };
}
function toFtsQuery(raw) {
  const tokens = raw.trim().split(/\s+/).map((token) => token.replace(/["*^:()]/g, "").trim()).filter((token) => token.length > 0);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"*`).join(" ");
}
function readFilters(url) {
  const tags = url.searchParams.getAll("tag").flatMap((value) => value.split(",")).map((tag) => tag.trim()).filter(Boolean);
  const tagMode = url.searchParams.get("tag_mode") === "or" ? "or" : "and";
  const sortParam = url.searchParams.get("sort");
  const sort = sortParam === "oldest" || sortParam === "added" || sortParam === "author" ? sortParam : "newest";
  const yearRaw = url.searchParams.get("year");
  const year = yearRaw && /^d{4}$/.test(yearRaw) ? yearRaw : null;
  return {
    q: url.searchParams.get("q"),
    author: url.searchParams.get("author"),
    year,
    tags,
    tagMode,
    sort,
    page: clampInt(url.searchParams.get("page"), 1, 1, 1e4),
    limit: clampInt(url.searchParams.get("limit"), PAGE_SIZE, 1, MAX_PAGE_SIZE)
  };
}
function orderBy(sort) {
  switch (sort) {
    case "oldest":
      return "images.post_date ASC, images.created_at ASC, images.id ASC";
    case "added":
      return "images.created_at DESC, images.id DESC";
    case "author":
      return "images.author_handle COLLATE NOCASE ASC, images.post_date DESC, images.id DESC";
    case "newest":
    default:
      return "images.post_date DESC, images.created_at DESC, images.id DESC";
  }
}
function buildWhere(filters) {
  const clauses = [];
  const binds = [];
  const fts = filters.q ? toFtsQuery(filters.q) : null;
  if (fts) {
    clauses.push(`(images.rowid IN (SELECT rowid FROM images_fts WHERE images_fts MATCH ?)
      OR images.id IN (SELECT image_id FROM image_references
         WHERE instr(lower(source || ' ' || source_collection || ' ' || category || ' ' ||
           sref || ' ' || profile || ' ' || prompt || ' ' || notes), lower(?)) > 0))`);
    binds.push(fts, filters.q.trim());
  }
  if (filters.author) {
    clauses.push("LOWER(images.author_handle) = LOWER(?)");
    binds.push(filters.author.replace(/^@+/, ""));
  }
  if (filters.year) {
    clauses.push("images.post_date LIKE ?");
    binds.push(filters.year + "-%");
  }
  if (filters.tags.length > 0) {
    if (filters.tagMode === "or") {
      const placeholders = filters.tags.map(() => "?").join(", ");
      clauses.push(
        `EXISTS (SELECT 1 FROM json_each(images.topic_tags) WHERE LOWER(json_each.value) IN (${placeholders}))`
      );
      for (const tag of filters.tags) binds.push(tag.toLowerCase());
    } else {
      for (const tag of filters.tags) {
        clauses.push(
          "EXISTS (SELECT 1 FROM json_each(images.topic_tags) WHERE LOWER(json_each.value) = LOWER(?))"
        );
        binds.push(tag);
      }
    }
  }
  return {
    sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
    binds
  };
}
async function handleListImages(request, env) {
  const url = new URL(request.url);
  const filters = readFilters(url);
  const where = buildWhere(filters);
  await ensureCurationSchema(env);
  const from = "FROM images LEFT JOIN image_references r ON r.image_id = images.id";
  const countStmt = env.DB.prepare(`SELECT COUNT(*) AS total ${from} ${where.sql}`).bind(...where.binds);
  const countRow = await countStmt.first();
  const total = countRow?.total ?? 0;
  const offset = (filters.page - 1) * filters.limit;
  const listStmt = env.DB.prepare(
    `SELECT images.*, ${REFERENCE_FIELDS} ${from} ${where.sql} ORDER BY ${orderBy(filters.sort)} LIMIT ? OFFSET ?`
  ).bind(...where.binds, filters.limit, offset);
  const { results } = await listStmt.all();
  return json({
    images: (results ?? []).map(toGalleryImage),
    total,
    page: filters.page,
    page_size: filters.limit,
    has_more: offset + (results?.length ?? 0) < total
  });
}
async function readImage(env, id) {
  await ensureCurationSchema(env);
  const row = await env.DB.prepare(`SELECT i.*, ${REFERENCE_FIELDS}
    FROM images i LEFT JOIN image_references r ON r.image_id = i.id WHERE i.id = ?`).bind(id).first();
  return row ? toGalleryImage(row) : null;
}
async function handleGetImage(env, id) {
  const image = await readImage(env, id);
  return image ? json({ image }) : notFound();
}
async function handleTags(env) {
  const { results } = await env.DB.prepare(
    `SELECT json_each.value AS tag, COUNT(*) AS count
     FROM images, json_each(images.topic_tags)
     GROUP BY json_each.value
     ORDER BY count DESC, tag COLLATE NOCASE ASC`
  ).all();
  return json({ tags: results ?? [] });
}
async function handleAuthors(env) {
  const { results } = await env.DB.prepare(
    `SELECT author_handle AS handle, COUNT(*) AS count
     FROM images
     GROUP BY author_handle
     ORDER BY count DESC, handle COLLATE NOCASE ASC`
  ).all();
  return json({ authors: results ?? [] });
}
async function handleYears(env) {
  const { results } = await env.DB.prepare(
    `SELECT substr(post_date, 1, 4) AS year, COUNT(*) AS count
     FROM images
     WHERE length(post_date) >= 4
     GROUP BY year
     ORDER BY year DESC`
  ).all();
  return json({ years: results ?? [] });
}
// Independent rowid windows let the browser read a large archive concurrently.
// Unlike OFFSET, the window boundaries don't move when another tab adds an image.
const CATALOGUE_WINDOW = 320;
const CATALOGUE_COLUMNS = `i.id, i.title, i.visual_description, i.topic_tags, i.author_handle, i.post_text, i.post_url,
  i.r2_key, i.width, i.height, i.post_date, i.created_at, i.liked, i.liked_at, ${REFERENCE_FIELDS}`;
async function handleCatalogue(env, url) {
  const part = url.searchParams.get("part");
  const db = env.DB;
  if (part !== null && part !== "index") {
    const start = Number(part) * CATALOGUE_WINDOW;
    if (!/^(0|[1-9]\d*)$/.test(part) || !Number.isSafeInteger(start + CATALOGUE_WINDOW)) {
      return badRequest("Invalid catalogue part");
    }
    await ensureCurationSchema(env);
    const {results} = await db.prepare(`SELECT ${CATALOGUE_COLUMNS},
        (SELECT json_group_array(collection_id) FROM collection_items WHERE image_id = i.id) AS boards
      FROM images i LEFT JOIN image_references r ON r.image_id = i.id
      WHERE i.rowid > ? AND i.rowid <= ? ORDER BY i.rowid`).bind(start, start + CATALOGUE_WINDOW).all();
    return json({images: results.map(row => ({
      ...toGalleryImage(row), collection_ids: JSON.parse(row.boards || "[]")
    }))});
  }
  await ensureCurationSchema(env);
  const [rows, cols, visual, clip] = await Promise.all([
    part === "index"
      ? db.prepare("SELECT CAST((rowid - 1) / ? AS INTEGER) AS part, COUNT(*) AS size FROM images GROUP BY part ORDER BY part")
          .bind(CATALOGUE_WINDOW).all()
      : db.prepare("SELECT collection_id, image_id FROM collection_items").all(),
    db.prepare(`SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
      (SELECT COUNT(*) FROM collection_items ci JOIN images i ON i.id = ci.image_id WHERE ci.collection_id = c.id) AS image_count
      FROM collections c ORDER BY c.name COLLATE NOCASE ASC, c.created_at ASC`).all(),
    env.IMAGES_BUCKET.head("visual/index.json").catch(() => null),
    env.IMAGES_BUCKET.head("clip/manifest.json").catch(() => null)
  ]);
  if (part === "index") {
    return json({collections: cols.results, visual: !!visual, pictures: !!clip, parts: rows.results});
  }
  const memberships = new Map();
  for (const m of rows.results) {
    if (!memberships.has(m.image_id)) memberships.set(m.image_id, []);
    memberships.get(m.image_id).push(m.collection_id);
  }
  // Keep the existing single-response API without holding all prompts and their
  // JSON encodings twice in the isolate. The tuple cursor matches the SQL index.
  const page = 500;
  let cursor;
  const stream = new ReadableStream({
    async pull(controller) {
      const sql = `SELECT ${CATALOGUE_COLUMNS}
        FROM images i LEFT JOIN image_references r ON r.image_id = i.id
        ${cursor ? "WHERE (i.post_date,i.created_at,i.id) < (?, ?, ?)" : ""}
        ORDER BY i.post_date DESC, i.created_at DESC, i.id DESC LIMIT ?`;
      const { results } = await db.prepare(sql).bind(...(cursor || []), page).all();
      let chunk = cursor ? "" : `{"collections":${JSON.stringify(cols.results)},"visual":${!!visual},"pictures":${!!clip},"images":[`;
      for (const row of results) {
        const image = toGalleryImage(row);
        image.collection_ids = memberships.get(row.id) || [];
        if (cursor) chunk += ",";
        chunk += JSON.stringify(image);
        cursor = [row.post_date, row.created_at, row.id];
      }
      const done = results.length < page;
      controller.enqueue(encoder.encode(chunk + (done ? "]}" : "")));
      if (done) controller.close();
    }
  });
  return new Response(stream, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
async function handleStats(env) {
  const totals = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM images) AS total_images,
       (SELECT COUNT(DISTINCT json_each.value) FROM images, json_each(images.topic_tags)) AS total_tags,
       (SELECT COUNT(DISTINCT author_handle) FROM images) AS total_authors,
       (SELECT MAX(post_date) FROM images) AS latest_post_date`
  ).first();
  let liked = 0, collections = 0;
  try {
    await ensureCurationSchema(env);
    liked = await totalLiked(env);
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM collections").first();
    collections = c?.n ?? 0;
  } catch {}
  return json({
    total_images: totals?.total_images ?? 0,
    total_tags: totals?.total_tags ?? 0,
    total_authors: totals?.total_authors ?? 0,
    latest_post_date: totals?.latest_post_date ?? null,
    total_liked: liked,
    total_collections: collections
  });
}

// src/curation.ts (likes, collections, tag editing)
var schemaReady = null;
async function ensureCurationSchema(env) {
  if (!schemaReady) {
    schemaReady = (async () => {
      const cols = await env.DB.prepare("PRAGMA table_info(images)").all();
      const names = new Set((cols.results ?? []).map((c) => c.name));
      if (!names.has("liked")) {
        try {
          await env.DB.prepare("ALTER TABLE images ADD COLUMN liked INTEGER NOT NULL DEFAULT 0").run();
        } catch (e) {
          if (!/duplicate column/i.test(String(e))) throw e;
        }
      }
      if (!names.has("liked_at")) {
        try {
          await env.DB.prepare("ALTER TABLE images ADD COLUMN liked_at TEXT").run();
        } catch (e) {
          if (!/duplicate column/i.test(String(e))) throw e;
        }
      }
      await env.DB.batch([
        env.DB.prepare(`CREATE TABLE IF NOT EXISTS collections (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`),
        env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_name_nocase ON collections(name COLLATE NOCASE)"),
        env.DB.prepare(`CREATE TABLE IF NOT EXISTS collection_items (
          collection_id TEXT NOT NULL,
          image_id TEXT NOT NULL,
          added_at TEXT NOT NULL,
          PRIMARY KEY (collection_id, image_id)
        )`),
        env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_collection_items_image ON collection_items(image_id)"),
        ...REFERENCE_SCHEMA.map(sql => env.DB.prepare(sql))
      ]);
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}
async function requireSessionAuth(request, env) {
  const auth = await readAuth(request, env);
  if (auth !== "session") return unauthorized();
  return auth;
}
async function readJsonBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return null;
  }
}
function nowIso() {
  return new Date().toISOString();
}
async function totalLiked(env) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM images WHERE liked = 1").first();
  return row?.n ?? 0;
}
async function totalTags(env) {
  const row = await env.DB.prepare("SELECT COUNT(DISTINCT json_each.value) AS n FROM images, json_each(images.topic_tags)").first();
  return row?.n ?? 0;
}
async function handleLike(request, env, id) {
  const row = await env.DB.prepare("SELECT id, liked FROM images WHERE id = ?").bind(id).first();
  if (!row) return notFound();
  let liked;
  const text = await request.text();
  if (text.trim()) {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return badRequest("Invalid JSON");
    }
    if (body && typeof body === "object" && "liked" in body && body.liked !== null && body.liked !== void 0) {
      if (typeof body.liked !== "boolean") return badRequest("liked must be true or false");
      liked = body.liked;
    }
  }
  if (liked === void 0) liked = !row.liked;
  const likedAt = liked ? nowIso() : null;
  await env.DB.prepare("UPDATE images SET liked = ?, liked_at = ? WHERE id = ?").bind(liked ? 1 : 0, likedAt, id).run();
  const stored = await env.DB.prepare("SELECT liked, liked_at FROM images WHERE id = ?").bind(id).first();
  return json({ id, liked: !!stored?.liked, liked_at: stored?.liked_at ?? null, total_liked: await totalLiked(env) });
}
function normalizeTag(value) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
function normalizeTagList(value, errors) {
  if (!Array.isArray(value)) {
    errors.push("Tags must be an array of strings");
    return [];
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of value) {
    if (typeof item !== "string") {
      errors.push("Tags must be an array of strings");
      continue;
    }
    const tag = normalizeTag(item);
    if (!tag) continue;
    if (tag.length > 40) {
      errors.push(`Tag "${tag.slice(0, 40)}\u2026" is longer than 40 characters`);
      continue;
    }
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}
async function handleImageTags(request, env, id) {
  const row = await env.DB.prepare("SELECT id, topic_tags FROM images WHERE id = ?").bind(id).first();
  if (!row) return notFound();
  const body = await readJsonBody(request);
  if (!body) return badRequest("Invalid JSON");
  const current = parseTags(row.topic_tags);
  let next;
  const errors = [];
  if ("topic_tags" in body) {
    if (!Array.isArray(body.topic_tags)) return badRequest("topic_tags must be an array of strings");
    next = normalizeTagList(body.topic_tags, errors);
  } else if ("add" in body || "remove" in body) {
    const add = "add" in body ? normalizeTagList(body.add, errors) : [];
    const remove = "remove" in body ? normalizeTagList(body.remove, errors) : [];
    const removeSet = new Set(remove);
    next = [];
    const seen = /* @__PURE__ */ new Set();
    for (const tag of current) {
      const key = normalizeTag(tag);
      if (removeSet.has(key) || seen.has(key)) continue;
      seen.add(key);
      next.push(tag);
    }
    for (const tag of add) {
      if (seen.has(tag) || removeSet.has(tag)) continue;
      seen.add(tag);
      next.push(tag);
    }
  } else {
    return badRequest("Provide topic_tags, or add/remove arrays");
  }
  if (errors.length) return badRequest(errors[0]);
  if (next.length > 60) return badRequest("An image can have at most 60 tags");
  await env.DB.prepare("UPDATE images SET topic_tags = ? WHERE id = ?").bind(JSON.stringify(next), id).run();
  return json({ id, topic_tags: next, total_tags: await totalTags(env) });
}
function validateCollectionName(value) {
  if (typeof value !== "string") return { error: "Name is required" };
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) return { error: "Name cannot be empty" };
  if (name.length > 80) return { error: "Name must be 80 characters or fewer" };
  return { name };
}
function validateDescription(value) {
  if (value === void 0 || value === null) return { description: "" };
  if (typeof value !== "string") return { error: "Description must be text" };
  const description = value.trim();
  if (description.length > 500) return { error: "Description must be 500 characters or fewer" };
  return { description };
}
async function collectionRow(env, id) {
  return env.DB.prepare(
    `SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
       (SELECT COUNT(*) FROM collection_items ci JOIN images i ON i.id = ci.image_id WHERE ci.collection_id = c.id) AS image_count
     FROM collections c WHERE c.id = ?`
  ).bind(id).first();
}
async function nameTaken(env, name, exceptId) {
  const row = await env.DB.prepare("SELECT id FROM collections WHERE name = ? COLLATE NOCASE AND id <> ?").bind(name, exceptId ?? "").first();
  return !!row;
}
async function handleListCollections(env) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
       (SELECT COUNT(*) FROM collection_items ci JOIN images i ON i.id = ci.image_id WHERE ci.collection_id = c.id) AS image_count
     FROM collections c ORDER BY c.name COLLATE NOCASE ASC, c.created_at ASC`
  ).all();
  return json({ collections: results ?? [] });
}
async function handleCreateCollection(request, env) {
  const body = await readJsonBody(request);
  if (!body) return badRequest("Invalid JSON");
  const n = validateCollectionName(body.name);
  if (n.error) return badRequest(n.error);
  const d = validateDescription(body.description);
  if (d.error) return badRequest(d.error);
  if (await nameTaken(env, n.name)) return json({ error: "A collection with this name already exists" }, 409);
  const id = crypto.randomUUID();
  const ts = nowIso();
  try {
    await env.DB.prepare("INSERT INTO collections (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, n.name, d.description, ts, ts).run();
  } catch (e) {
    if (/unique/i.test(String(e))) return json({ error: "A collection with this name already exists" }, 409);
    throw e;
  }
  return json({ collection: await collectionRow(env, id) }, 201);
}
async function handleUpdateCollection(request, env, id) {
  const existing = await collectionRow(env, id);
  if (!existing) return notFound();
  const body = await readJsonBody(request);
  if (!body) return badRequest("Invalid JSON");
  let name = existing.name;
  let description = existing.description;
  if ("name" in body) {
    const n = validateCollectionName(body.name);
    if (n.error) return badRequest(n.error);
    name = n.name;
  }
  if ("description" in body) {
    const d = validateDescription(body.description);
    if (d.error) return badRequest(d.error);
    description = d.description;
  }
  if (await nameTaken(env, name, id)) return json({ error: "A collection with this name already exists" }, 409);
  await env.DB.prepare("UPDATE collections SET name = ?, description = ?, updated_at = ? WHERE id = ?").bind(name, description, nowIso(), id).run();
  return json({ collection: await collectionRow(env, id) });
}
async function handleDeleteCollection(env, id) {
  const existing = await collectionRow(env, id);
  if (!existing) return notFound();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM collection_items WHERE collection_id = ?").bind(id),
    env.DB.prepare("DELETE FROM collections WHERE id = ?").bind(id)
  ]);
  return json({ ok: true, id });
}
async function handleAddCollectionItems(request, env, id) {
  const existing = await collectionRow(env, id);
  if (!existing) return notFound();
  const body = await readJsonBody(request);
  if (!body) return badRequest("Invalid JSON");
  let ids = [];
  if (typeof body.image_id === "string") ids.push(body.image_id);
  if (Array.isArray(body.image_ids)) {
    for (const v of body.image_ids) {
      if (typeof v !== "string") return badRequest("image_ids must be an array of strings");
      ids.push(v);
    }
  }
  ids = Array.from(new Set(ids.map((v) => v.trim()).filter(Boolean)));
  if (!ids.length) return badRequest("Provide image_id or image_ids");
  if (ids.length > 500) return badRequest("At most 500 images per request");
  const placeholders = ids.map(() => "?").join(", ");
  const found = await env.DB.prepare(`SELECT id FROM images WHERE id IN (${placeholders})`).bind(...ids).all();
  const foundSet = new Set((found.results ?? []).map((r) => r.id));
  const missing = ids.filter((v) => !foundSet.has(v));
  if (!foundSet.size) return notFound("Image not found");
  const ts = nowIso();
  await env.DB.batch(
    Array.from(foundSet).map((imageId) => env.DB.prepare("INSERT OR IGNORE INTO collection_items (collection_id, image_id, added_at) VALUES (?, ?, ?)").bind(id, imageId, ts))
  );
  await env.DB.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").bind(ts, id).run();
  return json({ collection: await collectionRow(env, id), added: Array.from(foundSet), missing });
}
async function handleRemoveCollectionItem(env, id, imageId) {
  const existing = await collectionRow(env, id);
  if (!existing) return notFound();
  await env.DB.prepare("DELETE FROM collection_items WHERE collection_id = ? AND image_id = ?").bind(id, imageId).run();
  return json({ collection: await collectionRow(env, id), removed: imageId });
}
function decodeSeg(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
async function routeCuration(request, env, pathname) {
  let m;
  if ((m = /^\/api\/images\/([^/]+)\/like$/.exec(pathname))) {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    const id = decodeSeg(m[1]);
    if (!id) return notFound();
    await ensureCurationSchema(env);
    return handleLike(request, env, id);
  }
  if ((m = /^\/api\/images\/([^/]+)\/tags$/.exec(pathname))) {
    if (request.method !== "PATCH" && request.method !== "PUT") return methodNotAllowed("PATCH");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    const id = decodeSeg(m[1]);
    if (!id) return notFound();
    await ensureCurationSchema(env);
    return handleImageTags(request, env, id);
  }
  if (pathname === "/api/collections") {
    if (request.method !== "GET" && request.method !== "POST") return methodNotAllowed("GET, POST");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    await ensureCurationSchema(env);
    return request.method === "GET" ? handleListCollections(env) : handleCreateCollection(request, env);
  }
  if ((m = /^\/api\/collections\/([^/]+)$/.exec(pathname))) {
    if (!["GET", "PATCH", "DELETE"].includes(request.method)) return methodNotAllowed("GET, PATCH, DELETE");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    const id = decodeSeg(m[1]);
    if (!id) return notFound();
    await ensureCurationSchema(env);
    if (request.method === "PATCH") return handleUpdateCollection(request, env, id);
    if (request.method === "DELETE") return handleDeleteCollection(env, id);
    const row = await collectionRow(env, id);
    if (!row) return notFound();
    const items = await env.DB.prepare("SELECT ci.image_id FROM collection_items ci JOIN images i ON i.id = ci.image_id WHERE ci.collection_id = ? ORDER BY ci.added_at ASC").bind(id).all();
    return json({ collection: row, image_ids: (items.results ?? []).map((r) => r.image_id) });
  }
  if ((m = /^\/api\/collections\/([^/]+)\/items$/.exec(pathname))) {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    const id = decodeSeg(m[1]);
    if (!id) return notFound();
    await ensureCurationSchema(env);
    return handleAddCollectionItems(request, env, id);
  }
  if ((m = /^\/api\/collections\/([^/]+)\/items\/([^/]+)$/.exec(pathname))) {
    if (request.method !== "DELETE") return methodNotAllowed("DELETE");
    const auth = await requireSessionAuth(request, env);
    if (auth instanceof Response) return auth;
    const id = decodeSeg(m[1]);
    const imageId = decodeSeg(m[2]);
    if (!id || !imageId) return notFound();
    await ensureCurationSchema(env);
    return handleRemoveCollectionItem(env, id, imageId);
  }
  return null;
}

// Session curation and token-only Atlas migration deliberately use separate
// endpoints. Source URLs are attribution only. They are never fetched here.
async function handleUpload(request, env) {
  const limit = MAX_IMAGE_BYTES + 128 * 1024;
  const length = Number(request.headers.get("content-length"));
  if (!length || length > limit) return json({ error: "Choose a file up to 20 MB" }, 413);
  let form, input;
  try {
    form = await request.formData();
    input = JSON.parse(form.get("metadata"));
  } catch {
    return badRequest("Expected a file and its metadata");
  }
  const file = form.get("file");
  if (!file || typeof file === "string" || !file.size) return badRequest("Choose an image");
  if (file.size > MAX_IMAGE_BYTES) return json({ error: "Choose a file up to 20 MB" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type || bytes.length < 20) return badRequest("Choose a JPEG, PNG, WebP or GIF");
  const errors = [];
  const tags = normalizeTagList(input?.tags ?? [], errors);
  if (errors.length || tags.length > 60) return badRequest(errors[0] || "Use at most 60 tags");
  const entry = await uploadMetadata(input, bytes, type, tags);
  if (entry.collectionId && !await collectionRow(env, entry.collectionId)) return notFound("Collection not found");
  const result = await insertReferences(env, [entry], storeImage);
  if (result.skipped && entry.collectionId) {
    await env.DB.prepare("INSERT OR IGNORE INTO collection_items (collection_id, image_id, added_at) VALUES (?, ?, ?)")
      .bind(entry.collectionId, entry.id, nowIso()).run();
  }
  const image = await readImage(env, entry.id);
  const members = await env.DB.prepare("SELECT collection_id FROM collection_items WHERE image_id = ?").bind(entry.id).all();
  image.collection_ids = members.results.map(row => row.collection_id);
  return json({ image, duplicate: !!result.skipped }, result.skipped ? 200 : 201);
}

async function handleEditReference(request, env, id) {
  const image = await readImage(env, id);
  if (!image) return notFound();
  const input = await readJsonBody(request);
  if (!input) return badRequest("Invalid JSON");
  const ref = image.reference || { kind: "post" };
  const editable = ref.kind === "upload";
  const meta = parseMetadata({
    ...ref, title: image.title, sourceUrl: image.post_url, ...input
  });
  const db = env.DB;
  const statements = [];
  if (editable) {
    statements.push(db.prepare(`UPDATE images SET title = ?, visual_description = ?, author_handle = ?,
      post_url = ? WHERE id = ?`).bind(meta.title, meta.title, meta.source || "My uploads", meta.sourceUrl, id));
  }
  // Source facts from imported posts and Atlas remain intact. Personal notes
  // live alongside them and are never sent back to their original service.
  if (ref.kind === "atlas") {
    statements.push(db.prepare("UPDATE image_references SET notes = ? WHERE image_id = ?").bind(meta.notes, id));
  } else {
    statements.push(db.prepare(`INSERT INTO image_references(image_id, kind, source, category, sref, profile, prompt, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(image_id) DO UPDATE SET source = excluded.source, category = excluded.category,
      sref = excluded.sref, profile = excluded.profile, prompt = excluded.prompt, notes = excluded.notes`)
      .bind(id, ref.kind, editable ? meta.source : "", meta.category, meta.sref, meta.profile, meta.prompt, meta.notes));
  }
  await db.batch(statements);
  return json({ image: await readImage(env, id) });
}

async function handleSavedPrompts(request, env, id) {
  const db = env.DB;
  if (request.method === "GET") {
    const { results } = await db.prepare("SELECT id, name, updated_at FROM saved_prompts ORDER BY updated_at DESC, id").all();
    return json({ prompts: results });
  }
  if (request.method === "DELETE") {
    const result = await db.prepare("DELETE FROM saved_prompts WHERE id = ?").bind(id).run();
    return result.meta.changes ? json({ ok: true }) : notFound();
  }
  const { name, draft } = parseDraft(await readJsonBody(request));
  const updated = nowIso();
  const key = id || crypto.randomUUID();
  if (id) {
    const result = await db.prepare("UPDATE saved_prompts SET name = ?, draft = ?, updated_at = ? WHERE id = ?")
      .bind(name, JSON.stringify(draft), updated, key).run();
    if (!result.meta.changes) return notFound("Saved prompt not found");
  } else {
    await db.prepare("INSERT INTO saved_prompts (id, name, draft, updated_at) VALUES (?, ?, ?, ?)")
      .bind(key, name, JSON.stringify(draft), updated).run();
  }
  return json({ prompt: { id: key, name, updated_at: updated } }, id ? 200 : 201);
}

async function routeReferences(request, env, pathname) {
  if (pathname === "/api/atlas/import") {
    if (request.method !== "POST") return methodNotAllowed("POST");
    const auth = await requireIngestAuth(request, env);
    if (auth instanceof Response) return auth;
    const size = Number(request.headers.get("content-length"));
    if (!size || size > 9 * 1024 * 1024) return json({ error: "Expected a batch up to 9 MB" }, 413);
    const entries = readAtlasBatch((await readJsonBody(request))?.items);
    await ensureCurationSchema(env);
    return json(await insertReferences(env, entries, storeImage));
  }
  const edit = /^\/api\/images\/([^/]+)\/reference$/.exec(pathname);
  const prompts = /^\/api\/prompts(?:\/([^/]+))?$/.exec(pathname);
  if (!edit && !prompts && pathname !== "/api/references") return null;
  const auth = await requireSessionAuth(request, env);
  if (auth instanceof Response) return auth;
  const methods = edit ? ["PATCH"] : prompts ? (prompts[1] ? ["GET", "PUT", "DELETE"] : ["GET", "POST"]) : ["POST"];
  if (!methods.includes(request.method)) return methodNotAllowed(methods.join(", "));
  await ensureCurationSchema(env);
  if (request.method !== "GET" && request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "Open the archive to make changes" }, 403);
  }
  if (edit) return handleEditReference(request, env, decodeSeg(edit[1]));
  if (prompts) {
    const id = prompts[1] && decodeSeg(prompts[1]);
    if (prompts[1] && !id) return notFound();
    if (id && request.method === "GET") {
      const record = await env.DB.prepare("SELECT * FROM saved_prompts WHERE id = ?").bind(id).first();
      return record ? json({ prompt: { ...record, draft: JSON.parse(record.draft) } }) : notFound();
    }
    return handleSavedPrompts(request, env, id);
  }
  return handleUpload(request, env);
}


// src/ingest.ts
var CACHE_CONTROL = "private, max-age=31536000, immutable";
var FETCH_HEADERS = {
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  "User-Agent": "ContactSheet/1.0 (Cloudflare Worker gallery ingest)"
};
function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function requiredString(record, key) {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function optionalInt(value) {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number.parseInt(value, 10);
  return void 0;
}
function parseItem(value) {
  const record = asRecord(value);
  if (!record) return "Item must be an object";
  const title = requiredString(record, "title");
  const visual_description = requiredString(record, "visual_description");
  const author_handle = requiredString(record, "author_handle");
  const post_text = typeof record.post_text === "string" ? record.post_text : null;
  const post_url = requiredString(record, "post_url");
  const image_url = requiredString(record, "image_url");
  const post_date = requiredString(record, "post_date");
  const topic_tags = parseTopicTags(record.topic_tags);
  if (!title) return "title is required";
  if (!visual_description) return "visual_description is required";
  if (!author_handle) return "author_handle is required";
  if (post_text == null) return "post_text is required";
  if (!post_url) return "post_url is required";
  if (!image_url) return "image_url is required";
  if (!post_date || !isIsoDate(post_date)) return "post_date must be YYYY-MM-DD";
  if (!topic_tags) return "topic_tags must be an array of strings";
  try {
    const parsed = new URL(post_url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "post_url must be http(s)";
    }
  } catch {
    return "post_url must be a valid URL";
  }
  try {
    const parsed = new URL(image_url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "image_url must be http(s)";
    }
  } catch {
    return "image_url must be a valid URL";
  }
  const item = {
    title,
    visual_description,
    topic_tags,
    author_handle: normalizeHandle(author_handle),
    post_text,
    post_url,
    image_url,
    post_date
  };
  const width = optionalInt(record.width);
  const height = optionalInt(record.height);
  if (width) item.width = width;
  if (height) item.height = height;
  if (typeof record.image_base64 === "string" && record.image_base64.trim()) {
    item.image_base64 = record.image_base64;
  }
  if (typeof record.content_type === "string" && record.content_type.trim()) {
    item.content_type = record.content_type.trim();
  }
  return item;
}
async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
function origImageUrl(imageUrl) {
  const url = new URL(imageUrl);
  url.searchParams.set("name", "orig");
  return url.toString();
}
async function readBounded(response) {
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader) {
    const length = Number.parseInt(lengthHeader, 10);
    if (Number.isFinite(length) && length > MAX_IMAGE_BYTES) {
      throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
    }
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
  }
  if (buffer.byteLength === 0) throw new Error("Image response was empty");
  return new Uint8Array(buffer);
}
async function fetchImage(imageUrl) {
  const candidates = [origImageUrl(imageUrl)];
  if (candidates[0] !== imageUrl) candidates.push(imageUrl);
  let lastError = "Failed to fetch image";
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, { headers: FETCH_HEADERS, redirect: "follow" });
      if (!response.ok) {
        lastError = `Fetch failed with status ${response.status}`;
        continue;
      }
      const bytes = await readBounded(response);
      const headerType = response.headers.get("content-type")?.split(";")[0]?.trim() ?? null;
      return { bytes, contentType: headerType };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Failed to fetch image";
    }
  }
  throw new Error(lastError);
}
function resolveContentType(bytes, hinted) {
  const sniffed = sniffImageType(bytes);
  if (sniffed) return sniffed;
  if (hinted && hinted.startsWith("image/")) return hinted === "image/jpg" ? "image/jpeg" : hinted;
  return "image/jpeg";
}
async function storeImage(env, id, bytes, contentType) {
  const key = `images/${id}.${extensionForType(contentType)}`;
  await env.IMAGES_BUCKET.put(key, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: CACHE_CONTROL
    }
  });
  return key;
}
async function findExisting(env, postUrl, imageUrl) {
  return env.DB.prepare("SELECT * FROM images WHERE post_url = ? AND image_url = ?").bind(postUrl, imageUrl).first();
}
async function handleCheckExisting(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest("Invalid JSON");
  }
  const record = asRecord(body);
  if (!record || !Array.isArray(record.items)) return badRequest("items array is required");
  const pairs = [];
  for (const item of record.items) {
    const row = asRecord(item);
    if (!row) continue;
    const post_url = requiredString(row, "post_url");
    const image_url = requiredString(row, "image_url");
    if (post_url && image_url) pairs.push({ post_url, image_url });
  }
  if (pairs.length === 0) return json({ existing: [] });
  const existing = [];
  const statements = pairs.map(
    (pair) => env.DB.prepare("SELECT post_url, image_url FROM images WHERE post_url = ? AND image_url = ?").bind(
      pair.post_url,
      pair.image_url
    )
  );
  const chunkSize = 50;
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize);
    const results = await env.DB.batch(chunk);
    for (const result of results) {
      const row = result.results?.[0];
      if (row) existing.push({ post_url: row.post_url, image_url: row.image_url });
    }
  }
  return json({ existing });
}
async function handleIngest(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest("Invalid JSON");
  }
  const record = asRecord(body);
  const items = record?.items;
  if (!record || !Array.isArray(items)) return badRequest("items array is required");
  if (items.length > MAX_INGEST_BATCH) {
    return badRequest(`Batch size cannot exceed ${MAX_INGEST_BATCH}`);
  }
  const upsert = record.upsert === true;
  const parsed = items.map(parseItem);
  const prepared = await mapPool(parsed, INGEST_CONCURRENCY, async (entry, index) => {
    const raw = asRecord(items[index]) ?? {};
    const post_url = typeof raw.post_url === "string" ? raw.post_url : "";
    const image_url = typeof raw.image_url === "string" ? raw.image_url : "";
    if (typeof entry === "string") {
      return {
        kind: "error",
        error: { post_url, image_url, error: entry }
      };
    }
    try {
      const existing = await findExisting(env, entry.post_url, entry.image_url);
      if (existing && !upsert) return { kind: "skip" };
      let bytes = null;
      let hintedType = entry.content_type ?? null;
      if (entry.image_base64) {
        bytes = decodeBase64(entry.image_base64);
        if (bytes.byteLength > MAX_IMAGE_BYTES) {
          throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
        }
      } else if (!existing || upsert) {
        const fetched = await fetchImage(entry.image_url);
        bytes = fetched.bytes;
        hintedType = entry.content_type ?? fetched.contentType;
      }
      if (!existing && !bytes) throw new Error("Image bytes are required");
      const id = existing?.id ?? crypto.randomUUID();
      let r2_key = existing?.r2_key ?? "";
      let content_type = existing?.content_type ?? "image/jpeg";
      if (bytes) {
        content_type = resolveContentType(bytes, hintedType);
        r2_key = await storeImage(env, id, bytes, content_type);
      }
      if (!r2_key) throw new Error("Failed to store image");
      return {
        kind: "write",
        mode: existing ? "update" : "insert",
        id,
        item: entry,
        r2_key,
        content_type,
        previous_key: existing && existing.r2_key !== r2_key ? existing.r2_key : void 0
      };
    } catch (error) {
      return {
        kind: "error",
        error: {
          post_url: entry.post_url,
          image_url: entry.image_url,
          error: error instanceof Error ? error.message : "Ingest failed"
        }
      };
    }
  });
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];
  for (const result of prepared) {
    if (result.kind === "skip") {
      skipped += 1;
      continue;
    }
    if (result.kind === "error") {
      errors.push(result.error);
      continue;
    }
    const tagsJson = JSON.stringify(result.item.topic_tags);
    try {
      if (result.mode === "insert") {
        await env.DB.prepare(
          `INSERT INTO images (
             id, title, visual_description, topic_tags, author_handle, post_text,
             post_url, image_url, r2_key, content_type, width, height, post_date
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          result.id,
          result.item.title,
          result.item.visual_description,
          tagsJson,
          result.item.author_handle,
          result.item.post_text,
          result.item.post_url,
          result.item.image_url,
          result.r2_key,
          result.content_type,
          result.item.width ?? null,
          result.item.height ?? null,
          result.item.post_date
        ).run();
        inserted += 1;
      } else {
        await env.DB.prepare(
          `UPDATE images SET
             title = ?, visual_description = ?, topic_tags = ?, author_handle = ?,
             post_text = ?, r2_key = ?, content_type = ?, width = ?, height = ?, post_date = ?
           WHERE id = ?`
        ).bind(
          result.item.title,
          result.item.visual_description,
          tagsJson,
          result.item.author_handle,
          result.item.post_text,
          result.r2_key,
          result.content_type,
          result.item.width ?? null,
          result.item.height ?? null,
          result.item.post_date,
          result.id
        ).run();
        if (result.previous_key) {
          await env.IMAGES_BUCKET.delete(result.previous_key);
        }
        updated += 1;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Database write failed";
      if (message.includes("UNIQUE") || message.includes("unique")) {
        skipped += 1;
      } else {
        errors.push({
          post_url: result.item.post_url,
          image_url: result.item.image_url,
          error: message
        });
      }
    }
  }
  console.log(
    JSON.stringify({
      message: "ingest complete",
      inserted,
      updated,
      skipped,
      errors: errors.length
    })
  );
  return json({ inserted, updated, skipped, errors });
}
async function handleDeleteImage(env, id) {
  const row = await env.DB.prepare("SELECT id, r2_key FROM images WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "Not found" }, 404);
  try {
    await ensureCurationSchema(env);
    await env.DB.prepare("DELETE FROM collection_items WHERE image_id = ?").bind(id).run();
  } catch {}
  await env.DB.prepare("DELETE FROM images WHERE id = ?").bind(id).run();
  if (row.r2_key) await env.IMAGES_BUCKET.delete(row.r2_key);
  return json({ ok: true, id });
}

// src/media.ts
var CACHE_CONTROL2 = "private, max-age=31536000, immutable";
function decodeKey(pathname) {
  const raw = pathname.slice("/media/".length);
  if (!raw) return null;
  let key;
  try {
    key = raw.split("/").map((part) => decodeURIComponent(part)).join("/");
  } catch {
    return null;
  }
  if (!key.startsWith("images/")) return null;
  if (key.includes("..") || key.includes("\\") || key.includes("\0")) return null;
  return key;
}
function etagMatches(header, httpEtag) {
  if (!header) return false;
  const candidates = header.split(",").map((part) => part.trim());
  if (candidates.includes("*")) return true;
  const normalized = httpEtag.replace(/^W\//, "");
  return candidates.some((candidate) => candidate.replace(/^W\//, "") === normalized);
}
function objectHeaders(object) {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", CACHE_CONTROL2);
  headers.set("x-content-type-options", "nosniff");
  if (!headers.has("content-type")) headers.set("content-type", "application/octet-stream");
  return headers;
}
async function handleMedia(request, env) {
  const auth = await readAuth(request, env);
  if (!auth) return unauthorized();
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  const key = decodeKey(url.pathname);
  if (!key) return new Response("Not found", { status: 404 });
  const head = await env.IMAGES_BUCKET.head(key);
  if (!head) return new Response("Not found", { status: 404 });
  const headers = objectHeaders(head);
  if (etagMatches(request.headers.get("If-None-Match"), head.httpEtag)) {
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") {
    headers.set("content-length", String(head.size));
    return new Response(null, { status: 200, headers });
  }
  const object = await env.IMAGES_BUCKET.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const bodyHeaders = objectHeaders(object);
  return new Response(object.body, { status: 200, headers: bodyHeaders });
}

async function handleVisualAsset(request, env, routePrefix, r2Prefix) {
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
  const auth = await requireGalleryAuth(request, env);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const raw = url.pathname.slice(routePrefix.length);
  if (!raw || raw.includes("..")) return notFound();
  let rel;
  try {
    rel = raw.split("/").map(decodeURIComponent).join("/");
  } catch {
    return badRequest("Invalid path");
  }
  if (!rel || rel.includes("..") || rel.startsWith("/")) return notFound();
  const key = r2Prefix + rel;
  const object = await env.IMAGES_BUCKET.get(key);
  if (!object) return notFound();
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.get("content-type")) {
    if (key.endsWith(".json")) headers.set("content-type", "application/json; charset=utf-8");
    else if (key.endsWith(".js")) headers.set("content-type", "application/javascript; charset=utf-8");
    else if (key.endsWith(".jpg") || key.endsWith(".jpeg")) headers.set("content-type", "image/jpeg");
    else if (key.endsWith(".webp")) headers.set("content-type", "image/webp");
    else headers.set("content-type", "application/octet-stream");
  }
  const isDynamic = key === "visual/index.json" || key === "clip/manifest.json" || key === "clip/img.wasm" || key === "clip/img_s.wasm";
  headers.set("cache-control", isDynamic ? "private, max-age=60" : "private, max-age=31536000, immutable");
  headers.set("etag", object.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  if (request.method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(object.body, { status: 200, headers });
}
async function handleVisualUpload(request, env) {
  if (request.method !== "PUT") return methodNotAllowed("PUT");
  const auth = await requireIngestAuth(request, env);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const raw = url.pathname.slice("/api/visual/upload/".length);
  if (!raw || raw.includes("..")) return badRequest("Invalid key");
  let key;
  try {
    key = raw.split("/").map(decodeURIComponent).join("/");
  } catch {
    return badRequest("Invalid key");
  }
  if (!new RegExp("^(thumbs|visual|clip)/[A-Za-z0-9._/-]+$").test(key) || key.includes("..")) {
    return badRequest("Key must start with thumbs/, visual/, or clip/");
  }
  const contentType = request.headers.get("content-type") || "application/octet-stream";
  await env.IMAGES_BUCKET.put(key, request.body, { httpMetadata: { contentType } });
  return json({ ok: true, key });
}

// src/pages.ts
function shell(title, body, script) {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${title}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@800;900&family=Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,400;1,9..144,300&family=DM+Mono:wght@300;400&display=swap">
  <style>${UI_CSS}</style>
  <script>
    (function () {
      try {
        var stored = localStorage.getItem("cs-theme");
        document.documentElement.setAttribute("data-theme", stored === "dark" ? "dark" : "light");
      } catch (e) {}
    })();
  </script>
</head>
<body>
${body}
<script>${script}</script>
</body>
</html>`;
}
function renderLoginPage() {
  return shell(
    "Sign in \xB7 Contact Sheet",
    `<main class="login-shell">
      <section class="login-card">
        <h1 class="wordmark">Contact<br>Sheet${MARK}</h1>
        <form id="login-form">
          <label class="sr-only" for="username">Archive</label>
          <input id="username" name="username" type="text" value="contact-sheet" autocomplete="username" hidden>
          <label for="passphrase">Passphrase</label>
          <input id="passphrase" name="passphrase" type="password" autocomplete="current-password" aria-describedby="login-error" required>
          <button type="submit">Sign in</button>
          <p class="login-error" id="login-error" role="alert"></p>
        </form>
      </section>
    </main>`,
    `document.getElementById("login-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      var error = document.getElementById("login-error");
      error.textContent = "";
      var field = document.getElementById("passphrase");
      var button = event.currentTarget.querySelector("button");
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = "Signing in…";
      try {
        var response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ passphrase: field.value })
        });
        if (response.ok) {
          window.location.reload();
          return;
        }
        if (response.status !== 401) throw new Error();
        error.textContent = "Incorrect passphrase. Try again.";
        field.focus();
        field.select();
      } catch {
        error.textContent = "Couldn’t sign in. Please try again.";
      }
      button.disabled = false;
      button.textContent = "Sign in";
    });`
  );
}
function renderGalleryPage() {
  return shell(
    "Contact Sheet",
    `${HEADER}
    <div class="layout" aria-busy="true">
      <aside class="rail" id="rail" aria-label="Filters">
        <div class="rail-head"><span>Filters</span><button class="ctl" id="rail-close" type="button" aria-label="Close filters">${icon("close")}</button></div>
        <section class="rail-lib">
          <div class="rail-title"><h2>Library</h2></div>
          <div class="rail-list" id="library-list"></div>
        </section>
        <section class="rail-colls">
          <div class="rail-title">
            <h2>Collections</h2>
            <div class="mode"><button type="button" id="coll-new-btn" aria-label="New collection" title="New collection">${icon("plus")}</button></div>
          </div>
          <form class="coll-new" id="coll-new" hidden>
            <input class="mini-input" name="name" maxlength="80" placeholder="Collection name" aria-label="New collection name" autocomplete="off">
            <div class="acts"><button class="mini-link" type="submit">Create</button><button class="mini-link muted" type="button" data-new-cancel>Cancel</button></div>
            <span class="inline-err"></span>
          </form>
          <div class="rail-list" id="collection-list"></div>
        </section>
        ${FACETS}
        <section>
          <div class="rail-title">
            <h2>Tags</h2>
            <div class="mode" role="group" aria-label="Tag match mode">
              <button type="button" id="tag-search" aria-expanded="false" aria-label="Find tags" aria-controls="tag-find">${icon("search")}</button>
              <button type="button" id="mode-or" aria-pressed="false">Or</button>
              <button type="button" id="mode-and" aria-pressed="true">And</button>
            </div>
          </div>
          <input class="author-find" id="tag-find" type="search" placeholder="Find a tag" aria-label="Filter tags" hidden>
          <div class="rail-list" id="tag-list"></div>
          <button class="more-toggle" id="tag-more" type="button" hidden>Show all</button>
        </section>
        <section>
          <div class="rail-title"><h2>Years</h2></div>
          <div class="rail-list" id="year-list"></div>
        </section>
        <section>
          <div class="rail-title"><h2>Authors</h2></div>
          <label class="sr-only" for="author-find">Find author</label>
          <input class="author-find" id="author-find" type="search" placeholder="Find author\u2026" autocomplete="off" spellcheck="false">
          <div class="rail-list author-list" id="author-list"></div>
        </section>
        <button class="clear-link" id="clear-filters" type="button" hidden>Clear filters</button>
      </aside>
      <div class="scrim" id="scrim" hidden></div>
      <main class="content">
        ${TOOLBAR}
        <div class="active-bar" id="active-bar" hidden>
          <div class="active-items" id="active-items" style="display:contents"></div>
          <button type="button" class="showing mini-link" id="showing"></button>
        </div>
        <p class="status-line" id="status-line" role="status"></p>
        <div id="catalogue-loading">
          <span class="sr-only" role="status">Loading images</span>
          <div class="loading-grid" aria-hidden="true">${"<span></span>".repeat(12)}</div>
        </div>
        <button type="button" class="action" id="catalogue-retry" hidden>Try again</button>
        <div id="grid-wrap">
          <div class="grid" id="grid"></div>
          <div class="empty" id="empty" hidden>No images match these filters.</div>
          <div class="load-more-wrap">
            <button class="ctl" id="load-more" type="button" hidden>Load more</button>
          </div>
          <div id="scroll-sentinel" aria-hidden="true"></div>
        </div>
        <div class="canvas-wrap" id="canvas-wrap" hidden>
          <div class="canvas-hud-top">
            <span class="canvas-note" id="canvas-note"></span>
            <div class="canvas-subctl" id="map-order-ctl" hidden>
              <span class="sub-lbl">Arrange</span>
              <button type="button" data-mord="content" aria-pressed="true">Content</button>
              <button type="button" data-mord="colour" aria-pressed="false">Colour</button>
              <button type="button" data-mord="newest" aria-pressed="false">Newest</button>
            </div>
            <div class="canvas-subctl" id="links-fam-ctl" hidden>
              <button type="button" data-fam="-1" aria-pressed="true">All</button>
              <button type="button" data-fam="0" aria-pressed="false">Composition</button>
              <button type="button" data-fam="1" aria-pressed="false">Colour &amp; light</button>
              <button type="button" data-fam="2" aria-pressed="false">Subject</button>
              <button type="button" data-fam="3" aria-pressed="false">Medium</button>
            </div>
          </div>
          <canvas id="vis-canvas"></canvas>
          <div class="canvas-tip" id="canvas-tip" hidden></div>
          <div class="links-bar" id="links-bar" hidden>
            <span class="lb-info" id="links-bar-info"></span>
            <button type="button" id="links-bar-open">Open</button>
            <button type="button" id="links-bar-filter" hidden>Filter grid</button>
            <button type="button" id="links-bar-clear">Clear</button>
          </div>
          <div class="canvas-zoom" aria-label="Zoom controls">
            <button type="button" id="zoom-in" aria-label="Zoom in">+</button>
            <button type="button" id="zoom-out" aria-label="Zoom out">−</button>
            <button type="button" id="zoom-fit" aria-label="Fit to view">⤢</button>
          </div>
        </div>
      </main>
    </div>
    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-labelledby="lightbox-title" hidden>
      <div class="lb-stage">
        <span class="lb-count" id="lightbox-count"></span>
        <button class="lb-btn lb-prev" id="lightbox-prev" type="button" aria-label="Previous">${icon("previous")}</button>
        <img id="lightbox-image" alt="">
        <p id="lightbox-no-preview" hidden>Preview unavailable</p>
        <button class="lb-btn lb-next" id="lightbox-next" type="button" aria-label="Next">${icon("next")}</button>
        <button class="lb-btn lb-close" id="lightbox-close" type="button" aria-label="Close">${icon("close")}</button>
      </div>
      <aside class="lb-drawer" aria-label="Image details">
        <button class="lb-drawer-toggle" aria-expanded="true" id="lb-sheet-toggle" type="button">Details</button>
        <div class="lb-drawer-body" id="lb-drawer-body">
        <button class="lb-like" id="lb-like" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.2 4.6 12.9a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l.9.9.9-.9a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z"/></svg><span class="lbl-t">Like</span><kbd aria-hidden="true">L</kbd></button>
        <h2 id="lightbox-title"></h2>
        <p class="lb-meta" id="lightbox-meta"></p>
        <p class="lb-desc" id="lightbox-desc"></p>
        ${DETAIL}
        <div class="lb-block">
          <span class="lb-label">Tags</span>
          <div class="lb-tags" id="lightbox-tags"></div>
          <form class="lb-tagadd" id="lb-tag-form">
            <span class="plus" aria-hidden="true">+</span>
            <input id="lb-tag-input" type="text" placeholder="Add tag" aria-label="Add tag" autocomplete="off" maxlength="200">
            <button class="mini-link" type="submit">Add</button>
          </form>
          <div class="tag-sugg" id="lb-tag-sugg"></div>
          <p class="lb-msg" id="lb-tag-msg" role="status"></p>
        </div>
        <div class="lb-block">
          <span class="lb-label">Collections</span>
          <div class="lb-colls" id="lb-colls"></div>
          <form class="lb-coll-new" id="lb-coll-form">
            <input id="lb-coll-input" type="text" placeholder="+ New collection" aria-label="New collection" autocomplete="off" maxlength="80">
            <button class="mini-link" type="submit">Create</button>
          </form>
          <button class="mini-link lb-remove-coll" id="lb-remove-coll" type="button" hidden>Remove from collection</button>
          <p class="lb-msg" id="lb-coll-msg" role="status"></p>
        </div>
        <div class="lb-block" id="lightbox-traits-block" hidden>
          <span class="lb-label">Visual traits</span>
          <div class="lb-traits" id="lightbox-traits"></div>
        </div>
        <div class="lb-block" id="lightbox-sim-block" hidden>
          <span class="lb-label">Similar</span>
          <div class="lb-similar" id="lightbox-sim"></div>
        </div>
        <div class="lb-block">
          <span class="lb-label">Post</span>
          <p class="lb-post" id="lightbox-post"></p>
        </div>
        </div>
        <div class="lb-drawer-foot">
        <a class="lb-open" id="lightbox-link" href="#" target="_blank" rel="noopener noreferrer">View on X \u2197</a>
        </div>
      </aside>
    </div>
    <div class="coll-pop" id="coll-pop" role="dialog" aria-label="Add to collection" hidden>
      <div class="coll-pop-head"><span>Add to collection</span><button type="button" data-pop-close aria-label="Close">×</button></div>
      <div class="coll-pop-list"></div>
      <form>
        <input class="mini-input" type="text" placeholder="+ New collection" aria-label="New collection" autocomplete="off" maxlength="80">
        <button class="mini-link" type="submit">Add</button>
      </form>
      <span class="inline-err"></span>
    </div>
    <datalist id="tag-options"></datalist>
    ${DIALOGS}`,
    UI_JS
  );
}

// src/index.ts
function imageIdFromPath(pathname) {
  const match = /^\/api\/images\/([^/]+)$/.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname === "/" && request.method === "GET") {
        const auth = await readAuth(request, env);
        return html(auth ? renderGalleryPage() : renderLoginPage());
      }
      if (pathname === "/api/auth/login") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        return handleLogin(request, env);
      }
      if (pathname === "/api/auth/logout") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        return handleLogout();
      }
      if (pathname === "/api/auth/me") {
        if (request.method !== "GET") return methodNotAllowed("GET");
        return handleMe(request, env);
      }
      if (pathname === "/api/images" && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleListImages(request, env);
      }
      const imageId = imageIdFromPath(pathname);
      if (imageId && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleGetImage(env, imageId);
      }
      if (imageId && request.method === "DELETE") {
        const auth = await requireIngestAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleDeleteImage(env, imageId);
      }
      if (pathname === "/api/tags" && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleTags(env);
      }
      if (pathname === "/api/authors" && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleAuthors(env);
      }
      if (pathname === "/api/stats" && request.method === "GET") {
        const gallery = await requireGalleryAuth(request, env);
        if (gallery instanceof Response) {
          const ingest = await requireIngestAuth(request, env);
          if (ingest instanceof Response) return ingest;
        }
        return handleStats(env);
      }
      if (pathname === "/api/check-existing") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        const auth = await requireIngestAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleCheckExisting(request, env);
      }
      if (pathname === "/api/ingest") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        const auth = await requireIngestAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleIngest(request, env);
      }
      if (pathname === "/api/years" && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleYears(env);
      }
      if (pathname === "/api/catalogue" && request.method === "GET") {
        const auth = await requireGalleryAuth(request, env);
        if (auth instanceof Response) return auth;
        return handleCatalogue(env, url);
      }
      if (pathname.startsWith("/api/visual/upload/")) {
        return handleVisualUpload(request, env);
      }
      if (pathname.startsWith("/thumb/")) {
        return handleVisualAsset(request, env, "/thumb/", "thumbs/");
      }
      if (pathname.startsWith("/visual/")) {
        return handleVisualAsset(request, env, "/visual/", "visual/");
      }
      if (pathname.startsWith("/clip/")) {
        return handleVisualAsset(request, env, "/clip/", "clip/");
      }
      if (pathname.startsWith("/media/")) {
        return handleMedia(request, env);
      }
      if (pathname === "/favicon.ico") {
        return new Response(null, { status: 204 });
      }
      if (pathname.startsWith("/api/")) {
        const references = await routeReferences(request, env, pathname);
        if (references) return references;
        const curated = await routeCuration(request, env, pathname);
        if (curated) return curated;
        return notFound();
      }
      return html(renderLoginPage(), 404);
    } catch (error) {
      if (error instanceof InputError) return badRequest(error.message);
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error(JSON.stringify({ message: "unhandled error", error: message, path: pathname }));
      return json({ error: "Internal server error" }, 500);
    }
  }
};
export {
  index_default as default
};
