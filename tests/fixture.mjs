import { DatabaseSync } from "node:sqlite";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import worker from "../worker.js";
import assert from "node:assert/strict";

// Tests use a fresh, in-memory SQLite DB with real FTS5 and transactions.
// Only the small D1/R2 interfaces consumed by the Worker are adapted.
crypto.subtle.timingSafeEqual ??= timingSafeEqual;
export const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
export const sqlite = new DatabaseSync(":memory:");
sqlite.exec(schema.split("-- Inspiration archive")[0]); // exercise an existing gallery
const DB = {
  prepare(sql) {
    const prepared = sqlite.prepare(sql);
    let args = [];
    return {
      bind(...inputs) { args = inputs; return this; },
      first() { return prepared.get(...args) ?? null; },
      all() { return { results: prepared.all(...args) }; },
      run() { return { meta: prepared.run(...args) }; }
    };
  },
  batch(statements) {
    sqlite.exec("BEGIN");
    try {
      const result = statements.map(stmt => stmt.run());
      sqlite.exec("COMMIT");
      return result;
    } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  }
};
export const objects = new Map();
const bucket = {
  async head(key) { return objects.get(key) || null; },
  async get(key) { return objects.get(key) || null; },
  async put(key, bytes, options) {
    objects.set(key, {
      size: bytes.byteLength, body: bytes, httpEtag: '"fixture"',
      httpMetadata: options.httpMetadata,
      writeHttpMetadata(headers) { headers.set("content-type", options.httpMetadata.contentType); }
    });
  },
  async delete(ids) {
    for (const key of Array.isArray(ids) ? ids : [ids]) objects.delete(key);
  }
};
export const env = {
  DB, IMAGES_BUCKET: bucket, INGEST_TOKEN: randomUUID(),
  SESSION_SECRET: randomUUID(), GALLERY_PASSPHRASE: randomUUID()
};
let cookie;
export async function send(path, method = "GET", data, auth = "session", extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  if (auth === "token") headers.set("authorization", "Bearer " + env.INGEST_TOKEN);
  if (auth === "session" && cookie) headers.set("cookie", cookie);
  let body;
  if (data instanceof FormData) body = data;
  else if (data !== undefined) {
    body = JSON.stringify(data);
    headers.set("content-type", "application/json");
  }
  const req = new Request("https://example.com" + path, {method, headers, body});
  if (body !== undefined) req.headers.set("content-length", String((await req.clone().arrayBuffer()).byteLength));
  return worker.fetch(req, env);
}
const login = await send("/api/auth/login", "POST", {passphrase: env.GALLERY_PASSPHRASE}, "none");
assert.equal(login.status, 200);
cookie = login.headers.get("set-cookie").split(";")[0];

export function preview() {
  // Header fixture, not a real preview. Rendering is covered in the browser.
  const bytes = Buffer.alloc(36);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WEBPVP8 ", 8);
  bytes.writeUInt32LE(16,16);
  bytes.set([0x9d,1,0x2a],23);
  bytes.writeUInt16LE(360,26);
  bytes.writeUInt16LE(450,28);
  return bytes;
}
export function atlas(id = "example-1") {
  return {
    id, title: "Coastal house", source: "Example", category: "Architecture",
    collection: "Stone", tags: ["Stone", "STONE", "sand"], sourceUrl: "https://example.com/gallery",
    imageCount: 4, profile: "abc123", sref: "412::2 123", prompt: "A building --sref 412::2 123 --p abc123",
    previewBase64: preview().toString("base64")
  };
}
export function upload(overrides = {}, bytes = preview()) {
  const form = new FormData();
  form.append("metadata", JSON.stringify({title: "Paper sample", tags: [" Paper ", "PAPER"], ...overrides}));
  form.append("file", new Blob([bytes], {type:"image/webp"}), "sample.webp");
  return form;
}
