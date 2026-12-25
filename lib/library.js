import { InputError, parseAtlas, parseMetadata, referenceInsert, MAX_ATLAS_BATCH, MAX_PREVIEW_BYTES } from "./references.js";

export function readAtlasBatch(items) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_ATLAS_BATCH) {
    throw new InputError(`Send 1–${MAX_ATLAS_BATCH} Atlas references at a time`);
  }
  const ids = new Set();
  return items.map(item => {
    const meta = parseAtlas(item);
    if (ids.has(meta.id)) throw new InputError("Duplicate Atlas ID in this batch");
    ids.add(meta.id);
    // An explicitly missing preview is different from corrupt or unexpected bytes.
    if (item.previewMissing === true && !item.previewBase64) {
      return { ...meta, bytes: null, type: "", width: null, height: null };
    }
    let binary;
    try {
      if (typeof item.previewBase64 !== "string" || item.previewBase64.length > 4 * Math.ceil(MAX_PREVIEW_BYTES / 3)) {
        throw new Error();
      }
      binary = atob(item.previewBase64);
    } catch { throw new InputError("Invalid Atlas preview encoding"); }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const dimensions = atlasSize(bytes);
    return { ...meta, ...dimensions, bytes, type: "image/webp" };
  });
}

// The Atlas exporter produces lossy WebP. Read the size from the bitstream
// so the no-crop grid can reserve the right space before any images load.
export function atlasSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig = new TextDecoder().decode(bytes.subarray(0, 16));
  if (bytes.length < 30 || bytes.length > MAX_PREVIEW_BYTES || sig.slice(0, 4) !== "RIFF" ||
      String.fromCharCode(...bytes.subarray(8, 16)) !== "WEBPVP8 " ||
      view.getUint32(4, true) + 8 !== bytes.length ||
      bytes[23] !== 0x9d || bytes[24] !== 1 || bytes[25] !== 0x2a) {
    throw new InputError("Expected a complete lossy WebP preview up to 256 KiB");
  }
  const width = view.getUint16(26, true) & 16383;
  const height = view.getUint16(28, true) & 16383;
  if (!width || !height) throw new InputError("Invalid preview dimensions");
  return { width, height };
}

export async function uploadMetadata(input, bytes, type, tags) {
  const meta = parseMetadata(input);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const id = "upload-" + Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  const dimension = x => Number.isSafeInteger(x) && x > 0 && x <= 100000 ? x : null;
  return {
    ...meta, kind: "upload", id, tags, type, bytes, width: dimension(input.width), height: dimension(input.height),
    collectionId: typeof input.collectionId === "string" ? input.collectionId.trim() : ""
  };
}

function imageInsert(db, entry, key) {
  const isAtlas = entry.kind === "atlas";
  // Atlas has no post dates. Don't pass off the import date as the source date.
  const date = isAtlas ? "" : new Date().toISOString().slice(0, 10);
  const description = isAtlas ? [entry.category, entry.title].join(" · ") : entry.title;
  return db.prepare(`INSERT INTO images
    (id, title, visual_description, topic_tags, author_handle, post_text, post_url,
      image_url, r2_key, content_type, width, height, post_date)
    VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)`).bind(
    entry.id, entry.title, description, JSON.stringify(entry.tags),
    entry.source || "My uploads", entry.sourceUrl, entry.id, key,
    entry.type, entry.width, entry.height, date
  );
}

// One D1 transaction per batch. Random object keys let a losing concurrent
// insert clean up its own files without removing the winning request's objects.
export async function insertReferences(env, entries, storeImage) {
  const db = env.DB;
  const rows = await db.prepare(`SELECT id, r2_key FROM images WHERE id IN (${entries.map(() => "?").join(",")})`)
    .bind(...entries.map(entry => entry.id)).all();
  const known = new Map(rows.results.map(row => [row.id, row.r2_key]));
  const pending = entries.filter(entry => !known.has(entry.id) || (!known.get(entry.id) && entry.bytes));
  if (!pending.length) return { inserted: 0, repaired: 0, skipped: entries.length };
  const keys = [];
  const statements = [];
  const repairs = [];
  try {
    for (const entry of pending) {
      const key = entry.bytes ? await storeImage(env, crypto.randomUUID(), entry.bytes, entry.type) : "";
      if (key) keys.push(key);
      if (known.has(entry.id)) {
        // Recovery preserves the original metadata, likes, notes and boards.
        repairs.push({ index: statements.length, key });
        statements.push(db.prepare(`UPDATE images SET r2_key = ?, content_type = ?, width = ?, height = ?
          WHERE id = ? AND r2_key = ''`).bind(key, entry.type, entry.width, entry.height, entry.id));
        continue;
      }
      statements.push(imageInsert(db, entry, key), referenceInsert(db, entry));
      if (entry.collectionId) {
        const now = new Date().toISOString();
        statements.push(db.prepare(`INSERT INTO collection_items(collection_id, image_id, added_at)
          VALUES ((SELECT id FROM collections WHERE id = ?), ?, ?)`).bind(entry.collectionId, entry.id, now));
        statements.push(db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").bind(now, entry.collectionId));
      }
    }
    const results = await db.batch(statements);
    // A competing repair may have filled a blank key while the file uploaded.
    const unused = repairs.filter(({ index }) => !results[index].meta.changes).map(({ key }) => key);
    if (unused.length) await env.IMAGES_BUCKET.delete(unused);
    return {
      inserted: pending.length - repairs.length,
      repaired: repairs.length - unused.length,
      skipped: entries.length - pending.length + unused.length
    };
  } catch (error) {
    // A transport error might have happened after commit. Never remove files
    // which D1 actually references, even during an ambiguous write failure.
    if (keys.length) {
      const used = await db.prepare(`SELECT r2_key FROM images WHERE id IN (${pending.map(() => "?").join(",")})`)
        .bind(...pending.map(e => e.id)).all();
      const keep = new Set(used.results.map(row => row.r2_key));
      const discard = keys.filter(key => !keep.has(key));
      if (discard.length) await env.IMAGES_BUCKET.delete(discard);
    }
    throw error;
  }
}
