import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { atlas, env, objects, preview, schema, sqlite } from "./fixture.mjs";
import { readAtlasBatch, insertReferences } from "../lib/library.js";

sqlite.exec(schema);
async function store(env, id, bytes, type) {
  const key = "images/" + id + ".webp";
  await env.IMAGES_BUCKET.put(key, bytes, {httpMetadata:{contentType:type}});
  return key;
}

test("failed writes clean up new objects and ambiguous commits never lose the stored image", async () => {
  let attempts = 0;
  const input = readAtlasBatch([atlas("first"), atlas("second")]);
  await assert.rejects(insertReferences(env, input, (...args) => {
    if (++attempts === 2) throw new Error("No storage");
    return store(...args);
  }), /No storage/);
  assert.equal(objects.size, 0);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM images").get().n, 0);

  const failing = {...env, DB:{...env.DB, batch() { throw new Error("Rollback"); }}};
  await assert.rejects(insertReferences(failing, input, store), /Rollback/);
  assert.equal(objects.size, 0);
  const uncertain = {...env, DB:{...env.DB, batch(statements) {
    env.DB.batch(statements);
    throw new Error("Lost response");
  }}};
  await assert.rejects(insertReferences(uncertain, input, store), /Lost response/);
  assert.equal(objects.size, 2);
  for (const {r2_key} of sqlite.prepare("SELECT r2_key FROM images").all()) assert.ok(objects.has(r2_key));
  assert.equal((await insertReferences(env, input, store)).skipped, 2);
});

test("simultaneous media repairs only keep the winning object", async () => {
  const input = atlas("to-repair");
  const original = {...input, previewBase64: null, previewMissing:true};
  const bytes = readAtlasBatch([input]);
  await insertReferences(env, readAtlasBatch([original]), store);
  const before = objects.size;
  const results = await Promise.all([insertReferences(env, bytes, store), insertReferences(env, bytes, store)]);
  assert.equal(results[0].repaired + results[1].repaired, 1);
  assert.equal(results[0].skipped + results[1].skipped, 1);
  assert.equal(objects.size, before + 1);
  assert.ok(objects.has(sqlite.prepare("SELECT r2_key FROM images WHERE id = ?").get(bytes[0].id).r2_key));
});

test("the archive CLI validates the whole directory before sending batches or permitting remote writes", async t => {
  const root = await mkdtemp(join(tmpdir(), "contact-sheet-test-"));
  t.after(() => rm(root, {recursive:true,force:true}));
  const index = join(root,"data","references.json");
  const folder = join(root,"previews","sample");
  await mkdir(join(root,"data"));
  await mkdir(folder, {recursive:true});
  const rows = Array.from({length:21}, (_,i) => ({
    ...atlas("style-" + i), previewBase64: undefined, preview:"/previews/sample/" + i + ".webp"
  }));
  const save = () => writeFile(index, JSON.stringify({references:rows, meta:{referenceCount:rows.length}}));
  await save();
  for (let i = 0; i < 20; i++) await writeFile(join(folder, i+".webp"),preview());
  const token = randomUUID();
  const received = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/api/atlas/import" || req.headers.authorization !== "Bearer " + token) {
      res.writeHead(403); res.end(); return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const {items} = JSON.parse(body);
    received.push(items);
    res.end(JSON.stringify({inserted:items.length, skipped:0, repaired:0}));
  });
  server.listen(0, "127.0.0.1");
  await once(server,"listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const script = fileURLToPath(new URL("../scripts/import-atlas.mjs", import.meta.url));
  const run = (opts = [], origin = url) => promisify(execFile)(process.execPath, [script, root, ...opts], {
    env: {CONTACT_SHEET_URL:origin, CONTACT_SHEET_INGEST_TOKEN: token}
  });
  await assert.rejects(run(), /Missing preview/);
  await assert.rejects(run(["--allow-missing"], "https://example.org"), /explicitly pass --remote/);
  await assert.rejects(run(["--allow-missing","--remote"], "http://example.org"), /HTTPS/);
  const dry = await run(["--dry-run","--allow-missing"]);
  assert.match(dry.stdout, /Missing previews: 1/);
  await symlink(index, join(folder, "20.webp"));
  await assert.rejects(run(["--allow-missing"]), /outside archive/);
  await rm(join(folder, "20.webp"));
  rows[20].id = rows[0].id;
  await save();
  await assert.rejects(run(["--allow-missing"]), /Duplicate ID/);
  assert.equal(received.length, 0);
  rows[20].id = "style-20";
  await save();
  const real = await run(["--allow-missing"]);
  assert.ok(!real.stdout.includes(token) && !real.stderr.includes(token));
  assert.deepEqual(received.map(batch => batch.length), [20,1]);
  assert.ok(received[1][0].previewMissing);
  assert.equal(received[0][0].previewBase64,preview().toString("base64"));
});
