import test from "node:test";
import assert from "node:assert/strict";
import { send, sqlite, atlas } from "./fixture.mjs";

test("private catalogue parts match the legacy stream, even with missing rowids and memberships", async () => {
  for (const part of ["index", "0"]) {
    assert.equal((await send("/api/catalogue?part=" + part, "GET", undefined, "none")).status, 401);
  }
  for (const part of ["", "-1", "3.4", "01", "Infinity", "9".repeat(25)]) {
    assert.equal((await send("/api/catalogue?part=" + part)).status, 400);
  }
  const insert = sqlite.prepare(`INSERT INTO images
    (id,title,visual_description,topic_tags,author_handle,post_text,post_url,image_url,r2_key,post_date)
    VALUES (?, 'Index', 'Stone', '[]', 'author', '', 'post', ?, 'images/example', '2025-09-08')`);
  await send("/api/atlas/import", "POST", {items:[atlas()]}, "token");
  for (let i=1; i<1000; i++) insert.run("row"+i,"src"+i);
  sqlite.exec(`DELETE FROM images WHERE rowid BETWEEN 321 AND 640;
    INSERT INTO collections VALUES ('batch-check','Batch', '', 'today', 'today');
    INSERT INTO collection_items (collection_id, image_id, added_at)
    SELECT 'batch-check', id, 'today' FROM images WHERE rowid IN (1,320,641,990)`);
  const old = await (await send("/api/catalogue")).json();
  const index = await (await send("/api/catalogue?part=index")).json();
  assert.deepEqual(index.collections,old.collections);
  assert.equal(index.visual, old.visual);
  assert.equal(index.pictures, old.pictures);
  assert.deepEqual(index.parts.map(p=>p.part), [0,2,3]);
  const pages = await Promise.all(index.parts.map(async ({part,size}) => {
    const response = await send("/api/catalogue?part=" + part, "GET", undefined, "token");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const {images} = await response.json();
    assert.equal(images.length,size);
    assert.ok(size<=320);
    return images;
  }));
  const order = list => list.sort((a,b) => a.id.localeCompare(b.id));
  assert.equal(old.images.length, 680);
  assert.equal(old.collections[0].image_count, 4);
  assert.equal(old.images.filter(image => image.reference?.kind === "atlas").length, 1);
  assert.deepEqual(order(pages.flat()),order(old.images));
  assert.deepEqual((await (await send("/api/catalogue?part=1")).json()).images,[]);
});
