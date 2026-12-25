#!/usr/bin/env node
// Read a private SREF Atlas checkout outside this repo. No archive or credentials
// are copied into the app bundle. Every row is validated before the first write.
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { parseAtlas, MAX_ATLAS_BATCH, MAX_PREVIEW_BYTES } from "../lib/references.js";
import { atlasSize } from "../lib/library.js";

const { values, positionals } = parseArgs({
  options: {
    "dry-run": { type: "boolean" },
    "allow-missing": { type: "boolean" },
    "remote": { type: "boolean" }
  },
  allowPositionals: true
});

async function run() {
  if (positionals.length !== 1) throw new Error("Usage: node scripts/import-atlas.mjs <atlas-public-dir> [--dry-run] [--allow-missing] [--remote]");
  const root = await realpath(positionals[0]);
  const previews = await realpath(resolve(root, "previews"));
  if (!previews.startsWith(root + sep)) throw new Error("Previews must be inside the public folder");
  const index = await realpath(resolve(root, "data/references.json"));
  if (!index.startsWith(root + sep)) throw new Error("Index must be inside the public folder");
  const { references, meta } = JSON.parse(await readFile(index, "utf8"));
  if (!Array.isArray(references) || !references.length || (meta?.referenceCount != null && meta.referenceCount !== references.length)) {
    throw new Error("Invalid or incomplete Atlas index");
  }
  const seen = new Set();
  let missing = 0;
  async function entry(row) {
    if (typeof row.preview !== "string" || !/^\/previews\/[\w-]+\/[\w-]+\.webp$/.test(row.preview)) {
      throw new Error("Invalid preview path");
    }
    let data;
    try {
      const path = await realpath(resolve(root, row.preview.slice(1)));
      if (!path.startsWith(previews + sep)) throw new Error("Preview outside archive");
      const info = await stat(path);
      if (!info.isFile() || info.size > MAX_PREVIEW_BYTES) throw new Error("Unexpected preview type or size");
      data = await readFile(path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const { id, title, source, collection, category, sref, profile, prompt, tags, imageCount, sourceUrl } = row;
    const record = { id, title, source, collection, category, sref, profile, prompt, tags, imageCount, sourceUrl };
    if (!data?.length) {
      if (!values["allow-missing"]) throw new Error("Missing preview. Use --allow-missing to retain the prompt without a picture.");
      return { ...record, previewMissing: true };
    }
    atlasSize(data);
    return { ...record, previewBase64: data.toString("base64") };
  }
  for (const [i, row] of references.entries()) {
    try {
      const item = parseAtlas(row);
      if (seen.has(item.id)) throw new Error("Duplicate ID");
      seen.add(item.id);
      if ((await entry(row)).previewMissing) missing++;
    } catch (err) {
      throw new Error(`Row ${i + 1}: ${err.code || err.message}`);
    }
  }
  console.log(`Validated ${references.length} references. Missing previews: ${missing}.`);
  if (values["dry-run"]) return;
  const endpoint = new URL(process.env.CONTACT_SHEET_URL || "about:blank");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.pathname !== "/" || endpoint.search || endpoint.hash ||
      (!local && (!values.remote || endpoint.protocol !== "https:"))) {
    throw new Error("Set CONTACT_SHEET_URL to the local origin. For a private HTTPS Worker, explicitly pass --remote.");
  }
  const token = process.env.CONTACT_SHEET_INGEST_TOKEN;
  if (!token) throw new Error("Set CONTACT_SHEET_INGEST_TOKEN");
  const counts = { inserted: 0, repaired: 0, skipped: 0 };
  for (let i = 0; i < references.length; i += MAX_ATLAS_BATCH) {
    const items = await Promise.all(references.slice(i, i + MAX_ATLAS_BATCH).map(entry));
    let response;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        response = await fetch(new URL("/api/atlas/import", endpoint), {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
          headers: { "content-type": "application/json", authorization: "Bearer " + token },
          body: JSON.stringify({ items })
        });
        if (response.ok || (response.status < 500 && response.status !== 429)) break;
      } catch { response = null; }
      if (attempt < 3) await new Promise(done => setTimeout(done, 500 * 2 ** attempt));
    }
    if (!response?.ok) throw new Error(`Batch at row ${i + 1} failed (${response?.status || "network"}). Re-run to resume.`);
    const result = await response.json();
    if (Object.keys(counts).some(key => !Number.isInteger(result[key])) ||
        result.inserted + result.repaired + result.skipped !== items.length) throw new Error("Unexpected import response");
    for (const key of Object.keys(counts)) counts[key] += result[key];
    if ((i + items.length) % 500 === 0) console.log(`Processed ${i + items.length} / ${references.length}`);
  }
  console.log(JSON.stringify(counts));
}

run().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
