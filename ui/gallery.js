import { COMPOSER_JS } from "./composer.js";
import { LIBRARY_JS } from "./library.js";
import { SELECTION_JS } from "./selection.js";
import { UPLOAD_JS } from "./upload.js";
import { PROMPT_JS } from "./prompt.js";

export const UI_JS = String.raw`
(function () {
  var state = {
    scope: "all", source: "", category: "",
    view: "grid", // grid | map | look | content | links
    qMode: "words", // words | pics
    q: "",
    picQuery: null, // { q, ids, set, rank, ms }
    author: "",
    year: "",
    trait: null, // trait index or null
    tags: [],
    tagMode: "and",
    sort: "newest", // newest | oldest | author | shuffle
    shuffleSeed: 1 + Math.floor(Math.random() * 1e6),
    mapOrder: "content", // content | colour | newest
    linksFamily: -1, // -1 = all, 0..3 = family index
    total: 0,
    catalogueTotal: 0,
    allImages: [],
    byId: new Map(),
    images: [], // currently displayed ordered list in Grid (and lightbox sequence)
    shown: 0,
    pageSize: 72,
    loading: false,
    lightboxIndex: -1,
    allTags: [],
    allAuthors: [],
    allYears: [],
    showAllTags: false,
    authorFind: ""
  };

  var VI = null; // /visual/index.json payload
  var aspects = {};
  var lightboxOrigin = null;
  var needsRefresh = false;

  function $(id) { return document.getElementById(id); }
  var els = {
    search: $("search"),
    qmWords: $("qm-words"),
    qmPics: $("qm-pics"),
    count: $("count-badge"),
    views: $("view-switch"),
    theme: $("theme-toggle"),
    signOut: $("sign-out"),
    sortBtn: $("sort-btn"),
    sortMenu: $("sort-menu"),
    filtersBtn: $("filters-btn"),
    filtersBadge: $("filters-badge"),
    rail: $("rail"),
    railClose: $("rail-close"),
    scrim: $("scrim"),
    tagList: $("tag-list"),
    tagMore: $("tag-more"),
    modeAnd: $("mode-and"),
    modeOr: $("mode-or"),
    yearList: $("year-list"),
    authorFind: $("author-find"),
    authorList: $("author-list"),
    clear: $("clear-filters"),
    activeBar: $("active-bar"),
    activeItems: $("active-items"),
    showing: $("showing"),
    status: $("status-line"),
    gridWrap: $("grid-wrap"),
    grid: $("grid"),
    empty: $("empty"),
    loadMore: $("load-more"),
    sentinel: $("scroll-sentinel"),
    canvasWrap: $("canvas-wrap"),
    canvas: $("vis-canvas"),
    canvasNote: $("canvas-note"),
    mapOrderCtl: $("map-order-ctl"),
    linksFamCtl: $("links-fam-ctl"),
    canvasTip: $("canvas-tip"),
    linksBar: $("links-bar"),
    linksBarInfo: $("links-bar-info"),
    linksBarOpen: $("links-bar-open"),
    linksBarFilter: $("links-bar-filter"),
    linksBarClear: $("links-bar-clear"),
    zoomIn: $("zoom-in"),
    zoomOut: $("zoom-out"),
    zoomFit: $("zoom-fit"),
    lb: $("lightbox"),
    lbImage: $("lightbox-image"),
    lbTitle: $("lightbox-title"),
    lbMeta: $("lightbox-meta"),
    lbDesc: $("lightbox-desc"),
    lbTags: $("lightbox-tags"),
    lbTraitsBlock: $("lightbox-traits-block"),
    lbTraits: $("lightbox-traits"),
    lbSimBlock: $("lightbox-sim-block"),
    lbSim: $("lightbox-sim"),
    lbPost: $("lightbox-post"),
    lbLink: $("lightbox-link"),
    lbCount: $("lightbox-count"),
    lbClose: $("lightbox-close"),
    lbPrev: $("lightbox-prev"),
    lbNext: $("lightbox-next"),
    lbSheet: $("lb-sheet-toggle")
  };

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function handleOf(value) {
    return "@" + String(value == null ? "" : value).trim().replace(/^@+/, "");
  }

  function thumbUrl(id) {
    var im = state.byId.get(id);
    if (im && !im.media_url) return "";
    if (im && (kindOf(im) === "atlas" || (!VI?.slot && !state.hasIndex) || (VI?.slot && VI.slot[id] === undefined))) return im.media_url;
    return "/thumb/" + encodeURIComponent(id) + ".jpg";
  }

  function isCanvasView() {
    return state.view !== "grid";
  }

  /* ---------- theme ---------- */
  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    els.theme.title = theme === "dark" ? "Light mode" : "Dark mode";
    els.theme.setAttribute("aria-label", els.theme.title);
    try { localStorage.setItem("cs-theme", theme); } catch (e) {}
    if (isCanvasView()) drawCanvas();
  }
  setTheme(currentTheme());

  async function api(path) {
    var response = await fetch(path, { credentials: "same-origin" });
    if (response.status === 401) {
      window.location.reload();
      throw new Error("Unauthorized");
    }
    if (!response.ok) throw new Error("Request failed (" + response.status + ")");
    return response.json();
  }

  /* ---------- rail ---------- */
  function renderTags() {
    const find = $("tag-find").value.toLowerCase().trim();
    const available = state.facetTags || state.allTags;
    const tags = find ? available.filter(row => row.tag.includes(find)) : available;
    if (!tags.length) {
      els.tagList.innerHTML = '<p class="rail-empty">' + (find ? 'No tags match.' : 'No tags yet.') + '</p>';
      els.tagMore.hidden = true;
      return;
    }
    var visible = tags;
    if (!state.showAllTags) {
      // Prioritise creative terms over file format and version labels.
      // Find and Show all still expose every original tag.
      const creative = find ? tags : tags.filter(row => !state.sourceTags?.has(row.tag) &&
        !/^(pdf|website|the|here|and|midjourney .+|v\d.*)$/i.test(row.tag));
      visible = (creative.length ? creative : tags).slice(0, 20);
      state.tags.forEach(function (t) {
        if (!visible.some(function (row) { return row.tag === t; })) {
          var found = tags.filter(function (row) { return row.tag === t; })[0];
          if (found) visible = visible.concat([found]);
        }
      });
    }
    els.tagList.innerHTML = visible.map(function (row) {
      var pressed = state.tags.indexOf(row.tag) !== -1;
      return '<button class="rail-row" type="button" data-tag="' + escapeHtml(row.tag) + '" aria-pressed="' + pressed + '">' +
        '<span class="t">' + escapeHtml(row.tag) + '</span><span class="n">' + row.count + "</span></button>";
    }).join("");

    els.tagMore.hidden = visible.length >= tags.length && !state.showAllTags;
    els.tagMore.textContent = state.showAllTags ? "Show fewer" : "Show all (" + tags.length + ")";
  }

  function renderYears() {
    var years = state.allYears;
    var html = '<button class="rail-row" type="button" data-year="" aria-pressed="' + (state.year === "") + '"><span class="t">All years</span></button>';
    html += years.map(function (row) {
      var pressed = state.year === row.year;
      return '<button class="rail-row" type="button" data-year="' + escapeHtml(row.year) + '" aria-pressed="' + pressed + '">' +
        '<span class="t">' + escapeHtml(row.year) + '</span><span class="n">' + row.count + "</span></button>";
    }).join("");
    els.yearList.innerHTML = html;
  }

  function renderAuthors() {
    var find = state.authorFind.toLowerCase().replace(/^@+/, "");
    var authors = state.allAuthors.filter(function (row) {
      return !find || String(row.handle).toLowerCase().replace(/^@+/, "").indexOf(find) !== -1;
    });
    var html = '<button class="rail-row" type="button" data-author="" aria-pressed="' + (state.author === "") + '"><span class="t">All authors</span></button>';
    html += authors.map(function (row) {
      var pressed = state.author === row.handle;
      return '<button class="rail-row" type="button" data-author="' + escapeHtml(row.handle) + '" aria-pressed="' + pressed + '">' +
        '<span class="t">' + escapeHtml(handleOf(row.handle)) + '</span><span class="n">' + row.count + "</span></button>";
    }).join("");
    if (!authors.length) html += '<p class="rail-empty">No authors match.</p>';
    els.authorList.innerHTML = html;
  }

  function updateFilterChrome() {
    var count = Number(!!state.source) + Number(!!state.category) + state.tags.length + (state.author ? 1 : 0) + (state.year ? 1 : 0) + (state.q ? 1 : 0) + (state.picQuery ? 1 : 0) + (state.trait !== null ? 1 : 0);
    els.clear.hidden = count === 0;
    els.filtersBadge.hidden = count === 0;
    els.filtersBadge.textContent = String(count);

    var chips = [];
    for (const field of ["source", "category"]) {
      if (state[field]) chips.push('<button class="active-chip" type="button" data-clear="' + field + '">' + escapeHtml(state[field]) + " ×</button>");
    }
    if (state.q) {
      chips.push('<button class="active-chip" type="button" data-clear="q">“' + escapeHtml(state.q) + '” ×</button>');
    }
    if (state.picQuery) {
      chips.push('<button class="active-chip" type="button" data-clear="pic">Pictures: “' + escapeHtml(state.picQuery.q) + '” ×</button>');
      chips.push('<span class="active-chip" style="cursor:default;opacity:.72">Sorted by visual match</span>');
    }
    if (state.trait !== null && VI && VI.links && VI.links.traits[state.trait]) {
      chips.push('<button class="active-chip" type="button" data-clear="trait">Trait: ' + escapeHtml(VI.links.traits[state.trait].name) + " ×</button>");
    }
    if (state.year) {
      chips.push('<button class="active-chip" type="button" data-clear="year">' + escapeHtml(state.year) + " ×</button>");
    }
    if (state.author) {
      chips.push('<button class="active-chip" type="button" data-clear="author">' + escapeHtml(handleOf(state.author)) + " ×</button>");
    }
    state.tags.forEach(function (tag) {
      chips.push('<button class="active-chip" type="button" data-clear-tag="' + escapeHtml(tag) + '">' + escapeHtml(tag) + " ×</button>");
    });
    els.activeItems.innerHTML = chips.join("");
    els.activeBar.hidden = chips.length === 0;
    els.showing.textContent = count ? "Clear filters" : "";
    renderLibrary();
  }

  /* ---------- filtering & sorting ---------- */
  function computeFiltered() {
    const words = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var list = state.allImages.filter(function (im) {
      if (!inLibrary(im) || !matchesWords(im, words)) return false;
      if (state.source && state.source !== sourceOf(im)) return false;
      if (state.category && state.category !== im.reference?.category) return false;
      if (state.picQuery && !state.picQuery.set.has(im.id)) return false;
      if (state.author && im.author_handle.toLowerCase() !== state.author.toLowerCase()) return false;
      if (state.year && (!im.post_date || im.post_date.slice(0, 4) !== state.year)) return false;
      if (state.trait !== null && LK.memberSet && LK.memberSet[state.trait] && !LK.memberSet[state.trait].has(im.id)) return false;
      if (state.tags.length) {
        var imTags = (im.topic_tags || []).map(function (t) { return t.toLowerCase(); });
        if (state.tagMode === "or") {
          if (!state.tags.some(function (t) { return imTags.indexOf(t.toLowerCase()) !== -1; })) return false;
        } else {
          if (!state.tags.every(function (t) { return imTags.indexOf(t.toLowerCase()) !== -1; })) return false;
        }
      }
      return true;
    });

    if (state.picQuery) {
      var rank = state.picQuery.rank;
      list.sort(function (a, b) { return (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999); });
    } else if (state.sort === "oldest") {
      list.sort(function (a, b) { return a.post_date.localeCompare(b.post_date) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id); });
    } else if (state.sort === "author") {
      list.sort(function (a, b) { return a.author_handle.localeCompare(b.author_handle, undefined, { sensitivity: "base" }) || b.post_date.localeCompare(a.post_date); });
    } else if (state.sort === "shuffle") {
      var s = state.shuffleSeed;
      list = list.map(function (im) {
        s = (s * 16807) % 2147483647;
        return [im, s];
      }).sort(function (a, b) { return a[1] - b[1]; }).map(function (x) { return x[0]; });
    } else {
      list.sort(function (a, b) { return b.post_date.localeCompare(a.post_date) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id); });
    }
    return list;
  }

  /* ---------- justified no-crop grid ---------- */
  var layoutRaf = 0;
  function scheduleLayout() {
    if (layoutRaf || isCanvasView()) return;
    layoutRaf = requestAnimationFrame(function () {
      layoutRaf = 0;
      layoutGrid();
    });
  }

  function layoutGrid() {
    if (state.layout !== "grid") { els.grid.style.height = ""; return; }
    var tiles = Array.from(els.grid.children);
    var W = els.grid.clientWidth;
    if (!tiles.length || W < 40) return;
    var gap = 6;
    var cols = W < 540 ? 2 : W < 800 ? 3 : W < 1070 ? 4 : Math.max(5, Math.round(W / 250));
    var targetH = (W - (cols - 1) * gap) / (cols * 0.8);
    var rows = [];
    var row = [];
    var sumA = 0;

    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i];
      var id = tile.getAttribute("data-id");
      var a = aspects[id] || 1;
      row.push({ tile: tile, a: a });
      sumA += a;
      var naturalW = sumA * targetH + gap * (row.length - 1);
      if (naturalW >= W - 0.5) {
        var h = (W - gap * (row.length - 1)) / sumA;
        rows.push({ items: row, h: h, full: true });
        row = [];
        sumA = 0;
      }
    }
    if (row.length) {
      var lastH = Math.min(targetH, (W - gap * (row.length - 1)) / Math.max(sumA, 0.5));
      rows.push({ items: row, h: lastH, full: false });
    }

    var y = 0;
    for (var r = 0; r < rows.length; r++) {
      var rr = rows[r];
      var hPx = Math.round(rr.h);
      var x = 0;
      for (var j = 0; j < rr.items.length; j++) {
        var it = rr.items[j];
        var isLast = rr.full && j === rr.items.length - 1;
        var wPx = isLast ? Math.max(20, W - x) : Math.round(it.a * rr.h);
        it.tile.style.left = x + "px";
        it.tile.style.top = y + "px";
        it.tile.style.width = wPx + "px";
        it.tile.style.height = hPx + "px";
        x += wPx + gap;
      }
      y += hPx + gap;
    }
    els.grid.style.height = Math.max(0, y - gap) + "px";
  }

  function appendGridTiles(items, startIndex) {
    var frag = document.createDocumentFragment();
    items.forEach(function (im, offset) { frag.appendChild(buildItem(im, startIndex + offset)); });
    els.grid.appendChild(frag);
    scheduleLayout();
    syncSelection();
  }

  function showMoreGrid() {
    if (state.shown >= state.images.length) {
      els.loadMore.hidden = true;
      return;
    }
    var next = state.images.slice(state.shown, state.shown + state.pageSize);
    appendGridTiles(next, state.shown);
    state.shown += next.length;
    els.loadMore.hidden = state.shown >= state.images.length;
  }

  /* ---------- Picture Search (CLIP int8 Web Worker) ---------- */
  var PS = { w: null, ready: false, pending: null, busy: false };
  function setStatus(text, isErr) {
    els.status.textContent = text || "";
    els.status.hidden = !text;
    els.status.style.color = isErr ? "var(--danger)" : "";
  }
  function ensurePicWorker() {
    if (PS.w) return PS.w;
    try {
      PS.w = new Worker("/clip/worker.js");
    } catch (e) {
      setStatus("Picture search could not start in this browser.", true);
      return null;
    }
    setStatus("Loading picture search…");
    PS.w.onmessage = function (ev) {
      var m = ev.data;
      if (m.type === "progress" && state.qMode !== "pics") return;
      if (m.type === "progress") {
        setStatus("Loading picture search… " + Math.round((m.done / m.total) * 100) + "%");
      } else if (m.type === "ready") {
        PS.ready = true;
        if (!PS.pending && state.qMode === "pics") setStatus("");
      } else if (m.type === "result") {
        PS.busy = false;
        PS.ready = true;
        if (state.qMode !== "pics" || !els.search.value.trim()) {
          PS.pending = null;
          return;
        }
        if (PS.pending && PS.pending !== m.q) {
          var nextQ = PS.pending;
          PS.pending = null;
          runPicSearch(nextQ);
          return;
        }
        PS.pending = null;
        if (els.search.value.trim() !== m.q) return;
        var scores = m.scores || [];
        var top = scores[0] || 0;
        var n = 0;
        while (n < m.ids.length && (n < 48 || (n < 250 && scores[n] >= top - 0.06))) n++;
        var matchedIds = m.ids.slice(0, n);
        state.picQuery = {
          q: m.q,
          ids: matchedIds,
          set: new Set(matchedIds),
          rank: new Map(matchedIds.map(function (id, k) { return [id, k]; })),
          ms: m.ms
        };
        setStatus(n ? "" : "No similar pictures found.");
        render();
      } else if (m.type === "error") {
        PS.busy = false;
        PS.pending = null;
        if (state.qMode === "pics") setStatus("Couldn’t search pictures. Try again.", true);
        PS.w.terminate();
        PS.w = null;
      }
    };
    PS.w.onerror = function () {
      PS.busy = false;
      if (state.qMode === "pics") setStatus("Picture search failed to load.", true);
      PS.w = null;
    };
    PS.w.postMessage({ type: "load" });
    return PS.w;
  }

  function runPicSearch(q) {
    var w = ensurePicWorker();
    if (!w) return;
    if (PS.busy) {
      PS.pending = q;
      return;
    }
    PS.busy = true;
    PS.pending = q;
    if (PS.ready) setStatus("Searching pictures…");
    w.postMessage({ type: "query", q: q, top: 300 });
  }

  function searchHint() {
    const narrow = els.search.clientWidth < 308;
    els.search.placeholder = state.qMode === "pics"
      ? (narrow ? "Describe a picture" : "Describe a picture, style or colour")
      : (narrow ? "Search the library" : "Search images, prompts, SREF codes");
  }
  if ("ResizeObserver" in window) new ResizeObserver(searchHint).observe(els.search);

  function setQueryMode(mode) {
    if (state.qMode === mode) return;
    clearTimeout(searchTimer);
    state.qMode = mode;
    els.qmWords.setAttribute("aria-pressed", String(mode === "words"));
    els.qmPics.setAttribute("aria-pressed", String(mode === "pics"));
    els.search.value = "";
    state.q = "";
    state.picQuery = null;
    setStatus("");
    searchHint();
    if (mode === "pics") ensurePicWorker();
    render();
    els.search.focus();
  }

  /* ---------- Canvas Renderer (Map, Look, Content, Links) ---------- */
  var TW = 1.0, TH = 1.25, GAP = 0.08;
  var SH = { imgs: {}, lo: null };
  var M = {
    W: 0, H: 0, dpr: 1,
    scale: 1, minScale: 0.2, tx: 0, ty: 0,
    bw: 100, bh: 100,
    areas: [], tiles: [], dim: null,
    hover: null, drag: null, moved: false,
    raf: 0, moving: false, mvT: 0,
    layoutKey: ""
  };
  var LK = {
    idx: null, members: null, memberSet: null,
    off: 0, nodes: [], fams: [], tileOf: new Map(),
    sel: null, selSet: null,
    cloud: new Map(), disp: new Map(), from: null, to: null,
    t0: 0, raf: 0, order: []
  };

  function initVisualIndex(data) {
    VI = data;
    if (VI.dims) {
      Object.keys(VI.dims).forEach(function (id) {
        var wh = VI.dims[id];
        if (wh && wh[0] && wh[1]) {
          aspects[id] = Math.max(0.35, Math.min(3.2, wh[0] / wh[1]));
        }
      });
    }
    if (VI.links) {
      var L = VI.links;
      LK.idx = new Map(L.ids.map(function (id, k) { return [id, k]; }));
      LK.members = L.traits.map(function () { return []; });
      L.mem.forEach(function (m, k) {
        m.forEach(function (t, q) { LK.members[t].push([k, L.z[k][q]]); });
      });
      LK.members.forEach(function (a) { a.sort(function (x, y) { return y[1] - x[1]; }); });
      LK.memberSet = LK.members.map(function (a) { return new Set(a.map(function (x) { return L.ids[x[0]]; })); });
    }
    // Reused sprite paths need a new browser cache key after each rebuild.
    if (VI.sprite && VI.generated_at) {
      const version = "?v=" + encodeURIComponent(VI.generated_at);
      // Sprite filenames are reused by the index builder, even as slots move.
      VI.sprite.sheets = VI.sprite.sheets.map(path => path + version);
      if (VI.sprite.lo) VI.sprite.lo += version;
    }
    scheduleLayout();
  }

  function loadOverview() {
    if (VI?.sprite?.lo && !SH.lo) {
      var lo = new Image();
      lo.onload = function () { if (isCanvasView()) drawCanvas(); };
      lo.src = VI.sprite.lo;
      SH.lo = lo;
    }
  }

  function getSpriteSheet(si) {
    if (!VI || !VI.sprite || !VI.sprite.sheets[si]) return null;
    var im = SH.imgs[si];
    if (!im) {
      im = new Image();
      im.onload = function () { if (isCanvasView()) drawCanvas(); };
      im.src = VI.sprite.sheets[si];
      SH.imgs[si] = im;
    }
    return im.complete && im.naturalWidth ? im : null;
  }

  function drawThumb(g, id, x, y, w, h, dark) {
    var sIdx = VI && VI.slot ? VI.slot[id] : undefined;
    if (sIdx !== undefined && VI.sprite) {
      var sp = VI.sprite;
      var per = sp.cols * sp.rows;
      var si = Math.floor(sIdx / per);
      var n = sIdx % per;
      var cx = n % sp.cols, cy = Math.floor(n / sp.cols);
      if (w >= 24) {
        var sheet = getSpriteSheet(si);
        if (sheet) {
          g.drawImage(sheet, cx * sp.cw, cy * sp.ch, sp.cw, sp.ch, x, y, w, h);
          return;
        }
      }
      if (SH.lo && SH.lo.complete && SH.lo.naturalWidth) {
        g.drawImage(SH.lo, n * sp.lo_cw, si * sp.lo_ch, sp.lo_cw, sp.lo_ch, x, y, w, h);
        return;
      }
    }
    g.fillStyle = dark ? "#1a1a1a" : "#ececec";
    g.fillRect(x, y, w, h);
  }

  function orientSuffix() {
    var ratio = M.W / Math.max(1, M.H);
    if (ratio > 1.25) return "L";
    if (ratio < 0.78) return "P";
    return "";
  }

  function buildCanvasLayout() {
    if (!VI) return;
    var areas = [];
    var tiles = [];
    var bw = 40, bh = 40;

    if (state.view === "map") {
      var groups = VI.map || [];
      var pad = 1.1, headH = 2.1, gapX = 2.2, gapY = 2.4;
      var targetCols = M.W < 700 ? 2 : 4;
      var colW = [];
      var rowItems = [];
      var curRow = [], curW = 0, maxRowW = 46;
      groups.forEach(function (gr) {
        var ids = gr[state.mapOrder] || gr.content || gr.newest;
        var c = gr.c || 6;
        var r = Math.ceil(ids.length / c);
        var gw = Math.max(c * TW + pad * 2, 10.5);
        var gh = r * TH + pad * 2 + headH;
        if (curRow.length && (curRow.length >= targetCols || curW + gw > maxRowW)) {
          rowItems.push(curRow);
          curRow = [];
          curW = 0;
        }
        curRow.push({ gr: gr, ids: ids, c: c, w: gw, h: gh });
        curW += gw + gapX;
      });
      if (curRow.length) rowItems.push(curRow);

      var y = 2;
      var maxX = 0;
      rowItems.forEach(function (rlist) {
        var x = 2, rowH = 0;
        rlist.forEach(function (item) {
          areas.push({ name: item.gr.name, count: item.ids.length, x: x, y: y, w: item.w, h: item.h });
          item.ids.forEach(function (id, k) {
            var im = state.byId.get(id);
            if (!im) return;
            var tx = x + pad + (k % item.c) * TW;
            var ty = y + pad + headH + Math.floor(k / item.c) * TH;
            tiles.push({ im: im, x: tx, y: ty });
          });
          x += item.w + gapX;
          if (item.h > rowH) rowH = item.h;
        });
        if (x > maxX) maxX = x;
        y += rowH + gapY;
      });
      bw = maxX + 1;
      bh = y + 1;
    } else if (state.view === "look" || state.view === "content") {
      var baseKey = state.view === "look" ? "look" : "lookc";
      var f = VI.fields[baseKey + orientSuffix()] || VI.fields[baseKey];
      if (f) {
        var c = f.c;
        f.ids.forEach(function (id, k) {
          var im = state.byId.get(id);
          if (!im) return;
          tiles.push({ im: im, x: 1 + (k % c) * TW, y: 1 + Math.floor(k / c) * TH });
        });
        bw = c * TW + 2;
        bh = Math.ceil(f.ids.length / c) * TH + 2;
      }
    } else if (state.view === "links" && VI.links) {
      var L = VI.links;
      var R3 = L.R[3];
      var off = Math.ceil(R3 + 8);
      LK.off = off;
      LK.tileOf = new Map();
      L.ids.forEach(function (id, k) {
        var im = state.byId.get(id);
        if (!im) return;
        var t = { im: im, x: L.pos[k][0] + off, y: L.pos[k][1] + off, k: k };
        tiles.push(t);
        LK.tileOf.set(k, t);
      });
      LK.nodes = L.traits.map(function (t, j) {
        return { j: j, name: t.name, n: t.n, f: t.family, a: t.angle, x: off + L.R[1] * Math.cos(t.angle), y: off + L.R[1] * Math.sin(t.angle) };
      });
      LK.fams = L.families.map(function (f, i) {
        return { i: i, name: f.name, a: f.angle, x: off + L.R[0] * Math.cos(f.angle), y: off + L.R[0] * Math.sin(f.angle) };
      });
      LK.cloud = new Map();
      LK.disp = new Map();
      LK.sel = null;
      LK.selSet = null;
      updateLinksBar();
      bw = off * 2;
      bh = off * 2;
    }

    M.areas = areas;
    M.tiles = tiles;
    M.bw = bw;
    M.bh = bh;
  }

  function fitRect(x0, y0, w, h, padFrac) {
    var pf = padFrac == null ? 0.92 : padFrac;
    var s = Math.min((M.W * pf) / Math.max(1, w), (M.H * pf) / Math.max(1, h));
    var tx = (M.W - w * s) / 2 - x0 * s;
    var ty = (M.H - h * s) / 2 - y0 * s;
    return { scale: s, tx: tx, ty: ty };
  }

  function fitCanvas() {
    var f = fitRect(0, 0, M.bw, M.bh, 0.92);
    M.scale = f.scale;
    M.minScale = f.scale * 0.5;
    M.tx = f.tx;
    M.ty = f.ty;
    drawCanvas();
  }

  function sizeCanvas() {
    var rect = els.canvasWrap.getBoundingClientRect();
    M.W = Math.max(100, Math.round(rect.width));
    M.H = Math.max(100, Math.round(rect.height));
    M.dpr = Math.min(2, window.devicePixelRatio || 1);
    els.canvas.width = Math.round(M.W * M.dpr);
    els.canvas.height = Math.round(M.H * M.dpr);
  }

  /* ---------- Links selection & cloud animation ---------- */
  function lkPos(k) {
    var d = LK.disp.get(k);
    if (d) return d;
    var t = LK.tileOf.get(k);
    return t ? { x: t.x, y: t.y, s: 1 } : null;
  }
  function lkCenter(k) {
    var d = lkPos(k);
    return d ? { x: d.x + (TW * d.s) / 2, y: d.y + (TH * d.s) / 2 } : { x: 0, y: 0 };
  }
  function spiralAround(cx, cy, keys, size, r0, gap) {
    var out = new Map();
    var w = TW * size, h = TH * size, cell = (w + gap) * (h + gap);
    keys.forEach(function (k, i) {
      var r = r0 + Math.sqrt(((i + 0.6) * cell) / Math.PI) * 1.05;
      var a = i * 2.39996 + 0.4;
      out.set(k, { x: cx + r * Math.cos(a) - w / 2, y: cy + r * Math.sin(a) * 0.92 - h / 2, s: size });
    });
    return out;
  }
  function cloudForPost(k) {
    var L = VI.links, c = LK.tileOf.get(k);
    if (!c) return new Map();
    var cx = c.x + TW / 2, cy = c.y + TH / 2, off = LK.off;
    var rr = Math.hypot(cx - off, cy - off), want = Math.max(rr, L.R[2] + 9), f = want / (rr || 1);
    cx = off + (cx - off) * f;
    cy = off + (cy - off) * f;
    var out = new Map();
    var S0 = 5.4, S1 = 3.2;
    out.set(k, { x: cx - (TW * S0) / 2, y: cy - (TH * S0) / 2, s: S0 });
    var nn = (L.nn[k] || []).filter(function (q) { return LK.tileOf.has(q); }).slice(0, 8);
    var r1 = TH * S0 * 0.5 + TH * S1 * 0.62 + 0.8;
    nn.forEach(function (q, i) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI) / nn.length;
      out.set(q, { x: cx + r1 * Math.cos(a) * 1.06 - (TW * S1) / 2, y: cy + r1 * Math.sin(a) - (TH * S1) / 2, s: S1 });
    });
    return out;
  }
  function cloudForTrait(j) {
    var L = VI.links, n = LK.nodes[j], off = LK.off;
    var R = (L.R[1] + L.R[2]) / 2 + 8;
    var cx = off + R * Math.cos(n.a), cy = off + R * Math.sin(n.a);
    var keys = LK.members[j].map(function (x) { return x[0]; }).filter(function (q) { return LK.tileOf.has(q); }).slice(0, 28);
    var out = spiralAround(cx, cy, keys, 2.3, 0, 0.5);
    out.forEach(function (v) { v.trait = j; });
    return out;
  }
  function animateCloud(target) {
    var keys = new Set([].concat(Array.from(LK.disp.keys()), Array.from(target.keys())));
    LK.from = new Map();
    LK.to = new Map();
    keys.forEach(function (k) {
      var t = LK.tileOf.get(k);
      if (!t) return;
      var home = { x: t.x, y: t.y, s: 1 };
      LK.from.set(k, LK.disp.get(k) || home);
      LK.to.set(k, target.get(k) || home);
    });
    LK.cloud = target;
    LK.order = Array.from(target.keys()).sort(function (a, b) { return target.get(a).s - target.get(b).s; });
    LK.t0 = performance.now();
    cancelAnimationFrame(LK.raf);
    var dur = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 460;
    function step(now) {
      var e = Math.min(1, (now - LK.t0) / dur);
      e = e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2;
      LK.from.forEach(function (a, k) {
        var b = LK.to.get(k);
        LK.disp.set(k, { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, s: a.s + (b.s - a.s) * e, trait: b.trait });
      });
      drawCanvasNow();
      if (e < 1) LK.raf = requestAnimationFrame(step);
      else {
        LK.disp = new Map(target);
        LK.from = LK.to = null;
        drawCanvasNow();
      }
    }
    LK.raf = requestAnimationFrame(step);
  }
  function fitCloud(target) {
    if (!target.size) { fitCanvas(); return; }
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    target.forEach(function (d) {
      x0 = Math.min(x0, d.x);
      y0 = Math.min(y0, d.y);
      x1 = Math.max(x1, d.x + TW * d.s);
      y1 = Math.max(y1, d.y + TH * d.s);
    });
    var f = fitRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4, 0.84);
    M.scale = f.scale;
    M.tx = f.tx;
    M.ty = f.ty;
  }
  function linksSelect(sel) {
    LK.sel = sel;
    if (!sel) {
      LK.selSet = null;
      animateCloud(new Map());
      fitCanvas();
    } else if (sel.type === "post") {
      var L = VI.links;
      var ids = new Set([L.ids[sel.k]].concat((L.nn[sel.k] || []).slice(0, 8).map(function (q) { return L.ids[q]; })));
      LK.selSet = ids;
      var cl = cloudForPost(sel.k);
      animateCloud(cl);
      fitCloud(cl);
    } else if (sel.type === "trait") {
      LK.selSet = LK.memberSet[sel.j];
      var cl2 = cloudForTrait(sel.j);
      animateCloud(cl2);
      fitCloud(cl2);
    }
    updateLinksBar();
    drawCanvas();
  }
  function updateLinksBar() {
    if (state.view !== "links" || !LK.sel || !VI || !VI.links) {
      els.linksBar.hidden = true;
      return;
    }
    var L = VI.links;
    if (LK.sel.type === "post") {
      var im = state.byId.get(L.ids[LK.sel.k]);
      var tNames = (L.mem[LK.sel.k] || []).map(function (j) { return L.traits[j].name; }).join(" · ");
      els.linksBarInfo.textContent = (im ? handleOf(im.author_handle) + " — " : "") + tNames;
      els.linksBarOpen.hidden = false;
      els.linksBarFilter.hidden = true;
    } else {
      var tr = L.traits[LK.sel.j];
      els.linksBarInfo.textContent = tr.name + " (" + tr.n + " works)";
      els.linksBarOpen.hidden = true;
      els.linksBarFilter.hidden = false;
    }
    els.linksBar.hidden = false;
  }

  function drawCanvas() {
    if (!M.raf) M.raf = requestAnimationFrame(function () { M.raf = 0; drawCanvasNow(); });
  }

  function drawCanvasNow() {
    if (!isCanvasView() || !VI) return;
    var g = els.canvas.getContext("2d");
    var dark = currentTheme() === "dark";
    var bg = dark ? "#000000" : "#ffffff";
    var fg = dark ? "#ffffff" : "#111111";
    var muted = dark ? "#888888" : "#666666";
    var rule = dark ? "#242424" : "#e5e5e5";
    var dimFill = dark ? "rgba(0,0,0,0.84)" : "rgba(255,255,255,0.84)";

    var s = M.scale, tx = M.tx, ty = M.ty;
    g.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
    g.fillStyle = bg;
    g.fillRect(0, 0, M.W, M.H);

    var vx0 = -tx / s, vy0 = -ty / s, vx1 = (M.W - tx) / s, vy1 = (M.H - ty) / s;

    // Map group frames & headers
    if (state.view === "map") {
      g.strokeStyle = rule;
      g.lineWidth = 1;
      for (var ai = 0; ai < M.areas.length; ai++) {
        var a = M.areas[ai];
        if (a.x > vx1 || a.y > vy1 || a.x + a.w < vx0 || a.y + a.h < vy0) continue;
        var ax = tx + a.x * s, ay = ty + a.y * s, aw = a.w * s, ah = a.h * s;
        g.strokeRect(ax, ay, aw, ah);
        if (s * 1.4 >= 7) {
          g.fillStyle = fg;
          g.font = "400 " + Math.max(9, Math.min(13, s * 0.95)) + 'px "DM Mono", monospace';
          g.textBaseline = "top";
          g.textAlign = "left";
          g.fillText(a.name.toUpperCase() + " · " + a.count, ax + Math.max(6, s * 1.0), ay + Math.max(5, s * 0.7));
        }
      }
    }

    // Links radial guides & connectors (under tiles)
    if (state.view === "links" && VI.links) {
      var L = VI.links, off = LK.off;
      var cx0 = tx + off * s, cy0 = ty + off * s;
      // Subtle guide rings
      g.strokeStyle = rule;
      g.lineWidth = 1;
      [L.R[0], L.R[1], L.R[2]].forEach(function (R) {
        g.beginPath();
        g.arc(cx0, cy0, R * s, 0, Math.PI * 2);
        g.stroke();
      });
      // Family -> Trait spokes
      LK.nodes.forEach(function (nd) {
        var activeFam = state.linksFamily === -1 || state.linksFamily === nd.f;
        var activeSel = !LK.sel || (LK.sel.type === "trait" && LK.sel.j === nd.j) || (LK.sel.type === "post" && L.mem[LK.sel.k].indexOf(nd.j) !== -1);
        var fam = LK.fams[nd.f];
        g.strokeStyle = activeFam && activeSel ? (dark ? "rgba(255,255,255,0.22)" : "rgba(17,17,17,0.18)") : rule;
        g.lineWidth = activeSel && LK.sel ? 1.2 : 0.7;
        g.beginPath();
        g.moveTo(tx + fam.x * s, ty + fam.y * s);
        g.lineTo(tx + nd.x * s, ty + nd.y * s);
        g.stroke();
      });
      // Dashed connectors when a post is selected
      if (LK.sel && LK.sel.type === "post") {
        var c0 = lkCenter(LK.sel.k);
        g.save();
        g.setLineDash([4, 4]);
        g.strokeStyle = fg;
        g.lineWidth = 1.1;
        (L.nn[LK.sel.k] || []).slice(0, 8).forEach(function (q) {
          var c1 = lkCenter(q);
          g.beginPath();
          g.moveTo(tx + c0.x * s, ty + c0.y * s);
          g.lineTo(tx + c1.x * s, ty + c1.y * s);
          g.stroke();
        });
        g.restore();
      }
    }

    // Draw base tiles
    var tw = s * TW;
    var gp = Math.max(tw * GAP, tw > 6 ? 1 : 0);
    var lkOn = state.view === "links" && LK.disp.size > 0;
    for (var ti = 0; ti < M.tiles.length; ti++) {
      var t = M.tiles[ti];
      if (t.x > vx1 || t.y > vy1 || t.x + TW < vx0 || t.y + TH < vy0) continue;
      if (lkOn && LK.disp.has(t.k)) continue;
      var x = tx + t.x * s + gp / 2, y = ty + t.y * s + gp / 2;
      var w = tw - gp, h = TH * s - gp;
      var faint = (M.dim && !M.dim.has(t.im.id)) ||
        (state.view === "links" && LK.selSet && !LK.selSet.has(t.im.id)) ||
        (state.view === "links" && state.linksFamily !== -1 && VI.links && !VI.links.mem[t.k].some(function (j) { return VI.links.traits[j].family === state.linksFamily; }));
      drawThumb(g, t.im.id, x, y, w, h, dark);
      if (faint) {
        g.fillStyle = dimFill;
        g.fillRect(x, y, w, h);
      }
    }

    // Draw animated Links cloud tiles on top
    if (lkOn) {
      LK.order.forEach(function (k) {
        var d = LK.disp.get(k);
        var tile = LK.tileOf.get(k);
        if (!d || !tile) return;
        var x = tx + d.x * s, y = ty + d.y * s, w = TW * d.s * s, h = TH * d.s * s;
        drawThumb(g, tile.im.id, x, y, w, h, dark);
        g.strokeStyle = (LK.sel && LK.sel.type === "post" && LK.sel.k === k) ? fg : rule;
        g.lineWidth = (LK.sel && LK.sel.type === "post" && LK.sel.k === k) ? 2 : 1;
        g.strokeRect(x, y, w, h);
      });
    }

    // Links trait & family labels (over tiles)
    if (state.view === "links" && VI.links) {
      var L2 = VI.links;
      var fontSize = Math.max(9, Math.min(12, s * 1.15));
      g.font = "400 " + fontSize + 'px "DM Mono", monospace';
      g.textBaseline = "middle";
      LK.nodes.forEach(function (nd) {
        var nx = tx + nd.x * s, ny = ty + nd.y * s;
        if (nx < -120 || nx > M.W + 120 || ny < -40 || ny > M.H + 40) return;
        var isSel = LK.sel && LK.sel.type === "trait" && LK.sel.j === nd.j;
        var isHov = M.hover && M.hover.type === "trait" && M.hover.j === nd.j;
        var inFam = state.linksFamily === -1 || state.linksFamily === nd.f;
        g.fillStyle = isSel || isHov ? fg : (inFam ? fg : muted);
        g.beginPath();
        g.arc(nx, ny, isSel || isHov ? 4.5 : 2.8, 0, Math.PI * 2);
        g.fill();
        if (s >= 2.2 || isSel || isHov) {
          var right = Math.cos(nd.a) >= 0;
          g.textAlign = right ? "right" : "left";
          g.fillStyle = isSel || isHov ? fg : (inFam ? muted : rule);
          g.fillText(nd.name, nx + (right ? -7 : 7), ny);
        }
      });
      // Family hub labels
      g.font = "800 " + Math.max(9, Math.min(11, s * 1.2)) + 'px "Unbounded", sans-serif';
      g.textAlign = "center";
      LK.fams.forEach(function (fam) {
        var fx = tx + fam.x * s, fy = ty + fam.y * s;
        var inFam = state.linksFamily === -1 || state.linksFamily === fam.i;
        g.fillStyle = inFam ? fg : muted;
        g.fillText(fam.name.toUpperCase(), fx, fy);
      });
    }

    // Hover outline
    if (M.hover && M.hover.type === "tile") {
      var ht = M.hover.tile;
      var hd = (state.view === "links" && LK.disp.get(ht.k)) || { x: ht.x, y: ht.y, s: 1 };
      g.strokeStyle = fg;
      g.lineWidth = 2;
      g.strokeRect(tx + hd.x * s, ty + hd.y * s, TW * hd.s * s, TH * hd.s * s);
    }
  }

  function hitTest(px, py) {
    var wx = (px - M.tx) / M.scale;
    var wy = (py - M.ty) / M.scale;
    // Check Links cloud tiles first (topmost)
    if (state.view === "links" && LK.disp.size) {
      for (var i = LK.order.length - 1; i >= 0; i--) {
        var k = LK.order[i];
        var d = LK.disp.get(k);
        if (d && wx >= d.x && wx <= d.x + TW * d.s && wy >= d.y && wy <= d.y + TH * d.s) {
          return { type: "tile", tile: LK.tileOf.get(k) };
        }
      }
    }
    // Check Links trait nodes
    if (state.view === "links" && LK.nodes.length) {
      var bestN = null, bestD = (14 / M.scale);
      for (var ni = 0; ni < LK.nodes.length; ni++) {
        var nd = LK.nodes[ni];
        var dist = Math.hypot(wx - nd.x, wy - nd.y);
        if (dist < bestD) { bestD = dist; bestN = nd; }
      }
      if (bestN) return { type: "trait", j: bestN.j, node: bestN };
    }
    // Check base tiles
    for (var ti = M.tiles.length - 1; ti >= 0; ti--) {
      var t = M.tiles[ti];
      if (wx >= t.x && wx <= t.x + TW && wy >= t.y && wy <= t.y + TH) {
        return { type: "tile", tile: t };
      }
    }
    return null;
  }

  function updateCanvasTip(hit, px, py) {
    if (!hit) {
      els.canvasTip.hidden = true;
      els.canvas.classList.remove("pointer");
      return;
    }
    els.canvas.classList.add("pointer");
    if (hit.type === "trait") {
      els.canvasTip.innerHTML = '<div class="tip-meta">VISUAL TRAIT · ' + hit.node.n + ' WORKS</div><div class="tip-title">' + escapeHtml(hit.node.name) + "</div>";
    } else {
      var im = hit.tile.im;
      els.canvasTip.innerHTML = '<div class="tip-meta">' + escapeHtml(handleOf(im.author_handle)) + " · " + escapeHtml(im.post_date) + '</div><div class="tip-title">' + escapeHtml(im.title) + "</div>";
    }
    els.canvasTip.hidden = false;
    var left = Math.min(M.W - 270, Math.max(12, px + 14));
    var top = Math.min(M.H - 72, Math.max(12, py + 14));
    els.canvasTip.style.left = left + "px";
    els.canvasTip.style.top = top + "px";
  }

  function zoomAt(factor, cx, cy) {
    var next = Math.max(M.minScale, Math.min(180, M.scale * factor));
    var k = next / M.scale;
    M.tx = cx - (cx - M.tx) * k;
    M.ty = cy - (cy - M.ty) * k;
    M.scale = next;
    drawCanvas();
  }

  function wireCanvas() {
    var cv = els.canvas;
    cv.addEventListener("pointerdown", function (e) {
      cv.setPointerCapture(e.pointerId);
      M.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: M.tx, ty: M.ty };
      M.moved = false;
      cv.classList.add("dragging");
    });
    cv.addEventListener("pointermove", function (e) {
      var rect = cv.getBoundingClientRect();
      var px = e.clientX - rect.left, py = e.clientY - rect.top;
      if (M.drag && M.drag.id === e.pointerId) {
        var dx = e.clientX - M.drag.x, dy = e.clientY - M.drag.y;
        if (Math.hypot(dx, dy) > 4) M.moved = true;
        M.tx = M.drag.tx + dx;
        M.ty = M.drag.ty + dy;
        els.canvasTip.hidden = true;
        drawCanvas();
        return;
      }
      var hit = hitTest(px, py);
      var prevKey = M.hover ? (M.hover.type + ":" + (M.hover.j != null ? M.hover.j : M.hover.tile.im.id)) : "";
      var nextKey = hit ? (hit.type + ":" + (hit.j != null ? hit.j : hit.tile.im.id)) : "";
      M.hover = hit;
      updateCanvasTip(hit, px, py);
      if (prevKey !== nextKey) drawCanvas();
    });
    cv.addEventListener("pointerup", function (e) {
      if (!M.drag || M.drag.id !== e.pointerId) return;
      cv.classList.remove("dragging");
      var wasMoved = M.moved;
      M.drag = null;
      if (wasMoved) return;
      var rect = cv.getBoundingClientRect();
      var hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
      if (!hit) {
        if (state.view === "links" && LK.sel) linksSelect(null);
        return;
      }
      if (hit.type === "trait") {
        linksSelect({ type: "trait", j: hit.j });
      } else if (hit.type === "tile") {
        if (state.view === "links") {
          if (LK.sel && LK.sel.type === "post" && LK.sel.k === hit.tile.k) {
            openLightboxById(hit.tile.im.id);
          } else {
            linksSelect({ type: "post", k: hit.tile.k });
          }
        } else {
          openLightboxById(hit.tile.im.id);
        }
      }
    });
    cv.addEventListener("pointerleave", function () {
      M.hover = null;
      els.canvasTip.hidden = true;
      drawCanvas();
    });
    cv.addEventListener("wheel", function (e) {
      e.preventDefault();
      var rect = cv.getBoundingClientRect();
      var f = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomAt(f, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    els.zoomIn.addEventListener("click", function () { zoomAt(1.35, M.W / 2, M.H / 2); });
    els.zoomOut.addEventListener("click", function () { zoomAt(1 / 1.35, M.W / 2, M.H / 2); });
    els.zoomFit.addEventListener("click", function () {
      if (state.view === "links" && LK.sel) linksSelect(null);
      else fitCanvas();
    });
    els.linksBarOpen.addEventListener("click", function () {
      if (LK.sel && LK.sel.type === "post" && VI && VI.links) {
        openLightboxById(VI.links.ids[LK.sel.k]);
      }
    });
    els.linksBarFilter.addEventListener("click", function () {
      if (LK.sel && LK.sel.type === "trait") {
        state.trait = LK.sel.j;
        setView("grid");
      }
    });
    els.linksBarClear.addEventListener("click", function () { linksSelect(null); });
  }

  function renderCanvasView() {
    loadOverview();
    els.gridWrap.hidden = true;
    els.canvasWrap.hidden = false;
    els.mapOrderCtl.hidden = state.view !== "map";
    els.linksFamCtl.hidden = state.view !== "links";

    if (!VI) {
      els.canvasNote.textContent = "Loading visual index…";
      return;
    }
    sizeCanvas();
    var key = state.view + ":" + state.mapOrder + ":" + orientSuffix();
    if (M.layoutKey !== key) {
      M.layoutKey = key;
      buildCanvasLayout();
      fitCanvas();
    }
    M.dim = state.images.length === state.allImages.length ? null : new Set(state.images.map(function (im) { return im.id; }));
    var matchedText = M.dim ? (state.images.length + " of " + state.allImages.length + " highlighted") : (state.allImages.length + " works");
    if (state.view === "map") els.canvasNote.textContent = "Map · " + matchedText + " · scroll to zoom, drag to pan";
    else if (state.view === "look") els.canvasNote.textContent = "Look (colour & form) · " + matchedText;
    else if (state.view === "content") els.canvasNote.textContent = "Content (visual similarity) · " + matchedText;
    else if (state.view === "links") els.canvasNote.textContent = "Links (37 visual traits) · " + matchedText + " · click a tile or trait";
    updateLinksBar();
    drawCanvas();
  }

  /* ---------- main render ---------- */
  function render() {
    if (!els.lb.hidden) { needsRefresh = true; return; }
    applyLayoutClass();
    els.grid.classList.toggle("in-collection", !!state.collection);
    state.images = computeFiltered();
    state.total = state.images.length;
    updateFilterChrome();

    if (isCanvasView()) {
      renderCanvasView();
      return;
    }

    els.canvasWrap.hidden = true;
    els.gridWrap.hidden = false;
    els.grid.innerHTML = "";
    els.grid.style.height = "0px";
    state.shown = 0;
    els.empty.hidden = state.images.length > 0;
    if (state.images.length > 0) showMoreGrid();
    syncSelection();
  }

  function setView(v) {
    state.view = v;
    els.viewMenu.hidden = true;
    els.viewBtn.setAttribute("aria-expanded", "false");
    $("select-mode").hidden = v !== "grid";
    if (v !== "grid" && selecting) endSelection();
    Array.from(els.views.querySelectorAll("button")).forEach(function (b) {
      b.setAttribute("aria-checked", String(b.getAttribute("data-view") === v));
    });
    if (v !== "links") {
      LK.sel = null;
      LK.selSet = null;
    }
    M.layoutKey = "";
    render();
    window.scrollTo({ top: 0 });
  }

  /* ---------- lightbox ---------- */
  function openLightboxById(id) {
    var idx = state.images.findIndex(function (im) { return im.id === id; });
    if (idx === -1) {
      var im = state.byId.get(id);
      if (!im) return;
      needsRefresh = true;
      state.images = [im].concat(state.images);
      idx = 0;
    }
    openLightbox(idx);
  }

  function openLightbox(index) {
    if (index < 0 || index >= state.images.length) return;
    if (els.lb.hidden) {
      lightboxOrigin = document.activeElement;
      document.querySelector(".top").inert = true;
      document.querySelector(".layout").inert = true;
    }
    state.lightboxIndex = index;
    var im = state.images[index];
    if (im.media_url) els.lbImage.src = im.media_url;
    else els.lbImage.removeAttribute("src");
    els.lbImage.alt = im.title;
    els.lbTitle.textContent = im.title;
    els.lbMeta.textContent = handleOf(im.author_handle) + " · " + im.post_date;
    els.lbDesc.textContent = im.visual_description || "";
    els.lbPost.textContent = im.post_text || "—";
    els.lbCount.textContent = (index + 1) + " / " + state.images.length;
    els.lbTags.innerHTML = (im.topic_tags || []).map(function (tag) {
      return '<button type="button" data-lb-tag="' + escapeHtml(tag) + '">' + escapeHtml(tag) + "</button>";
    }).join("");

    // Traits & Similar look-alikes from visual index
    var k = LK.idx ? LK.idx.get(im.id) : undefined;
    if (k !== undefined && VI && VI.links) {
      var L = VI.links;
      var trs = L.mem[k] || [];
      if (trs.length) {
        els.lbTraitsBlock.hidden = false;
        els.lbTraits.innerHTML = trs.map(function (j) {
          return '<button type="button" class="lb-trait-btn" data-lb-trait="' + j + '">' + escapeHtml(L.traits[j].name) + "</button>";
        }).join("");
      } else {
        els.lbTraitsBlock.hidden = true;
      }
      var simIds = (L.nn[k] || []).slice(0, 6).map(function (q) { return L.ids[q]; }).filter(function (sid) { return state.byId.has(sid); });
      if (simIds.length) {
        els.lbSimBlock.hidden = false;
        els.lbSim.innerHTML = simIds.map(function (sid) {
          var simIm = state.byId.get(sid);
          return '<button type="button" class="lb-sim-btn" data-sim-id="' + escapeHtml(sid) + '" title="' + escapeHtml(simIm.title) + '"><img src="' + thumbUrl(sid) + '" alt="' + escapeHtml(simIm.title) + '" loading="lazy"></button>';
        }).join("");
      } else {
        els.lbSimBlock.hidden = true;
      }
    } else {
      els.lbTraitsBlock.hidden = true;
      els.lbSimBlock.hidden = true;
    }

    els.lb.hidden = false;
    els.lb.classList.add("open");
    els.lb.classList.remove("sheet-collapsed");
    els.lbSheet.setAttribute("aria-expanded", "true");
    $("lb-drawer-body").scrollTop = 0;
    if (!els.lb.contains(document.activeElement)) els.lbClose.focus({ preventScroll: true });
    document.body.style.overflow = "hidden";
  }

  function closeLightbox() {
    if (cancelQuestion) cancelQuestion();
    els.lb.classList.remove("open");
    els.lb.hidden = true;
    state.lightboxIndex = -1;
    document.body.style.overflow = "";
    document.querySelector(".top").inert = false;
    document.querySelector(".layout").inert = false;
    if (location.hash.startsWith("#ref=")) history.replaceState(null, "", location.pathname + location.search);
    if (needsRefresh) { needsRefresh = false; renderKeepScroll(); }
    if (lightboxOrigin?.isConnected) lightboxOrigin.focus({ preventScroll: true });
  }

  function stepLightbox(delta) {
    if (cancelQuestion) cancelQuestion();
    if (state.lightboxIndex < 0 || !state.images.length) return;
    var next = (state.lightboxIndex + delta + state.images.length) % state.images.length;
    openLightbox(next);
  }

  /* ---------- mobile rail ---------- */
  function openRail() {
    els.rail.classList.add("open");
    els.railClose.focus();
    document.body.classList.add("filter-open");
    els.scrim.hidden = false;
    els.filtersBtn.setAttribute("aria-expanded", "true");
  }
  function closeRail() {
    els.rail.classList.remove("open");
    document.body.classList.remove("filter-open");
    els.scrim.hidden = true;
    els.filtersBtn.setAttribute("aria-expanded", "false");
  }

  // The catalogue is already in memory. Match every image, including references
  // beyond the public paged API's 96-result cap.
  var searchTimer = 0;
  function runWordsSearch(q) {
    state.q = q;
    setStatus("");
    render();
    window.scrollTo({top: 0});
  }

  /* ---------- Curation: likes, collections, tag editing, layouts ---------- */
  var LAYOUTS = ["grid", "list", "cards", "headlines", "moodboard"];
  var LAYOUT_LABEL = { grid: "Grid", list: "List", cards: "Cards", headlines: "Headlines", moodboard: "Moodboard" };
  state.layout = "grid";
  try { var sl = localStorage.getItem("cs-layout"); if (LAYOUTS.indexOf(sl) !== -1) state.layout = sl; } catch (e) {}
  state.likedOnly = false;
  state.collection = "";
  state.collections = [];
  state.railEdit = null; // { id, mode: "menu" | "rename" | "delete" }
  state.newCollOpen = false;

  var HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.2 4.6 12.9a4.6 4.6 0 0 1 0-6.5 4.6 4.6 0 0 1 6.5 0l.9.9.9-.9a4.6 4.6 0 0 1 6.5 0 4.6 4.6 0 0 1 0 6.5Z"/></svg>';
  var PLUS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H10l2 2h6.5A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z"/><path d="M12 10.5v5M9.5 13h5"/></svg>';

  Object.assign(els, {
    viewBtn: $("view-btn"), viewMenu: $("view-menu"),
    libraryList: $("library-list"), collList: $("collection-list"), collNewBtn: $("coll-new-btn"), collNew: $("coll-new"),
    lbLike: $("lb-like"), lbTagMsg: $("lb-tag-msg"), lbTagInput: $("lb-tag-input"), lbTagSugg: $("lb-tag-sugg"), lbTagForm: $("lb-tag-form"),
    lbColls: $("lb-colls"), lbCollMsg: $("lb-coll-msg"), lbCollForm: $("lb-coll-form"), lbCollInput: $("lb-coll-input"), lbRemoveColl: $("lb-remove-coll"),
    collPop: $("coll-pop")
  });

  async function apiSend(path, method, body) {
    var opts = { method: method, credentials: "same-origin", headers: {} };
    if (body !== undefined) { opts.headers["content-type"] = "application/json"; opts.body = JSON.stringify(body); }
    var response = await fetch(path, opts);
    if (response.status === 401) { window.location.reload(); throw new Error("Unauthorized"); }
    var data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      var err = new Error((data && data.error) || ("Request failed (" + response.status + ")"));
      err.status = response.status;
      throw err;
    }
    return data || {};
  }

  function collsOf(im) { if (!Array.isArray(im.collection_ids)) im.collection_ids = []; return im.collection_ids; }
  function collById(id) { for (var i = 0; i < state.collections.length; i++) if (state.collections[i].id === id) return state.collections[i]; return null; }
  function recountCollections() {
    var counts = {};
    state.allImages.forEach(function (im) { collsOf(im).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; }); });
    state.collections.forEach(function (c) { c.image_count = counts[c.id] || 0; });
  }
  function likedCount() { var n = 0; state.allImages.forEach(function (im) { if (im.liked) n++; }); return n; }
  function normTag(t) { return String(t == null ? "" : t).trim().replace(/\s+/g, " ").toLowerCase(); }

  function likeBtnHtml(im, cls) {
    var on = !!im.liked;
    return '<button type="button" class="ic like-btn ' + (cls || "") + '" data-like="' + escapeHtml(im.id) + '" aria-pressed="' + on + '" aria-label="' + (on ? "Unlike" : "Like") + '" title="' + (on ? "Unlike" : "Like") + '">' + HEART_SVG + "</button>";
  }
  function collBtnHtml(im) {
    var n = collsOf(im).length;
    return '<button type="button" class="coll-btn' + (n ? " in-coll" : "") + '" data-coll-for="' + escapeHtml(im.id) + '" aria-haspopup="dialog" aria-expanded="false" aria-label="Add to collection" title="Add to collection">' + PLUS_SVG + (n ? '<span class="cn">' + n + "</span>" : "") + "</button>";
  }
  function toolsHtml(im) {
    const copy = im.reference?.prompt ? '<button type="button" class="ic quick-copy" data-copy-ref="' + escapeHtml(im.id) + '" aria-label="Copy original prompt" title="Copy original prompt">' + uiIcon("copy") + '</button>' : "";
    return '<span class="tile-tools">' + copy + likeBtnHtml(im) + collBtnHtml(im) + "</span>";
  }
  function tagsHtml(im, withAdd) {
    var tags = im.topic_tags || [];
    var shown = tags.slice(0, 3);
    var html = shown.map(function (t) { return '<button type="button" class="row-tag" data-row-tag="' + escapeHtml(t) + '">' + escapeHtml(t) + "</button>"; }).join("");
    if (tags.length > shown.length) html += '<span class="row-tag" style="cursor:default">+' + (tags.length - shown.length) + "</span>";
    if (withAdd) html += '<button type="button" class="tag-add-btn" data-tag-add="' + escapeHtml(im.id) + '">+ Tag</button>';
    return html;
  }
  function makeImg(im, index) {
    if (!im.media_url) {
      const fallback = document.createElement("span");
      fallback.className = "text-ref";
      fallback.textContent = im.title + " · Preview unavailable";
      return fallback;
    }
    var img = document.createElement("img");
    const size = im.width && im.height ? [im.width, im.height] : VI?.dims?.[im.id];
    if (size) {
      img.width = size[0];
      img.height = size[1];
    }
    img.src = thumbUrl(im.id);
    img.alt = im.title || "";
    img.loading = index < 24 ? "eager" : "lazy";
    img.decoding = "async";
    img.onerror = function () { if (img.src.indexOf("/thumb/") !== -1) img.src = im.media_url; };
    return img;
  }
  function htmlToEl(html) { var t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function wireOpen(root, id) {
    root.addEventListener("click", function (event) {
      const target = event.target;
      if (!target.closest("[data-open]")) {
        if (target.closest("button, a, input, select, textarea, form, .tile-tools, .row-acts")) return;
        if (window.getSelection()?.type === "Range") return;
      }
      openLightboxById(id);
    });
  }

  function buildItem(im, index) {
    var lay = state.layout;
    var id = escapeHtml(im.id);
    var title = escapeHtml(im.title || "Untitled");
    var author = escapeHtml(credit(im));
    var date = escapeHtml(im.post_date || im.reference?.category || "");
    var byline = date ? author + " · " + date : author;
    var summary = escapeHtml(im.reference?.notes || (kindOf(im) === "post" ? im.visual_description : im.reference?.prompt) || "");
    var el;
    if (lay === "list") {
      el = htmlToEl('<article class="lrow" data-id="' + id + '">' +
        '<button type="button" class="lrow-thumb" data-open aria-label="Open ' + title + '"></button>' +
        '<div class="lrow-main"><button type="button" class="row-title" data-open>' + title + '</button><p class="row-desc">' + summary + "</p></div>" +
        '<div class="row-tags">' + tagsHtml(im, true) + "</div>" +
        '<span class="row-author">' + author + "</span>" +
        '<span class="row-date">' + date + "</span>" +
        '<span class="row-acts">' + likeBtnHtml(im) + collBtnHtml(im) + "</span></article>");
      el.querySelector(".lrow-thumb").appendChild(makeImg(im, index));
    } else if (lay === "cards") {
      el = htmlToEl('<article class="card" data-id="' + id + '">' +
        '<button type="button" class="crow-thumb" data-open aria-label="Open ' + title + '"></button>' +
        '<div class="card-body"><button type="button" class="row-title card-title" data-open>' + title + "</button>" +
        '<p class="card-desc">' + summary + "</p>" +
        '<div class="row-tags">' + tagsHtml(im, true) + "</div>" +
        '<div class="card-foot"><span class="row-author">' + byline + '</span><span class="row-acts">' + likeBtnHtml(im) + collBtnHtml(im) + "</span></div></div></article>");
      el.querySelector(".crow-thumb").appendChild(makeImg(im, index));
      if (im.reference?.prompt) {
        el.querySelector(".card-body").insertAdjacentHTML("beforeend", '<div class="card-ref"><code>' +
          escapeHtml(im.reference.sref ? "--sref " + im.reference.sref : "Prompt reference") +
          '</code><button type="button" class="mini-link" data-copy-ref="' + id + '">Copy prompt</button></div>');
      }
    } else if (lay === "headlines") {
      el = htmlToEl('<article class="hrow" data-id="' + id + '">' +
        '<button type="button" class="hrow-thumb" data-open aria-label="Open ' + title + '"></button>' +
        '<button type="button" class="row-title" data-open>' + title + "</button>" +
        '<div class="row-tags">' + tagsHtml(im, false) + "</div>" +
        '<span class="row-meta">' + byline + "</span>" +
        '<span class="row-acts">' + likeBtnHtml(im) + collBtnHtml(im) + "</span></article>");
      el.querySelector(".hrow-thumb").appendChild(makeImg(im, index));
    } else if (lay === "moodboard") {
      el = htmlToEl('<figure class="mb-item" data-id="' + id + '"><button type="button" class="mb-open" data-open aria-label="Open ' + title + '"></button>' + toolsHtml(im) + "</figure>");
      var mimg = makeImg(im, index);
      el.insertBefore(mimg, el.firstChild);
    } else {
      el = document.createElement("div");
      el.className = "tile";
      el.setAttribute("data-id", im.id);
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.setAttribute("aria-label", (im.title || "") + " · " + credit(im));
      var img = makeImg(im, index);
      img.onload = function () {
        el.classList.add("loaded");
        if (!aspects[im.id] && img.naturalWidth && img.naturalHeight) {
          aspects[im.id] = Math.max(0.35, Math.min(3.2, img.naturalWidth / img.naturalHeight));
          scheduleLayout();
        }
      };
      if (img.complete) el.classList.add("loaded");
      var cap = document.createElement("span");
      cap.className = "cap";
      cap.textContent = caption(im);
      el.appendChild(img);
      el.appendChild(cap);
      el.insertAdjacentHTML("beforeend", toolsHtml(im));
      el.addEventListener("click", function (e) { if (!e.target.closest(".tile-tools")) openLightboxById(im.id); });
      el.addEventListener("keydown", function (e) {
        if ((e.key === "Enter" || e.key === " ") && e.target === el) { e.preventDefault(); openLightboxById(im.id); }
      });
    }
    if (lay !== "grid") {
      wireOpen(el, im.id);
    }
    syncItemFlags(el, im);
    return el;
  }

  function syncItemFlags(el, im) {
    el.classList.toggle("is-liked", !!im.liked);
    el.classList.toggle("in-coll", collsOf(im).length > 0);
  }

  function refreshItemDom(id) {
    var im = state.byId.get(id);
    if (!im) return;
    Array.from(els.grid.querySelectorAll('[data-id="' + cssEscape(id) + '"]')).forEach(function (el) {
      syncItemFlags(el, im);
      Array.from(el.querySelectorAll("[data-like]")).forEach(function (b) {
        b.setAttribute("aria-pressed", String(!!im.liked));
        b.setAttribute("aria-label", im.liked ? "Unlike" : "Like");
        b.setAttribute("title", im.liked ? "Unlike" : "Like");
      });
      Array.from(el.querySelectorAll("[data-coll-for]")).forEach(function (b) {
        var n = collsOf(im).length;
        b.classList.toggle("in-coll", n > 0);
        var cn = b.querySelector(".cn");
        if (n && !cn) b.insertAdjacentHTML("beforeend", '<span class="cn">' + n + "</span>");
        else if (n && cn) cn.textContent = String(n);
        else if (!n && cn) cn.remove();
      });
    });
    if (state.lightboxIndex >= 0 && state.images[state.lightboxIndex] && state.images[state.lightboxIndex].id === id) syncLightboxCuration(im);
  }
  function cssEscape(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'); }

  function refreshRowTags(id) {
    var im = state.byId.get(id);
    if (!im) return;
    Array.from(els.grid.querySelectorAll('[data-id="' + cssEscape(id) + '"]')).forEach(function (el) {
      var box = el.querySelector(".row-tags");
      if (!box) return;
      var withAdd = !!box.querySelector("[data-tag-add]") || !!box.querySelector(".inline-tag-form") || el.classList.contains("lrow") || el.classList.contains("card");
      box.innerHTML = tagsHtml(im, withAdd && state.layout !== "headlines");
      var f = el.querySelector(".inline-tag-form"), er = el.querySelector(".inline-err");
      if (f) f.remove(); if (er) er.remove();
    });
  }

  function applyLayoutClass() {
    LAYOUTS.forEach(function (l) { els.grid.classList.toggle("lay-" + l, l === state.layout); });
    if (state.layout !== "grid") els.grid.style.height = "";
    if (els.viewBtn) els.viewBtn.textContent = isCanvasView() ? state.view[0].toUpperCase() + state.view.slice(1) : LAYOUT_LABEL[state.layout];
    if (els.viewMenu) Array.from(els.viewMenu.querySelectorAll("button[data-layout]")).forEach(function (b) {
      b.setAttribute("aria-checked", String(!isCanvasView() && b.getAttribute("data-layout") === state.layout));
    });
  }
  function setLayout(l) {
    if (LAYOUTS.indexOf(l) === -1) return;
    state.layout = l;
    try { localStorage.setItem("cs-layout", l); } catch (e) {}
    applyLayoutClass();
    if (state.view !== "grid") setView("grid");
    else { render(); window.scrollTo({ top: 0 }); }
  }

  /* ---------- likes ---------- */
  var likeBusy = {};
  async function toggleLike(id, force) {
    var im = state.byId.get(id);
    if (!im || likeBusy[id]) return;
    var want = typeof force === "boolean" ? force : !im.liked;
    var prev = !!im.liked, prevAt = im.liked_at;
    im.liked = want;
    likeBusy[id] = true;
    refreshItemDom(id);
    renderLibrary();
    try {
      var res = await apiSend("/api/images/" + encodeURIComponent(id) + "/like", "POST", { liked: want });
      im.liked = !!res.liked;
      im.liked_at = res.liked_at || null;
      setLbMsg("");
    } catch (e) {
      im.liked = prev; im.liked_at = prevAt;
      setLbMsg("Could not save like: " + e.message);
    }
    likeBusy[id] = false;
    refreshItemDom(id);
    renderLibrary();
    if (state.likedOnly && !im.liked) { refreshFacets(); renderKeepScroll(); }
  }
  function renderKeepScroll() {
    var y = window.scrollY;
    render();
    window.scrollTo({ top: y });
  }
  function setLbMsg(text, which) {
    var el = which === "coll" ? els.lbCollMsg : els.lbTagMsg;
    if (el) el.textContent = text || "";
  }

  /* ---------- library & collections rail ---------- */
  ${LIBRARY_JS}
  function renderCollections() {
    if (!els.collList) return;
    recountCollections();
    if (!state.collections.length) {
      els.collList.innerHTML = '<p class="rail-empty">No collections yet.</p>';
    } else {
      els.collList.innerHTML = state.collections.map(function (c) {
        var active = state.collection === c.id;
        var edit = state.railEdit && state.railEdit.id === c.id ? state.railEdit.mode : "";
        var cid = escapeHtml(c.id);
        var html = '<div class="coll-item' + (active ? " active" : "") + '" data-coll-item="' + cid + '"><div class="coll-line">' +
          '<button class="rail-row" type="button" data-coll="' + cid + '" aria-pressed="' + active + '">' + uiIcon("folder") + '<span class="t">' + escapeHtml(c.name) + '</span><span class="n">' + (c.image_count || 0) + "</span></button>" +
          '<button class="coll-menu-btn" type="button" data-coll-menu="' + cid + '" aria-label="Collection options" aria-expanded="' + (edit ? "true" : "false") + '">' + uiIcon("more") + '</button></div>';
        if (edit === "menu") {
          html += '<div class="coll-edit"><div class="acts"><button class="mini-link" type="button" data-coll-rename="' + cid + '">Rename</button><button class="mini-link danger" type="button" data-coll-del="' + cid + '">Delete</button><button class="mini-link muted" type="button" data-coll-cancel>Close</button></div></div>';
        } else if (edit === "rename") {
          html += '<form class="coll-edit" data-coll-rename-form="' + cid + '"><input class="mini-input" name="name" maxlength="80" value="' + escapeHtml(c.name) + '" aria-label="Collection name" autocomplete="off"><div class="acts"><button class="mini-link" type="submit">Save</button><button class="mini-link muted" type="button" data-coll-cancel>Cancel</button></div><span class="inline-err"></span></form>';
        } else if (edit === "delete") {
          html += '<div class="coll-edit"><p class="confirm-txt">Delete “' + escapeHtml(c.name) + '”? Its images stay in the catalogue.</p><div class="acts"><button class="mini-link danger" type="button" data-coll-del-yes="' + cid + '">Delete</button><button class="mini-link muted" type="button" data-coll-cancel>Cancel</button></div><span class="inline-err"></span></div>';
        }
        return html + "</div>";
      }).join("");
    }
    if (els.collNew) els.collNew.hidden = !state.newCollOpen;
  }
  function sortCollections() {
    state.collections.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); });
  }
  async function createCollection(name) {
    var res = await apiSend("/api/collections", "POST", { name: name });
    var c = res.collection;
    state.collections.push(c);
    sortCollections();
    return c;
  }

  /* ---------- collection popover ---------- */
  var popFor = null, popAnchor = null;
  function renderPop() {
    if (!popFor) return;
    var im = state.byId.get(popFor);
    if (!im) return closePop();
    var list = els.collPop.querySelector(".coll-pop-list");
    var ids = collsOf(im);
    recountCollections();
    list.innerHTML = state.collections.length ? state.collections.map(function (c) {
      var on = ids.indexOf(c.id) !== -1;
      return '<button type="button" class="coll-check" role="checkbox" aria-checked="' + on + '" data-pop-coll="' + escapeHtml(c.id) + '"><span class="box"></span><span class="nm">' + escapeHtml(c.name) + '</span><span class="n">' + (c.image_count || 0) + "</span></button>";
    }).join("") : '<p class="coll-pop-empty">No collections yet. Create one below.</p>';
  }
  function openPop(id, anchor) {
    popFor = id; popAnchor = anchor;
    els.collPop.hidden = false;
    els.collPop.querySelector(".inline-err").textContent = "";
    els.collPop.querySelector("input").value = "";
    renderPop();
    var r = anchor.getBoundingClientRect();
    var w = els.collPop.offsetWidth, h = els.collPop.offsetHeight;
    var left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    els.collPop.style.left = left + "px";
    els.collPop.style.top = top + "px";
    anchor.setAttribute("aria-expanded", "true");
  }
  function closePop() {
    if (popAnchor) popAnchor.setAttribute("aria-expanded", "false");
    popFor = null; popAnchor = null;
    if (els.collPop) els.collPop.hidden = true;
  }
  async function setMembership(imageId, collId, on) {
    var im = state.byId.get(imageId);
    if (!im) return;
    var ids = collsOf(im);
    var has = ids.indexOf(collId) !== -1;
    if (on === has) return;
    if (on) ids.push(collId); else ids.splice(ids.indexOf(collId), 1);
    refreshItemDom(imageId);
    try {
      if (on) await apiSend("/api/collections/" + encodeURIComponent(collId) + "/items", "POST", { image_id: imageId });
      else await apiSend("/api/collections/" + encodeURIComponent(collId) + "/items/" + encodeURIComponent(imageId), "DELETE");
      setLbMsg("", "coll");
    } catch (e) {
      var k = ids.indexOf(collId);
      if (on && k !== -1) ids.splice(k, 1);
      if (!on && k === -1) ids.push(collId);
      throw e;
    } finally {
      refreshItemDom(imageId);
      renderCollections();
      if (state.collection === collId) refreshFacets();
      renderPop();
    }
  }

  /* ---------- tags ---------- */
  function countTags(images) {
    var counts = Object.create(null);
    images.forEach(function (im) {
      var seen = Object.create(null);
      (im.topic_tags || []).forEach(function (t) { if (seen[t]) return; seen[t] = 1; counts[t] = (counts[t] || 0) + 1; });
    });
    return Object.keys(counts).map(function (t) { return { tag: t, count: counts[t] }; })
      .sort(function (a, b) { return b.count - a.count || a.tag.localeCompare(b.tag, undefined, { sensitivity: "base" }); });
  }
  function recomputeTags() {
    state.allTags = countTags(state.allImages);
    // Keep suggestions global when adding new tags, even in one collection.
    $("tag-options").replaceChildren(...state.allTags.map(row => new Option(row.tag, row.tag)));
    var existing = Object.create(null);
    state.allTags.forEach(function (r) { existing[r.tag] = 1; });
    state.tags = state.tags.filter(function (t) { return existing[t]; });
  }
  async function saveTags(id, payload) {
    var im = state.byId.get(id);
    if (!im) throw new Error("Image not found");
    var res = await apiSend("/api/images/" + encodeURIComponent(id) + "/tags", "PATCH", payload);
    im.topic_tags = res.topic_tags || [];
    searchCache.delete(im);
    recomputeTags();
    refreshFacets();
    refreshRowTags(id);
    if (state.lightboxIndex >= 0 && state.images[state.lightboxIndex] && state.images[state.lightboxIndex].id === id) renderLbTags(im);
    render();
    return im.topic_tags;
  }
  function splitTags(v) { return String(v || "").split(",").map(normTag).filter(Boolean); }
  function renderLbTags(im) {
    els.lbTags.innerHTML = (im.topic_tags || []).map(function (tag) {
      return '<span class="lb-tag"><button type="button" data-lb-tag="' + escapeHtml(tag) + '">' + escapeHtml(tag) + '</button><button type="button" class="rm" data-lb-tag-rm="' + escapeHtml(tag) + '" aria-label="Remove tag ' + escapeHtml(tag) + '" title="Remove tag">×</button></span>';
    }).join("") || '<span class="row-tag" style="cursor:default">No tags</span>';
  }
  function currentLbImage() { return state.lightboxIndex >= 0 ? state.images[state.lightboxIndex] : null; }
  function renderSuggestions() {
    var v = normTag(els.lbTagInput.value.split(",").pop());
    var im = currentLbImage();
    if (!v || !im) { els.lbTagSugg.innerHTML = ""; return; }
    var have = (im.topic_tags || []).map(normTag);
    var matches = state.allTags.filter(function (r) { return normTag(r.tag).indexOf(v) !== -1 && have.indexOf(normTag(r.tag)) === -1; }).slice(0, 8);
    els.lbTagSugg.innerHTML = matches.map(function (r) { return '<button type="button" data-sugg="' + escapeHtml(r.tag) + '">' + escapeHtml(r.tag) + "</button>"; }).join("");
  }
  async function addLbTags(raw) {
    var im = currentLbImage();
    if (!im) return;
    var add = splitTags(raw);
    if (!add.length) return;
    var tooLong = add.filter(function (t) { return t.length > 40; })[0];
    if (tooLong) { setLbMsg("Tags must be 40 characters or fewer."); return; }
    try {
      await saveTags(im.id, { add: add });
      els.lbTagInput.value = "";
      els.lbTagSugg.innerHTML = "";
      setLbMsg("");
    } catch (e) { setLbMsg("Could not add tag: " + e.message); }
  }

  /* ---------- lightbox curation sync ---------- */
  function sourceLabel(url) {
    var host = "";
    try { host = new URL(url, window.location.href).hostname.toLowerCase(); } catch (e) { host = ""; }
    if (/(^|\.)instagram\.com$/.test(host)) return "View on Instagram ↗";
    if (/(^|\.)(x|twitter)\.com$/.test(host)) return "View on X ↗";
    return "View source ↗";
  }
  function renderLbColls(im) {
    var ids = collsOf(im);
    recountCollections();
    els.lbColls.innerHTML = state.collections.length ? state.collections.map(function (c) {
      var on = ids.indexOf(c.id) !== -1;
      return '<button type="button" class="coll-check" role="checkbox" aria-checked="' + on + '" data-lb-coll="' + escapeHtml(c.id) + '"><span class="box"></span><span class="nm">' + escapeHtml(c.name) + '</span><span class="n">' + (c.image_count || 0) + "</span></button>";
    }).join("") : '<p class="coll-pop-empty">No collections yet.</p>';
    var inActive = state.collection && ids.indexOf(state.collection) !== -1;
    els.lbRemoveColl.hidden = !inActive;
    if (inActive) { var c = collById(state.collection); els.lbRemoveColl.textContent = "Remove from “" + (c ? c.name : "collection") + "”"; }
  }
  function syncLightboxCuration(im) {
    els.lbLike.setAttribute("aria-pressed", String(!!im.liked));
    els.lbLike.querySelector(".lbl-t").textContent = im.liked ? "Liked" : "Like";
    renderLbColls(im);
  }
  var baseOpenLightbox = openLightbox;
  openLightbox = function (index) {
    var prevId = currentLbImage() ? currentLbImage().id : null;
    baseOpenLightbox(index);
    var im = currentLbImage();
    if (!im) return;
    renderLbTags(im);
    syncLightboxCuration(im);
    els.lbLink.textContent = sourceLabel(im.post_url);
    showReference(im);
    if (prevId !== im.id) {
      setLbMsg(""); setLbMsg("", "coll");
      els.lbTagInput.value = ""; els.lbTagSugg.innerHTML = "";
      els.lbCollInput.value = "";
    }
  };

  ${SELECTION_JS}
  ${UPLOAD_JS}
  ${COMPOSER_JS}
  ${PROMPT_JS}

  /* ---------- wiring: curation ---------- */
  els.grid.addEventListener("click", function (e) {
    const copy = e.target.closest("[data-copy-ref]");
    if (copy) {
      const im = state.byId.get(copy.dataset.copyRef);
      copyText(im.reference.prompt, copy, notify);
      return;
    }
    var like = e.target.closest("[data-like]");
    if (like) { e.stopPropagation(); toggleLike(like.getAttribute("data-like")); return; }
    var cb = e.target.closest("[data-coll-for]");
    if (cb) {
      e.stopPropagation();
      var id = cb.getAttribute("data-coll-for");
      if (popFor === id && popAnchor === cb) closePop(); else openPop(id, cb);
      return;
    }
    var rt = e.target.closest("[data-row-tag]");
    if (rt) {
      var tag = rt.getAttribute("data-row-tag");
      if (state.tags.indexOf(tag) === -1) state.tags.push(tag);
      renderTags(); render();
      return;
    }
    var ta = e.target.closest("[data-tag-add]");
    if (ta) {
      var row = ta.closest("[data-id]");
      var existing = row.querySelector(".inline-tag-form");
      if (existing) { existing.remove(); var er0 = row.querySelector(".inline-err"); if (er0) er0.remove(); return; }
      var form = htmlToEl('<form class="inline-tag-form" data-inline-tag="' + escapeHtml(ta.getAttribute("data-tag-add")) + '"><input type="text" list="tag-options" placeholder="Add tag, comma separated" aria-label="Add tag" autocomplete="off"><button class="mini-link" type="submit">Add</button><button class="mini-link muted" type="button" data-inline-cancel>Cancel</button></form>');
      var errEl = htmlToEl('<span class="inline-err"></span>');
      var host = row.classList.contains("card") ? row.querySelector(".card-body") : row;
      if (row.classList.contains("lrow")) { host = row.querySelector(".lrow-main"); }
      host.appendChild(form); host.appendChild(errEl);
      form.querySelector("input").focus();
    }
  });
  els.grid.addEventListener("click", function (e) {
    if (e.target.closest("[data-inline-cancel]")) {
      var row = e.target.closest("[data-id]");
      var f = row.querySelector(".inline-tag-form"), er = row.querySelector(".inline-err");
      if (f) f.remove(); if (er) er.remove();
    }
  });
  els.grid.addEventListener("submit", async function (e) {
    var form = e.target.closest("[data-inline-tag]");
    if (!form) return;
    e.preventDefault();
    var id = form.getAttribute("data-inline-tag");
    var add = splitTags(form.querySelector("input").value);
    var row = form.closest("[data-id]");
    var errEl = row.querySelector(".inline-err");
    if (!add.length) return;
    if (add.some(function (t) { return t.length > 40; })) { if (errEl) errEl.textContent = "Tags must be 40 characters or fewer."; return; }
    try { await saveTags(id, { add: add }); }
    catch (err) { if (errEl) errEl.textContent = "Could not add tag: " + err.message; }
  });

  if (els.libraryList) els.libraryList.addEventListener("click", function (e) {
    var b = e.target.closest("[data-lib]");
    if (!b) return;
    changeLibrary(b.getAttribute("data-lib"));
  });

  if (els.collNewBtn) els.collNewBtn.addEventListener("click", function () {
    state.newCollOpen = !state.newCollOpen;
    els.collNew.hidden = !state.newCollOpen;
    els.collNew.querySelector(".inline-err").textContent = "";
    if (state.newCollOpen) els.collNew.querySelector("input").focus();
  });
  if (els.collNew) {
    els.collNew.addEventListener("submit", async function (e) {
      e.preventDefault();
      var input = els.collNew.querySelector("input");
      var errEl = els.collNew.querySelector(".inline-err");
      errEl.textContent = "";
      try {
        await createCollection(input.value);
        input.value = "";
        state.newCollOpen = false;
        renderCollections();
      } catch (err) { errEl.textContent = err.message; }
    });
    els.collNew.addEventListener("click", function (e) {
      if (e.target.closest("[data-new-cancel]")) { state.newCollOpen = false; els.collNew.hidden = true; }
    });
  }
  if (els.collList) {
    els.collList.addEventListener("click", async function (e) {
      var b;
      if ((b = e.target.closest("[data-coll]"))) {
        var id = b.getAttribute("data-coll");
        changeLibrary("all", state.collection === id ? "" : id);
        return;
      }
      if ((b = e.target.closest("[data-coll-menu]"))) {
        var mid = b.getAttribute("data-coll-menu");
        state.railEdit = state.railEdit && state.railEdit.id === mid ? null : { id: mid, mode: "menu" };
        renderCollections();
        return;
      }
      if ((b = e.target.closest("[data-coll-rename]"))) { state.railEdit = { id: b.getAttribute("data-coll-rename"), mode: "rename" }; renderCollections(); var inp = els.collList.querySelector("[data-coll-rename-form] input"); if (inp) { inp.focus(); inp.select(); } return; }
      if ((b = e.target.closest("[data-coll-del]"))) { state.railEdit = { id: b.getAttribute("data-coll-del"), mode: "delete" }; renderCollections(); return; }
      if (e.target.closest("[data-coll-cancel]")) { state.railEdit = null; renderCollections(); return; }
      if ((b = e.target.closest("[data-coll-del-yes]"))) {
        var did = b.getAttribute("data-coll-del-yes");
        try {
          await apiSend("/api/collections/" + encodeURIComponent(did), "DELETE");
          state.collections = state.collections.filter(function (c) { return c.id !== did; });
          state.allImages.forEach(function (im) { var ids = collsOf(im); var k = ids.indexOf(did); if (k !== -1) ids.splice(k, 1); });
          if (state.collection === did) { state.collection = ""; refreshFacets(); }
          state.railEdit = null;
          renderCollections(); render();
          Array.from(els.grid.querySelectorAll("[data-id]")).forEach(function (el) { var im = state.byId.get(el.getAttribute("data-id")); if (im) refreshItemDom(im.id); });
        } catch (err) {
          var box = b.closest(".coll-edit"); var er = box && box.querySelector(".inline-err");
          if (er) er.textContent = "Could not delete: " + err.message;
        }
      }
    });
    els.collList.addEventListener("submit", async function (e) {
      var form = e.target.closest("[data-coll-rename-form]");
      if (!form) return;
      e.preventDefault();
      var rid = form.getAttribute("data-coll-rename-form");
      var er = form.querySelector(".inline-err");
      try {
        var res = await apiSend("/api/collections/" + encodeURIComponent(rid), "PATCH", { name: form.querySelector("input").value });
        var c = collById(rid);
        if (c) { c.name = res.collection.name; c.description = res.collection.description; }
        sortCollections();
        state.railEdit = null;
        renderCollections();
        updateFilterChrome();
      } catch (err) { er.textContent = err.message; }
    });
  }

  /* popover wiring */
  if (els.collPop) {
    els.collPop.addEventListener("click", async function (e) {
      if (e.target.closest("[data-pop-close]")) { closePop(); return; }
      var b = e.target.closest("[data-pop-coll]");
      if (!b || !popFor) return;
      var on = b.getAttribute("aria-checked") !== "true";
      try { await setMembership(popFor, b.getAttribute("data-pop-coll"), on); if (state.collection) renderKeepScroll(); }
      catch (err) { els.collPop.querySelector(".inline-err").textContent = "Could not update: " + err.message; }
    });
    els.collPop.querySelector("form").addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!popFor) return;
      var input = els.collPop.querySelector("input");
      var errEl = els.collPop.querySelector(".inline-err");
      errEl.textContent = "";
      try {
        var c = await createCollection(input.value);
        input.value = "";
        await setMembership(popFor, c.id, true);
        renderCollections();
        renderPop();
      } catch (err) { errEl.textContent = err.message; }
    });
    document.addEventListener("click", function (e) {
      if (popFor && !e.target.closest("#coll-pop") && !e.target.closest("[data-coll-for]")) closePop();
    });
    window.addEventListener("scroll", function () { if (popFor) closePop(); }, { passive: true });
    window.addEventListener("resize", function () { if (popFor) closePop(); });
  }

  /* view menu */
  if (els.viewBtn) {
    els.viewBtn.addEventListener("click", function () {
      var open = !els.viewMenu.hidden;
      els.viewMenu.hidden = open;
      els.viewBtn.setAttribute("aria-expanded", String(!open));
      if (!els.sortMenu.hidden) { els.sortMenu.hidden = true; els.sortBtn.setAttribute("aria-expanded", "false"); }
    });
    els.viewMenu.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-layout]");
      if (!b) return;
      els.viewMenu.hidden = true;
      els.viewBtn.setAttribute("aria-expanded", "false");
      setLayout(b.getAttribute("data-layout"));
    });
    document.addEventListener("click", function (e) {
      if (!els.viewMenu.hidden && !e.target.closest(".viewwrap")) { els.viewMenu.hidden = true; els.viewBtn.setAttribute("aria-expanded", "false"); }
    });
  }

  /* lightbox wiring */
  els.lbLike.addEventListener("click", function () { var im = currentLbImage(); if (im) toggleLike(im.id); });
  els.lbTags.addEventListener("click", async function (e) {
    var rm = e.target.closest("[data-lb-tag-rm]");
    if (!rm) return;
    e.stopPropagation();
    var im = currentLbImage();
    if (!im) return;
    try { await saveTags(im.id, { remove: [rm.getAttribute("data-lb-tag-rm")] }); setLbMsg(""); }
    catch (err) { setLbMsg("Could not remove tag: " + err.message); }
  }, true);
  els.lbTagForm.addEventListener("submit", function (e) { e.preventDefault(); addLbTags(els.lbTagInput.value); });
  els.lbTagInput.addEventListener("input", renderSuggestions);
  els.lbTagSugg.addEventListener("click", function (e) {
    var b = e.target.closest("[data-sugg]");
    if (!b) return;
    var parts = els.lbTagInput.value.split(",");
    parts[parts.length - 1] = b.getAttribute("data-sugg");
    addLbTags(parts.join(","));
  });
  els.lbColls.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-lb-coll]");
    var im = currentLbImage();
    if (!b || !im) return;
    var on = b.getAttribute("aria-checked") !== "true";
    try { await setMembership(im.id, b.getAttribute("data-lb-coll"), on); if (state.collection) renderKeepScroll(); }
    catch (err) { setLbMsg("Could not update collection: " + err.message, "coll"); }
  });
  els.lbCollForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var im = currentLbImage();
    if (!im) return;
    setLbMsg("", "coll");
    try {
      var c = await createCollection(els.lbCollInput.value);
      els.lbCollInput.value = "";
      await setMembership(im.id, c.id, true);
      renderCollections();
    } catch (err) { setLbMsg(err.message, "coll"); renderLbColls(im); }
  });
  els.lbRemoveColl.addEventListener("click", async function () {
    var im = currentLbImage();
    if (!im || !state.collection) return;
    try { await setMembership(im.id, state.collection, false); renderKeepScroll(); }
    catch (err) { setLbMsg("Could not remove from collection: " + err.message, "coll"); }
  });

  document.addEventListener("keydown", function (event) {
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      if (popFor) closePop();
      if (els.viewMenu && !els.viewMenu.hidden) { els.viewMenu.hidden = true; els.viewBtn.setAttribute("aria-expanded", "false"); }
    }
    if (!els.lb.classList.contains("open")) return;
    var t = event.target;
    var typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if (!typing && (event.key === "l" || event.key === "L") && !event.metaKey && !event.ctrlKey && !event.altKey) {
      var im = currentLbImage();
      if (im) { event.preventDefault(); toggleLike(im.id); }
    }
  });

  /* ---------- wiring ---------- */
  els.views.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-view]");
    if (!btn) return;
    setView(btn.getAttribute("data-view"));
  });

  els.qmWords.addEventListener("click", function () { setQueryMode("words"); });
  els.qmPics.addEventListener("click", function () { setQueryMode("pics"); });

  els.search.addEventListener("input", function () {
    clearTimeout(searchTimer);
    var v = els.search.value.trim();
    if (state.qMode === "pics") {
      if (!v) {
        state.picQuery = null;
        setStatus("");
        render();
        return;
      }
      searchTimer = setTimeout(function () { runPicSearch(v); }, 550);
    } else {
      state.q = v;
      searchTimer = setTimeout(function () { runWordsSearch(v); }, 180);
    }
  });
  els.search.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && state.qMode === "pics") {
      clearTimeout(searchTimer);
      var v = els.search.value.trim();
      if (v) runPicSearch(v);
    }
    if (e.key === "Escape") {
      clearTimeout(searchTimer);
      els.search.value = "";
      state.q = "";
        state.picQuery = null;
      setStatus("");
      els.search.blur();
      render();
    }
  });

  els.mapOrderCtl.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-mord]");
    if (!btn) return;
    state.mapOrder = btn.getAttribute("data-mord");
    Array.from(els.mapOrderCtl.querySelectorAll("button")).forEach(function (b) {
      b.setAttribute("aria-pressed", String(b === btn));
    });
    M.layoutKey = "";
    renderCanvasView();
  });

  els.linksFamCtl.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-fam]");
    if (!btn) return;
    state.linksFamily = Number(btn.getAttribute("data-fam"));
    Array.from(els.linksFamCtl.querySelectorAll("button")).forEach(function (b) {
      b.setAttribute("aria-pressed", String(b === btn));
    });
    drawCanvas();
  });

  els.sortBtn.addEventListener("click", function () {
    els.viewMenu.hidden = true;
    els.viewBtn.setAttribute("aria-expanded", "false");
    var open = !els.sortMenu.hidden;
    els.sortMenu.hidden = open;
    els.sortBtn.setAttribute("aria-expanded", String(!open));
  });
  els.sortMenu.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-sort]");
    if (!btn) return;
    var s = btn.getAttribute("data-sort");
    state.sort = s;
    if (s === "shuffle") state.shuffleSeed = 1 + Math.floor(Math.random() * 1e6);
    els.sortBtn.textContent = btn.textContent;
    Array.from(els.sortMenu.querySelectorAll("button")).forEach(function (b) {
      b.setAttribute("aria-checked", String(b === btn));
    });
    els.sortMenu.hidden = true;
    els.sortBtn.setAttribute("aria-expanded", "false");
    render();
  });
  document.addEventListener("click", function (e) {
    if (!els.sortMenu.hidden && !e.target.closest(".sortwrap")) {
      els.sortMenu.hidden = true;
      els.sortBtn.setAttribute("aria-expanded", "false");
    }
  });

  $("tag-search").addEventListener("click", () => {
    const search = $("tag-find");
    search.hidden = !search.hidden;
    $("tag-search").setAttribute("aria-expanded", String(!search.hidden));
    if (!search.hidden) search.focus();
    else { search.value = ""; renderTags(); }
  });
  $("tag-find").addEventListener("input", renderTags);
  els.tagList.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-tag]");
    if (!btn) return;
    var tag = btn.getAttribute("data-tag");
    var idx = state.tags.indexOf(tag);
    if (idx === -1) state.tags.push(tag);
    else state.tags.splice(idx, 1);
    renderTags();
    render();
  });
  els.tagMore.addEventListener("click", function () {
    state.showAllTags = !state.showAllTags;
    renderTags();
  });
  els.modeAnd.addEventListener("click", function () {
    state.tagMode = "and";
    els.modeAnd.setAttribute("aria-pressed", "true");
    els.modeOr.setAttribute("aria-pressed", "false");
    if (state.tags.length > 1) render();
  });
  els.modeOr.addEventListener("click", function () {
    state.tagMode = "or";
    els.modeOr.setAttribute("aria-pressed", "true");
    els.modeAnd.setAttribute("aria-pressed", "false");
    if (state.tags.length > 1) render();
  });

  els.yearList.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-year]");
    if (!btn) return;
    state.year = btn.getAttribute("data-year");
    renderYears();
    render();
  });

  els.authorFind.addEventListener("input", function () {
    state.authorFind = els.authorFind.value;
    renderAuthors();
  });
  els.authorList.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-author]");
    if (!btn) return;
    state.author = btn.getAttribute("data-author");
    renderAuthors();
    render();
  });

  function clearAllFilters() {
    clearTimeout(searchTimer);
    state.source = state.category = "";
    state.q = "";
    state.picQuery = null;
    state.author = "";
    state.year = "";
    state.trait = null;
    state.tags = [];
    els.search.value = "";
    setStatus("");
    refreshFacets();
    render();
  }
  els.clear.addEventListener("click", clearAllFilters);
  els.showing.addEventListener("click", clearAllFilters);

  els.activeItems.addEventListener("click", function (e) {
    var btn = e.target.closest("button");
    if (!btn) return;
    var c = btn.getAttribute("data-clear");
    var ct = btn.getAttribute("data-clear-tag");
    if (c === "q") { clearTimeout(searchTimer); state.q = ""; els.search.value = ""; }
    else if (c === "source" || c === "category") { state[c] = ""; refreshFacets(); }
    else if (c === "pic") { state.picQuery = null; els.search.value = ""; setStatus(""); }
    else if (c === "trait") { state.trait = null; }
    else if (c === "year") { state.year = ""; renderYears(); }
    else if (c === "author") { state.author = ""; renderAuthors(); }
    else if (ct) {
      var idx = state.tags.indexOf(ct);
      if (idx !== -1) state.tags.splice(idx, 1);
      renderTags();
    }
    render();
  });

  els.theme.addEventListener("click", function () {
    setTheme(currentTheme() === "dark" ? "light" : "dark");
  });
  els.signOut.addEventListener("click", async function () {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    window.location.reload();
  });

  els.filtersBtn.addEventListener("click", openRail);
  els.railClose.addEventListener("click", closeRail);
  els.scrim.addEventListener("click", closeRail);
  els.loadMore.addEventListener("click", showMoreGrid);

  els.lbClose.addEventListener("click", closeLightbox);
  els.lbPrev.addEventListener("click", function () { stepLightbox(-1); });
  els.lbNext.addEventListener("click", function () { stepLightbox(1); });
  els.lbSheet.addEventListener("click", function () {
    const collapsed = els.lb.classList.toggle("sheet-collapsed");
    els.lbSheet.setAttribute("aria-expanded", String(!collapsed));
  });
  els.lb.addEventListener("click", function (e) {
    if (e.target === els.lb || e.target.classList.contains("lb-stage")) closeLightbox();
  });
  els.lbTags.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-lb-tag]");
    if (!btn) return;
    var tag = btn.getAttribute("data-lb-tag");
    if (state.tags.indexOf(tag) === -1) state.tags.push(tag);
    closeLightbox();
    renderTags();
    render();
  });
  els.lbSim.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-sim-id]");
    if (!btn) return;
    openLightboxById(btn.getAttribute("data-sim-id"));
  });
  els.lbTraits.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-lb-trait]");
    if (!btn) return;
    var j = Number(btn.getAttribute("data-lb-trait"));
    closeLightbox();
    setView("links");
    setTimeout(function () { if (VI && VI.links) linksSelect({ type: "trait", j: j }); }, 60);
  });

  document.addEventListener("keydown", function (event) {
    if (document.querySelector("dialog[open]")) return;
    var lbOpen = els.lb.classList.contains("open");
    if (lbOpen) {
      if (event.key === "Escape") closeLightbox();
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === "ArrowLeft") stepLightbox(-1);
      if (event.key === "ArrowRight") stepLightbox(1);
      return;
    }
    if (event.key === "Escape") {
      if (els.rail.classList.contains("open")) { closeRail(); els.filtersBtn.focus(); }
      else if (selecting) endSelection();
      if (!els.sortMenu.hidden) els.sortMenu.hidden = true;
      if (state.view === "links" && LK.sel) linksSelect(null);
    }
    var tag = (event.target && event.target.tagName) || "";
    if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !["INPUT","TEXTAREA","SELECT"].includes(tag))) {
      event.preventDefault();
      els.search.focus();
      els.search.select();
    }
  });

  if ("ResizeObserver" in window) {
    new ResizeObserver(function () {
      if (isCanvasView()) {
        sizeCanvas();
        drawCanvas();
      } else {
        scheduleLayout();
      }
    }).observe(els.grid);
    new ResizeObserver(function () {
      if (isCanvasView()) {
        sizeCanvas();
        drawCanvas();
      }
    }).observe(els.canvasWrap);
  } else {
    window.addEventListener("resize", function () {
      if (isCanvasView()) { sizeCanvas(); drawCanvas(); }
      else scheduleLayout();
    });
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      if (entries[0] && entries[0].isIntersecting && !isCanvasView() && state.shown < state.images.length) {
        showMoreGrid();
      }
    }, { rootMargin: "800px 0px" }).observe(els.sentinel);
  }

  var topBar = document.querySelector(".top");
  function syncTop() {
    if (topBar) document.documentElement.style.setProperty("--topH", topBar.offsetHeight + "px");
  }
  syncTop();
  if ("ResizeObserver" in window && topBar) new ResizeObserver(syncTop).observe(topBar);
  window.addEventListener("resize", syncTop);

  wireCanvas();

  /* ---------- boot ---------- */
  const layout = document.querySelector(".layout");
  const loading = $("catalogue-loading");
  const retry = $("catalogue-retry");
  retry.addEventListener("click", loadLibrary);
  async function readLibrary(retryOnChange = true) {
    const index = await api("/api/catalogue?part=index");
    // Older Workers return the whole catalogue even when given a query string.
    const visual = index.visual ? api("/visual/index.json").catch(() => null) : null;
    if (index.parts) {
      let next = 0;
      const results = [];
      const readNext = async () => {
        while (next < index.parts.length) {
          const i = next++;
          const {part} = index.parts[i];
          results[i] = (await api("/api/catalogue?part=" + part)).images;
        }
      };
      await Promise.all(Array.from({length: Math.min(5, index.parts.length)}, readNext));
      if (index.parts.some(({size}, i) => size !== results[i].length)) {
        if (retryOnChange) return readLibrary(false);
        throw new Error("The library changed during loading");
      }
      index.images = results.flat();
    }
    const data = await visual;
    if (data) initVisualIndex(data);
    else if (index.visual) notify("Visual index unavailable. Image browsing still works.");
    return index;
  }
  function loadLibrary() {
    retry.hidden = true;
    loading.hidden = false;
    layout.setAttribute("aria-busy", "true");
    setStatus("");
    const controls = [els.search, $("upload-open"), $("prompt-open")];
    controls.forEach(control => { control.disabled = true; });
    readLibrary().then(function (cat) {
      document.querySelector(".qmode").hidden = !cat.pictures;
      els.views.hidden = !VI;
      searchHint();
      state.allImages = cat.images || [];
      state.collections = cat.collections || [];
      state.hasIndex = !!VI;
      if (location.hash === "#atlas" || (state.allImages.length && state.allImages.every(im => kindOf(im) === "atlas"))) {
        state.scope = "atlas";
      }
      refreshArchive();
      render();
      openFromHash();
      controls.forEach(control => { control.disabled = false; });
    }).catch(function () {
      setStatus("Couldn’t load the library.", true);
      retry.hidden = false;
    }).finally(function () {
      loading.hidden = true;
      layout.removeAttribute("aria-busy");
    });
  }
  loadLibrary();
})();
`;
