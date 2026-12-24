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
    media_url: mediaUrl(row.r2_key),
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
  let joinFts = false;
  const fts = filters.q ? toFtsQuery(filters.q) : null;
  if (fts) {
    joinFts = true;
    clauses.push("images_fts MATCH ?");
    binds.push(fts);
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
    binds,
    joinFts
  };
}
async function handleListImages(request, env) {
  const url = new URL(request.url);
  const filters = readFilters(url);
  const where = buildWhere(filters);
  const from = where.joinFts ? "FROM images JOIN images_fts ON images.rowid = images_fts.rowid" : "FROM images";
  const countStmt = env.DB.prepare(`SELECT COUNT(*) AS total ${from} ${where.sql}`).bind(...where.binds);
  const countRow = await countStmt.first();
  const total = countRow?.total ?? 0;
  const offset = (filters.page - 1) * filters.limit;
  const listStmt = env.DB.prepare(
    `SELECT images.* ${from} ${where.sql} ORDER BY ${orderBy(filters.sort)} LIMIT ? OFFSET ?`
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
async function handleGetImage(env, id) {
  const row = await env.DB.prepare("SELECT * FROM images WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "Not found" }, 404);
  const image = toGalleryImage(row);
  image.liked = !!row.liked;
  image.liked_at = row.liked_at ?? null;
  return json({ image });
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
async function handleCatalogue(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, title, visual_description, topic_tags, author_handle, post_text, post_url, r2_key, post_date, width, height
     FROM images
     ORDER BY post_date DESC, created_at DESC, id DESC`
  ).all();
  const memberships = new Map();
  let collections = [];
  try {
    await ensureCurationSchema(env);
    const mem = await env.DB.prepare("SELECT collection_id, image_id FROM collection_items").all();
    for (const m of mem.results ?? []) {
      if (!memberships.has(m.image_id)) memberships.set(m.image_id, []);
      memberships.get(m.image_id).push(m.collection_id);
    }
    const cols = await env.DB.prepare(
      `SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM collection_items ci JOIN images i ON i.id = ci.image_id WHERE ci.collection_id = c.id) AS image_count
       FROM collections c ORDER BY c.name COLLATE NOCASE ASC, c.created_at ASC`
    ).all();
    collections = cols.results ?? [];
  } catch (e) {
    console.error(JSON.stringify({ message: "curation catalogue read failed", error: String(e) }));
  }
  const likedMap = new Map();
  try {
    const lk = await env.DB.prepare("SELECT id, liked, liked_at FROM images WHERE liked = 1").all();
    for (const r of lk.results ?? []) likedMap.set(r.id, r.liked_at ?? null);
  } catch {}
  return json({
    collections,
    images: (results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      visual_description: row.visual_description,
      topic_tags: parseTags(row.topic_tags),
      author_handle: row.author_handle,
      post_text: row.post_text,
      post_url: row.post_url,
      r2_key: row.r2_key,
      width: row.width,
      height: row.height,
      post_date: row.post_date,
      media_url: mediaUrl(row.r2_key),
      liked: likedMap.has(row.id),
      liked_at: likedMap.get(row.id) ?? null,
      collection_ids: memberships.get(row.id) ?? []
    }))
  });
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
        env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_collection_items_image ON collection_items(image_id)")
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
  await env.IMAGES_BUCKET.delete(row.r2_key);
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

// src/ui-css.ts
var UI_CSS = `
:root {
  --bg: #ffffff;
  --ink: #111111;
  --muted: #6b6b6b;
  --hair: #e4e4e4;
  --chip: #f2f2f2;
  --inv-bg: #111111;
  --inv-ink: #ffffff;
  --stage: #0a0a0a;
  --danger: #b3261e;
  --display: "Unbounded", "Arial Black", "Helvetica Neue", Arial, sans-serif;
  --serif: "Fraunces", Georgia, "Times New Roman", serif;
  --mono: "DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --top: 56px;
  --topH: 56px;
  --rail: 230px;
  --gut: clamp(16px, 2.4vw, 32px);
  --gap: 6px;
}
html[data-theme="dark"] {
  --bg: #0a0a0a;
  --ink: #ffffff;
  --muted: #999999;
  --hair: #242424;
  --chip: #181818;
  --inv-bg: #ffffff;
  --inv-ink: #0a0a0a;
  --stage: #050505;
  --danger: #ff8a80;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
html { background: var(--bg); color: var(--ink); }
body {
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font: 300 16px/1.45 var(--serif);
  -webkit-font-smoothing: antialiased;
}
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
img { max-width: 100%; display: block; }
a { color: inherit; }
[hidden] { display: none !important; }
:focus-visible { outline: 1px solid var(--ink); outline-offset: 3px; }

.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); border: 0;
}
.mono, .ctl, .lbl, .count, .rail h2, .rail-row, .mode button, .active-item, .showing,
.filters-btn, .sortb, .lb-meta, .lb-tags button, .lb-label, .kbd, .status-line, .login-kicker, .login-card label {
  font-family: var(--mono);
  font-weight: 300;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

/* ---------- sign in ---------- */
.login-shell { min-height: 100vh; display: grid; place-items: center; padding: 32px var(--gut); }
.login-card { width: min(440px, 100%); }
.login-kicker { margin: 0 0 14px; font-size: 12px; color: var(--muted); }
.wordmark {
  font-family: var(--display);
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: -0.03em;
  margin: 0;
}
.login-card .wordmark { font-size: clamp(34px, 8vw, 52px); line-height: 0.92; }
.login-copy { margin: 18px 0 34px; font: italic 300 19px/1.3 var(--serif); color: var(--ink); max-width: 30ch; }
.login-card form { border-top: 1px solid var(--ink); padding-top: 18px; }
.login-card label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
.login-card input[type="password"] {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--ink);
  border-radius: 0;
  background: transparent;
  padding: 12px 0;
  font: 300 18px var(--serif);
  outline: none;
}
.login-card input[type="password"]:focus { border-bottom-width: 2px; padding-bottom: 11px; }
.login-card button[type="submit"] {
  margin-top: 22px;
  width: 100%;
  min-height: 50px;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: var(--ink);
  color: var(--bg);
  font: 400 13px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.login-card button[type="submit"]:hover { background: var(--bg); color: var(--ink); }
.login-error { min-height: 1.4em; margin: 12px 0 0; color: var(--danger); font: 300 12px var(--mono); text-transform: uppercase; }

/* ---------- top bar ---------- */
.top {
  position: sticky;
  top: 0;
  z-index: 30;
  height: var(--top);
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 0 var(--gut);
  background: var(--bg);
  border-bottom: 1px solid var(--ink);
}
.brand { display: flex; align-items: baseline; gap: 10px; flex: none; }
.brand .wordmark { font-size: 15px; line-height: 1; letter-spacing: -0.02em; white-space: nowrap; }
.count { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.search {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 620px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-bottom: 1px solid var(--ink);
  height: 36px;
}
.search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  outline: none;
  padding: 6px 0;
  font: 300 13px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.search input::placeholder { color: var(--muted); opacity: 1; }
.search input::-webkit-search-cancel-button { -webkit-appearance: none; }
.search:focus-within { border-bottom-width: 2px; }
.kbd { font-size: 11px; color: var(--muted); border: 1px solid var(--hair); padding: 0 5px; line-height: 16px; }
.top-actions { display: flex; align-items: center; gap: 22px; margin-left: auto; flex: none; }
.ctl {
  border: 0;
  background: none;
  padding: 0;
  font-size: 12px;
  min-height: 36px;
  color: var(--ink);
  opacity: 0.6;
  white-space: nowrap;
}
.ctl:hover { opacity: 1; }
.sortwrap { position: relative; display: flex; align-items: center; gap: 6px; }
.sortwrap .lbl { font-size: 11px; color: var(--muted); }
.sortb {
  border: 0;
  background: none;
  padding: 0;
  min-height: 36px;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.sortb::after { content: "\u25BE"; font-size: 10px; }
.sortmenu {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 140px;
  background: var(--bg);
  border: 1px solid var(--ink);
  display: flex;
  flex-direction: column;
  z-index: 40;
}
.sortmenu button {
  border: 0;
  background: none;
  text-align: left;
  padding: 10px 14px;
  font: 300 12px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.sortmenu button:hover { background: var(--chip); }
.sortmenu button[aria-checked="true"] { text-decoration: underline; text-underline-offset: 4px; }
.filters-btn { display: none; }

/* ---------- layout ---------- */
.layout {
  display: grid;
  grid-template-columns: var(--rail) minmax(0, 1fr);
  gap: 0 32px;
  padding: 0 var(--gut) 80px;
}
.rail {
  position: sticky;
  top: var(--topH);
  align-self: start;
  height: calc(100vh - var(--topH));
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 26px 4px 40px 0;
  scrollbar-width: thin;
  scrollbar-color: var(--hair) transparent;
}
.rail-head { display: none; }
.rail section { padding: 0 0 30px; }
.rail-title { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; border-top: 1px solid var(--ink); padding-top: 10px; margin-bottom: 8px; }
.rail h2 { margin: 0; font-size: 12px; font-weight: 400; }
.mode { display: inline-flex; gap: 12px; }
.mode button {
  border: 0; background: none; padding: 0; font-size: 11px; color: var(--ink); opacity: 0.45; min-height: 24px;
}
.mode button:hover { opacity: 1; }
.mode button[aria-pressed="true"] { opacity: 1; text-decoration: underline; text-underline-offset: 4px; }
.rail-list { display: flex; flex-direction: column; }
.rail-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  width: 100%;
  min-height: 28px;
  border: 0;
  background: none;
  padding: 4px 0;
  text-align: left;
  font-size: 12px;
  color: var(--ink);
  opacity: 0.62;
}
.rail-row:hover { opacity: 1; }
.rail-row .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.rail-row[aria-pressed="true"] { opacity: 1; }
.rail-row[aria-pressed="true"] .t { text-decoration: underline; text-underline-offset: 4px; }
.rail-row .n { margin-left: auto; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.more-toggle, .clear-link {
  border: 0; background: none; padding: 6px 0; margin-top: 4px;
  font: 300 11px var(--mono); text-transform: uppercase; letter-spacing: 0.02em;
  color: var(--muted); text-decoration: underline; text-underline-offset: 4px;
}
.more-toggle:hover, .clear-link:hover { color: var(--ink); }
.author-find {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--hair);
  border-radius: 0;
  background: none;
  outline: none;
  padding: 6px 0;
  margin-bottom: 6px;
  font: 300 12px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.author-find:focus { border-bottom-color: var(--ink); }
.author-find::placeholder { color: var(--muted); }
.author-list { max-height: 46vh; overflow-y: auto; scrollbar-width: thin; }
.rail-empty { font: italic 300 14px var(--serif); color: var(--muted); padding: 4px 0; }
.scrim { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 44; }

/* ---------- content ---------- */
.content { min-width: 0; padding-top: 26px; }
.active-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 18px;
  padding-bottom: 14px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--hair);
}
.active-item {
  border: 0; background: none; padding: 2px 0;
  font-size: 11px;
  text-decoration: underline; text-underline-offset: 4px;
  display: inline-flex; gap: 6px; align-items: baseline;
}
.active-item .x { text-decoration: none; font-size: 13px; }
.showing { margin-left: auto; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.status-line { margin: 0 0 10px; font-size: 11px; color: var(--muted); }

.grid { position: relative; width: 100%; margin-top: 18px; }
.tile {
  position: absolute;
  left: 0; top: 0;
  padding: 0;
  border: 0;
  background: var(--chip);
  overflow: hidden;
  cursor: zoom-in;
  display: block;
  transition: transform 0.35s cubic-bezier(.2,.7,.2,1);
  will-change: transform;
}
.tile img { width: 100%; height: 100%; object-fit: contain; display: block; opacity: 0; transition: opacity 0.25s ease, transform 0.45s cubic-bezier(.2,.7,.2,1); }
.tile img.ok { opacity: 1; }
.tile .cap {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  padding: 24px 10px 8px;
  font: 300 11px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #fff;
  text-align: left;
  background: linear-gradient(transparent, rgba(0,0,0,0.62));
  opacity: 0;
  transition: opacity 0.18s ease;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
@media (hover: hover) {
  .tile:hover { transform: scale(1.02); z-index: 2; }
  .tile:hover img { transform: scale(1.02); }
  .tile:hover .cap, .tile:focus-visible .cap { opacity: 1; }
}
@media (hover: none) {
  .tile .cap { opacity: 1; padding: 18px 8px 6px; font-size: 10px; }
}
.empty { padding: 60px 0; color: var(--muted); font: italic 300 22px/1.3 var(--serif); max-width: 40ch; }
.load-more-wrap { display: flex; justify-content: center; padding: 40px 0 0; }

/* ---------- lightbox ---------- */
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: none;
  grid-template-columns: minmax(0, 1fr) 360px;
  background: var(--stage);
  color: #fff;
}
.lightbox.open { display: grid; }
.lb-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  padding: 28px 72px;
  background: var(--stage);
}
.lb-stage img { max-width: 100%; max-height: calc(100vh - 56px); width: auto; height: auto; object-fit: contain; }
.lb-btn {
  position: absolute;
  border: 0;
  background: none;
  color: #fff;
  opacity: 0.7;
  width: 48px;
  height: 48px;
  font: 300 26px/1 var(--mono);
  display: grid;
  place-items: center;
  z-index: 2;
}
.lb-btn:hover { opacity: 1; }
.lb-prev { left: 12px; top: 50%; transform: translateY(-50%); }
.lb-next { right: 12px; top: 50%; transform: translateY(-50%); }
.lb-close { right: 12px; top: 10px; }
.lb-count { position: absolute; left: 20px; top: 18px; font: 300 11px var(--mono); letter-spacing: 0.02em; color: rgba(255,255,255,0.6); }
.lb-drawer {
  background: var(--bg);
  color: var(--ink);
  border-left: 1px solid var(--ink);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  padding: 0;
}
.lb-drawer-body {
  flex: 1 1 auto;
  overflow-y: auto;
  min-height: 0;
  padding: 26px 28px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.lb-drawer-foot {
  flex: 0 0 auto;
  background: var(--bg);
  border-top: 1px solid var(--hair);
  padding: 14px 28px 18px;
  display: flex;
}
.lb-drawer-toggle { display: none; }
.lb-drawer h2 {
  margin: 0;
  font: 800 20px/1.1 var(--display);
  text-transform: uppercase;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
.lb-meta { margin: 0; font-size: 11px; color: var(--muted); }
.lb-desc { margin: 0; font: 300 16px/1.5 var(--serif); }
.lb-label { display: block; font-size: 10px; color: var(--muted); margin-bottom: 6px; }
.lb-tags { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.lb-tags button {
  border: 0; background: none; padding: 2px 0; font-size: 11px; opacity: 0.7;
}
.lb-tags button:hover { opacity: 1; text-decoration: underline; text-underline-offset: 4px; }
.lb-block { border-top: 1px solid var(--hair); padding-top: 14px; }
.lb-post { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 300 15px/1.5 var(--serif); color: var(--ink); }
.lb-open {
  position: static;
  flex: 1 1 auto;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 0;
  min-height: 48px;
  padding: 12px 18px;
  background: var(--ink);
  color: var(--bg);
  border: 1px solid var(--ink);
  text-decoration: none;
  font: 400 12px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.lb-open:hover { background: var(--bg); color: var(--ink); }

/* ---------- responsive ---------- */
@media (max-width: 899px) {
  .top { gap: 14px; }
  .kbd { display: none; }
  .filters-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 0; background: none; padding: 0; min-height: 36px;
    font-size: 12px;
    text-decoration: underline; text-underline-offset: 4px;
  }
  .filters-btn .badge { font-size: 10px; border: 1px solid var(--ink); padding: 0 4px; line-height: 15px; text-decoration: none; }
  .layout { display: block; padding-bottom: 60px; }
  .content { padding-top: 18px; }
  .rail {
    position: fixed;
    top: 0; left: 0; bottom: 0;
    width: min(320px, 88vw);
    height: 100vh;
    z-index: 46;
    background: var(--bg);
    border-right: 1px solid var(--ink);
    padding: 0 20px 40px;
    transform: translateX(-105%);
    transition: transform 0.22s ease;
  }
  .rail.open { transform: none; }
  .rail-head {
    display: flex; align-items: center; justify-content: space-between;
    position: sticky; top: 0; background: var(--bg);
    padding: 16px 0 12px; margin-bottom: 10px;
    border-bottom: 1px solid var(--ink);
    font: 300 12px var(--mono); text-transform: uppercase;
  }
  .rail section:first-of-type .rail-title { border-top: 0; }
  .lightbox.open { display: flex; flex-direction: column; }
  .lb-stage { flex: 1 1 auto; padding: 52px 44px 16px; }
  .lb-stage img { max-height: calc(100vh - 150px); }
  .lb-drawer {
    flex: none;
    border-left: 0;
    border-top: 1px solid var(--ink);
    max-height: 62vh;
    padding: 0;
  }
  .lb-drawer-body { padding: 0 18px 14px; gap: 12px; }
  .lb-drawer-foot { padding: 10px 18px calc(10px + env(safe-area-inset-bottom, 0px)); }
  .lb-drawer-toggle {
    display: flex; align-items: center; justify-content: space-between;
    position: sticky; top: 0; background: var(--bg);
    border: 0; width: 100%; padding: 14px 18px;
    font: 300 12px var(--mono); text-transform: uppercase; letter-spacing: 0.02em;
  }
  .lb-drawer-toggle::after { content: "\u25B4"; }
  .lightbox.sheet-collapsed .lb-drawer { max-height: none; overflow: hidden; }
  .lightbox.sheet-collapsed .lb-drawer > :not(.lb-drawer-toggle) { display: none; }
  .lightbox.sheet-collapsed .lb-drawer-toggle::after { content: "\u25BE"; }
  .lightbox.sheet-collapsed .lb-stage img { max-height: calc(100vh - 130px); }
  .lb-open { margin-top: 0; }
}
@media (max-width: 599px) {
  .top { flex-wrap: nowrap; }
  .brand .wordmark { font-size: 13px; }
  .search { order: 5; flex-basis: 100%; }
  .top { height: auto; min-height: var(--top); flex-wrap: wrap; padding-top: 8px; padding-bottom: 8px; row-gap: 4px; }
  .top-actions { gap: 16px; }
  .sortwrap .lbl { display: none; }
  .rail { top: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .tile, .tile img, .tile .cap, .rail { transition: none; }
}

.tile img { opacity: 1 !important; }

/* ---------- View switcher (inline in slim top bar) ---------- */
.views {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
  padding-left: 14px;
  border-left: 1px solid var(--rule);
}
.views button {
  background: none;
  border: 0;
  padding: 6px 0;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: .09em;
  text-transform: uppercase;
  color: var(--muted);
  cursor: pointer;
  position: relative;
  white-space: nowrap;
}
.views button:hover { color: var(--fg); }
.views button[aria-pressed="true"] {
  color: var(--fg);
}
.views button[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1.5px;
  background: var(--fg);
}

/* ---------- Search Words / Pictures toggle ---------- */
.qmode {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  margin-right: 10px;
  padding-right: 10px;
  border-right: 1px solid var(--rule);
}
.qmode button {
  background: none;
  border: 0;
  padding: 2px 0;
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--muted);
  cursor: pointer;
  position: relative;
}
.qmode button:hover { color: var(--fg); }
.qmode button[aria-pressed="true"] { color: var(--fg); }
.qmode button[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1px;
  background: var(--fg);
}

/* ---------- Canvas stage (Map / Look / Content / Links) ---------- */
.canvas-wrap {
  position: relative;
  width: 100%;
  height: calc(100dvh - var(--topH) - 36px);
  min-height: 520px;
  background: var(--bg);
  border: 1px solid var(--rule);
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
.canvas-wrap[hidden] { display: none; }
.canvas-wrap canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
}
.canvas-wrap canvas.dragging { cursor: grabbing; }
.canvas-wrap canvas.pointer { cursor: pointer; }

.canvas-hud-top {
  position: absolute;
  top: 12px;
  left: 14px;
  right: 14px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
  z-index: 4;
}
.canvas-note {
  pointer-events: auto;
  background: var(--bg);
  border: 1px solid var(--rule);
  padding: 5px 10px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .04em;
  color: var(--muted);
}
.canvas-subctl {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  background: var(--bg);
  border: 1px solid var(--rule);
  padding: 5px 12px;
}
.canvas-subctl[hidden] { display: none; }
.canvas-subctl .sub-lbl {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--muted);
}
.canvas-subctl button {
  background: none;
  border: 0;
  padding: 2px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--muted);
  cursor: pointer;
  position: relative;
}
.canvas-subctl button:hover { color: var(--fg); }
.canvas-subctl button[aria-pressed="true"] { color: var(--fg); }
.canvas-subctl button[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1px;
  background: var(--fg);
}

.canvas-zoom {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--rule);
  z-index: 4;
}
.canvas-zoom button {
  width: 34px;
  height: 34px;
  background: var(--bg);
  color: var(--fg);
  border: 0;
  border-bottom: 1px solid var(--rule);
  font-family: var(--mono);
  font-size: 14px;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.canvas-zoom button:last-child { border-bottom: 0; }
.canvas-zoom button:hover { background: var(--fg); color: var(--bg); }

.canvas-tip {
  position: absolute;
  pointer-events: none;
  z-index: 6;
  max-width: 260px;
  background: var(--bg);
  color: var(--fg);
  border: 1px solid var(--fg);
  padding: 7px 10px;
  font-size: 12px;
  line-height: 1.35;
}
.canvas-tip[hidden] { display: none; }
.canvas-tip .tip-meta {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .04em;
  color: var(--muted);
  margin-bottom: 2px;
}
.canvas-tip .tip-title {
  font-family: var(--serif);
  font-size: 12.5px;
  color: var(--fg);
}

.links-bar {
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--bg);
  border: 1px solid var(--fg);
  padding: 7px 12px;
  z-index: 5;
  max-width: calc(100% - 80px);
}
.links-bar[hidden] { display: none; }
.links-bar .lb-info {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.links-bar button {
  background: none;
  border: 0;
  border-bottom: 1px solid var(--fg);
  padding: 1px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--fg);
  cursor: pointer;
  white-space: nowrap;
}
.links-bar button:hover { opacity: .65; }

/* ---------- Lightbox Similar & Traits ---------- */
.lb-similar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.lb-sim-btn {
  padding: 0;
  border: 1px solid var(--rule);
  background: var(--well);
  aspect-ratio: 1 / 1;
  overflow: hidden;
  cursor: pointer;
  display: block;
}
.lb-sim-btn img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform .18s ease;
}
.lb-sim-btn:hover { border-color: var(--fg); }
.lb-sim-btn:hover img { transform: scale(1.04); }
.lb-traits {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
}
.lb-trait-btn {
  background: none;
  border: 0;
  border-bottom: 1px solid var(--rule);
  padding: 1px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--muted);
  cursor: pointer;
}
.lb-trait-btn:hover { color: var(--fg); border-bottom-color: var(--fg); }

/* ---------- Responsive adjustments for new controls ---------- */
@media (max-width: 1120px) {
  .views { gap: 10px; padding-left: 10px; }
  .qmode { gap: 7px; margin-right: 7px; padding-right: 7px; }
}
@media (max-width: 899px) {
  .top { height: auto; min-height: var(--top); flex-wrap: wrap; padding-top: 8px; padding-bottom: 8px; row-gap: 6px; }
  .views {
    order: 4;
    flex-basis: 100%;
    padding-left: 0;
    border-left: 0;
    border-top: 1px solid var(--rule);
    padding-top: 6px;
    overflow-x: auto;
    gap: 16px;
  }
  .search { order: 5; flex-basis: 100%; max-width: none; }
  .canvas-wrap { height: calc(100dvh - var(--topH) - 20px); min-height: 440px; }
  .canvas-subctl { overflow-x: auto; max-width: 100%; }
}

/* ---------- Curation: likes, collections, tags, view layouts ---------- */
:root { --rule: var(--hair); --fg: var(--ink); --well: var(--chip); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.viewwrap { position: relative; display: flex; align-items: center; gap: 6px; }
.viewwrap .lbl { font-size: 11px; color: var(--muted); }
.viewwrap .sortmenu { min-width: 150px; }

/* action icons */
.ic { display: inline-grid; place-items: center; border: 0; background: none; padding: 0; color: inherit; cursor: pointer; }
.ic svg { width: 15px; height: 15px; display: block; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; }
.like-btn { opacity: 0.55; width: 26px; height: 26px; }
.like-btn:hover, .like-btn:focus-visible { opacity: 1; }
.like-btn[aria-pressed="true"] { opacity: 1; }
.like-btn[aria-pressed="true"] svg { fill: currentColor; }
.coll-btn { opacity: 0.55; min-width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; gap: 3px; border: 0; background: none; padding: 0 2px; font: 300 11px var(--mono); color: inherit; cursor: pointer; }
.coll-btn:hover, .coll-btn:focus-visible { opacity: 1; }
.coll-btn svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.2; }
.coll-btn .cn { font-size: 10px; font-variant-numeric: tabular-nums; }
.coll-btn.in-coll svg { fill: currentColor; fill-opacity: 0.18; }

/* grid & moodboard hover tools */
.tile { cursor: zoom-in; }
.tile-tools { position: absolute; top: 6px; right: 6px; display: flex; gap: 2px; padding: 1px 3px; background: rgba(255,255,255,0.92); color: #111; border: 1px solid rgba(17,17,17,0.25); opacity: 0; transition: opacity 0.15s ease; z-index: 3; }
.tile-tools .like-btn, .tile-tools .coll-btn { width: 24px; height: 24px; min-width: 24px; opacity: 0.75; }
.tile-tools .like-btn:hover, .tile-tools .coll-btn:hover { opacity: 1; }
.tile:hover .tile-tools, .tile:focus-within .tile-tools, .tile.is-liked .tile-tools, .tile.in-coll .tile-tools { opacity: 1; }
.tile.is-liked .tile-tools .coll-btn, .tile.in-coll .tile-tools .like-btn { }
@media (hover: none) { .tile .tile-tools { opacity: 1; background: rgba(255,255,255,0.8); } }
.tile-tools .like-btn[aria-pressed="false"] , .tile-tools .coll-btn { }
.tile.is-liked .tile-tools, .tile.in-coll .tile-tools { }
.tile:not(:hover):not(:focus-within).is-liked .tile-tools .coll-btn:not(.in-coll),
.tile:not(:hover):not(:focus-within).in-coll .tile-tools .like-btn[aria-pressed="false"] { display: none; }
@media (hover: none) {
  .tile:not(.is-liked) .tile-tools .coll-btn:not(.in-coll) { display: inline-flex; }
}

/* list */
.grid.lay-list { display: flex; flex-direction: column; border-top: 1px solid var(--ink); margin-top: 14px; }
.lrow { display: grid; grid-template-columns: 64px minmax(0, 1fr) minmax(0, 220px) 120px 84px auto; align-items: center; gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--hair); }
.lrow-thumb, .hrow-thumb, .crow-thumb { padding: 0; border: 0; background: var(--chip); cursor: zoom-in; overflow: hidden; display: block; }
.lrow-thumb { width: 64px; height: 64px; }
.lrow-thumb img, .hrow-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.lrow-main { min-width: 0; }
.row-title { display: block; width: 100%; border: 0; background: none; padding: 0; text-align: left; font: 400 15px/1.3 var(--serif); color: var(--ink); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-title:hover { text-decoration: underline; text-underline-offset: 3px; }
.row-desc { margin: 2px 0 0; font: 300 13px/1.35 var(--serif); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-tags { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; min-width: 0; }
.row-tag { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; letter-spacing: 0.02em; }
.row-tag:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.tag-add-btn { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; letter-spacing: 0.02em; opacity: 0.7; }
.tag-add-btn:hover { opacity: 1; color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.row-author, .row-date { font: 300 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: 0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-acts { display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end; }
.inline-tag-form { display: flex; gap: 6px; align-items: center; margin-top: 4px; }
.inline-tag-form input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--ink); background: none; outline: none; font: 300 12px var(--mono); color: var(--ink); padding: 3px 0; text-transform: lowercase; }
.inline-err { font: 300 11px var(--mono); color: var(--danger); text-transform: uppercase; letter-spacing: 0.02em; }
.inline-err:empty { display: none; }

/* cards */
.grid.lay-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 22px 18px; margin-top: 18px; align-items: start; }
.card { border: 1px solid var(--hair); display: flex; flex-direction: column; background: var(--bg); min-width: 0; }
.card:hover { border-color: var(--ink); }
.card .crow-thumb { width: 100%; background: var(--chip); }
.card .crow-thumb img { width: 100%; height: auto; display: block; }
.card-body { padding: 12px 14px 12px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--hair); }
.card-title { font: 700 13px/1.2 var(--display); text-transform: uppercase; letter-spacing: -0.01em; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.card-desc { margin: 0; font: 300 13px/1.4 var(--serif); color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 2px; }

/* headlines */
.grid.lay-headlines { display: flex; flex-direction: column; border-top: 1px solid var(--ink); margin-top: 14px; }
.hrow { display: grid; grid-template-columns: 40px minmax(0, 1.6fr) minmax(0, 1fr) minmax(150px, auto) auto; align-items: center; gap: 16px; padding: 6px 0; border-bottom: 1px solid var(--hair); }
.hrow-thumb { width: 40px; height: 40px; }
.hrow .row-title { font: 800 17px/1.05 var(--display); text-transform: uppercase; letter-spacing: -0.025em; }
.hrow .row-meta { font: 300 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: 0.02em; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* moodboard */
.grid.lay-moodboard { columns: 5 200px; column-gap: 4px; margin-top: 14px; }
.mb-item { position: relative; break-inside: avoid; margin: 0 0 4px; background: var(--chip); overflow: hidden; cursor: zoom-in; }
.mb-item img { width: 100%; height: auto; display: block; }
.mb-open { position: absolute; inset: 0; border: 0; background: none; padding: 0; cursor: zoom-in; }
.mb-item .tile-tools { top: 6px; right: 6px; }
.mb-item:hover .tile-tools, .mb-item:focus-within .tile-tools, .mb-item.is-liked .tile-tools, .mb-item.in-coll .tile-tools { opacity: 1; }
.mb-item:not(:hover):not(:focus-within).is-liked .tile-tools .coll-btn:not(.in-coll),
.mb-item:not(:hover):not(:focus-within).in-coll .tile-tools .like-btn[aria-pressed="false"] { display: none; }
@media (hover: none) { .mb-item .tile-tools { opacity: 1; background: rgba(255,255,255,0.8); } }

/* rail: library + collections */
.rail-lib .rail-row .heart-mini { width: 12px; height: 12px; }
.coll-item { display: flex; flex-direction: column; }
.coll-line { display: flex; align-items: baseline; gap: 6px; }
.coll-line .rail-row { flex: 1; min-width: 0; }
.coll-menu-btn { border: 0; background: none; padding: 0 2px; font: 300 14px var(--mono); color: var(--muted); cursor: pointer; opacity: 0; line-height: 1; }
.coll-item:hover .coll-menu-btn, .coll-item.active .coll-menu-btn, .coll-menu-btn:focus-visible, .coll-menu-btn[aria-expanded="true"] { opacity: 1; }
@media (hover: none) { .coll-menu-btn { opacity: 0.7; } }
.coll-edit { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 10px; }
.coll-edit[hidden], .coll-new[hidden] { display: none; }
.coll-edit .acts, .coll-new .acts { display: flex; gap: 14px; align-items: baseline; flex-wrap: wrap; }
.mini-link { border: 0; background: none; padding: 2px 0; font: 300 11px var(--mono); text-transform: uppercase; letter-spacing: 0.02em; color: var(--ink); text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.mini-link.muted { color: var(--muted); }
.mini-link.danger { color: var(--danger); }
.mini-input { width: 100%; border: 0; border-bottom: 1px solid var(--ink); border-radius: 0; background: none; outline: none; padding: 5px 0; font: 300 12px var(--mono); color: var(--ink); }
.coll-new { padding: 6px 0 8px; display: flex; flex-direction: column; gap: 6px; }
.confirm-txt { font: italic 300 13px/1.3 var(--serif); color: var(--ink); margin: 0; }

/* collection popover */
.coll-pop { position: fixed; z-index: 80; width: 250px; max-width: calc(100vw - 16px); background: var(--bg); color: var(--ink); border: 1px solid var(--ink); padding: 10px 12px 12px; }
.coll-pop[hidden] { display: none; }
.coll-pop-head { display: flex; justify-content: space-between; align-items: baseline; font: 300 10px var(--mono); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding-bottom: 6px; border-bottom: 1px solid var(--hair); margin-bottom: 4px; }
.coll-pop-head button { border: 0; background: none; color: var(--muted); font: 300 14px var(--mono); cursor: pointer; padding: 0; }
.coll-pop-list { max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; }
.coll-check { display: flex; align-items: center; gap: 10px; padding: 6px 0; border: 0; background: none; text-align: left; font: 300 12px var(--mono); text-transform: uppercase; letter-spacing: 0.02em; color: var(--ink); cursor: pointer; width: 100%; }
.coll-check .box { width: 12px; height: 12px; border: 1px solid var(--ink); flex: none; display: inline-block; }
.coll-check[aria-checked="true"] .box { background: var(--ink); box-shadow: inset 0 0 0 2px var(--bg); }
.coll-check .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.coll-check .n { margin-left: auto; color: var(--muted); font-size: 11px; }
.coll-pop-empty { font: italic 300 13px var(--serif); color: var(--muted); padding: 6px 0; margin: 0; }
.coll-pop form { display: flex; gap: 8px; align-items: baseline; margin-top: 6px; border-top: 1px solid var(--hair); padding-top: 6px; }
.coll-pop form input { flex: 1; min-width: 0; }

/* lightbox curation */
.lb-like { display: flex; align-items: center; gap: 10px; border: 1px solid var(--ink); background: none; color: var(--ink); padding: 9px 14px; font: 400 11px var(--mono); text-transform: uppercase; letter-spacing: 0.04em; cursor: pointer; align-self: flex-start; }
.lb-like:hover { background: var(--chip); }
.lb-like svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; }
.lb-like[aria-pressed="true"] svg { fill: currentColor; }
.lb-like kbd { font: 300 10px var(--mono); color: var(--muted); border: 1px solid var(--hair); padding: 0 4px; margin-left: 4px; }
.lb-tag { display: inline-flex; align-items: baseline; gap: 4px; }
.lb-tag .rm { border: 0; background: none; padding: 0 2px; font: 300 12px var(--mono); color: var(--muted); cursor: pointer; opacity: 0.6; }
.lb-tag .rm:hover { opacity: 1; color: var(--danger); }
.lb-tagadd { display: flex; align-items: baseline; gap: 6px; margin-top: 8px; position: relative; }
.lb-tagadd .plus { font: 300 12px var(--mono); color: var(--muted); }
.lb-tagadd input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--hair); background: none; outline: none; padding: 4px 0; font: 300 12px var(--mono); color: var(--ink); }
.lb-tagadd input:focus { border-bottom-color: var(--ink); }
.lb-tagadd input::placeholder { color: var(--muted); }
.tag-sugg { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; }
.tag-sugg:empty { display: none; }
.tag-sugg button { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; }
.tag-sugg button:hover, .tag-sugg button.active { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.lb-msg { margin: 6px 0 0; font: 300 11px var(--mono); color: var(--danger); text-transform: uppercase; letter-spacing: 0.02em; }
.lb-msg:empty { display: none; }
.lb-colls { display: flex; flex-direction: column; }
.lb-coll-new { display: flex; gap: 8px; align-items: baseline; margin-top: 6px; }
.lb-coll-new input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--hair); background: none; outline: none; padding: 4px 0; font: 300 12px var(--mono); color: var(--ink); }
.lb-coll-new input:focus { border-bottom-color: var(--ink); }
.lb-coll-new input::placeholder { color: var(--muted); }
.lb-remove-coll { align-self: flex-start; }

@media (max-width: 1120px) {
  .lrow { grid-template-columns: 56px minmax(0, 1fr) 110px auto; }
  .lrow .row-tags, .lrow .row-date { display: none; }
  .lrow .inline-tag-form, .lrow .inline-err { grid-column: 2 / -1; }
  .hrow { grid-template-columns: 40px minmax(0, 1fr) auto auto; }
  .hrow .row-tags { display: none; }
  .grid.lay-moodboard { columns: 4 180px; }
}
@media (max-width: 899px) {
  .viewwrap .lbl { display: none; }
}
@media (max-width: 599px) {
  .lrow { grid-template-columns: 52px minmax(0, 1fr) auto; gap: 10px; }
  .lrow-thumb { width: 52px; height: 52px; }
  .lrow .row-author { display: none; }
  .row-desc { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .hrow { grid-template-columns: 36px minmax(0, 1fr) auto; gap: 10px; }
  .hrow .row-meta { display: none; }
  .hrow .row-title { font-size: 14px; }
  .grid.lay-cards { grid-template-columns: 1fr; }
  .grid.lay-moodboard { columns: 2; }
}

/* touch / narrow screens: no overlay pills on Grid or Moodboard thumbnails */
@media (max-width: 640px), (hover: none) {
  .tile .tile-tools, .mb-item .tile-tools { display: none; }
  .tile.is-liked .tile-tools, .mb-item.is-liked .tile-tools {
    display: flex; opacity: 1; pointer-events: none;
    top: 5px; right: 5px; padding: 0; gap: 0;
    background: none; border: 0;
  }
  .tile.is-liked .tile-tools .coll-btn, .mb-item.is-liked .tile-tools .coll-btn { display: none; }
  .tile.is-liked .tile-tools .like-btn, .mb-item.is-liked .tile-tools .like-btn {
    width: 14px; height: 14px; min-width: 14px; opacity: 0.9;
    color: #fff; filter: drop-shadow(0 0 1.5px rgba(0,0,0,0.65));
  }
  .tile.is-liked .tile-tools .like-btn svg, .mb-item.is-liked .tile-tools .like-btn svg { width: 12px; height: 12px; }
}
`;

var UI_JS = "\n(function () {\n  var state = {\n    view: \"grid\", // grid | map | look | content | links\n    qMode: \"words\", // words | pics\n    q: \"\",\n    picQuery: null, // { q, ids, set, rank, ms }\n    author: \"\",\n    year: \"\",\n    trait: null, // trait index or null\n    tags: [],\n    tagMode: \"and\",\n    sort: \"newest\", // newest | oldest | author | shuffle\n    shuffleSeed: 1 + Math.floor(Math.random() * 1e6),\n    mapOrder: \"content\", // content | colour | newest\n    linksFamily: -1, // -1 = all, 0..3 = family index\n    total: 0,\n    catalogueTotal: 0,\n    allImages: [],\n    byId: new Map(),\n    ftsIds: null, // Set of matching IDs when Words search is active\n    images: [], // currently displayed ordered list in Grid (and lightbox sequence)\n    shown: 0,\n    pageSize: 72,\n    loading: false,\n    lightboxIndex: -1,\n    allTags: [],\n    allAuthors: [],\n    allYears: [],\n    showAllTags: false,\n    authorFind: \"\"\n  };\n\n  var VI = null; // /visual/index.json payload\n  var aspects = {};\n  var requestSeq = 0;\n\n  function $(id) { return document.getElementById(id); }\n  var els = {\n    search: $(\"search\"),\n    qmWords: $(\"qm-words\"),\n    qmPics: $(\"qm-pics\"),\n    count: $(\"count-badge\"),\n    views: $(\"view-switch\"),\n    theme: $(\"theme-toggle\"),\n    signOut: $(\"sign-out\"),\n    sortBtn: $(\"sort-btn\"),\n    sortMenu: $(\"sort-menu\"),\n    filtersBtn: $(\"filters-btn\"),\n    filtersBadge: $(\"filters-badge\"),\n    rail: $(\"rail\"),\n    railClose: $(\"rail-close\"),\n    scrim: $(\"scrim\"),\n    tagList: $(\"tag-list\"),\n    tagMore: $(\"tag-more\"),\n    modeAnd: $(\"mode-and\"),\n    modeOr: $(\"mode-or\"),\n    yearList: $(\"year-list\"),\n    authorFind: $(\"author-find\"),\n    authorList: $(\"author-list\"),\n    clear: $(\"clear-filters\"),\n    activeBar: $(\"active-bar\"),\n    activeItems: $(\"active-items\"),\n    showing: $(\"showing\"),\n    status: $(\"status-line\"),\n    gridWrap: $(\"grid-wrap\"),\n    grid: $(\"grid\"),\n    empty: $(\"empty\"),\n    loadMore: $(\"load-more\"),\n    sentinel: $(\"scroll-sentinel\"),\n    canvasWrap: $(\"canvas-wrap\"),\n    canvas: $(\"vis-canvas\"),\n    canvasNote: $(\"canvas-note\"),\n    mapOrderCtl: $(\"map-order-ctl\"),\n    linksFamCtl: $(\"links-fam-ctl\"),\n    canvasTip: $(\"canvas-tip\"),\n    linksBar: $(\"links-bar\"),\n    linksBarInfo: $(\"links-bar-info\"),\n    linksBarOpen: $(\"links-bar-open\"),\n    linksBarFilter: $(\"links-bar-filter\"),\n    linksBarClear: $(\"links-bar-clear\"),\n    zoomIn: $(\"zoom-in\"),\n    zoomOut: $(\"zoom-out\"),\n    zoomFit: $(\"zoom-fit\"),\n    lb: $(\"lightbox\"),\n    lbImage: $(\"lightbox-image\"),\n    lbTitle: $(\"lightbox-title\"),\n    lbMeta: $(\"lightbox-meta\"),\n    lbDesc: $(\"lightbox-desc\"),\n    lbTags: $(\"lightbox-tags\"),\n    lbTraitsBlock: $(\"lightbox-traits-block\"),\n    lbTraits: $(\"lightbox-traits\"),\n    lbSimBlock: $(\"lightbox-sim-block\"),\n    lbSim: $(\"lightbox-sim\"),\n    lbPost: $(\"lightbox-post\"),\n    lbLink: $(\"lightbox-link\"),\n    lbCount: $(\"lightbox-count\"),\n    lbClose: $(\"lightbox-close\"),\n    lbPrev: $(\"lightbox-prev\"),\n    lbNext: $(\"lightbox-next\"),\n    lbSheet: $(\"lb-sheet-toggle\")\n  };\n\n  function escapeHtml(value) {\n    return String(value == null ? \"\" : value)\n      .replace(/&/g, \"&amp;\")\n      .replace(/</g, \"&lt;\")\n      .replace(/>/g, \"&gt;\")\n      .replace(/\"/g, \"&quot;\")\n      .replace(/'/g, \"&#39;\");\n  }\n\n  function handleOf(value) {\n    return \"@\" + String(value == null ? \"\" : value).trim().replace(/^@+/, \"\");\n  }\n\n  function thumbUrl(id) {\n    return \"/thumb/\" + encodeURIComponent(id) + \".jpg\";\n  }\n\n  function isCanvasView() {\n    return state.view !== \"grid\";\n  }\n\n  /* ---------- theme ---------- */\n  function currentTheme() {\n    return document.documentElement.getAttribute(\"data-theme\") === \"dark\" ? \"dark\" : \"light\";\n  }\n  function setTheme(theme) {\n    document.documentElement.setAttribute(\"data-theme\", theme);\n    els.theme.textContent = theme === \"dark\" ? \"Light\" : \"Dark\";\n    try { localStorage.setItem(\"cs-theme\", theme); } catch (e) {}\n    if (isCanvasView()) drawCanvas();\n  }\n  setTheme(currentTheme());\n\n  async function api(path) {\n    var response = await fetch(path, { credentials: \"same-origin\" });\n    if (response.status === 401) {\n      window.location.reload();\n      throw new Error(\"Unauthorized\");\n    }\n    if (!response.ok) throw new Error(\"Request failed (\" + response.status + \")\");\n    return response.json();\n  }\n\n  /* ---------- rail ---------- */\n  function renderTags() {\n    var tags = state.allTags;\n    if (!tags.length) {\n      els.tagList.innerHTML = '<p class=\"rail-empty\">No tags yet.</p>';\n      els.tagMore.hidden = true;\n      return;\n    }\n    var visible = tags;\n    if (!state.showAllTags) {\n      var frequent = tags.filter(function (row) { return row.count >= 2; });\n      visible = frequent.length >= 1 ? frequent.slice(0, 20) : tags.slice(0, 20);\n      if (visible.length < Math.min(20, tags.length) && frequent.length < 20) visible = tags.slice(0, 20);\n      state.tags.forEach(function (t) {\n        if (!visible.some(function (row) { return row.tag === t; })) {\n          var found = tags.filter(function (row) { return row.tag === t; })[0];\n          if (found) visible = visible.concat([found]);\n        }\n      });\n    }\n    els.tagList.innerHTML = visible.map(function (row) {\n      var pressed = state.tags.indexOf(row.tag) !== -1;\n      return '<button class=\"rail-row\" type=\"button\" data-tag=\"' + escapeHtml(row.tag) + '\" aria-pressed=\"' + pressed + '\">' +\n        '<span class=\"t\">' + escapeHtml(row.tag) + '</span><span class=\"n\">' + row.count + \"</span></button>\";\n    }).join(\"\");\n    var dl = $(\"tag-options\");\n    if (dl) dl.innerHTML = tags.map(function (row) { return '<option value=\"' + escapeHtml(row.tag) + '\"></option>'; }).join(\"\");\n    els.tagMore.hidden = visible.length >= tags.length && !state.showAllTags;\n    els.tagMore.textContent = state.showAllTags ? \"Show fewer\" : \"Show all (\" + tags.length + \")\";\n  }\n\n  function renderYears() {\n    var years = state.allYears;\n    var html = '<button class=\"rail-row\" type=\"button\" data-year=\"\" aria-pressed=\"' + (state.year === \"\") + '\"><span class=\"t\">All years</span></button>';\n    html += years.map(function (row) {\n      var pressed = state.year === row.year;\n      return '<button class=\"rail-row\" type=\"button\" data-year=\"' + escapeHtml(row.year) + '\" aria-pressed=\"' + pressed + '\">' +\n        '<span class=\"t\">' + escapeHtml(row.year) + '</span><span class=\"n\">' + row.count + \"</span></button>\";\n    }).join(\"\");\n    els.yearList.innerHTML = html;\n  }\n\n  function renderAuthors() {\n    var find = state.authorFind.toLowerCase().replace(/^@+/, \"\");\n    var authors = state.allAuthors.filter(function (row) {\n      return !find || String(row.handle).toLowerCase().replace(/^@+/, \"\").indexOf(find) !== -1;\n    });\n    var html = '<button class=\"rail-row\" type=\"button\" data-author=\"\" aria-pressed=\"' + (state.author === \"\") + '\"><span class=\"t\">All authors</span></button>';\n    html += authors.map(function (row) {\n      var pressed = state.author === row.handle;\n      return '<button class=\"rail-row\" type=\"button\" data-author=\"' + escapeHtml(row.handle) + '\" aria-pressed=\"' + pressed + '\">' +\n        '<span class=\"t\">' + escapeHtml(handleOf(row.handle)) + '</span><span class=\"n\">' + row.count + \"</span></button>\";\n    }).join(\"\");\n    if (!authors.length) html += '<p class=\"rail-empty\">No authors match.</p>';\n    els.authorList.innerHTML = html;\n  }\n\n  function updateFilterChrome() {\n    var count = state.tags.length + (state.author ? 1 : 0) + (state.year ? 1 : 0) + (state.q ? 1 : 0) + (state.picQuery ? 1 : 0) + (state.trait !== null ? 1 : 0);\n    els.clear.hidden = count === 0;\n    els.filtersBadge.hidden = count === 0;\n    els.filtersBadge.textContent = String(count);\n\n    var chips = [];\n    if (state.q) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear=\"q\">“' + escapeHtml(state.q) + '” ×</button>');\n    }\n    if (state.picQuery) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear=\"pic\">Pictures: “' + escapeHtml(state.picQuery.q) + '” ×</button>');\n      chips.push('<span class=\"active-chip\" style=\"cursor:default;opacity:.72\">Sorted by visual match</span>');\n    }\n    if (state.trait !== null && VI && VI.links && VI.links.traits[state.trait]) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear=\"trait\">Trait: ' + escapeHtml(VI.links.traits[state.trait].name) + \" ×</button>\");\n    }\n    if (state.year) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear=\"year\">' + escapeHtml(state.year) + \" ×</button>\");\n    }\n    if (state.author) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear=\"author\">' + escapeHtml(handleOf(state.author)) + \" ×</button>\");\n    }\n    state.tags.forEach(function (tag) {\n      chips.push('<button class=\"active-chip\" type=\"button\" data-clear-tag=\"' + escapeHtml(tag) + '\">' + escapeHtml(tag) + \" ×</button>\");\n    });\n    els.activeItems.innerHTML = chips.join(\"\");\n    els.activeBar.hidden = chips.length === 0;\n    els.showing.textContent = state.total + \" of \" + state.catalogueTotal;\n    els.count.textContent = String(state.catalogueTotal || state.total || \"\");\n  }\n\n  /* ---------- filtering & sorting ---------- */\n  function computeFiltered() {\n    var list = state.allImages.filter(function (im) {\n      if (state.ftsIds && !state.ftsIds.has(im.id)) return false;\n      if (state.picQuery && !state.picQuery.set.has(im.id)) return false;\n      if (state.author && im.author_handle.toLowerCase() !== state.author.toLowerCase()) return false;\n      if (state.year && (!im.post_date || im.post_date.slice(0, 4) !== state.year)) return false;\n      if (state.trait !== null && LK.memberSet && LK.memberSet[state.trait] && !LK.memberSet[state.trait].has(im.id)) return false;\n      if (state.tags.length) {\n        var imTags = (im.topic_tags || []).map(function (t) { return t.toLowerCase(); });\n        if (state.tagMode === \"or\") {\n          if (!state.tags.some(function (t) { return imTags.indexOf(t.toLowerCase()) !== -1; })) return false;\n        } else {\n          if (!state.tags.every(function (t) { return imTags.indexOf(t.toLowerCase()) !== -1; })) return false;\n        }\n      }\n      return true;\n    });\n\n    if (state.picQuery) {\n      var rank = state.picQuery.rank;\n      list.sort(function (a, b) { return (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999); });\n    } else if (state.sort === \"oldest\") {\n      list.sort(function (a, b) { return a.post_date.localeCompare(b.post_date) || a.id.localeCompare(b.id); });\n    } else if (state.sort === \"author\") {\n      list.sort(function (a, b) { return a.author_handle.localeCompare(b.author_handle, undefined, { sensitivity: \"base\" }) || b.post_date.localeCompare(a.post_date); });\n    } else if (state.sort === \"shuffle\") {\n      var s = state.shuffleSeed;\n      list = list.map(function (im) {\n        s = (s * 16807) % 2147483647;\n        return [im, s];\n      }).sort(function (a, b) { return a[1] - b[1]; }).map(function (x) { return x[0]; });\n    } else {\n      list.sort(function (a, b) { return b.post_date.localeCompare(a.post_date) || b.id.localeCompare(a.id); });\n    }\n    return list;\n  }\n\n  /* ---------- justified no-crop grid ---------- */\n  var layoutRaf = 0;\n  function scheduleLayout() {\n    if (layoutRaf || isCanvasView()) return;\n    layoutRaf = requestAnimationFrame(function () {\n      layoutRaf = 0;\n      layoutGrid();\n    });\n  }\n\n  function layoutGrid() {\n    var tiles = Array.from(els.grid.children);\n    var W = els.grid.clientWidth;\n    if (!tiles.length || W < 40) return;\n    var gap = 6;\n    var targetH = W < 520 ? 180 : W < 900 ? 220 : 255;\n    var rows = [];\n    var row = [];\n    var sumA = 0;\n\n    for (var i = 0; i < tiles.length; i++) {\n      var tile = tiles[i];\n      var id = tile.getAttribute(\"data-id\");\n      var a = aspects[id] || 1;\n      row.push({ tile: tile, a: a });\n      sumA += a;\n      var naturalW = sumA * targetH + gap * (row.length - 1);\n      if (naturalW >= W) {\n        var h = (W - gap * (row.length - 1)) / sumA;\n        rows.push({ items: row, h: h, full: true });\n        row = [];\n        sumA = 0;\n      }\n    }\n    if (row.length) {\n      var lastH = Math.min(targetH, (W - gap * (row.length - 1)) / Math.max(sumA, 0.5));\n      rows.push({ items: row, h: lastH, full: false });\n    }\n\n    var y = 0;\n    for (var r = 0; r < rows.length; r++) {\n      var rr = rows[r];\n      var hPx = Math.round(rr.h);\n      var x = 0;\n      for (var j = 0; j < rr.items.length; j++) {\n        var it = rr.items[j];\n        var isLast = rr.full && j === rr.items.length - 1;\n        var wPx = isLast ? Math.max(20, W - x) : Math.round(it.a * rr.h);\n        it.tile.style.left = x + \"px\";\n        it.tile.style.top = y + \"px\";\n        it.tile.style.width = wPx + \"px\";\n        it.tile.style.height = hPx + \"px\";\n        x += wPx + gap;\n      }\n      y += hPx + gap;\n    }\n    els.grid.style.height = Math.max(0, y - gap) + \"px\";\n  }\n\n  function appendGridTiles(items, startIndex) {\n    var frag = document.createDocumentFragment();\n    items.forEach(function (im, offset) {\n      var index = startIndex + offset;\n      var btn = document.createElement(\"button\");\n      btn.type = \"button\";\n      btn.className = \"tile\";\n      btn.setAttribute(\"data-id\", im.id);\n      btn.setAttribute(\"data-index\", String(index));\n      btn.setAttribute(\"aria-label\", im.title + \" by \" + handleOf(im.author_handle));\n\n      var img = document.createElement(\"img\");\n      img.src = thumbUrl(im.id);\n      img.alt = im.title;\n      img.loading = index < 24 ? \"eager\" : \"lazy\";\n      img.decoding = \"async\";\n      img.onerror = function () {\n        if (img.src.indexOf(\"/thumb/\") !== -1) img.src = im.media_url;\n      };\n      img.onload = function () {\n        btn.classList.add(\"loaded\");\n        if (!aspects[im.id] && img.naturalWidth && img.naturalHeight) {\n          aspects[im.id] = Math.max(0.35, Math.min(3.2, img.naturalWidth / img.naturalHeight));\n          scheduleLayout();\n        }\n      };\n      if (img.complete) btn.classList.add(\"loaded\");\n\n      var cap = document.createElement(\"span\");\n      cap.className = \"cap\";\n      cap.textContent = handleOf(im.author_handle) + \" · \" + im.post_date;\n\n      btn.appendChild(img);\n      btn.appendChild(cap);\n      btn.addEventListener(\"click\", function () { openLightboxById(im.id); });\n      frag.appendChild(btn);\n    });\n    els.grid.appendChild(frag);\n    scheduleLayout();\n  }\n\n  function showMoreGrid() {\n    if (state.shown >= state.images.length) {\n      els.loadMore.hidden = true;\n      return;\n    }\n    var next = state.images.slice(state.shown, state.shown + state.pageSize);\n    appendGridTiles(next, state.shown);\n    state.shown += next.length;\n    els.loadMore.hidden = state.shown >= state.images.length;\n  }\n\n  /* ---------- Picture Search (CLIP int8 Web Worker) ---------- */\n  var PS = { w: null, ready: false, pending: null, busy: false };\n  function setStatus(text, isErr) {\n    els.status.textContent = text || \"\";\n    els.status.hidden = !text;\n    els.status.style.color = isErr ? \"#b00020\" : \"\";\n  }\n  function ensurePicWorker() {\n    if (PS.w) return PS.w;\n    try {\n      PS.w = new Worker(\"/clip/worker.js\");\n    } catch (e) {\n      setStatus(\"Picture search could not start in this browser.\", true);\n      return null;\n    }\n    setStatus(\"Loading picture search model (first time only)…\");\n    PS.w.onmessage = function (ev) {\n      var m = ev.data;\n      if (m.type === \"progress\") {\n        setStatus(\"Loading picture search… \" + Math.round((m.done / m.total) * 100) + \"%\");\n      } else if (m.type === \"ready\") {\n        PS.ready = true;\n        if (!PS.pending) setStatus(\"Picture search ready. Describe a visual, colour, subject, or medium.\");\n      } else if (m.type === \"result\") {\n        PS.busy = false;\n        PS.ready = true;\n        if (PS.pending && PS.pending !== m.q) {\n          var nextQ = PS.pending;\n          PS.pending = null;\n          runPicSearch(nextQ);\n          return;\n        }\n        PS.pending = null;\n        var scores = m.scores || [];\n        var top = scores[0] || 0;\n        var n = 0;\n        while (n < m.ids.length && (n < 48 || (n < 250 && scores[n] >= top - 0.06))) n++;\n        var matchedIds = m.ids.slice(0, n);\n        state.picQuery = {\n          q: m.q,\n          ids: matchedIds,\n          set: new Set(matchedIds),\n          rank: new Map(matchedIds.map(function (id, k) { return [id, k]; })),\n          ms: m.ms\n        };\n        setStatus(n + \" visual matches · searched locally in \" + m.ms + \" ms\");\n        render();\n      } else if (m.type === \"error\") {\n        PS.busy = false;\n        PS.pending = null;\n        setStatus(\"Picture search error: \" + m.message, true);\n        PS.w.terminate();\n        PS.w = null;\n      }\n    };\n    PS.w.onerror = function () {\n      PS.busy = false;\n      setStatus(\"Picture search failed to load.\", true);\n      PS.w = null;\n    };\n    PS.w.postMessage({ type: \"load\" });\n    return PS.w;\n  }\n\n  function runPicSearch(q) {\n    var w = ensurePicWorker();\n    if (!w) return;\n    if (PS.busy) {\n      PS.pending = q;\n      return;\n    }\n    PS.busy = true;\n    PS.pending = q;\n    if (PS.ready) setStatus(\"Searching pictures…\");\n    w.postMessage({ type: \"query\", q: q, top: 300 });\n  }\n\n  function setQueryMode(mode) {\n    if (state.qMode === mode) return;\n    state.qMode = mode;\n    els.qmWords.setAttribute(\"aria-pressed\", String(mode === \"words\"));\n    els.qmPics.setAttribute(\"aria-pressed\", String(mode === \"pics\"));\n    els.search.value = \"\";\n    state.q = \"\";\n    state.ftsIds = null;\n    state.picQuery = null;\n    setStatus(\"\");\n    els.search.placeholder = mode === \"pics\"\n      ? \"Describe the picture: red poster, monochrome facade, ceramic…\"\n      : \"Search the catalogue\";\n    if (mode === \"pics\") ensurePicWorker();\n    render();\n    els.search.focus();\n  }\n\n  /* ---------- Canvas Renderer (Map, Look, Content, Links) ---------- */\n  var TW = 1.0, TH = 1.25, GAP = 0.08;\n  var SH = { imgs: {}, lo: null };\n  var M = {\n    W: 0, H: 0, dpr: 1,\n    scale: 1, minScale: 0.2, tx: 0, ty: 0,\n    bw: 100, bh: 100,\n    areas: [], tiles: [], dim: null,\n    hover: null, drag: null, moved: false,\n    raf: 0, moving: false, mvT: 0,\n    layoutKey: \"\"\n  };\n  var LK = {\n    idx: null, members: null, memberSet: null,\n    off: 0, nodes: [], fams: [], tileOf: new Map(),\n    sel: null, selSet: null,\n    cloud: new Map(), disp: new Map(), from: null, to: null,\n    t0: 0, raf: 0, order: []\n  };\n\n  function initVisualIndex(data) {\n    VI = data;\n    if (VI.dims) {\n      Object.keys(VI.dims).forEach(function (id) {\n        var wh = VI.dims[id];\n        if (wh && wh[0] && wh[1]) {\n          aspects[id] = Math.max(0.35, Math.min(3.2, wh[0] / wh[1]));\n        }\n      });\n    }\n    if (VI.links) {\n      var L = VI.links;\n      LK.idx = new Map(L.ids.map(function (id, k) { return [id, k]; }));\n      LK.members = L.traits.map(function () { return []; });\n      L.mem.forEach(function (m, k) {\n        m.forEach(function (t, q) { LK.members[t].push([k, L.z[k][q]]); });\n      });\n      LK.members.forEach(function (a) { a.sort(function (x, y) { return y[1] - x[1]; }); });\n      LK.memberSet = LK.members.map(function (a) { return new Set(a.map(function (x) { return L.ids[x[0]]; })); });\n    }\n    // Preload low-res sprite overview immediately\n    if (VI.sprite && VI.sprite.lo) {\n      var lo = new Image();\n      lo.onload = function () { if (isCanvasView()) drawCanvas(); };\n      lo.src = VI.sprite.lo;\n      SH.lo = lo;\n    }\n    scheduleLayout();\n  }\n\n  function getSpriteSheet(si) {\n    if (!VI || !VI.sprite || !VI.sprite.sheets[si]) return null;\n    var im = SH.imgs[si];\n    if (!im) {\n      im = new Image();\n      im.onload = function () { if (isCanvasView()) drawCanvas(); };\n      im.src = VI.sprite.sheets[si];\n      SH.imgs[si] = im;\n    }\n    return im.complete && im.naturalWidth ? im : null;\n  }\n\n  function drawThumb(g, id, x, y, w, h, dark) {\n    var sIdx = VI && VI.slot ? VI.slot[id] : undefined;\n    if (sIdx !== undefined && VI.sprite) {\n      var sp = VI.sprite;\n      var per = sp.cols * sp.rows;\n      var si = Math.floor(sIdx / per);\n      var n = sIdx % per;\n      var cx = n % sp.cols, cy = Math.floor(n / sp.cols);\n      if (w >= 24) {\n        var sheet = getSpriteSheet(si);\n        if (sheet) {\n          g.drawImage(sheet, cx * sp.cw, cy * sp.ch, sp.cw, sp.ch, x, y, w, h);\n          return;\n        }\n      }\n      if (SH.lo && SH.lo.complete && SH.lo.naturalWidth) {\n        g.drawImage(SH.lo, n * sp.lo_cw, si * sp.lo_ch, sp.lo_cw, sp.lo_ch, x, y, w, h);\n        return;\n      }\n    }\n    g.fillStyle = dark ? \"#1a1a1a\" : \"#ececec\";\n    g.fillRect(x, y, w, h);\n  }\n\n  function orientSuffix() {\n    var ratio = M.W / Math.max(1, M.H);\n    if (ratio > 1.25) return \"L\";\n    if (ratio < 0.78) return \"P\";\n    return \"\";\n  }\n\n  function buildCanvasLayout() {\n    if (!VI) return;\n    var areas = [];\n    var tiles = [];\n    var bw = 40, bh = 40;\n\n    if (state.view === \"map\") {\n      var groups = VI.map || [];\n      var pad = 1.1, headH = 2.1, gapX = 2.2, gapY = 2.4;\n      var targetCols = M.W < 700 ? 2 : 4;\n      var colW = [];\n      var rowItems = [];\n      var curRow = [], curW = 0, maxRowW = 46;\n      groups.forEach(function (gr) {\n        var ids = gr[state.mapOrder] || gr.content || gr.newest;\n        var c = gr.c || 6;\n        var r = Math.ceil(ids.length / c);\n        var gw = Math.max(c * TW + pad * 2, 10.5);\n        var gh = r * TH + pad * 2 + headH;\n        if (curRow.length && (curRow.length >= targetCols || curW + gw > maxRowW)) {\n          rowItems.push(curRow);\n          curRow = [];\n          curW = 0;\n        }\n        curRow.push({ gr: gr, ids: ids, c: c, w: gw, h: gh });\n        curW += gw + gapX;\n      });\n      if (curRow.length) rowItems.push(curRow);\n\n      var y = 2;\n      var maxX = 0;\n      rowItems.forEach(function (rlist) {\n        var x = 2, rowH = 0;\n        rlist.forEach(function (item) {\n          areas.push({ name: item.gr.name, count: item.ids.length, x: x, y: y, w: item.w, h: item.h });\n          item.ids.forEach(function (id, k) {\n            var im = state.byId.get(id);\n            if (!im) return;\n            var tx = x + pad + (k % item.c) * TW;\n            var ty = y + pad + headH + Math.floor(k / item.c) * TH;\n            tiles.push({ im: im, x: tx, y: ty });\n          });\n          x += item.w + gapX;\n          if (item.h > rowH) rowH = item.h;\n        });\n        if (x > maxX) maxX = x;\n        y += rowH + gapY;\n      });\n      bw = maxX + 1;\n      bh = y + 1;\n    } else if (state.view === \"look\" || state.view === \"content\") {\n      var baseKey = state.view === \"look\" ? \"look\" : \"lookc\";\n      var f = VI.fields[baseKey + orientSuffix()] || VI.fields[baseKey];\n      if (f) {\n        var c = f.c;\n        f.ids.forEach(function (id, k) {\n          var im = state.byId.get(id);\n          if (!im) return;\n          tiles.push({ im: im, x: 1 + (k % c) * TW, y: 1 + Math.floor(k / c) * TH });\n        });\n        bw = c * TW + 2;\n        bh = Math.ceil(f.ids.length / c) * TH + 2;\n      }\n    } else if (state.view === \"links\" && VI.links) {\n      var L = VI.links;\n      var R3 = L.R[3];\n      var off = Math.ceil(R3 + 8);\n      LK.off = off;\n      LK.tileOf = new Map();\n      L.ids.forEach(function (id, k) {\n        var im = state.byId.get(id);\n        if (!im) return;\n        var t = { im: im, x: L.pos[k][0] + off, y: L.pos[k][1] + off, k: k };\n        tiles.push(t);\n        LK.tileOf.set(k, t);\n      });\n      LK.nodes = L.traits.map(function (t, j) {\n        return { j: j, name: t.name, n: t.n, f: t.family, a: t.angle, x: off + L.R[1] * Math.cos(t.angle), y: off + L.R[1] * Math.sin(t.angle) };\n      });\n      LK.fams = L.families.map(function (f, i) {\n        return { i: i, name: f.name, a: f.angle, x: off + L.R[0] * Math.cos(f.angle), y: off + L.R[0] * Math.sin(f.angle) };\n      });\n      LK.cloud = new Map();\n      LK.disp = new Map();\n      LK.sel = null;\n      LK.selSet = null;\n      updateLinksBar();\n      bw = off * 2;\n      bh = off * 2;\n    }\n\n    M.areas = areas;\n    M.tiles = tiles;\n    M.bw = bw;\n    M.bh = bh;\n  }\n\n  function fitRect(x0, y0, w, h, padFrac) {\n    var pf = padFrac == null ? 0.92 : padFrac;\n    var s = Math.min((M.W * pf) / Math.max(1, w), (M.H * pf) / Math.max(1, h));\n    var tx = (M.W - w * s) / 2 - x0 * s;\n    var ty = (M.H - h * s) / 2 - y0 * s;\n    return { scale: s, tx: tx, ty: ty };\n  }\n\n  function fitCanvas() {\n    var f = fitRect(0, 0, M.bw, M.bh, 0.92);\n    M.scale = f.scale;\n    M.minScale = f.scale * 0.5;\n    M.tx = f.tx;\n    M.ty = f.ty;\n    drawCanvas();\n  }\n\n  function sizeCanvas() {\n    var rect = els.canvasWrap.getBoundingClientRect();\n    M.W = Math.max(100, Math.round(rect.width));\n    M.H = Math.max(100, Math.round(rect.height));\n    M.dpr = Math.min(2, window.devicePixelRatio || 1);\n    els.canvas.width = Math.round(M.W * M.dpr);\n    els.canvas.height = Math.round(M.H * M.dpr);\n  }\n\n  /* ---------- Links selection & cloud animation ---------- */\n  function lkPos(k) {\n    var d = LK.disp.get(k);\n    if (d) return d;\n    var t = LK.tileOf.get(k);\n    return t ? { x: t.x, y: t.y, s: 1 } : null;\n  }\n  function lkCenter(k) {\n    var d = lkPos(k);\n    return d ? { x: d.x + (TW * d.s) / 2, y: d.y + (TH * d.s) / 2 } : { x: 0, y: 0 };\n  }\n  function spiralAround(cx, cy, keys, size, r0, gap) {\n    var out = new Map();\n    var w = TW * size, h = TH * size, cell = (w + gap) * (h + gap);\n    keys.forEach(function (k, i) {\n      var r = r0 + Math.sqrt(((i + 0.6) * cell) / Math.PI) * 1.05;\n      var a = i * 2.39996 + 0.4;\n      out.set(k, { x: cx + r * Math.cos(a) - w / 2, y: cy + r * Math.sin(a) * 0.92 - h / 2, s: size });\n    });\n    return out;\n  }\n  function cloudForPost(k) {\n    var L = VI.links, c = LK.tileOf.get(k);\n    if (!c) return new Map();\n    var cx = c.x + TW / 2, cy = c.y + TH / 2, off = LK.off;\n    var rr = Math.hypot(cx - off, cy - off), want = Math.max(rr, L.R[2] + 9), f = want / (rr || 1);\n    cx = off + (cx - off) * f;\n    cy = off + (cy - off) * f;\n    var out = new Map();\n    var S0 = 5.4, S1 = 3.2;\n    out.set(k, { x: cx - (TW * S0) / 2, y: cy - (TH * S0) / 2, s: S0 });\n    var nn = (L.nn[k] || []).filter(function (q) { return LK.tileOf.has(q); }).slice(0, 8);\n    var r1 = TH * S0 * 0.5 + TH * S1 * 0.62 + 0.8;\n    nn.forEach(function (q, i) {\n      var a = -Math.PI / 2 + (i * 2 * Math.PI) / nn.length;\n      out.set(q, { x: cx + r1 * Math.cos(a) * 1.06 - (TW * S1) / 2, y: cy + r1 * Math.sin(a) - (TH * S1) / 2, s: S1 });\n    });\n    return out;\n  }\n  function cloudForTrait(j) {\n    var L = VI.links, n = LK.nodes[j], off = LK.off;\n    var R = (L.R[1] + L.R[2]) / 2 + 8;\n    var cx = off + R * Math.cos(n.a), cy = off + R * Math.sin(n.a);\n    var keys = LK.members[j].map(function (x) { return x[0]; }).filter(function (q) { return LK.tileOf.has(q); }).slice(0, 28);\n    var out = spiralAround(cx, cy, keys, 2.3, 0, 0.5);\n    out.forEach(function (v) { v.trait = j; });\n    return out;\n  }\n  function animateCloud(target) {\n    var keys = new Set([].concat(Array.from(LK.disp.keys()), Array.from(target.keys())));\n    LK.from = new Map();\n    LK.to = new Map();\n    keys.forEach(function (k) {\n      var t = LK.tileOf.get(k);\n      if (!t) return;\n      var home = { x: t.x, y: t.y, s: 1 };\n      LK.from.set(k, LK.disp.get(k) || home);\n      LK.to.set(k, target.get(k) || home);\n    });\n    LK.cloud = target;\n    LK.order = Array.from(target.keys()).sort(function (a, b) { return target.get(a).s - target.get(b).s; });\n    LK.t0 = performance.now();\n    cancelAnimationFrame(LK.raf);\n    var dur = matchMedia(\"(prefers-reduced-motion: reduce)\").matches ? 1 : 460;\n    function step(now) {\n      var e = Math.min(1, (now - LK.t0) / dur);\n      e = e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2;\n      LK.from.forEach(function (a, k) {\n        var b = LK.to.get(k);\n        LK.disp.set(k, { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, s: a.s + (b.s - a.s) * e, trait: b.trait });\n      });\n      drawCanvasNow();\n      if (e < 1) LK.raf = requestAnimationFrame(step);\n      else {\n        LK.disp = new Map(target);\n        LK.from = LK.to = null;\n        drawCanvasNow();\n      }\n    }\n    LK.raf = requestAnimationFrame(step);\n  }\n  function fitCloud(target) {\n    if (!target.size) { fitCanvas(); return; }\n    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;\n    target.forEach(function (d) {\n      x0 = Math.min(x0, d.x);\n      y0 = Math.min(y0, d.y);\n      x1 = Math.max(x1, d.x + TW * d.s);\n      y1 = Math.max(y1, d.y + TH * d.s);\n    });\n    var f = fitRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4, 0.84);\n    M.scale = f.scale;\n    M.tx = f.tx;\n    M.ty = f.ty;\n  }\n  function linksSelect(sel) {\n    LK.sel = sel;\n    if (!sel) {\n      LK.selSet = null;\n      animateCloud(new Map());\n      fitCanvas();\n    } else if (sel.type === \"post\") {\n      var L = VI.links;\n      var ids = new Set([L.ids[sel.k]].concat((L.nn[sel.k] || []).slice(0, 8).map(function (q) { return L.ids[q]; })));\n      LK.selSet = ids;\n      var cl = cloudForPost(sel.k);\n      animateCloud(cl);\n      fitCloud(cl);\n    } else if (sel.type === \"trait\") {\n      LK.selSet = LK.memberSet[sel.j];\n      var cl2 = cloudForTrait(sel.j);\n      animateCloud(cl2);\n      fitCloud(cl2);\n    }\n    updateLinksBar();\n    drawCanvas();\n  }\n  function updateLinksBar() {\n    if (state.view !== \"links\" || !LK.sel || !VI || !VI.links) {\n      els.linksBar.hidden = true;\n      return;\n    }\n    var L = VI.links;\n    if (LK.sel.type === \"post\") {\n      var im = state.byId.get(L.ids[LK.sel.k]);\n      var tNames = (L.mem[LK.sel.k] || []).map(function (j) { return L.traits[j].name; }).join(\" · \");\n      els.linksBarInfo.textContent = (im ? handleOf(im.author_handle) + \" — \" : \"\") + tNames;\n      els.linksBarOpen.hidden = false;\n      els.linksBarFilter.hidden = true;\n    } else {\n      var tr = L.traits[LK.sel.j];\n      els.linksBarInfo.textContent = tr.name + \" (\" + tr.n + \" works)\";\n      els.linksBarOpen.hidden = true;\n      els.linksBarFilter.hidden = false;\n    }\n    els.linksBar.hidden = false;\n  }\n\n  function drawCanvas() {\n    if (!M.raf) M.raf = requestAnimationFrame(function () { M.raf = 0; drawCanvasNow(); });\n  }\n\n  function drawCanvasNow() {\n    if (!isCanvasView() || !VI) return;\n    var g = els.canvas.getContext(\"2d\");\n    var dark = currentTheme() === \"dark\";\n    var bg = dark ? \"#000000\" : \"#ffffff\";\n    var fg = dark ? \"#ffffff\" : \"#111111\";\n    var muted = dark ? \"#888888\" : \"#666666\";\n    var rule = dark ? \"#242424\" : \"#e5e5e5\";\n    var dimFill = dark ? \"rgba(0,0,0,0.84)\" : \"rgba(255,255,255,0.84)\";\n\n    var s = M.scale, tx = M.tx, ty = M.ty;\n    g.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);\n    g.fillStyle = bg;\n    g.fillRect(0, 0, M.W, M.H);\n\n    var vx0 = -tx / s, vy0 = -ty / s, vx1 = (M.W - tx) / s, vy1 = (M.H - ty) / s;\n\n    // Map group frames & headers\n    if (state.view === \"map\") {\n      g.strokeStyle = rule;\n      g.lineWidth = 1;\n      for (var ai = 0; ai < M.areas.length; ai++) {\n        var a = M.areas[ai];\n        if (a.x > vx1 || a.y > vy1 || a.x + a.w < vx0 || a.y + a.h < vy0) continue;\n        var ax = tx + a.x * s, ay = ty + a.y * s, aw = a.w * s, ah = a.h * s;\n        g.strokeRect(ax, ay, aw, ah);\n        if (s * 1.4 >= 7) {\n          g.fillStyle = fg;\n          g.font = \"400 \" + Math.max(9, Math.min(13, s * 0.95)) + 'px \"DM Mono\", monospace';\n          g.textBaseline = \"top\";\n          g.textAlign = \"left\";\n          g.fillText(a.name.toUpperCase() + \" · \" + a.count, ax + Math.max(6, s * 1.0), ay + Math.max(5, s * 0.7));\n        }\n      }\n    }\n\n    // Links radial guides & connectors (under tiles)\n    if (state.view === \"links\" && VI.links) {\n      var L = VI.links, off = LK.off;\n      var cx0 = tx + off * s, cy0 = ty + off * s;\n      // Subtle guide rings\n      g.strokeStyle = rule;\n      g.lineWidth = 1;\n      [L.R[0], L.R[1], L.R[2]].forEach(function (R) {\n        g.beginPath();\n        g.arc(cx0, cy0, R * s, 0, Math.PI * 2);\n        g.stroke();\n      });\n      // Family -> Trait spokes\n      LK.nodes.forEach(function (nd) {\n        var activeFam = state.linksFamily === -1 || state.linksFamily === nd.f;\n        var activeSel = !LK.sel || (LK.sel.type === \"trait\" && LK.sel.j === nd.j) || (LK.sel.type === \"post\" && L.mem[LK.sel.k].indexOf(nd.j) !== -1);\n        var fam = LK.fams[nd.f];\n        g.strokeStyle = activeFam && activeSel ? (dark ? \"rgba(255,255,255,0.22)\" : \"rgba(17,17,17,0.18)\") : rule;\n        g.lineWidth = activeSel && LK.sel ? 1.2 : 0.7;\n        g.beginPath();\n        g.moveTo(tx + fam.x * s, ty + fam.y * s);\n        g.lineTo(tx + nd.x * s, ty + nd.y * s);\n        g.stroke();\n      });\n      // Dashed connectors when a post is selected\n      if (LK.sel && LK.sel.type === \"post\") {\n        var c0 = lkCenter(LK.sel.k);\n        g.save();\n        g.setLineDash([4, 4]);\n        g.strokeStyle = fg;\n        g.lineWidth = 1.1;\n        (L.nn[LK.sel.k] || []).slice(0, 8).forEach(function (q) {\n          var c1 = lkCenter(q);\n          g.beginPath();\n          g.moveTo(tx + c0.x * s, ty + c0.y * s);\n          g.lineTo(tx + c1.x * s, ty + c1.y * s);\n          g.stroke();\n        });\n        g.restore();\n      }\n    }\n\n    // Draw base tiles\n    var tw = s * TW;\n    var gp = Math.max(tw * GAP, tw > 6 ? 1 : 0);\n    var lkOn = state.view === \"links\" && LK.disp.size > 0;\n    for (var ti = 0; ti < M.tiles.length; ti++) {\n      var t = M.tiles[ti];\n      if (t.x > vx1 || t.y > vy1 || t.x + TW < vx0 || t.y + TH < vy0) continue;\n      if (lkOn && LK.disp.has(t.k)) continue;\n      var x = tx + t.x * s + gp / 2, y = ty + t.y * s + gp / 2;\n      var w = tw - gp, h = TH * s - gp;\n      var faint = (M.dim && !M.dim.has(t.im.id)) ||\n        (state.view === \"links\" && LK.selSet && !LK.selSet.has(t.im.id)) ||\n        (state.view === \"links\" && state.linksFamily !== -1 && VI.links && !VI.links.mem[t.k].some(function (j) { return VI.links.traits[j].family === state.linksFamily; }));\n      drawThumb(g, t.im.id, x, y, w, h, dark);\n      if (faint) {\n        g.fillStyle = dimFill;\n        g.fillRect(x, y, w, h);\n      }\n    }\n\n    // Draw animated Links cloud tiles on top\n    if (lkOn) {\n      LK.order.forEach(function (k) {\n        var d = LK.disp.get(k);\n        var tile = LK.tileOf.get(k);\n        if (!d || !tile) return;\n        var x = tx + d.x * s, y = ty + d.y * s, w = TW * d.s * s, h = TH * d.s * s;\n        drawThumb(g, tile.im.id, x, y, w, h, dark);\n        g.strokeStyle = (LK.sel && LK.sel.type === \"post\" && LK.sel.k === k) ? fg : rule;\n        g.lineWidth = (LK.sel && LK.sel.type === \"post\" && LK.sel.k === k) ? 2 : 1;\n        g.strokeRect(x, y, w, h);\n      });\n    }\n\n    // Links trait & family labels (over tiles)\n    if (state.view === \"links\" && VI.links) {\n      var L2 = VI.links;\n      var fontSize = Math.max(9, Math.min(12, s * 1.15));\n      g.font = \"400 \" + fontSize + 'px \"DM Mono\", monospace';\n      g.textBaseline = \"middle\";\n      LK.nodes.forEach(function (nd) {\n        var nx = tx + nd.x * s, ny = ty + nd.y * s;\n        if (nx < -120 || nx > M.W + 120 || ny < -40 || ny > M.H + 40) return;\n        var isSel = LK.sel && LK.sel.type === \"trait\" && LK.sel.j === nd.j;\n        var isHov = M.hover && M.hover.type === \"trait\" && M.hover.j === nd.j;\n        var inFam = state.linksFamily === -1 || state.linksFamily === nd.f;\n        g.fillStyle = isSel || isHov ? fg : (inFam ? fg : muted);\n        g.beginPath();\n        g.arc(nx, ny, isSel || isHov ? 4.5 : 2.8, 0, Math.PI * 2);\n        g.fill();\n        if (s >= 2.2 || isSel || isHov) {\n          var right = Math.cos(nd.a) >= 0;\n          g.textAlign = right ? \"right\" : \"left\";\n          g.fillStyle = isSel || isHov ? fg : (inFam ? muted : rule);\n          g.fillText(nd.name, nx + (right ? -7 : 7), ny);\n        }\n      });\n      // Family hub labels\n      g.font = \"800 \" + Math.max(9, Math.min(11, s * 1.2)) + 'px \"Unbounded\", sans-serif';\n      g.textAlign = \"center\";\n      LK.fams.forEach(function (fam) {\n        var fx = tx + fam.x * s, fy = ty + fam.y * s;\n        var inFam = state.linksFamily === -1 || state.linksFamily === fam.i;\n        g.fillStyle = inFam ? fg : muted;\n        g.fillText(fam.name.toUpperCase(), fx, fy);\n      });\n    }\n\n    // Hover outline\n    if (M.hover && M.hover.type === \"tile\") {\n      var ht = M.hover.tile;\n      var hd = (state.view === \"links\" && LK.disp.get(ht.k)) || { x: ht.x, y: ht.y, s: 1 };\n      g.strokeStyle = fg;\n      g.lineWidth = 2;\n      g.strokeRect(tx + hd.x * s, ty + hd.y * s, TW * hd.s * s, TH * hd.s * s);\n    }\n  }\n\n  function hitTest(px, py) {\n    var wx = (px - M.tx) / M.scale;\n    var wy = (py - M.ty) / M.scale;\n    // Check Links cloud tiles first (topmost)\n    if (state.view === \"links\" && LK.disp.size) {\n      for (var i = LK.order.length - 1; i >= 0; i--) {\n        var k = LK.order[i];\n        var d = LK.disp.get(k);\n        if (d && wx >= d.x && wx <= d.x + TW * d.s && wy >= d.y && wy <= d.y + TH * d.s) {\n          return { type: \"tile\", tile: LK.tileOf.get(k) };\n        }\n      }\n    }\n    // Check Links trait nodes\n    if (state.view === \"links\" && LK.nodes.length) {\n      var bestN = null, bestD = (14 / M.scale);\n      for (var ni = 0; ni < LK.nodes.length; ni++) {\n        var nd = LK.nodes[ni];\n        var dist = Math.hypot(wx - nd.x, wy - nd.y);\n        if (dist < bestD) { bestD = dist; bestN = nd; }\n      }\n      if (bestN) return { type: \"trait\", j: bestN.j, node: bestN };\n    }\n    // Check base tiles\n    for (var ti = M.tiles.length - 1; ti >= 0; ti--) {\n      var t = M.tiles[ti];\n      if (wx >= t.x && wx <= t.x + TW && wy >= t.y && wy <= t.y + TH) {\n        return { type: \"tile\", tile: t };\n      }\n    }\n    return null;\n  }\n\n  function updateCanvasTip(hit, px, py) {\n    if (!hit) {\n      els.canvasTip.hidden = true;\n      els.canvas.classList.remove(\"pointer\");\n      return;\n    }\n    els.canvas.classList.add(\"pointer\");\n    if (hit.type === \"trait\") {\n      els.canvasTip.innerHTML = '<div class=\"tip-meta\">VISUAL TRAIT · ' + hit.node.n + ' WORKS</div><div class=\"tip-title\">' + escapeHtml(hit.node.name) + \"</div>\";\n    } else {\n      var im = hit.tile.im;\n      els.canvasTip.innerHTML = '<div class=\"tip-meta\">' + escapeHtml(handleOf(im.author_handle)) + \" · \" + escapeHtml(im.post_date) + '</div><div class=\"tip-title\">' + escapeHtml(im.title) + \"</div>\";\n    }\n    els.canvasTip.hidden = false;\n    var left = Math.min(M.W - 270, Math.max(12, px + 14));\n    var top = Math.min(M.H - 72, Math.max(12, py + 14));\n    els.canvasTip.style.left = left + \"px\";\n    els.canvasTip.style.top = top + \"px\";\n  }\n\n  function zoomAt(factor, cx, cy) {\n    var next = Math.max(M.minScale, Math.min(180, M.scale * factor));\n    var k = next / M.scale;\n    M.tx = cx - (cx - M.tx) * k;\n    M.ty = cy - (cy - M.ty) * k;\n    M.scale = next;\n    drawCanvas();\n  }\n\n  function wireCanvas() {\n    var cv = els.canvas;\n    cv.addEventListener(\"pointerdown\", function (e) {\n      cv.setPointerCapture(e.pointerId);\n      M.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: M.tx, ty: M.ty };\n      M.moved = false;\n      cv.classList.add(\"dragging\");\n    });\n    cv.addEventListener(\"pointermove\", function (e) {\n      var rect = cv.getBoundingClientRect();\n      var px = e.clientX - rect.left, py = e.clientY - rect.top;\n      if (M.drag && M.drag.id === e.pointerId) {\n        var dx = e.clientX - M.drag.x, dy = e.clientY - M.drag.y;\n        if (Math.hypot(dx, dy) > 4) M.moved = true;\n        M.tx = M.drag.tx + dx;\n        M.ty = M.drag.ty + dy;\n        els.canvasTip.hidden = true;\n        drawCanvas();\n        return;\n      }\n      var hit = hitTest(px, py);\n      var prevKey = M.hover ? (M.hover.type + \":\" + (M.hover.j != null ? M.hover.j : M.hover.tile.im.id)) : \"\";\n      var nextKey = hit ? (hit.type + \":\" + (hit.j != null ? hit.j : hit.tile.im.id)) : \"\";\n      M.hover = hit;\n      updateCanvasTip(hit, px, py);\n      if (prevKey !== nextKey) drawCanvas();\n    });\n    cv.addEventListener(\"pointerup\", function (e) {\n      if (!M.drag || M.drag.id !== e.pointerId) return;\n      cv.classList.remove(\"dragging\");\n      var wasMoved = M.moved;\n      M.drag = null;\n      if (wasMoved) return;\n      var rect = cv.getBoundingClientRect();\n      var hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);\n      if (!hit) {\n        if (state.view === \"links\" && LK.sel) linksSelect(null);\n        return;\n      }\n      if (hit.type === \"trait\") {\n        linksSelect({ type: \"trait\", j: hit.j });\n      } else if (hit.type === \"tile\") {\n        if (state.view === \"links\") {\n          if (LK.sel && LK.sel.type === \"post\" && LK.sel.k === hit.tile.k) {\n            openLightboxById(hit.tile.im.id);\n          } else {\n            linksSelect({ type: \"post\", k: hit.tile.k });\n          }\n        } else {\n          openLightboxById(hit.tile.im.id);\n        }\n      }\n    });\n    cv.addEventListener(\"pointerleave\", function () {\n      M.hover = null;\n      els.canvasTip.hidden = true;\n      drawCanvas();\n    });\n    cv.addEventListener(\"wheel\", function (e) {\n      e.preventDefault();\n      var rect = cv.getBoundingClientRect();\n      var f = e.deltaY < 0 ? 1.18 : 1 / 1.18;\n      zoomAt(f, e.clientX - rect.left, e.clientY - rect.top);\n    }, { passive: false });\n\n    els.zoomIn.addEventListener(\"click\", function () { zoomAt(1.35, M.W / 2, M.H / 2); });\n    els.zoomOut.addEventListener(\"click\", function () { zoomAt(1 / 1.35, M.W / 2, M.H / 2); });\n    els.zoomFit.addEventListener(\"click\", function () {\n      if (state.view === \"links\" && LK.sel) linksSelect(null);\n      else fitCanvas();\n    });\n    els.linksBarOpen.addEventListener(\"click\", function () {\n      if (LK.sel && LK.sel.type === \"post\" && VI && VI.links) {\n        openLightboxById(VI.links.ids[LK.sel.k]);\n      }\n    });\n    els.linksBarFilter.addEventListener(\"click\", function () {\n      if (LK.sel && LK.sel.type === \"trait\") {\n        state.trait = LK.sel.j;\n        setView(\"grid\");\n      }\n    });\n    els.linksBarClear.addEventListener(\"click\", function () { linksSelect(null); });\n  }\n\n  function renderCanvasView() {\n    els.gridWrap.hidden = true;\n    els.canvasWrap.hidden = false;\n    els.mapOrderCtl.hidden = state.view !== \"map\";\n    els.linksFamCtl.hidden = state.view !== \"links\";\n\n    if (!VI) {\n      els.canvasNote.textContent = \"Loading visual index…\";\n      return;\n    }\n    sizeCanvas();\n    var key = state.view + \":\" + state.mapOrder + \":\" + orientSuffix();\n    if (M.layoutKey !== key) {\n      M.layoutKey = key;\n      buildCanvasLayout();\n      fitCanvas();\n    }\n    M.dim = state.images.length === state.allImages.length ? null : new Set(state.images.map(function (im) { return im.id; }));\n    var matchedText = M.dim ? (state.images.length + \" of \" + state.allImages.length + \" highlighted\") : (state.allImages.length + \" works\");\n    if (state.view === \"map\") els.canvasNote.textContent = \"Map · \" + matchedText + \" · scroll to zoom, drag to pan\";\n    else if (state.view === \"look\") els.canvasNote.textContent = \"Look (colour & form) · \" + matchedText;\n    else if (state.view === \"content\") els.canvasNote.textContent = \"Content (visual similarity) · \" + matchedText;\n    else if (state.view === \"links\") els.canvasNote.textContent = \"Links (37 visual traits) · \" + matchedText + \" · click a tile or trait\";\n    updateLinksBar();\n    drawCanvas();\n  }\n\n  /* ---------- main render ---------- */\n  function render() {\n    state.images = computeFiltered();\n    state.total = state.images.length;\n    updateFilterChrome();\n\n    if (isCanvasView()) {\n      renderCanvasView();\n      return;\n    }\n\n    els.canvasWrap.hidden = true;\n    els.gridWrap.hidden = false;\n    els.grid.innerHTML = \"\";\n    els.grid.style.height = \"0px\";\n    state.shown = 0;\n    els.empty.hidden = state.images.length > 0;\n    if (state.images.length > 0) showMoreGrid();\n  }\n\n  function setView(v) {\n    state.view = v;\n    Array.from(els.views.querySelectorAll(\"button\")).forEach(function (b) {\n      b.setAttribute(\"aria-pressed\", String(b.getAttribute(\"data-view\") === v));\n    });\n    if (v !== \"links\") {\n      LK.sel = null;\n      LK.selSet = null;\n    }\n    M.layoutKey = \"\";\n    render();\n    window.scrollTo({ top: 0 });\n  }\n\n  /* ---------- lightbox ---------- */\n  function openLightboxById(id) {\n    var idx = state.images.findIndex(function (im) { return im.id === id; });\n    if (idx === -1) {\n      var im = state.byId.get(id);\n      if (!im) return;\n      state.images = [im].concat(state.images);\n      idx = 0;\n    }\n    openLightbox(idx);\n  }\n\n  function openLightbox(index) {\n    if (index < 0 || index >= state.images.length) return;\n    state.lightboxIndex = index;\n    var im = state.images[index];\n    els.lbImage.src = im.media_url;\n    els.lbImage.alt = im.title;\n    els.lbTitle.textContent = im.title;\n    els.lbMeta.textContent = handleOf(im.author_handle) + \" · \" + im.post_date;\n    els.lbDesc.textContent = im.visual_description || \"\";\n    els.lbPost.textContent = im.post_text || \"—\";\n    els.lbLink.href = im.post_url;\n    els.lbCount.textContent = (index + 1) + \" / \" + state.images.length;\n    els.lbTags.innerHTML = (im.topic_tags || []).map(function (tag) {\n      return '<button type=\"button\" data-lb-tag=\"' + escapeHtml(tag) + '\">' + escapeHtml(tag) + \"</button>\";\n    }).join(\"\");\n\n    // Traits & Similar look-alikes from visual index\n    var k = LK.idx ? LK.idx.get(im.id) : undefined;\n    if (k !== undefined && VI && VI.links) {\n      var L = VI.links;\n      var trs = L.mem[k] || [];\n      if (trs.length) {\n        els.lbTraitsBlock.hidden = false;\n        els.lbTraits.innerHTML = trs.map(function (j) {\n          return '<button type=\"button\" class=\"lb-trait-btn\" data-lb-trait=\"' + j + '\">' + escapeHtml(L.traits[j].name) + \"</button>\";\n        }).join(\"\");\n      } else {\n        els.lbTraitsBlock.hidden = true;\n      }\n      var simIds = (L.nn[k] || []).slice(0, 6).map(function (q) { return L.ids[q]; }).filter(function (sid) { return state.byId.has(sid); });\n      if (simIds.length) {\n        els.lbSimBlock.hidden = false;\n        els.lbSim.innerHTML = simIds.map(function (sid) {\n          var simIm = state.byId.get(sid);\n          return '<button type=\"button\" class=\"lb-sim-btn\" data-sim-id=\"' + escapeHtml(sid) + '\" title=\"' + escapeHtml(simIm.title) + '\"><img src=\"' + thumbUrl(sid) + '\" alt=\"' + escapeHtml(simIm.title) + '\" loading=\"lazy\"></button>';\n        }).join(\"\");\n      } else {\n        els.lbSimBlock.hidden = true;\n      }\n    } else {\n      els.lbTraitsBlock.hidden = true;\n      els.lbSimBlock.hidden = true;\n    }\n\n    els.lb.hidden = false;\n    els.lb.classList.add(\"open\");\n    els.lb.classList.remove(\"drawer-open\");\n    document.body.style.overflow = \"hidden\";\n  }\n\n  function closeLightbox() {\n    els.lb.classList.remove(\"open\");\n    els.lb.hidden = true;\n    state.lightboxIndex = -1;\n    document.body.style.overflow = \"\";\n  }\n\n  function stepLightbox(delta) {\n    if (state.lightboxIndex < 0 || !state.images.length) return;\n    var next = (state.lightboxIndex + delta + state.images.length) % state.images.length;\n    openLightbox(next);\n  }\n\n  /* ---------- mobile rail ---------- */\n  function openRail() {\n    els.rail.classList.add(\"open\");\n    els.scrim.hidden = false;\n    els.filtersBtn.setAttribute(\"aria-expanded\", \"true\");\n  }\n  function closeRail() {\n    els.rail.classList.remove(\"open\");\n    els.scrim.hidden = true;\n    els.filtersBtn.setAttribute(\"aria-expanded\", \"false\");\n  }\n\n  /* ---------- Words FTS5 search ---------- */\n  var searchTimer = 0;\n  async function runWordsSearch(q) {\n    var seq = ++requestSeq;\n    if (!q) {\n      state.ftsIds = null;\n      setStatus(\"\");\n      render();\n      return;\n    }\n    try {\n      var res = await api(\"/api/images?limit=96&page=1&q=\" + encodeURIComponent(q));\n      if (seq !== requestSeq) return;\n      var ids = new Set((res.images || []).map(function (im) { return im.id; }));\n      state.ftsIds = ids;\n      setStatus(\"\");\n      render();\n    } catch (e) {\n      if (seq !== requestSeq) return;\n      // fallback client-side substring search\n      var low = q.toLowerCase();\n      state.ftsIds = new Set(state.allImages.filter(function (im) {\n        return (im.title + \" \" + im.visual_description + \" \" + im.author_handle + \" \" + (im.post_text || \"\") + \" \" + (im.topic_tags || []).join(\" \")).toLowerCase().indexOf(low) !== -1;\n      }).map(function (im) { return im.id; }));\n      render();\n    }\n  }\n\n\n  /* ---------- Curation: likes, collections, tag editing, layouts ---------- */\n  var LAYOUTS = [\"grid\", \"list\", \"cards\", \"headlines\", \"moodboard\"];\n  var LAYOUT_LABEL = { grid: \"Grid\", list: \"List\", cards: \"Cards\", headlines: \"Headlines\", moodboard: \"Moodboard\" };\n  state.layout = \"grid\";\n  try { var sl = localStorage.getItem(\"cs-layout\"); if (LAYOUTS.indexOf(sl) !== -1) state.layout = sl; } catch (e) {}\n  state.likedOnly = false;\n  state.collection = \"\";\n  state.collections = [];\n  state.railEdit = null; // { id, mode: \"menu\" | \"rename\" | \"delete\" }\n  state.newCollOpen = false;\n\n  var HEART_SVG = '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 20.2 4.6 12.9a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l.9.9.9-.9a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z\"/></svg>';\n  var PLUS_SVG = '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M4 7.5A1.5 1.5 0 0 1 5.5 6H10l2 2h6.5A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z\"/><path d=\"M12 10.5v5M9.5 13h5\"/></svg>';\n\n  Object.assign(els, {\n    viewBtn: $(\"view-btn\"), viewMenu: $(\"view-menu\"),\n    libraryList: $(\"library-list\"), collList: $(\"collection-list\"), collNewBtn: $(\"coll-new-btn\"), collNew: $(\"coll-new\"),\n    lbLike: $(\"lb-like\"), lbTagMsg: $(\"lb-tag-msg\"), lbTagInput: $(\"lb-tag-input\"), lbTagSugg: $(\"lb-tag-sugg\"), lbTagForm: $(\"lb-tag-form\"),\n    lbColls: $(\"lb-colls\"), lbCollMsg: $(\"lb-coll-msg\"), lbCollForm: $(\"lb-coll-form\"), lbCollInput: $(\"lb-coll-input\"), lbRemoveColl: $(\"lb-remove-coll\"),\n    collPop: $(\"coll-pop\")\n  });\n\n  async function apiSend(path, method, body) {\n    var opts = { method: method, credentials: \"same-origin\", headers: {} };\n    if (body !== undefined) { opts.headers[\"content-type\"] = \"application/json\"; opts.body = JSON.stringify(body); }\n    var response = await fetch(path, opts);\n    if (response.status === 401) { window.location.reload(); throw new Error(\"Unauthorized\"); }\n    var data = null;\n    try { data = await response.json(); } catch (e) { data = null; }\n    if (!response.ok) {\n      var err = new Error((data && data.error) || (\"Request failed (\" + response.status + \")\"));\n      err.status = response.status;\n      throw err;\n    }\n    return data || {};\n  }\n\n  function collsOf(im) { if (!Array.isArray(im.collection_ids)) im.collection_ids = []; return im.collection_ids; }\n  function collById(id) { for (var i = 0; i < state.collections.length; i++) if (state.collections[i].id === id) return state.collections[i]; return null; }\n  function recountCollections() {\n    var counts = {};\n    state.allImages.forEach(function (im) { collsOf(im).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; }); });\n    state.collections.forEach(function (c) { c.image_count = counts[c.id] || 0; });\n  }\n  function likedCount() { var n = 0; state.allImages.forEach(function (im) { if (im.liked) n++; }); return n; }\n  function normTag(t) { return String(t == null ? \"\" : t).trim().replace(/\\s+/g, \" \").toLowerCase(); }\n\n  function likeBtnHtml(im, cls) {\n    var on = !!im.liked;\n    return '<button type=\"button\" class=\"ic like-btn ' + (cls || \"\") + '\" data-like=\"' + escapeHtml(im.id) + '\" aria-pressed=\"' + on + '\" aria-label=\"' + (on ? \"Unlike\" : \"Like\") + '\" title=\"' + (on ? \"Unlike\" : \"Like\") + '\">' + HEART_SVG + \"</button>\";\n  }\n  function collBtnHtml(im) {\n    var n = collsOf(im).length;\n    return '<button type=\"button\" class=\"coll-btn' + (n ? \" in-coll\" : \"\") + '\" data-coll-for=\"' + escapeHtml(im.id) + '\" aria-haspopup=\"dialog\" aria-expanded=\"false\" aria-label=\"Add to collection\" title=\"Add to collection\">' + PLUS_SVG + (n ? '<span class=\"cn\">' + n + \"</span>\" : \"\") + \"</button>\";\n  }\n  function toolsHtml(im) {\n    return '<span class=\"tile-tools\">' + likeBtnHtml(im) + collBtnHtml(im) + \"</span>\";\n  }\n  function tagsHtml(im, withAdd) {\n    var tags = im.topic_tags || [];\n    var shown = tags.slice(0, 3);\n    var html = shown.map(function (t) { return '<button type=\"button\" class=\"row-tag\" data-row-tag=\"' + escapeHtml(t) + '\">' + escapeHtml(t) + \"</button>\"; }).join(\"\");\n    if (tags.length > shown.length) html += '<span class=\"row-tag\" style=\"cursor:default\">+' + (tags.length - shown.length) + \"</span>\";\n    if (withAdd) html += '<button type=\"button\" class=\"tag-add-btn\" data-tag-add=\"' + escapeHtml(im.id) + '\">+ Tag</button>';\n    return html;\n  }\n  function makeImg(im, index) {\n    var img = document.createElement(\"img\");\n    img.src = thumbUrl(im.id);\n    img.alt = im.title || \"\";\n    img.loading = index < 24 ? \"eager\" : \"lazy\";\n    img.decoding = \"async\";\n    img.onerror = function () { if (img.src.indexOf(\"/thumb/\") !== -1) img.src = im.media_url; };\n    return img;\n  }\n  function htmlToEl(html) { var t = document.createElement(\"template\"); t.innerHTML = html.trim(); return t.content.firstElementChild; }\n  function wireOpen(root, id) {\n    Array.from(root.querySelectorAll(\"[data-open]\")).forEach(function (b) {\n      b.addEventListener(\"click\", function () { openLightboxById(id); });\n    });\n  }\n\n  function buildItem(im, index) {\n    var lay = state.layout;\n    var id = escapeHtml(im.id);\n    var title = escapeHtml(im.title || \"Untitled\");\n    var author = escapeHtml(handleOf(im.author_handle));\n    var date = escapeHtml(im.post_date || \"\");\n    var el;\n    if (lay === \"list\") {\n      el = htmlToEl('<article class=\"lrow\" data-id=\"' + id + '\">' +\n        '<button type=\"button\" class=\"lrow-thumb\" data-open aria-label=\"Open ' + title + '\"></button>' +\n        '<div class=\"lrow-main\"><button type=\"button\" class=\"row-title\" data-open>' + title + '</button><p class=\"row-desc\">' + escapeHtml(im.visual_description || \"\") + \"</p></div>\" +\n        '<div class=\"row-tags\">' + tagsHtml(im, true) + \"</div>\" +\n        '<span class=\"row-author\">' + author + \"</span>\" +\n        '<span class=\"row-date\">' + date + \"</span>\" +\n        '<span class=\"row-acts\">' + likeBtnHtml(im) + collBtnHtml(im) + \"</span></article>\");\n      el.querySelector(\".lrow-thumb\").appendChild(makeImg(im, index));\n    } else if (lay === \"cards\") {\n      el = htmlToEl('<article class=\"card\" data-id=\"' + id + '\">' +\n        '<button type=\"button\" class=\"crow-thumb\" data-open aria-label=\"Open ' + title + '\"></button>' +\n        '<div class=\"card-body\"><button type=\"button\" class=\"row-title card-title\" data-open>' + title + \"</button>\" +\n        '<p class=\"card-desc\">' + escapeHtml(im.visual_description || \"\") + \"</p>\" +\n        '<div class=\"row-tags\">' + tagsHtml(im, true) + \"</div>\" +\n        '<div class=\"card-foot\"><span class=\"row-author\">' + author + \" · \" + date + '</span><span class=\"row-acts\">' + likeBtnHtml(im) + collBtnHtml(im) + \"</span></div></div></article>\");\n      el.querySelector(\".crow-thumb\").appendChild(makeImg(im, index));\n    } else if (lay === \"headlines\") {\n      el = htmlToEl('<article class=\"hrow\" data-id=\"' + id + '\">' +\n        '<button type=\"button\" class=\"hrow-thumb\" data-open aria-label=\"Open ' + title + '\"></button>' +\n        '<button type=\"button\" class=\"row-title\" data-open>' + title + \"</button>\" +\n        '<div class=\"row-tags\">' + tagsHtml(im, false) + \"</div>\" +\n        '<span class=\"row-meta\">' + author + \" · \" + date + \"</span>\" +\n        '<span class=\"row-acts\">' + likeBtnHtml(im) + collBtnHtml(im) + \"</span></article>\");\n      el.querySelector(\".hrow-thumb\").appendChild(makeImg(im, index));\n    } else if (lay === \"moodboard\") {\n      el = htmlToEl('<figure class=\"mb-item\" data-id=\"' + id + '\"><button type=\"button\" class=\"mb-open\" data-open aria-label=\"Open ' + title + '\"></button>' + toolsHtml(im) + \"</figure>\");\n      var mimg = makeImg(im, index);\n      el.insertBefore(mimg, el.firstChild);\n    } else {\n      el = document.createElement(\"div\");\n      el.className = \"tile\";\n      el.setAttribute(\"data-id\", im.id);\n      el.setAttribute(\"role\", \"button\");\n      el.setAttribute(\"tabindex\", \"0\");\n      el.setAttribute(\"aria-label\", (im.title || \"\") + \" by \" + handleOf(im.author_handle));\n      var img = makeImg(im, index);\n      img.onload = function () {\n        el.classList.add(\"loaded\");\n        if (!aspects[im.id] && img.naturalWidth && img.naturalHeight) {\n          aspects[im.id] = Math.max(0.35, Math.min(3.2, img.naturalWidth / img.naturalHeight));\n          scheduleLayout();\n        }\n      };\n      if (img.complete) el.classList.add(\"loaded\");\n      var cap = document.createElement(\"span\");\n      cap.className = \"cap\";\n      cap.textContent = handleOf(im.author_handle) + \" · \" + im.post_date;\n      el.appendChild(img);\n      el.appendChild(cap);\n      el.insertAdjacentHTML(\"beforeend\", toolsHtml(im));\n      el.addEventListener(\"click\", function (e) { if (!e.target.closest(\".tile-tools\")) openLightboxById(im.id); });\n      el.addEventListener(\"keydown\", function (e) {\n        if ((e.key === \"Enter\" || e.key === \" \") && e.target === el) { e.preventDefault(); openLightboxById(im.id); }\n      });\n    }\n    if (lay === \"moodboard\") {\n      el.addEventListener(\"click\", function (e) { if (!e.target.closest(\".tile-tools\")) openLightboxById(im.id); });\n    } else if (lay !== \"grid\") {\n      wireOpen(el, im.id);\n    }\n    syncItemFlags(el, im);\n    return el;\n  }\n\n  function syncItemFlags(el, im) {\n    el.classList.toggle(\"is-liked\", !!im.liked);\n    el.classList.toggle(\"in-coll\", collsOf(im).length > 0);\n  }\n\n  function refreshItemDom(id) {\n    var im = state.byId.get(id);\n    if (!im) return;\n    Array.from(els.grid.querySelectorAll('[data-id=\"' + cssEscape(id) + '\"]')).forEach(function (el) {\n      syncItemFlags(el, im);\n      Array.from(el.querySelectorAll(\"[data-like]\")).forEach(function (b) {\n        b.setAttribute(\"aria-pressed\", String(!!im.liked));\n        b.setAttribute(\"aria-label\", im.liked ? \"Unlike\" : \"Like\");\n        b.setAttribute(\"title\", im.liked ? \"Unlike\" : \"Like\");\n      });\n      Array.from(el.querySelectorAll(\"[data-coll-for]\")).forEach(function (b) {\n        var n = collsOf(im).length;\n        b.classList.toggle(\"in-coll\", n > 0);\n        var cn = b.querySelector(\".cn\");\n        if (n && !cn) b.insertAdjacentHTML(\"beforeend\", '<span class=\"cn\">' + n + \"</span>\");\n        else if (n && cn) cn.textContent = String(n);\n        else if (!n && cn) cn.remove();\n      });\n    });\n    if (state.lightboxIndex >= 0 && state.images[state.lightboxIndex] && state.images[state.lightboxIndex].id === id) syncLightboxCuration(im);\n  }\n  function cssEscape(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/\"/g, '\\\\\"'); }\n\n  function refreshRowTags(id) {\n    var im = state.byId.get(id);\n    if (!im) return;\n    Array.from(els.grid.querySelectorAll('[data-id=\"' + cssEscape(id) + '\"]')).forEach(function (el) {\n      var box = el.querySelector(\".row-tags\");\n      if (!box) return;\n      var withAdd = !!box.querySelector(\"[data-tag-add]\") || !!box.querySelector(\".inline-tag-form\") || el.classList.contains(\"lrow\") || el.classList.contains(\"card\");\n      box.innerHTML = tagsHtml(im, withAdd && state.layout !== \"headlines\");\n      var f = el.querySelector(\".inline-tag-form\"), er = el.querySelector(\".inline-err\");\n      if (f) f.remove(); if (er) er.remove();\n    });\n  }\n\n  /* layout override of tile append + layout */\n  appendGridTiles = function (items, startIndex) {\n    var frag = document.createDocumentFragment();\n    items.forEach(function (im, offset) { frag.appendChild(buildItem(im, startIndex + offset)); });\n    els.grid.appendChild(frag);\n    scheduleLayout();\n  };\n  var baseLayoutGrid = layoutGrid;\n  layoutGrid = function () {\n    if (state.layout !== \"grid\") { els.grid.style.height = \"\"; return; }\n    baseLayoutGrid();\n  };\n  function applyLayoutClass() {\n    LAYOUTS.forEach(function (l) { els.grid.classList.toggle(\"lay-\" + l, l === state.layout); });\n    if (state.layout !== \"grid\") els.grid.style.height = \"\";\n    if (els.viewBtn) els.viewBtn.textContent = LAYOUT_LABEL[state.layout];\n    if (els.viewMenu) Array.from(els.viewMenu.querySelectorAll(\"button[data-layout]\")).forEach(function (b) {\n      b.setAttribute(\"aria-checked\", String(b.getAttribute(\"data-layout\") === state.layout));\n    });\n  }\n  function setLayout(l) {\n    if (LAYOUTS.indexOf(l) === -1) return;\n    state.layout = l;\n    try { localStorage.setItem(\"cs-layout\", l); } catch (e) {}\n    applyLayoutClass();\n    if (state.view !== \"grid\") setView(\"grid\");\n    else { render(); window.scrollTo({ top: 0 }); }\n  }\n\n  /* ---------- likes ---------- */\n  var likeBusy = {};\n  async function toggleLike(id, force) {\n    var im = state.byId.get(id);\n    if (!im || likeBusy[id]) return;\n    var want = typeof force === \"boolean\" ? force : !im.liked;\n    var prev = !!im.liked, prevAt = im.liked_at;\n    im.liked = want;\n    likeBusy[id] = true;\n    refreshItemDom(id);\n    renderLibrary();\n    try {\n      var res = await apiSend(\"/api/images/\" + encodeURIComponent(id) + \"/like\", \"POST\", { liked: want });\n      im.liked = !!res.liked;\n      im.liked_at = res.liked_at || null;\n      setLbMsg(\"\");\n    } catch (e) {\n      im.liked = prev; im.liked_at = prevAt;\n      setLbMsg(\"Could not save like: \" + e.message);\n    }\n    likeBusy[id] = false;\n    refreshItemDom(id);\n    renderLibrary();\n    if (state.likedOnly && !im.liked) renderKeepScroll();\n  }\n  function renderKeepScroll() {\n    var y = window.scrollY;\n    render();\n    window.scrollTo({ top: y });\n  }\n  function setLbMsg(text, which) {\n    var el = which === \"coll\" ? els.lbCollMsg : els.lbTagMsg;\n    if (el) el.textContent = text || \"\";\n  }\n\n  /* ---------- library & collections rail ---------- */\n  function renderLibrary() {\n    if (!els.libraryList) return;\n    var all = !state.likedOnly && !state.collection;\n    els.libraryList.innerHTML =\n      '<button class=\"rail-row\" type=\"button\" data-lib=\"all\" aria-pressed=\"' + all + '\"><span class=\"t\">All</span><span class=\"n\">' + state.allImages.length + \"</span></button>\" +\n      '<button class=\"rail-row\" type=\"button\" data-lib=\"liked\" aria-pressed=\"' + state.likedOnly + '\"><span class=\"t\">♥ Liked</span><span class=\"n\">' + likedCount() + \"</span></button>\";\n  }\n  function renderCollections() {\n    if (!els.collList) return;\n    recountCollections();\n    if (!state.collections.length) {\n      els.collList.innerHTML = '<p class=\"rail-empty\">No collections yet.</p>';\n    } else {\n      els.collList.innerHTML = state.collections.map(function (c) {\n        var active = state.collection === c.id;\n        var edit = state.railEdit && state.railEdit.id === c.id ? state.railEdit.mode : \"\";\n        var cid = escapeHtml(c.id);\n        var html = '<div class=\"coll-item' + (active ? \" active\" : \"\") + '\" data-coll-item=\"' + cid + '\"><div class=\"coll-line\">' +\n          '<button class=\"rail-row\" type=\"button\" data-coll=\"' + cid + '\" aria-pressed=\"' + active + '\"><span class=\"t\">' + escapeHtml(c.name) + '</span><span class=\"n\">' + (c.image_count || 0) + \"</span></button>\" +\n          '<button class=\"coll-menu-btn\" type=\"button\" data-coll-menu=\"' + cid + '\" aria-label=\"Collection options\" aria-expanded=\"' + (edit ? \"true\" : \"false\") + '\">⋯</button></div>';\n        if (edit === \"menu\") {\n          html += '<div class=\"coll-edit\"><div class=\"acts\"><button class=\"mini-link\" type=\"button\" data-coll-rename=\"' + cid + '\">Rename</button><button class=\"mini-link danger\" type=\"button\" data-coll-del=\"' + cid + '\">Delete</button><button class=\"mini-link muted\" type=\"button\" data-coll-cancel>Close</button></div></div>';\n        } else if (edit === \"rename\") {\n          html += '<form class=\"coll-edit\" data-coll-rename-form=\"' + cid + '\"><input class=\"mini-input\" name=\"name\" maxlength=\"80\" value=\"' + escapeHtml(c.name) + '\" aria-label=\"Collection name\" autocomplete=\"off\"><div class=\"acts\"><button class=\"mini-link\" type=\"submit\">Save</button><button class=\"mini-link muted\" type=\"button\" data-coll-cancel>Cancel</button></div><span class=\"inline-err\"></span></form>';\n        } else if (edit === \"delete\") {\n          html += '<div class=\"coll-edit\"><p class=\"confirm-txt\">Delete “' + escapeHtml(c.name) + '”? Its images stay in the catalogue.</p><div class=\"acts\"><button class=\"mini-link danger\" type=\"button\" data-coll-del-yes=\"' + cid + '\">Delete</button><button class=\"mini-link muted\" type=\"button\" data-coll-cancel>Cancel</button></div><span class=\"inline-err\"></span></div>';\n        }\n        return html + \"</div>\";\n      }).join(\"\");\n    }\n    if (els.collNew) els.collNew.hidden = !state.newCollOpen;\n  }\n  function sortCollections() {\n    state.collections.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: \"base\" }); });\n  }\n  async function createCollection(name) {\n    var res = await apiSend(\"/api/collections\", \"POST\", { name: name });\n    var c = res.collection;\n    state.collections.push(c);\n    sortCollections();\n    return c;\n  }\n\n  /* ---------- collection popover ---------- */\n  var popFor = null, popAnchor = null;\n  function renderPop() {\n    if (!popFor) return;\n    var im = state.byId.get(popFor);\n    if (!im) return closePop();\n    var list = els.collPop.querySelector(\".coll-pop-list\");\n    var ids = collsOf(im);\n    recountCollections();\n    list.innerHTML = state.collections.length ? state.collections.map(function (c) {\n      var on = ids.indexOf(c.id) !== -1;\n      return '<button type=\"button\" class=\"coll-check\" role=\"checkbox\" aria-checked=\"' + on + '\" data-pop-coll=\"' + escapeHtml(c.id) + '\"><span class=\"box\"></span><span class=\"nm\">' + escapeHtml(c.name) + '</span><span class=\"n\">' + (c.image_count || 0) + \"</span></button>\";\n    }).join(\"\") : '<p class=\"coll-pop-empty\">No collections yet. Create one below.</p>';\n  }\n  function openPop(id, anchor) {\n    popFor = id; popAnchor = anchor;\n    els.collPop.hidden = false;\n    els.collPop.querySelector(\".inline-err\").textContent = \"\";\n    els.collPop.querySelector(\"input\").value = \"\";\n    renderPop();\n    var r = anchor.getBoundingClientRect();\n    var w = els.collPop.offsetWidth, h = els.collPop.offsetHeight;\n    var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);\n    var top = r.bottom + 6;\n    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);\n    els.collPop.style.left = left + \"px\";\n    els.collPop.style.top = top + \"px\";\n    anchor.setAttribute(\"aria-expanded\", \"true\");\n  }\n  function closePop() {\n    if (popAnchor) popAnchor.setAttribute(\"aria-expanded\", \"false\");\n    popFor = null; popAnchor = null;\n    if (els.collPop) els.collPop.hidden = true;\n  }\n  async function setMembership(imageId, collId, on) {\n    var im = state.byId.get(imageId);\n    if (!im) return;\n    var ids = collsOf(im);\n    var has = ids.indexOf(collId) !== -1;\n    if (on === has) return;\n    if (on) ids.push(collId); else ids.splice(ids.indexOf(collId), 1);\n    refreshItemDom(imageId);\n    try {\n      if (on) await apiSend(\"/api/collections/\" + encodeURIComponent(collId) + \"/items\", \"POST\", { image_id: imageId });\n      else await apiSend(\"/api/collections/\" + encodeURIComponent(collId) + \"/items/\" + encodeURIComponent(imageId), \"DELETE\");\n      setLbMsg(\"\", \"coll\");\n    } catch (e) {\n      var k = ids.indexOf(collId);\n      if (on && k !== -1) ids.splice(k, 1);\n      if (!on && k === -1) ids.push(collId);\n      throw e;\n    } finally {\n      refreshItemDom(imageId);\n      renderCollections();\n      renderPop();\n    }\n  }\n\n  /* ---------- tags ---------- */\n  function recomputeTags() {\n    var counts = {};\n    state.allImages.forEach(function (im) {\n      var seen = {};\n      (im.topic_tags || []).forEach(function (t) { if (seen[t]) return; seen[t] = 1; counts[t] = (counts[t] || 0) + 1; });\n    });\n    state.allTags = Object.keys(counts).map(function (t) { return { tag: t, count: counts[t] }; })\n      .sort(function (a, b) { return b.count - a.count || a.tag.localeCompare(b.tag, undefined, { sensitivity: \"base\" }); });\n    // drop filters on tags that no longer exist\n    var existing = {};\n    state.allTags.forEach(function (r) { existing[r.tag] = 1; });\n    state.tags = state.tags.filter(function (t) { return existing[t]; });\n    renderTags();\n  }\n  async function saveTags(id, payload) {\n    var im = state.byId.get(id);\n    if (!im) throw new Error(\"Image not found\");\n    var res = await apiSend(\"/api/images/\" + encodeURIComponent(id) + \"/tags\", \"PATCH\", payload);\n    im.topic_tags = res.topic_tags || [];\n    recomputeTags();\n    refreshRowTags(id);\n    if (state.lightboxIndex >= 0 && state.images[state.lightboxIndex] && state.images[state.lightboxIndex].id === id) renderLbTags(im);\n    render();\n    return im.topic_tags;\n  }\n  function splitTags(v) { return String(v || \"\").split(\",\").map(normTag).filter(Boolean); }\n  function renderLbTags(im) {\n    els.lbTags.innerHTML = (im.topic_tags || []).map(function (tag) {\n      return '<span class=\"lb-tag\"><button type=\"button\" data-lb-tag=\"' + escapeHtml(tag) + '\">' + escapeHtml(tag) + '</button><button type=\"button\" class=\"rm\" data-lb-tag-rm=\"' + escapeHtml(tag) + '\" aria-label=\"Remove tag ' + escapeHtml(tag) + '\" title=\"Remove tag\">×</button></span>';\n    }).join(\"\") || '<span class=\"row-tag\" style=\"cursor:default\">No tags</span>';\n  }\n  function currentLbImage() { return state.lightboxIndex >= 0 ? state.images[state.lightboxIndex] : null; }\n  function renderSuggestions() {\n    var v = normTag(els.lbTagInput.value.split(\",\").pop());\n    var im = currentLbImage();\n    if (!v || !im) { els.lbTagSugg.innerHTML = \"\"; return; }\n    var have = (im.topic_tags || []).map(normTag);\n    var matches = state.allTags.filter(function (r) { return normTag(r.tag).indexOf(v) !== -1 && have.indexOf(normTag(r.tag)) === -1; }).slice(0, 8);\n    els.lbTagSugg.innerHTML = matches.map(function (r) { return '<button type=\"button\" data-sugg=\"' + escapeHtml(r.tag) + '\">' + escapeHtml(r.tag) + \"</button>\"; }).join(\"\");\n  }\n  async function addLbTags(raw) {\n    var im = currentLbImage();\n    if (!im) return;\n    var add = splitTags(raw);\n    if (!add.length) return;\n    var tooLong = add.filter(function (t) { return t.length > 40; })[0];\n    if (tooLong) { setLbMsg(\"Tags must be 40 characters or fewer.\"); return; }\n    try {\n      await saveTags(im.id, { add: add });\n      els.lbTagInput.value = \"\";\n      els.lbTagSugg.innerHTML = \"\";\n      setLbMsg(\"\");\n    } catch (e) { setLbMsg(\"Could not add tag: \" + e.message); }\n  }\n\n  /* ---------- lightbox curation sync ---------- */\n  function sourceLabel(url) {\n    var host = \"\";\n    try { host = new URL(url, window.location.href).hostname.toLowerCase(); } catch (e) { host = \"\"; }\n    if (/(^|\\.)instagram\\.com$/.test(host)) return \"View on Instagram ↗\";\n    if (/(^|\\.)(x|twitter)\\.com$/.test(host)) return \"View on X ↗\";\n    return \"View source ↗\";\n  }\n  function renderLbColls(im) {\n    var ids = collsOf(im);\n    recountCollections();\n    els.lbColls.innerHTML = state.collections.length ? state.collections.map(function (c) {\n      var on = ids.indexOf(c.id) !== -1;\n      return '<button type=\"button\" class=\"coll-check\" role=\"checkbox\" aria-checked=\"' + on + '\" data-lb-coll=\"' + escapeHtml(c.id) + '\"><span class=\"box\"></span><span class=\"nm\">' + escapeHtml(c.name) + '</span><span class=\"n\">' + (c.image_count || 0) + \"</span></button>\";\n    }).join(\"\") : '<p class=\"coll-pop-empty\">No collections yet.</p>';\n    var inActive = state.collection && ids.indexOf(state.collection) !== -1;\n    els.lbRemoveColl.hidden = !inActive;\n    if (inActive) { var c = collById(state.collection); els.lbRemoveColl.textContent = \"Remove from “\" + (c ? c.name : \"collection\") + \"”\"; }\n  }\n  function syncLightboxCuration(im) {\n    els.lbLike.setAttribute(\"aria-pressed\", String(!!im.liked));\n    els.lbLike.querySelector(\".lbl-t\").textContent = im.liked ? \"Liked\" : \"Like\";\n    renderLbColls(im);\n  }\n  var baseOpenLightbox = openLightbox;\n  openLightbox = function (index) {\n    var prevId = currentLbImage() ? currentLbImage().id : null;\n    baseOpenLightbox(index);\n    var im = currentLbImage();\n    if (!im) return;\n    renderLbTags(im);\n    syncLightboxCuration(im);\n    els.lbLink.textContent = sourceLabel(im.post_url);\n    if (prevId !== im.id) {\n      setLbMsg(\"\"); setLbMsg(\"\", \"coll\");\n      els.lbTagInput.value = \"\"; els.lbTagSugg.innerHTML = \"\";\n      els.lbCollInput.value = \"\";\n    }\n  };\n\n  /* ---------- filter integration ---------- */\n  var baseComputeFiltered = computeFiltered;\n  computeFiltered = function () {\n    var list = baseComputeFiltered();\n    if (state.likedOnly) list = list.filter(function (im) { return !!im.liked; });\n    if (state.collection) list = list.filter(function (im) { return collsOf(im).indexOf(state.collection) !== -1; });\n    return list;\n  };\n  var baseUpdateFilterChrome = updateFilterChrome;\n  updateFilterChrome = function () {\n    baseUpdateFilterChrome();\n    var extra = [];\n    if (state.likedOnly) extra.push('<button class=\"active-chip\" type=\"button\" data-clear=\"liked\">Liked ×</button>');\n    if (state.collection) {\n      var c = collById(state.collection);\n      extra.push('<button class=\"active-chip\" type=\"button\" data-clear=\"collection\">Collection: ' + escapeHtml(c ? c.name : \"—\") + \" ×</button>\");\n    }\n    if (extra.length) {\n      els.activeItems.insertAdjacentHTML(\"afterbegin\", extra.join(\"\"));\n      els.activeBar.hidden = false;\n      var count = state.tags.length + (state.author ? 1 : 0) + (state.year ? 1 : 0) + (state.q ? 1 : 0) + (state.picQuery ? 1 : 0) + (state.trait !== null ? 1 : 0) + extra.length;\n      els.clear.hidden = false;\n      els.filtersBadge.hidden = false;\n      els.filtersBadge.textContent = String(count);\n    }\n    renderLibrary();\n  };\n  var baseClearAllFilters = clearAllFilters;\n  clearAllFilters = function () {\n    state.likedOnly = false;\n    state.collection = \"\";\n    baseClearAllFilters();\n    renderCollections();\n  };\n  var baseRender = render;\n  render = function () {\n    applyLayoutClass();\n    baseRender();\n  };\n\n  /* ---------- wiring: curation ---------- */\n  els.grid.addEventListener(\"click\", function (e) {\n    var like = e.target.closest(\"[data-like]\");\n    if (like) { e.stopPropagation(); toggleLike(like.getAttribute(\"data-like\")); return; }\n    var cb = e.target.closest(\"[data-coll-for]\");\n    if (cb) {\n      e.stopPropagation();\n      var id = cb.getAttribute(\"data-coll-for\");\n      if (popFor === id && popAnchor === cb) closePop(); else openPop(id, cb);\n      return;\n    }\n    var rt = e.target.closest(\"[data-row-tag]\");\n    if (rt) {\n      var tag = rt.getAttribute(\"data-row-tag\");\n      if (state.tags.indexOf(tag) === -1) state.tags.push(tag);\n      renderTags(); render();\n      return;\n    }\n    var ta = e.target.closest(\"[data-tag-add]\");\n    if (ta) {\n      var row = ta.closest(\"[data-id]\");\n      var existing = row.querySelector(\".inline-tag-form\");\n      if (existing) { existing.remove(); var er0 = row.querySelector(\".inline-err\"); if (er0) er0.remove(); return; }\n      var form = htmlToEl('<form class=\"inline-tag-form\" data-inline-tag=\"' + escapeHtml(ta.getAttribute(\"data-tag-add\")) + '\"><input type=\"text\" list=\"tag-options\" placeholder=\"Add tag, comma separated\" aria-label=\"Add tag\" autocomplete=\"off\"><button class=\"mini-link\" type=\"submit\">Add</button><button class=\"mini-link muted\" type=\"button\" data-inline-cancel>Cancel</button></form>');\n      var errEl = htmlToEl('<span class=\"inline-err\"></span>');\n      var host = row.classList.contains(\"card\") ? row.querySelector(\".card-body\") : row;\n      if (row.classList.contains(\"lrow\")) { host = row.querySelector(\".lrow-main\"); }\n      host.appendChild(form); host.appendChild(errEl);\n      form.querySelector(\"input\").focus();\n    }\n  });\n  els.grid.addEventListener(\"click\", function (e) {\n    if (e.target.closest(\"[data-inline-cancel]\")) {\n      var row = e.target.closest(\"[data-id]\");\n      var f = row.querySelector(\".inline-tag-form\"), er = row.querySelector(\".inline-err\");\n      if (f) f.remove(); if (er) er.remove();\n    }\n  });\n  els.grid.addEventListener(\"submit\", async function (e) {\n    var form = e.target.closest(\"[data-inline-tag]\");\n    if (!form) return;\n    e.preventDefault();\n    var id = form.getAttribute(\"data-inline-tag\");\n    var add = splitTags(form.querySelector(\"input\").value);\n    var row = form.closest(\"[data-id]\");\n    var errEl = row.querySelector(\".inline-err\");\n    if (!add.length) return;\n    if (add.some(function (t) { return t.length > 40; })) { if (errEl) errEl.textContent = \"Tags must be 40 characters or fewer.\"; return; }\n    try { await saveTags(id, { add: add }); }\n    catch (err) { if (errEl) errEl.textContent = \"Could not add tag: \" + err.message; }\n  });\n\n  if (els.libraryList) els.libraryList.addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-lib]\");\n    if (!b) return;\n    var lib = b.getAttribute(\"data-lib\");\n    if (lib === \"all\") { state.likedOnly = false; state.collection = \"\"; }\n    else state.likedOnly = !state.likedOnly;\n    renderCollections();\n    render();\n  });\n\n  if (els.collNewBtn) els.collNewBtn.addEventListener(\"click\", function () {\n    state.newCollOpen = !state.newCollOpen;\n    els.collNew.hidden = !state.newCollOpen;\n    els.collNew.querySelector(\".inline-err\").textContent = \"\";\n    if (state.newCollOpen) els.collNew.querySelector(\"input\").focus();\n  });\n  if (els.collNew) {\n    els.collNew.addEventListener(\"submit\", async function (e) {\n      e.preventDefault();\n      var input = els.collNew.querySelector(\"input\");\n      var errEl = els.collNew.querySelector(\".inline-err\");\n      errEl.textContent = \"\";\n      try {\n        await createCollection(input.value);\n        input.value = \"\";\n        state.newCollOpen = false;\n        renderCollections();\n      } catch (err) { errEl.textContent = err.message; }\n    });\n    els.collNew.addEventListener(\"click\", function (e) {\n      if (e.target.closest(\"[data-new-cancel]\")) { state.newCollOpen = false; els.collNew.hidden = true; }\n    });\n  }\n  if (els.collList) {\n    els.collList.addEventListener(\"click\", async function (e) {\n      var b;\n      if ((b = e.target.closest(\"[data-coll]\"))) {\n        var id = b.getAttribute(\"data-coll\");\n        state.collection = state.collection === id ? \"\" : id;\n        state.railEdit = null;\n        renderCollections(); render();\n        return;\n      }\n      if ((b = e.target.closest(\"[data-coll-menu]\"))) {\n        var mid = b.getAttribute(\"data-coll-menu\");\n        state.railEdit = state.railEdit && state.railEdit.id === mid ? null : { id: mid, mode: \"menu\" };\n        renderCollections();\n        return;\n      }\n      if ((b = e.target.closest(\"[data-coll-rename]\"))) { state.railEdit = { id: b.getAttribute(\"data-coll-rename\"), mode: \"rename\" }; renderCollections(); var inp = els.collList.querySelector(\"[data-coll-rename-form] input\"); if (inp) { inp.focus(); inp.select(); } return; }\n      if ((b = e.target.closest(\"[data-coll-del]\"))) { state.railEdit = { id: b.getAttribute(\"data-coll-del\"), mode: \"delete\" }; renderCollections(); return; }\n      if (e.target.closest(\"[data-coll-cancel]\")) { state.railEdit = null; renderCollections(); return; }\n      if ((b = e.target.closest(\"[data-coll-del-yes]\"))) {\n        var did = b.getAttribute(\"data-coll-del-yes\");\n        try {\n          await apiSend(\"/api/collections/\" + encodeURIComponent(did), \"DELETE\");\n          state.collections = state.collections.filter(function (c) { return c.id !== did; });\n          state.allImages.forEach(function (im) { var ids = collsOf(im); var k = ids.indexOf(did); if (k !== -1) ids.splice(k, 1); });\n          if (state.collection === did) state.collection = \"\";\n          state.railEdit = null;\n          renderCollections(); render();\n          state.images.forEach(function () {});\n          Array.from(els.grid.querySelectorAll(\"[data-id]\")).forEach(function (el) { var im = state.byId.get(el.getAttribute(\"data-id\")); if (im) refreshItemDom(im.id); });\n        } catch (err) {\n          var box = b.closest(\".coll-edit\"); var er = box && box.querySelector(\".inline-err\");\n          if (er) er.textContent = \"Could not delete: \" + err.message;\n        }\n      }\n    });\n    els.collList.addEventListener(\"submit\", async function (e) {\n      var form = e.target.closest(\"[data-coll-rename-form]\");\n      if (!form) return;\n      e.preventDefault();\n      var rid = form.getAttribute(\"data-coll-rename-form\");\n      var er = form.querySelector(\".inline-err\");\n      try {\n        var res = await apiSend(\"/api/collections/\" + encodeURIComponent(rid), \"PATCH\", { name: form.querySelector(\"input\").value });\n        var c = collById(rid);\n        if (c) { c.name = res.collection.name; c.description = res.collection.description; }\n        sortCollections();\n        state.railEdit = null;\n        renderCollections();\n        updateFilterChrome();\n      } catch (err) { er.textContent = err.message; }\n    });\n  }\n\n  els.activeItems.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button\");\n    if (!btn) return;\n    var c = btn.getAttribute(\"data-clear\");\n    if (c === \"liked\") { state.likedOnly = false; render(); }\n    else if (c === \"collection\") { state.collection = \"\"; renderCollections(); render(); }\n  });\n\n  /* popover wiring */\n  if (els.collPop) {\n    els.collPop.addEventListener(\"click\", async function (e) {\n      if (e.target.closest(\"[data-pop-close]\")) { closePop(); return; }\n      var b = e.target.closest(\"[data-pop-coll]\");\n      if (!b || !popFor) return;\n      var on = b.getAttribute(\"aria-checked\") !== \"true\";\n      try { await setMembership(popFor, b.getAttribute(\"data-pop-coll\"), on); if (state.collection) renderKeepScroll(); }\n      catch (err) { els.collPop.querySelector(\".inline-err\").textContent = \"Could not update: \" + err.message; }\n    });\n    els.collPop.querySelector(\"form\").addEventListener(\"submit\", async function (e) {\n      e.preventDefault();\n      if (!popFor) return;\n      var input = els.collPop.querySelector(\"input\");\n      var errEl = els.collPop.querySelector(\".inline-err\");\n      errEl.textContent = \"\";\n      try {\n        var c = await createCollection(input.value);\n        input.value = \"\";\n        await setMembership(popFor, c.id, true);\n        renderCollections();\n        renderPop();\n      } catch (err) { errEl.textContent = err.message; }\n    });\n    document.addEventListener(\"click\", function (e) {\n      if (popFor && !e.target.closest(\"#coll-pop\") && !e.target.closest(\"[data-coll-for]\")) closePop();\n    });\n    window.addEventListener(\"scroll\", function () { if (popFor) closePop(); }, { passive: true });\n    window.addEventListener(\"resize\", function () { if (popFor) closePop(); });\n  }\n\n  /* view menu */\n  if (els.viewBtn) {\n    els.viewBtn.addEventListener(\"click\", function () {\n      var open = !els.viewMenu.hidden;\n      els.viewMenu.hidden = open;\n      els.viewBtn.setAttribute(\"aria-expanded\", String(!open));\n      if (!els.sortMenu.hidden) { els.sortMenu.hidden = true; els.sortBtn.setAttribute(\"aria-expanded\", \"false\"); }\n    });\n    els.viewMenu.addEventListener(\"click\", function (e) {\n      var b = e.target.closest(\"button[data-layout]\");\n      if (!b) return;\n      els.viewMenu.hidden = true;\n      els.viewBtn.setAttribute(\"aria-expanded\", \"false\");\n      setLayout(b.getAttribute(\"data-layout\"));\n    });\n    document.addEventListener(\"click\", function (e) {\n      if (!els.viewMenu.hidden && !e.target.closest(\".viewwrap\")) { els.viewMenu.hidden = true; els.viewBtn.setAttribute(\"aria-expanded\", \"false\"); }\n    });\n  }\n\n  /* lightbox wiring */\n  els.lbLike.addEventListener(\"click\", function () { var im = currentLbImage(); if (im) toggleLike(im.id); });\n  els.lbTags.addEventListener(\"click\", async function (e) {\n    var rm = e.target.closest(\"[data-lb-tag-rm]\");\n    if (!rm) return;\n    e.stopPropagation();\n    var im = currentLbImage();\n    if (!im) return;\n    try { await saveTags(im.id, { remove: [rm.getAttribute(\"data-lb-tag-rm\")] }); setLbMsg(\"\"); }\n    catch (err) { setLbMsg(\"Could not remove tag: \" + err.message); }\n  }, true);\n  els.lbTagForm.addEventListener(\"submit\", function (e) { e.preventDefault(); addLbTags(els.lbTagInput.value); });\n  els.lbTagInput.addEventListener(\"input\", renderSuggestions);\n  els.lbTagSugg.addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"[data-sugg]\");\n    if (!b) return;\n    var parts = els.lbTagInput.value.split(\",\");\n    parts[parts.length - 1] = b.getAttribute(\"data-sugg\");\n    addLbTags(parts.join(\",\"));\n  });\n  els.lbColls.addEventListener(\"click\", async function (e) {\n    var b = e.target.closest(\"[data-lb-coll]\");\n    var im = currentLbImage();\n    if (!b || !im) return;\n    var on = b.getAttribute(\"aria-checked\") !== \"true\";\n    try { await setMembership(im.id, b.getAttribute(\"data-lb-coll\"), on); if (state.collection) renderKeepScroll(); }\n    catch (err) { setLbMsg(\"Could not update collection: \" + err.message, \"coll\"); }\n  });\n  els.lbCollForm.addEventListener(\"submit\", async function (e) {\n    e.preventDefault();\n    var im = currentLbImage();\n    if (!im) return;\n    setLbMsg(\"\", \"coll\");\n    try {\n      var c = await createCollection(els.lbCollInput.value);\n      els.lbCollInput.value = \"\";\n      await setMembership(im.id, c.id, true);\n      renderCollections();\n    } catch (err) { setLbMsg(err.message, \"coll\"); renderLbColls(im); }\n  });\n  els.lbRemoveColl.addEventListener(\"click\", async function () {\n    var im = currentLbImage();\n    if (!im || !state.collection) return;\n    try { await setMembership(im.id, state.collection, false); renderKeepScroll(); }\n    catch (err) { setLbMsg(\"Could not remove from collection: \" + err.message, \"coll\"); }\n  });\n\n  document.addEventListener(\"keydown\", function (event) {\n    if (event.key === \"Escape\") {\n      if (popFor) closePop();\n      if (els.viewMenu && !els.viewMenu.hidden) { els.viewMenu.hidden = true; els.viewBtn.setAttribute(\"aria-expanded\", \"false\"); }\n    }\n    if (!els.lb.classList.contains(\"open\")) return;\n    var t = event.target;\n    var typing = t && (t.tagName === \"INPUT\" || t.tagName === \"TEXTAREA\" || t.tagName === \"SELECT\" || t.isContentEditable);\n    if (!typing && (event.key === \"l\" || event.key === \"L\") && !event.metaKey && !event.ctrlKey && !event.altKey) {\n      var im = currentLbImage();\n      if (im) { event.preventDefault(); toggleLike(im.id); }\n    }\n  });\n\n  /* ---------- wiring ---------- */\n  els.views.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-view]\");\n    if (!btn) return;\n    setView(btn.getAttribute(\"data-view\"));\n  });\n\n  els.qmWords.addEventListener(\"click\", function () { setQueryMode(\"words\"); });\n  els.qmPics.addEventListener(\"click\", function () { setQueryMode(\"pics\"); });\n\n  els.search.addEventListener(\"input\", function () {\n    clearTimeout(searchTimer);\n    var v = els.search.value.trim();\n    if (state.qMode === \"pics\") {\n      if (!v) {\n        state.picQuery = null;\n        setStatus(\"\");\n        render();\n        return;\n      }\n      searchTimer = setTimeout(function () { runPicSearch(v); }, 550);\n    } else {\n      state.q = v;\n      searchTimer = setTimeout(function () { runWordsSearch(v); }, 180);\n    }\n  });\n  els.search.addEventListener(\"keydown\", function (e) {\n    if (e.key === \"Enter\" && state.qMode === \"pics\") {\n      clearTimeout(searchTimer);\n      var v = els.search.value.trim();\n      if (v) runPicSearch(v);\n    }\n    if (e.key === \"Escape\") {\n      els.search.value = \"\";\n      state.q = \"\";\n      state.ftsIds = null;\n      state.picQuery = null;\n      setStatus(\"\");\n      els.search.blur();\n      render();\n    }\n  });\n\n  els.mapOrderCtl.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-mord]\");\n    if (!btn) return;\n    state.mapOrder = btn.getAttribute(\"data-mord\");\n    Array.from(els.mapOrderCtl.querySelectorAll(\"button\")).forEach(function (b) {\n      b.setAttribute(\"aria-pressed\", String(b === btn));\n    });\n    M.layoutKey = \"\";\n    renderCanvasView();\n  });\n\n  els.linksFamCtl.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-fam]\");\n    if (!btn) return;\n    state.linksFamily = Number(btn.getAttribute(\"data-fam\"));\n    Array.from(els.linksFamCtl.querySelectorAll(\"button\")).forEach(function (b) {\n      b.setAttribute(\"aria-pressed\", String(b === btn));\n    });\n    drawCanvas();\n  });\n\n  els.sortBtn.addEventListener(\"click\", function () {\n    var open = !els.sortMenu.hidden;\n    els.sortMenu.hidden = open;\n    els.sortBtn.setAttribute(\"aria-expanded\", String(!open));\n  });\n  els.sortMenu.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-sort]\");\n    if (!btn) return;\n    var s = btn.getAttribute(\"data-sort\");\n    state.sort = s;\n    if (s === \"shuffle\") state.shuffleSeed = 1 + Math.floor(Math.random() * 1e6);\n    els.sortBtn.textContent = btn.textContent;\n    Array.from(els.sortMenu.querySelectorAll(\"button\")).forEach(function (b) {\n      b.setAttribute(\"aria-checked\", String(b === btn));\n    });\n    els.sortMenu.hidden = true;\n    els.sortBtn.setAttribute(\"aria-expanded\", \"false\");\n    render();\n  });\n  document.addEventListener(\"click\", function (e) {\n    if (!els.sortMenu.hidden && !e.target.closest(\".sortwrap\")) {\n      els.sortMenu.hidden = true;\n      els.sortBtn.setAttribute(\"aria-expanded\", \"false\");\n    }\n  });\n\n  els.tagList.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-tag]\");\n    if (!btn) return;\n    var tag = btn.getAttribute(\"data-tag\");\n    var idx = state.tags.indexOf(tag);\n    if (idx === -1) state.tags.push(tag);\n    else state.tags.splice(idx, 1);\n    renderTags();\n    render();\n  });\n  els.tagMore.addEventListener(\"click\", function () {\n    state.showAllTags = !state.showAllTags;\n    renderTags();\n  });\n  els.modeAnd.addEventListener(\"click\", function () {\n    state.tagMode = \"and\";\n    els.modeAnd.setAttribute(\"aria-pressed\", \"true\");\n    els.modeOr.setAttribute(\"aria-pressed\", \"false\");\n    if (state.tags.length > 1) render();\n  });\n  els.modeOr.addEventListener(\"click\", function () {\n    state.tagMode = \"or\";\n    els.modeOr.setAttribute(\"aria-pressed\", \"true\");\n    els.modeAnd.setAttribute(\"aria-pressed\", \"false\");\n    if (state.tags.length > 1) render();\n  });\n\n  els.yearList.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-year]\");\n    if (!btn) return;\n    state.year = btn.getAttribute(\"data-year\");\n    renderYears();\n    render();\n  });\n\n  els.authorFind.addEventListener(\"input\", function () {\n    state.authorFind = els.authorFind.value;\n    renderAuthors();\n  });\n  els.authorList.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-author]\");\n    if (!btn) return;\n    state.author = btn.getAttribute(\"data-author\");\n    renderAuthors();\n    render();\n  });\n\n  function clearAllFilters() {\n    state.q = \"\";\n    state.ftsIds = null;\n    state.picQuery = null;\n    state.author = \"\";\n    state.year = \"\";\n    state.trait = null;\n    state.tags = [];\n    els.search.value = \"\";\n    setStatus(\"\");\n    renderTags();\n    renderYears();\n    renderAuthors();\n    render();\n  }\n  els.clear.addEventListener(\"click\", clearAllFilters);\n\n  els.activeItems.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button\");\n    if (!btn) return;\n    var c = btn.getAttribute(\"data-clear\");\n    var ct = btn.getAttribute(\"data-clear-tag\");\n    if (c === \"q\") { state.q = \"\"; state.ftsIds = null; els.search.value = \"\"; }\n    else if (c === \"pic\") { state.picQuery = null; els.search.value = \"\"; setStatus(\"\"); }\n    else if (c === \"trait\") { state.trait = null; }\n    else if (c === \"year\") { state.year = \"\"; renderYears(); }\n    else if (c === \"author\") { state.author = \"\"; renderAuthors(); }\n    else if (ct) {\n      var idx = state.tags.indexOf(ct);\n      if (idx !== -1) state.tags.splice(idx, 1);\n      renderTags();\n    }\n    render();\n  });\n\n  els.theme.addEventListener(\"click\", function () {\n    setTheme(currentTheme() === \"dark\" ? \"light\" : \"dark\");\n  });\n  els.signOut.addEventListener(\"click\", async function () {\n    await fetch(\"/api/auth/logout\", { method: \"POST\", credentials: \"same-origin\" });\n    window.location.reload();\n  });\n\n  els.filtersBtn.addEventListener(\"click\", openRail);\n  els.railClose.addEventListener(\"click\", closeRail);\n  els.scrim.addEventListener(\"click\", closeRail);\n  els.loadMore.addEventListener(\"click\", showMoreGrid);\n\n  els.lbClose.addEventListener(\"click\", closeLightbox);\n  els.lbPrev.addEventListener(\"click\", function () { stepLightbox(-1); });\n  els.lbNext.addEventListener(\"click\", function () { stepLightbox(1); });\n  els.lbSheet.addEventListener(\"click\", function () { els.lb.classList.toggle(\"drawer-open\"); });\n  els.lb.addEventListener(\"click\", function (e) {\n    if (e.target === els.lb || e.target.classList.contains(\"lb-stage\")) closeLightbox();\n  });\n  els.lbTags.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-lb-tag]\");\n    if (!btn) return;\n    var tag = btn.getAttribute(\"data-lb-tag\");\n    if (state.tags.indexOf(tag) === -1) state.tags.push(tag);\n    closeLightbox();\n    renderTags();\n    render();\n  });\n  els.lbSim.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-sim-id]\");\n    if (!btn) return;\n    openLightboxById(btn.getAttribute(\"data-sim-id\"));\n  });\n  els.lbTraits.addEventListener(\"click\", function (e) {\n    var btn = e.target.closest(\"button[data-lb-trait]\");\n    if (!btn) return;\n    var j = Number(btn.getAttribute(\"data-lb-trait\"));\n    closeLightbox();\n    setView(\"links\");\n    setTimeout(function () { if (VI && VI.links) linksSelect({ type: \"trait\", j: j }); }, 60);\n  });\n\n  document.addEventListener(\"keydown\", function (event) {\n    var lbOpen = els.lb.classList.contains(\"open\");\n    if (lbOpen) {\n      if (event.key === \"Escape\") closeLightbox();\n      if (event.key === \"ArrowLeft\") stepLightbox(-1);\n      if (event.key === \"ArrowRight\") stepLightbox(1);\n      return;\n    }\n    if (event.key === \"Escape\") {\n      if (els.rail.classList.contains(\"open\")) closeRail();\n      if (!els.sortMenu.hidden) els.sortMenu.hidden = true;\n      if (state.view === \"links\" && LK.sel) linksSelect(null);\n    }\n    var tag = (event.target && event.target.tagName) || \"\";\n    if (event.key === \"/\" && tag !== \"INPUT\" && tag !== \"TEXTAREA\" && tag !== \"SELECT\") {\n      event.preventDefault();\n      els.search.focus();\n      els.search.select();\n    }\n  });\n\n  if (\"ResizeObserver\" in window) {\n    new ResizeObserver(function () {\n      if (isCanvasView()) {\n        sizeCanvas();\n        drawCanvas();\n      } else {\n        scheduleLayout();\n      }\n    }).observe(els.grid);\n    new ResizeObserver(function () {\n      if (isCanvasView()) {\n        sizeCanvas();\n        drawCanvas();\n      }\n    }).observe(els.canvasWrap);\n  } else {\n    window.addEventListener(\"resize\", function () {\n      if (isCanvasView()) { sizeCanvas(); drawCanvas(); }\n      else scheduleLayout();\n    });\n  }\n\n  if (\"IntersectionObserver\" in window) {\n    new IntersectionObserver(function (entries) {\n      if (entries[0] && entries[0].isIntersecting && !isCanvasView() && state.shown < state.images.length) {\n        showMoreGrid();\n      }\n    }, { rootMargin: \"800px 0px\" }).observe(els.sentinel);\n  }\n\n  var topBar = document.querySelector(\".top\");\n  function syncTop() {\n    if (topBar) document.documentElement.style.setProperty(\"--topH\", topBar.offsetHeight + \"px\");\n  }\n  syncTop();\n  if (\"ResizeObserver\" in window && topBar) new ResizeObserver(syncTop).observe(topBar);\n  window.addEventListener(\"resize\", syncTop);\n\n  wireCanvas();\n\n  /* ---------- boot ---------- */\n  Promise.all([\n    api(\"/api/catalogue\"),\n    api(\"/api/tags\"),\n    api(\"/api/authors\"),\n    api(\"/api/years\"),\n    api(\"/visual/index.json\").catch(function () { return null; })\n  ]).then(function (results) {\n    var cat = results[0], tRes = results[1], aRes = results[2], yRes = results[3], vRes = results[4];\n    state.allImages = cat.images || [];\n    state.catalogueTotal = state.allImages.length;\n    state.byId = new Map(state.allImages.map(function (im) { return [im.id, im]; }));\n    state.allTags = tRes.tags || [];\n    state.allAuthors = aRes.authors || [];\n    state.allYears = yRes.years || [];\n    state.collections = cat.collections || [];\n    state.allImages.forEach(function (im) { im.liked = !!im.liked; if (!Array.isArray(im.collection_ids)) im.collection_ids = []; });\n    if (vRes) initVisualIndex(vRes);\n    renderTags();\n    renderYears();\n    renderAuthors();\n    renderCollections();\n    setStatus(\"\");\n    render();\n  }).catch(function () {\n    setStatus(\"Could not load the catalogue.\", true);\n  });\n})();\n";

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
        <p class="login-kicker">Private archive</p>
        <h1 class="wordmark">Contact<br>Sheet</h1>
        <p class="login-copy">A catalogue of images saved from X. Enter the gallery passphrase to continue.</p>
        <form id="login-form">
          <label class="sr-only" for="username">Archive</label>
          <input id="username" name="username" type="text" value="contact-sheet" autocomplete="username" hidden>
          <label for="passphrase">Passphrase</label>
          <input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required>
          <button type="submit">Sign in</button>
          <p class="login-error" id="login-error" role="alert"></p>
        </form>
      </section>
    </main>`,
    `document.getElementById("login-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      var error = document.getElementById("login-error");
      error.textContent = "";
      var passphrase = document.getElementById("passphrase").value;
      var response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ passphrase: passphrase })
      });
      if (!response.ok) {
        error.textContent = "The passphrase was not accepted.";
        return;
      }
      window.location.reload();
    });`
  );
}
function renderGalleryPage() {
  return shell(
    "Contact Sheet",
    `<header class="top">
      <div class="brand">
        <h1 class="wordmark">Contact Sheet</h1>
        <span class="count" id="count-badge"></span>
      </div>
      <nav class="views" id="view-switch" aria-label="View">
        <button type="button" data-view="grid" aria-pressed="true">Grid</button>
        <button type="button" data-view="map" aria-pressed="false">Map</button>
        <button type="button" data-view="look" aria-pressed="false">Look</button>
        <button type="button" data-view="content" aria-pressed="false">Content</button>
        <button type="button" data-view="links" aria-pressed="false">Links</button>
      </nav>
      <div class="search">
        <div class="qmode" role="group" aria-label="Search mode">
          <button type="button" id="qm-words" aria-pressed="true">Words</button>
          <button type="button" id="qm-pics" aria-pressed="false">Pictures</button>
        </div>
        <label class="sr-only" for="search">Search</label>
        <input id="search" type="search" placeholder="Search the catalogue" autocomplete="off" spellcheck="false">
        <kbd class="kbd" aria-hidden="true">/</kbd>
      </div>
      <div class="top-actions">
        <div class="sortwrap viewwrap">
          <span class="lbl" aria-hidden="true">View</span>
          <button class="sortb" id="view-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="View layout">Grid</button>
          <div class="sortmenu" id="view-menu" role="menu" hidden>
            <button type="button" role="menuitemradio" data-layout="grid" aria-checked="true">Grid</button>
            <button type="button" role="menuitemradio" data-layout="list" aria-checked="false">List</button>
            <button type="button" role="menuitemradio" data-layout="cards" aria-checked="false">Cards</button>
            <button type="button" role="menuitemradio" data-layout="headlines" aria-checked="false">Headlines</button>
            <button type="button" role="menuitemradio" data-layout="moodboard" aria-checked="false">Moodboard</button>
          </div>
        </div>
        <div class="sortwrap">
          <span class="lbl" aria-hidden="true">Sort</span>
          <button class="sortb" id="sort-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Sort">Newest</button>
          <div class="sortmenu" id="sort-menu" role="menu" hidden>
            <button type="button" role="menuitemradio" data-sort="newest" aria-checked="true">Newest</button>
            <button type="button" role="menuitemradio" data-sort="oldest" aria-checked="false">Oldest</button>
            <button type="button" role="menuitemradio" data-sort="author" aria-checked="false">Author</button>
            <button type="button" role="menuitemradio" data-sort="shuffle" aria-checked="false">Shuffle</button>
          </div>
        </div>
        <button class="filters-btn" id="filters-btn" type="button" aria-controls="rail" aria-expanded="false">Filters<span class="badge" id="filters-badge" hidden>0</span></button>
        <button class="ctl" id="theme-toggle" type="button">Dark</button>
        <button class="ctl" id="sign-out" type="button">Sign out</button>
      </div>
    </header>
    <div class="layout">
      <aside class="rail" id="rail" aria-label="Filters">
        <div class="rail-head"><span>Filters</span><button class="ctl" id="rail-close" type="button" aria-label="Close filters">Close \xD7</button></div>
        <section class="rail-lib">
          <div class="rail-title"><h2>Library</h2></div>
          <div class="rail-list" id="library-list"></div>
        </section>
        <section class="rail-colls">
          <div class="rail-title">
            <h2>Collections</h2>
            <div class="mode"><button type="button" id="coll-new-btn">+ New</button></div>
          </div>
          <form class="coll-new" id="coll-new" hidden>
            <input class="mini-input" name="name" maxlength="80" placeholder="Collection name" aria-label="New collection name" autocomplete="off">
            <div class="acts"><button class="mini-link" type="submit">Create</button><button class="mini-link muted" type="button" data-new-cancel>Cancel</button></div>
            <span class="inline-err"></span>
          </form>
          <div class="rail-list" id="collection-list"></div>
        </section>
        <section>
          <div class="rail-title">
            <h2>Tags</h2>
            <div class="mode" role="group" aria-label="Tag match mode">
              <button type="button" id="mode-or" aria-pressed="false">Or</button>
              <button type="button" id="mode-and" aria-pressed="true">And</button>
            </div>
          </div>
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
        <div class="active-bar" id="active-bar" hidden>
          <div class="active-items" id="active-items" style="display:contents"></div>
          <span class="showing" id="showing"></span>
        </div>
        <p class="status-line" id="status-line">Loading catalogue\u2026</p>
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
        <button class="lb-btn lb-prev" id="lightbox-prev" type="button" aria-label="Previous">\u2190</button>
        <img id="lightbox-image" alt="">
        <button class="lb-btn lb-next" id="lightbox-next" type="button" aria-label="Next">\u2192</button>
        <button class="lb-btn lb-close" id="lightbox-close" type="button" aria-label="Close">\xD7</button>
      </div>
      <aside class="lb-drawer" aria-label="Image details">
        <button class="lb-drawer-toggle" id="lb-sheet-toggle" type="button">Details</button>
        <div class="lb-drawer-body" id="lb-drawer-body">
        <button class="lb-like" id="lb-like" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.2 4.6 12.9a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l.9.9.9-.9a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z"/></svg><span class="lbl-t">Like</span><kbd aria-hidden="true">L</kbd></button>
        <h2 id="lightbox-title"></h2>
        <p class="lb-meta" id="lightbox-meta"></p>
        <p class="lb-desc" id="lightbox-desc"></p>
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
    <datalist id="tag-options"></datalist>`,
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
        return handleCatalogue(env);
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
        const curated = await routeCuration(request, env, pathname);
        if (curated) return curated;
        return notFound();
      }
      return html(renderLoginPage(), 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error(JSON.stringify({ message: "unhandled error", error: message, path: pathname }));
      return json({ error: "Internal server error" }, 500);
    }
  }
};
export {
  index_default as default
};
