import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { send, objects, schema, sqlite, atlas, upload, preview } from "./fixture.mjs";
import { REFERENCE_SCHEMA } from "../lib/references.js";
import { UI_JS } from "../ui/gallery.js";

test("inline browser code parses, and the signed-out shell stays private", async () => {
  new Script(UI_JS);
  const response = await send("/", "GET", undefined, "none");
  assert.doesNotMatch(await response.text(), /id="prompt-form"/);
  assert.match(response.headers.get("content-security-policy"), /connect-src 'self'/);
  const html = await (await send("/")).text();
  const ids = [...html.split("<body>")[1].split("<script>")[0].matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("prompt-form"));
});

test("gallery, session and automation access are separate", async () => {
  for (const [method, path] of [["GET", "/api/catalogue"], ["GET","/api/images"], ["GET", "/api/prompts"],
    ["POST", "/api/references"], ["POST", "/api/atlas/import"], ["PATCH", "/api/images/unknown/reference"]]) {
    assert.equal((await send(path, method, undefined, "none")).status, 401);
  }
  assert.equal((await send("/api/atlas/import", "POST", {})).status, 401);
  assert.equal((await send("/api/references", "POST", upload(), "token")).status, 401);
  assert.equal((await send("/api/prompts", "GET", undefined, "token")).status, 401);
  assert.equal((await send("/api/references", "POST", upload(), "session", {"sec-fetch-site":"cross-site"})).status, 403);
  assert.equal((await send("/api/atlas/import", "GET")).status, 405);
});

test("old galleries migrate in place and the full schema stays idempotent", async () => {
  const data = await (await send("/api/catalogue")).json();
  assert.deepEqual(data.images, []);
  for (const statement of REFERENCE_SCHEMA) assert.ok(schema.includes(statement));
  sqlite.exec(schema);
  sqlite.exec(schema);
});

test("Atlas import is insert-only and preserves curation, source data and exact snippets", async () => {
  const item = atlas();
  const save = value => send("/api/atlas/import", "POST", {items:[value]}, "token");
  assert.equal((await (await save(item)).json()).inserted, 1);
  const path = "/api/images/atlas-" + item.id;
  await send(path+"/like","POST",{liked:true});
  await send(path+"/tags","PATCH",{add:["travertine"]});
  await send(path+"/reference","PATCH",{notes:"tactile surface",prompt:"changed",title:"replaced"});
  const {collection} = await (await send("/api/collections","POST",{name:"Materials"})).json();
  await send("/api/collections/"+collection.id+"/items","POST",{image_id:"atlas-"+item.id});
  assert.equal((await (await save({...item, prompt:"new"})).json()).skipped, 1);
  const {images} = await (await send("/api/catalogue")).json();
  assert.equal(images.length,1);
  const image = images[0];
  assert.equal(image.reference.prompt, item.prompt);
  assert.equal(image.reference.notes,"tactile surface");
  assert.equal(image.reference.imageCount,4);
  assert.equal(image.title,item.title);
  assert.equal(image.liked,true);
  assert.deepEqual(image.topic_tags,["stone","sand","travertine"]);
  assert.deepEqual(image.collection_ids,[collection.id]);
  assert.equal((await send(image.media_url,"GET",undefined,"none")).status,401);
  const media = await send(image.media_url);
  assert.equal(media.status,200);
  assert.match(media.headers.get("cache-control"),/private/);
  assert.deepEqual(Buffer.from(await media.arrayBuffer()),preview());
  for (const q of ["surface","travertine","412","abc123","Coastal"]) {
    const result = await (await send("/api/images?q="+q)).json();
    assert.equal(result.total,1);
  }
});

test("a missing preview keeps the prompt and can be repaired by ID", async () => {
  const ref = atlas("no-preview");
  const save = item => send("/api/atlas/import", "POST", {items:[item]}, "token");
  const path="/api/images/atlas-no-preview";
  await save({...ref,previewMissing:true,previewBase64:undefined});
  const before = (await (await send(path)).json()).image;
  assert.equal(before.media_url,null);
  assert.equal(before.reference.prompt,ref.prompt);
  await send(path+"/like","POST",{liked:true});
  assert.equal((await (await save(ref)).json()).repaired,1);
  const after = (await (await send(path)).json()).image;
  assert.ok(after.media_url);
  assert.equal(after.liked,true);
});

test("invalid input cannot cause a partial import or a remote image fetch", async () => {
  const size = objects.size;
  for (const bad of [{id:"../bad"}, {sourceUrl:"javascript:bad"}, {imageCount:0}, {previewBase64:"bad"}, {tags:[42]}]) {
    const items = [atlas("first"),{...atlas("second"),...bad}];
    assert.equal((await send("/api/atlas/import","POST",{items},"token")).status,400);
  }
  assert.equal((await send("/api/references","POST",upload({sourceUrl:"file:///tmp"}))).status,400);
  assert.equal((await send("/api/references","POST",upload({},Buffer.alloc(50)))).status,400);
  assert.equal((await send("/api/references","POST",upload({tags:["x".repeat(41)]}))).status,400);
  assert.equal(objects.size,size);
});

test("session upload deduplicates bytes and detail edits survive a repeat upload",async()=>{
  const res=await send("/api/references","POST",upload({notes:"first"}));
  assert.equal(res.status,201);
  const {image}=await res.json();
  assert.equal(image.reference.kind,"upload");
  assert.deepEqual(image.topic_tags,["paper"]);
  const path="/api/images/"+image.id;
  await send(path+"/reference","PATCH",{notes:"blue",sref:"212",prompt:"Paper --sref 212"});
  const duplicate=await (await send("/api/references","POST",upload())).json();
  assert.equal(duplicate.duplicate,true);
  assert.equal(duplicate.image.id,image.id);
  assert.equal(duplicate.image.reference.notes,"blue");
  assert.equal(duplicate.image.reference.sref,"212");
  assert.equal((await send(path,"DELETE")).status,401);
  assert.equal((await send(path,"DELETE",undefined,"token")).status,200);
  assert.equal(objects.has(image.r2_key),false);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM image_references WHERE image_id=?").get(image.id).n,0);
});

test("named drafts round trip, reject invalid settings, update and delete",async()=>{
  const input={name:"A study",draft:{ids:["atlas-example-1"], subject:"Concrete",weight:"0",ratio:"4:5",sref:"123"}};
  for(const invalid of [{ratio:"0:0"},{weight:"1001"},{ids:new Array(25).fill("abc")}]){
    assert.equal((await send("/api/prompts","POST",{...input,draft:{...input.draft,...invalid}})).status,400);
  }
  const res=await send("/api/prompts","POST",input);
  assert.equal(res.status,201);
  const path="/api/prompts/"+(await res.json()).prompt.id;
  const {prompt}=await (await send(path)).json();
  assert.equal(prompt.draft.weight,"0");
  assert.deepEqual(prompt.draft.ids,input.draft.ids);
  assert.equal((await send(path,"PUT",{...input,name:"Revised"})).status,200);
  assert.equal((await (await send("/api/prompts")).json()).prompts[0].name,"Revised");
  assert.equal((await send(path,"DELETE")).status,200);
  assert.equal((await send(path)).status,404);
});

test("catalogue streams complete, distinct rows across equal timestamps and page boundaries",async()=>{
  const insert=sqlite.prepare(`INSERT INTO images
    (id,title,visual_description,topic_tags,author_handle,post_text,post_url,image_url,r2_key,post_date,created_at)
    VALUES (?, 'Index', 'Stone', '[]', 'author', '', 'post', ?, 'images/example', '2025-09-08','2025-09-08')`);
  for(let i=0;i<1000;i++) insert.run("ref"+i,"source"+i);
  const {images}=await (await send("/api/catalogue")).json();
  assert.equal(new Set(images.map(image=>image.id)).size,1002);
  const result=await (await send("/api/images?q=Index&limit=96")).json();
  assert.equal(result.total,1000);assert.equal(result.images.length,96);
});
