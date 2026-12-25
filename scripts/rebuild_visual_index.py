#!/usr/bin/env python3
"""Build (and optionally upload) Contact Sheet's visual index, thumbnails, sprites, and CLIP search data.

Usage:
  python scripts/rebuild_visual_index.py [--no-upload] [--upload-only] [--upload-models]

Configuration is read from environment variables (no defaults point at a live deployment):
  CONTACT_SHEET_URL                 Base URL of the deployed Worker, e.g. https://gallery.example.com (required;
                                    the catalogue and originals are fetched from it and artefacts are uploaded to it)
  CONTACT_SHEET_INGEST_TOKEN        Worker INGEST_TOKEN used as a Bearer token (preferred)
  CONTACT_SHEET_SECRETS_PATH        Fallback: path to a JSON file containing {"ingest_token": "..."}
  CONTACT_SHEET_WORK_DIR            Working directory for caches and outputs (default ./.visual-work)
  CONTACT_SHEET_MODELS_DIR          Directory holding vision_model_fp16.onnx, manifest.json, tok.json and the
                                    *.wasm text-encoder files (default <WORK>/models)
  CONTACT_SHEET_CLIP_MODELS_SOURCE  Optional directory holding the browser-side search assets copied into clip/:
                                    traits.npy, engine.js, worker.js, tokenizer.js (default: CONTACT_SHEET_MODELS_DIR)

Incremental: caches downloaded originals in WORK/originals and CLIP embeddings in WORK/emb_cache/.
"""
import argparse, concurrent.futures, hashlib, json, math, os, shutil, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image, ImageOps

BASE = os.environ.get("CONTACT_SHEET_URL", "").strip().rstrip("/")
WORK = os.path.abspath(os.environ.get("CONTACT_SHEET_WORK_DIR") or "./.visual-work")
MODELS = os.path.abspath(os.environ.get("CONTACT_SHEET_MODELS_DIR") or os.path.join(WORK, "models"))
CLIP_SRC = os.path.abspath(os.environ.get("CONTACT_SHEET_CLIP_MODELS_SOURCE") or MODELS)
SECRETS_PATH = os.environ.get("CONTACT_SHEET_SECRETS_PATH", "").strip()

ORIG_DIR = os.path.join(WORK, "originals")
THUMB_DIR = os.path.join(WORK, "thumbs")
EMB_DIR = os.path.join(WORK, "emb_cache")
OUT_VIS = os.path.join(WORK, "out_visual")
OUT_CLIP = os.path.join(WORK, "out_clip")

SEARCH_FILES = ["manifest.json", "tok.json", "params.wasm", "t0.wasm", "t1.wasm", "w0.wasm", "w1.wasm", "w2.wasm"]
FAMILIES = [("Composition", -1.798), ("Colour & light", -0.2621), ("Subject", 1.5529), ("Medium", 3.1586)]
TRAITS = [
    ("Symmetry", 0, -2.2864),
    ("Repetition & pattern", 0, -2.1469),
    ("Close-up detail", 0, -2.0073),
    ("Aerial view", 0, -1.8678),
    ("Frame within a frame", 0, -1.7282),
    ("Negative space", 0, -1.5887),
    ("Wide vista", 0, -1.4491),
    ("Split & multi-panel", 0, -1.3096),
    ("Black & white", 1, -0.8905),
    ("Muted", 1, -0.7509),
    ("Saturated", 1, -0.6114),
    ("Pastel", 1, -0.4718),
    ("High contrast", 1, -0.3323),
    ("Low-key / dark", 1, -0.1927),
    ("High-key / bright", 1, -0.0532),
    ("Single accent colour", 1, 0.0864),
    ("Warm palette", 1, 0.2259),
    ("Cool palette", 1, 0.3655),
    ("Face & portrait", 2, 0.7887),
    ("Body & pose", 2, 0.9282),
    ("Hands & gesture", 2, 1.0678),
    ("Object & product", 2, 1.2073),
    ("Furniture", 2, 1.3469),
    ("Interior", 2, 1.4864),
    ("Architecture", 2, 1.626),
    ("Landscape & nature", 2, 1.7655),
    ("Animal", 2, 1.9051),
    ("Food", 2, 2.0446),
    ("Typography", 2, 2.1842),
    ("Crowd & group", 2, 2.3237),
    ("3D render", 3, 2.7419),
    ("Illustration", 3, 2.8814),
    ("Painting", 3, 3.021),
    ("Collage", 3, 3.1605),
    ("Diagram & drawing set", 3, 3.3001),
    ("Screenshot & interface", 3, 3.4396),
    ("Talking to camera", 3, 3.5792),
]

TW, TH = 1.0, 1.25
SPR_COLS, SPR_ROWS = 16, 16
SPR_CW, SPR_CH = 120, 150
LO_CW, LO_CH = 20, 25
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)

def load_ingest_token():
    token = os.environ.get("CONTACT_SHEET_INGEST_TOKEN", "").strip()
    if token:
        return token
    if SECRETS_PATH:
        with open(SECRETS_PATH) as f:
            token = str(json.load(f).get("ingest_token", "")).strip()
        if token:
            return token
        sys.exit(f"No 'ingest_token' found in {SECRETS_PATH}")
    sys.exit("Set CONTACT_SHEET_INGEST_TOKEN (or CONTACT_SHEET_SECRETS_PATH pointing at a JSON file with 'ingest_token')")

def load_headers():
    return {"Authorization": f"Bearer {load_ingest_token()}", "User-Agent": "ContactSheetCheck/1.0"}

def fetch_catalogue(headers):
    images = []
    page = 1
    while True:
        req = urllib.request.Request(f"{BASE}/api/images?limit=96&page={page}", headers=headers)
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read().decode("utf-8"))
        batch = data.get("images", [])
        # A reference with a missing preview keeps its prompt but has no visual embedding.
        images.extend(im for im in batch if im.get("media_url"))
        if not data.get("has_more") or not batch:
            break
        page += 1
    return images

def orig_path(im):
    ext = im["r2_key"].rsplit(".", 1)[-1] if "." in im["r2_key"] else "jpg"
    return os.path.join(ORIG_DIR, f"{im['id']}.{ext}")

def download_missing(images, headers):
    os.makedirs(ORIG_DIR, exist_ok=True)
    todo = [im for im in images if not (os.path.isfile(orig_path(im)) and os.path.getsize(orig_path(im)) > 0)]
    if not todo:
        print(f"All {len(images)} originals cached locally", flush=True)
        return
    def dl_one(im):
        dest = orig_path(im)
        req = urllib.request.Request(BASE + im["media_url"], headers=headers)
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
        with open(dest + ".part", "wb") as f:
            f.write(data)
        os.replace(dest + ".part", dest)
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        list(ex.map(dl_one, todo))
    print(f"Downloaded {len(todo)} new originals ({len(images)} total)", flush=True)

def build_thumbs_and_sprites(images):
    os.makedirs(THUMB_DIR, exist_ok=True)
    os.makedirs(OUT_VIS, exist_ok=True)
    dims = {}
    valid = []
    for im in images:
        p = orig_path(im)
        if not os.path.isfile(p):
            continue
        try:
            with Image.open(p) as img:
                img = ImageOps.exif_transpose(img)
                w, h = img.size
                dims[im["id"]] = [w, h]
                tpath = os.path.join(THUMB_DIR, f"{im['id']}.jpg")
                if not (os.path.isfile(tpath) and os.path.getsize(tpath) > 0):
                    rgb = img.convert("RGB")
                    rgb.thumbnail((420, 420), Image.LANCZOS)
                    rgb.save(tpath, "JPEG", quality=84, optimize=True, progressive=True)
                valid.append(im)
        except Exception as e:
            print(f"WARN bad image {im['id']}: {e}", flush=True)

    # Build sprite sheets (16x16 = 256 per sheet, 120x150 cells) + low-res overview sheet
    per = SPR_COLS * SPR_ROWS
    n_sheets = max(1, math.ceil(len(valid) / per))
    lo_sheet = Image.new("RGB", (per * LO_CW, n_sheets * LO_CH), (235, 235, 235))
    slot = {}
    sheets = []
    for si in range(n_sheets):
        sheet = Image.new("RGB", (SPR_COLS * SPR_CW, SPR_ROWS * SPR_CH), (235, 235, 235))
        chunk = valid[si * per:(si + 1) * per]
        for idx, im in enumerate(chunk):
            global_idx = si * per + idx
            slot[im["id"]] = global_idx
            tpath = os.path.join(THUMB_DIR, f"{im['id']}.jpg")
            with Image.open(tpath) as tim:
                cell = ImageOps.fit(tim.convert("RGB"), (SPR_CW, SPR_CH), Image.LANCZOS)
                cx, cy = idx % SPR_COLS, idx // SPR_COLS
                sheet.paste(cell, (cx * SPR_CW, cy * SPR_CH))
                lo_cell = cell.resize((LO_CW, LO_CH), Image.LANCZOS)
                lo_sheet.paste(lo_cell, (idx * LO_CW, si * LO_CH))
        sname = f"sprite-{si}.jpg"
        sheet.save(os.path.join(OUT_VIS, sname), "JPEG", quality=82, optimize=True, progressive=True)
        sheets.append(f"/visual/{sname}")
    lo_sheet.save(os.path.join(OUT_VIS, "sprite-lo.jpg"), "JPEG", quality=78, optimize=True)
    print(f"Built {len(valid)} thumbnails and {n_sheets} sprite sheets", flush=True)
    return valid, dims, slot, {
        "cols": SPR_COLS, "rows": SPR_ROWS, "cw": SPR_CW, "ch": SPR_CH,
        "lo_cw": LO_CW, "lo_ch": LO_CH,
        "sheets": sheets, "lo": "/visual/sprite-lo.jpg"
    }

def prep_clip(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    s = 224 / min(w, h)
    im = im.resize((max(224, round(w * s)), max(224, round(h * s))), Image.BICUBIC)
    w, h = im.size
    l, t = (w - 224) // 2, (h - 224) // 2
    a = (np.asarray(im.crop((l, t, l + 224, t + 224)), np.float32) / 255.0 - MEAN) / STD
    return a.transpose(2, 0, 1)

def compute_embeddings(valid):
    import onnxruntime as ort
    os.makedirs(EMB_DIR, exist_ok=True)
    ep, ip = os.path.join(EMB_DIR, "emb.npy"), os.path.join(EMB_DIR, "emb_ids.json")
    if os.path.isfile(ep) and os.path.isfile(ip):
        E = np.load(ep)
        cached_ids = json.load(open(ip))
    else:
        E = np.zeros((0, 512), np.float32)
        cached_ids = []
    have = set(cached_ids)
    todo = [im["id"] for im in valid if im["id"] not in have]
    print(f"CLIP embeddings: {len(have)} cached, {len(todo)} to compute", flush=True)
    if todo:
        model_path = os.path.join(MODELS, "vision_model_fp16.onnx")
        so = ort.SessionOptions()
        so.intra_op_num_threads = max(1, os.cpu_count() or 2)
        sess = ort.InferenceSession(model_path, so, providers=["CPUExecutionProvider"])
        inp_name = sess.get_inputs()[0].name
        out = []
        t0 = time.time()
        bs = 32
        for i in range(0, len(todo), bs):
            batch_ids = todo[i:i + bs]
            x = np.stack([prep_clip(os.path.join(THUMB_DIR, f"{iid}.jpg")) for iid in batch_ids])
            e = sess.run(None, {inp_name: x})[0].astype(np.float32)
            e = e / (np.linalg.norm(e, axis=1, keepdims=True) + 1e-8)
            out.append(e)
            done = i + len(batch_ids)
            if done % 128 < bs or done == len(todo):
                print(f"  embedded {done}/{len(todo)} in {time.time() - t0:.1f}s", flush=True)
        E = np.concatenate([E] + out) if len(E) else np.concatenate(out)
        cached_ids = cached_ids + todo
        np.save(ep, E)
        json.dump(cached_ids, open(ip, "w"))
    idx_map = {iid: i for i, iid in enumerate(cached_ids)}
    ids = [im["id"] for im in valid if im["id"] in idx_map]
    E_cur = np.stack([E[idx_map[iid]] for iid in ids])
    return ids, E_cur

def grid_assign(xy, c):
    n = len(xy)
    if n <= 1:
        return np.arange(n, dtype=int)
    cells = np.array([(k % c, k // c) for k in range(n)], float)
    out = np.empty(n, int)
    def rec(pi, ci):
        if len(pi) == 1:
            out[ci[0]] = pi[0]
            return
        cx = cells[ci]
        span = cx.max(0) - cx.min(0)
        ax = 0 if span[0] * TW >= span[1] * TH else 1
        co = ci[np.lexsort((cx[:, 1 - ax], cx[:, ax]))]
        h = len(co) // 2
        po = pi[np.argsort(xy[pi, ax], kind="stable")]
        rec(po[:h], co[:h])
        rec(po[h:], co[h:])
    rec(np.arange(n), np.arange(n))
    return out

def embed2d(X, seed=7):
    from sklearn.decomposition import PCA
    from sklearn.manifold import TSNE
    n = len(X)
    if n < 4:
        return np.c_[np.arange(n), np.zeros(n)].astype(float)
    X = np.asarray(X, np.float32)
    if n < 60:
        return PCA(2, random_state=seed).fit_transform(X)
    if X.shape[1] > 50:
        X = PCA(50, random_state=seed).fit_transform(X)
    return TSNE(2, perplexity=min(40, max(5, (n - 1) / 3)), init="pca", random_state=seed, max_iter=750).fit_transform(X)

def look_feats(ids):
    from sklearn.decomposition import PCA
    F = []
    for iid in ids:
        im = Image.open(os.path.join(THUMB_DIR, f"{iid}.jpg")).convert("RGB")
        lab = np.asarray(im.resize((8, 10), Image.BOX).convert("LAB"), np.float32) / 255.0
        hsv = np.asarray(im.resize((40, 50), Image.BOX).convert("HSV"), np.float32) / 255.0
        h, s, v = hsv[..., 0].ravel(), hsv[..., 1].ravel(), hsv[..., 2].ravel()
        hh = np.histogram(h, 12, (0, 1), weights=s)[0] / (s.sum() + 1e-6)
        F.append(np.r_[lab.ravel() * 1.0, hh * 2.0, [s.mean() * 3, v.mean() * 3, v.std() * 3]])
    F = np.array(F)
    F -= F.mean(0)
    F /= F.std(0) + 1e-6
    n_comp = min(30, F.shape[0] - 1, F.shape[1])
    return PCA(n_comp, random_state=7).fit_transform(F)

def build_visual_data(valid, ids, E, dims, slot, sprite_meta):
    by_id = {im["id"]: im for im in valid}
    N = len(ids)
    def cols(n, aspect):
        return max(2, round(math.sqrt(n * TH / TW * aspect)))

    print("Computing Look & Content 2D fields...", flush=True)
    L_feat = look_feats(ids)
    xy_look = embed2d(L_feat)
    xy_cont = embed2d(E)

    fields = {}
    for key, xy in (("look", xy_look), ("lookc", xy_cont)):
        for suf, asp in (("", 1.0), ("L", 1.68), ("P", 0.55)):
            c = cols(N, asp)
            order = grid_assign(xy, c)
            fields[key + suf] = {"c": c, "ids": [ids[k] for k in order]}

    # Map groups: top 11 tags by frequency + "Other"
    print("Computing Map clusters...", flush=True)
    tag_counts = {}
    for iid in ids:
        for t in by_id[iid].get("topic_tags", []):
            tag_counts[t] = tag_counts.get(t, 0) + 1
    top_tags = [t for t, _ in sorted(tag_counts.items(), key=lambda kv: (-kv[1], kv[0].lower()))[:11]]
    top_set = set(top_tags)
    groups_map = {t: [] for t in top_tags}
    groups_map["Other"] = []
    # Assign each image to its rarest (most specific) tag among top_tags so broad tags like 'photography' don't swallow everything
    tag_rank = {t: i for i, t in enumerate(top_tags)}
    for k, iid in enumerate(ids):
        matching = [t for t in by_id[iid].get("topic_tags", []) if t in top_set]
        if matching:
            # pick the most specific (highest rank index among top_tags)
            chosen = max(matching, key=lambda t: tag_rank[t])
            groups_map[chosen].append(k)
        else:
            groups_map["Other"].append(k)

    map_groups = []
    for gname in top_tags + ["Other"]:
        idxs = groups_map[gname]
        if not idxs:
            continue
        c = max(2, round(math.sqrt(len(idxs) * TH / TW * 1.15)))
        # content order
        if len(idxs) > 1:
            xy_c = embed2d(E[idxs])
            ord_c = [ids[idxs[o]] for o in grid_assign(xy_c, c)]
            xy_l = embed2d(L_feat[idxs])
            ord_l = [ids[idxs[o]] for o in grid_assign(xy_l, c)]
        else:
            ord_c = [ids[idxs[0]]]
            ord_l = [ids[idxs[0]]]
        ord_n = [ids[k] for k in sorted(idxs, key=lambda k: (by_id[ids[k]]["post_date"], ids[k]), reverse=True)]
        map_groups.append({
            "name": gname,
            "c": c,
            "content": ord_c,
            "colour": ord_l,
            "newest": ord_n,
        })
    map_groups.sort(key=lambda g: (g["name"] == "Other", -len(g["newest"])))

    # Links: 37 visual traits + nearest neighbours + ring layout
    print("Computing Links traits and look-alikes...", flush=True)
    T = np.load(os.path.join(CLIP_SRC, "traits.npy"))
    S = E @ T.T
    Z = (S - S.mean(0)) / (S.std(0) + 1e-6)
    thr = np.quantile(Z, 0.94, axis=0)
    mem, zz = [], []
    for k in range(N):
        js = [int(j) for j in np.argsort(-Z[k]) if Z[k, j] >= thr[j]][:3]
        if not js:
            js = [int(np.argmax(Z[k]))]
        mem.append(js)
        zz.append([round(float(Z[k, j]), 2) for j in js])
    counts = np.bincount([j for m in mem for j in m], minlength=len(TRAITS))

    # Top-8 look-alikes via cosine similarity
    sim = E @ E.T
    np.fill_diagonal(sim, -1.0)
    nn_k = min(8, N - 1)
    part = np.argpartition(-sim, nn_k, axis=1)[:, :nn_k]
    nn = np.take_along_axis(part, np.argsort(-np.take_along_axis(sim, part, 1), 1), 1)

    ang_t = np.array([t[2] for t in TRAITS])
    want = []
    for m, z in zip(mem, zz):
        w = np.array(z)
        a = ang_t[m]
        want.append(math.atan2((w * np.sin(a)).sum(), (w * np.cos(a)).sum()))
    want = np.array(want)
    R0, R1, R2 = 8.0, 31.0, 40.0
    R3 = R2
    while True:
        xs = np.arange(-math.ceil(R3) - 1, math.ceil(R3) + 1)
        ys = np.arange(-math.ceil(R3 / TH) - 1, math.ceil(R3 / TH) + 1) * TH
        gx, gy = np.meshgrid(xs, ys)
        gx, gy = gx.ravel(), gy.ravel()
        r = np.hypot(gx + TW / 2, gy + TH / 2)
        ok = (r >= R2) & (r <= R3)
        if ok.sum() >= N:
            break
        R3 += 0.5
    cx, cy, cr = gx[ok], gy[ok], r[ok]
    ca = np.arctan2(cy + TH / 2, cx + TW / 2)
    seam = math.pi
    rel = lambda a: (a - seam) % (2 * math.pi)
    corder = np.argsort(rel(ca))
    porder = np.argsort(rel(want))
    strength = np.array([z[0] for z in zz])
    pos = np.zeros((N, 2))
    nch = max(1, N // 60)
    for cs, ps in zip(np.array_split(corder, nch), np.array_split(porder, nch)):
        cs = cs[np.argsort(cr[cs])][:len(ps)]
        ps = ps[np.argsort(-strength[ps])]
        pos[ps, 0] = cx[cs]
        pos[ps, 1] = cy[cs]

    fam = [{"name": f, "angle": a, "traits": [j for j, t in enumerate(TRAITS) if t[1] == i]} for i, (f, a) in enumerate(FAMILIES)]
    links = {
        "families": fam,
        "traits": [{"name": t[0], "family": t[1], "angle": t[2], "n": int(counts[j])} for j, t in enumerate(TRAITS)],
        "R": [R0, R1, R2, round(float(R3), 2)],
        "ids": ids,
        "mem": mem,
        "z": zz,
        "nn": nn.tolist(),
        "pos": [[float(x), round(float(y), 3)] for x, y in pos],
    }

    # Compact visual index JSON
    index_data = {
        "version": 1,
        "count": N,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "sprite": sprite_meta,
        "dims": dims,
        "slot": slot,
        "fields": fields,
        "map": map_groups,
        "links": links,
    }
    os.makedirs(OUT_VIS, exist_ok=True)
    idx_path = os.path.join(OUT_VIS, "index.json")
    json.dump(index_data, open(idx_path, "w"), separators=(",", ":"))
    print(f"Wrote {idx_path} ({os.path.getsize(idx_path) / 1024:.1f} KB)", flush=True)

    # Quantized CLIP int8 embeddings + search model files
    os.makedirs(OUT_CLIP, exist_ok=True)
    sc = np.abs(E).max(1) / 127.0
    q = np.clip(np.round(E / sc[:, None]), -127, 127).astype(np.int8)
    q.tofile(os.path.join(OUT_CLIP, "img.wasm"))
    sc.astype(np.float32).tofile(os.path.join(OUT_CLIP, "img_s.wasm"))
    for f in SEARCH_FILES[1:]:
        shutil.copyfile(os.path.join(MODELS, f), os.path.join(OUT_CLIP, f))
    for f in ("engine.js", "worker.js", "tokenizer.js"):
        shutil.copyfile(os.path.join(CLIP_SRC, f), os.path.join(OUT_CLIP, f))
    man = json.load(open(os.path.join(MODELS, "manifest.json")))
    man["img"] = {"ids": ids}
    json.dump(man, open(os.path.join(OUT_CLIP, "manifest.json"), "w"), separators=(",", ":"))
    print(f"Prepared CLIP search artifacts in {OUT_CLIP} ({len(ids)} embeddings)", flush=True)

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()

def upload_all(headers, upload_models=False):
    state_path = os.path.join(WORK, "upload_hashes.json")
    uploaded = json.load(open(state_path)) if os.path.isfile(state_path) else {}

    tasks = []
    # 1. Thumbnails
    for fn in sorted(os.listdir(THUMB_DIR)):
        if fn.endswith(".jpg"):
            tasks.append((f"thumbs/{fn}", os.path.join(THUMB_DIR, fn), "image/jpeg"))
    # 2. Visual artifacts (sprites + index.json)
    for fn in sorted(os.listdir(OUT_VIS)):
        ct = "application/json; charset=utf-8" if fn.endswith(".json") else "image/jpeg"
        tasks.append((f"visual/{fn}", os.path.join(OUT_VIS, fn), ct))
    # 3. CLIP artifacts
    dynamic_clip = {"img.wasm", "img_s.wasm", "manifest.json", "engine.js", "worker.js", "tokenizer.js"}
    for fn in sorted(os.listdir(OUT_CLIP)):
        if not upload_models and fn not in dynamic_clip and f"clip/{fn}" in uploaded:
            continue
        if fn.endswith(".json"):
            ct = "application/json; charset=utf-8"
        elif fn.endswith(".js"):
            ct = "application/javascript; charset=utf-8"
        else:
            ct = "application/octet-stream"
        tasks.append((f"clip/{fn}", os.path.join(OUT_CLIP, fn), ct))

    todo = []
    for key, path, ct in tasks:
        h = sha256_file(path)
        if uploaded.get(key) != h:
            todo.append((key, path, ct, h))
    print(f"Upload: {len(tasks) - len(todo)} unchanged, {len(todo)} to upload", flush=True)
    if not todo:
        return

    def put_one(item):
        key, path, ct, h = item
        url = f"{BASE}/api/visual/upload/{urllib.parse.quote(key, safe='/')}"
        data = open(path, "rb").read()
        req = urllib.request.Request(url, data=data, method="PUT", headers={**headers, "Content-Type": ct})
        with urllib.request.urlopen(req, timeout=120) as r:
            if r.status not in (200, 201):
                raise RuntimeError(f"HTTP {r.status} for {key}")
        return key, h

    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(put_one, item): item[0] for item in todo}
        for fut in concurrent.futures.as_completed(futs):
            key, h = fut.result()
            uploaded[key] = h
            done += 1
            if done % 50 == 0 or done == len(todo):
                print(f"  uploaded {done}/{len(todo)} ({key})", flush=True)
                json.dump(uploaded, open(state_path, "w"))
    json.dump(uploaded, open(state_path, "w"))
    print("Upload complete!", flush=True)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-upload", action="store_true")
    ap.add_argument("--upload-only", action="store_true")
    ap.add_argument("--upload-models", action="store_true")
    args = ap.parse_args()
    if not BASE:
        sys.exit("Set CONTACT_SHEET_URL to the base URL of the deployed Worker (e.g. https://gallery.example.com)")
    headers = load_headers()

    if not args.upload_only:
        images = fetch_catalogue(headers)
        print(f"Catalogue has {len(images)} images", flush=True)
        download_missing(images, headers)
        valid, dims, slot, sprite_meta = build_thumbs_and_sprites(images)
        ids, E = compute_embeddings(valid)
        build_visual_data(valid, ids, E, dims, slot, sprite_meta)
    if not args.no_upload:
        upload_all(headers, upload_models=args.upload_models)

if __name__ == "__main__":
    main()
