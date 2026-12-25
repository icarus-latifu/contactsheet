// Shared validation for the private importer and Worker. Preserve archival text
// exactly. Prompt composition operates on a copy, never on the source record.
export const REFERENCE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS image_references (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('atlas','upload','post')),
    atlas_id TEXT UNIQUE,
    source TEXT NOT NULL DEFAULT '',
    source_collection TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    image_count INTEGER NOT NULL DEFAULT 1,
    sref TEXT NOT NULL DEFAULT '',
    profile TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS saved_prompts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    draft TEXT NOT NULL CHECK(json_valid(draft)),
    updated_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_catalogue_order ON images(post_date DESC, created_at DESC, id DESC)"
];

export const REFERENCE_FIELDS = `r.kind, r.atlas_id, r.source, r.source_collection,
  r.category, r.image_count, r.sref, r.profile, r.prompt, r.notes`;

export const MAX_ATLAS_BATCH = 20;
export const MAX_PREVIEW_BYTES = 256 * 1024;
export const MAX_PROMPT_REFS = 24;
export class InputError extends Error {}

function string(value, label, max, required = false) {
  if (value == null) value = "";
  if (typeof value !== "string" || (required && !value.trim()) || value.includes("\0")) {
    throw new InputError(`Invalid ${label}`);
  }
  if (value.length > max) throw new InputError(`${label} exceeds ${max} characters`);
  return value;
}

function externalLink(input) {
  const link = string(input, "Source link", 2048).trim();
  if (!link) return "";
  try {
    const url = new URL(link);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return link;
  } catch { /* fall through */ }
  throw new InputError("Use a full http or https source link without credentials");
}

export function parseMetadata(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InputError("Expected metadata");
  return {
    title: string(input.title, "Title", 300, true).trim(),
    source: string(input.source, "Source", 160).trim(),
    category: string(input.category, "Category", 120).trim(),
    sourceUrl: externalLink(input.sourceUrl),
    notes: string(input.notes, "Notes", 4000),
    sref: string(input.sref, "Style references", 4096),
    profile: string(input.profile, "Profiles", 1024),
    prompt: string(input.prompt, "Prompt", 8000)
  };
}

export function parseAtlas(input) {
  const meta = parseMetadata(input);
  if (!/^[\w-]{1,100}$/.test(string(input.id, "Atlas ID", 100, true))) throw new InputError("Invalid Atlas ID");
  if (!meta.source || !meta.category) throw new InputError("Each reference needs a source and category");
  if (!Number.isSafeInteger(input.imageCount) || input.imageCount < 1) throw new InputError("Invalid source image count");
  if (!Array.isArray(input.tags) || input.tags.length > 60 || input.tags.some(tag =>
      typeof tag !== "string" || !tag.trim() || tag.length > 40)) throw new InputError("Invalid Atlas tags");
  return {
    ...meta, id: "atlas-" + input.id, atlasId: input.id, kind: "atlas",
    imageCount: input.imageCount, collection: string(input.collection, "Source collection", 300),
    tags: [...new Set(input.tags.map(tag => tag.trim().replace(/\s+/g, " ").toLowerCase()))]
  };
}

export function parseDraft(input) {
  const draft = input?.draft;
  if (!draft || !Array.isArray(draft.ids) || draft.ids.length > MAX_PROMPT_REFS ||
      draft.ids.some(id => typeof id !== "string" || !/^[\w-]{1,110}$/.test(id))) {
    throw new InputError(`Choose up to ${MAX_PROMPT_REFS} images`);
  }
  const name = string(input.name, "Prompt name", 100, true).trim();
  const fields = {
    ids: [...new Set(draft.ids)],
    subject: string(draft.subject, "Subject", 8000),
    sref: string(draft.sref, "Style references", 16000),
    profile: string(draft.profile, "Profiles", 4096),
    extra: string(draft.extra, "Parameters", 4000),
    weight: string(draft.weight, "Style weight", 4),
    ratio: string(draft.ratio, "Aspect ratio", 15)
  };
  if (fields.weight && (!/^\d+$/.test(fields.weight) || Number(fields.weight) > 1000)) {
    throw new InputError("Style weight must be between 0 and 1000");
  }
  if (fields.ratio && !/^[1-9]\d*:[1-9]\d*$/.test(fields.ratio)) throw new InputError("Use a ratio such as 4:5");
  if (!fields.ids.length && !fields.subject.trim() && !fields.sref.trim() && !fields.profile.trim()) {
    throw new InputError("Add a subject or a reference first");
  }
  return { name, draft: fields };
}

export function referenceFromRow(row) {
  if (!row.kind) return null;
  return {
    kind: row.kind, atlasId: row.atlas_id, source: row.source, collection: row.source_collection,
    category: row.category, imageCount: row.image_count, sref: row.sref,
    profile: row.profile, prompt: row.prompt, notes: row.notes
  };
}

export function referenceInsert(db, meta) {
  return db.prepare(`INSERT INTO image_references
    (image_id, kind, atlas_id, source, source_collection, category, image_count, sref, profile, prompt, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
    meta.id, meta.kind, meta.atlasId ?? null, meta.source, meta.collection ?? "",
    meta.category, meta.imageCount ?? 1, meta.sref, meta.profile, meta.prompt, meta.notes
  );
}
