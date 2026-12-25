export const LIBRARY_JS = String.raw`
  /* ---------- Shared library controls ---------- */
  const uiIcon = name => '<svg class="icon" aria-hidden="true" focusable="false"><use href="#icon-' + name + '"></use></svg>';
  const formatCount = count => Number(count).toLocaleString("en-GB");
  const libraryLabels = { all: "All images", liked: "Liked", upload: "My uploads", atlas: "SREF Atlas", post: "Saved posts" };
  const kindOf = im => im.reference?.kind || "post";
  const sourceOf = im => im.reference?.source || (kindOf(im) === "post" ? "Saved posts" : "My uploads");
  const credit = im => kindOf(im) === "post" ? handleOf(im.author_handle) : sourceOf(im);
  const caption = im => {
    const ref = im.reference;
    if (ref?.kind === "atlas") return ref.sref ? "--sref " + ref.sref : (ref.profile ? "--profile " + ref.profile : im.title);
    return kindOf(im) === "upload" ? im.title : credit(im) + " · " + im.post_date;
  };
  const formField = (form, key) => form.elements.namedItem(key);
  let noticeTimeout;
  function notify(message) {
    const el = $("notice");
    clearTimeout(noticeTimeout);
    el.textContent = message;
    el.hidden = false;
    noticeTimeout = setTimeout(() => { el.hidden = true; }, 3300);
  }
  function statusFor(form, text = "", error = false) {
    const el = form.querySelector(".form-status");
    el.textContent = text;
    el.classList.toggle("error", error);
    if (error && form.id !== "prompt-form") el.scrollIntoView({ block: "nearest" });
  }
  function showDialog(dialog) {
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  // Confirm changes beside the action that requested them. The current
  // dialog or viewer keeps its place, including unsaved fields and scroll.
  let cancelQuestion = null;
  function confirmAction(question, action) {
    if (cancelQuestion) cancelQuestion();
    const builder = $("prompt-dialog");
    const inBuilder = builder.open;
    const anchor = inBuilder ? builder.querySelector(".recipe-toolbar") : $("ref-use").parentElement;
    const origin = document.activeElement;
    const box = document.createElement("div");
    box.className = "inline-question";
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", "question-text");
    box.innerHTML = '<p id="question-text"></p><button type="button" class="action">Cancel</button>' +
      '<button type="button" class="action primary"></button>';
    box.firstElementChild.textContent = question;
    const [cancel, proceed] = box.querySelectorAll("button");
    proceed.textContent = action;
    anchor.after(box);
    return new Promise(resolve => {
      const finish = ok => {
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("focusin", outside, true);
        document.removeEventListener("keydown", escape, true);
        builder.removeEventListener("close", stop);
        box.remove();
        cancelQuestion = null;
        if (origin?.isConnected && origin !== document.body && (inBuilder ? builder.open : !els.lb.hidden)) {
          origin.focus({ preventScroll: true });
        }
        resolve(ok);
      };
      const stop = () => finish(false);
      const outside = event => { if (!box.contains(event.target)) stop(); };
      const escape = event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        stop();
      };
      cancelQuestion = stop;
      cancel.addEventListener("click", stop);
      proceed.addEventListener("click", () => finish(true));
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("focusin", outside, true);
      document.addEventListener("keydown", escape, true);
      builder.addEventListener("close", stop);
      cancel.focus({ preventScroll: true });
      box.scrollIntoView({block:"nearest"});
    });
  }
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("cancel", event => { if (dialog.matches("[aria-busy=true]")) event.preventDefault(); });
  });
  async function copyText(text, button, failure) {
    if (!text || button.dataset.copying) return;
    button.dataset.copying = "true";
    try {
      await navigator.clipboard.writeText(text);
      const old = button.innerHTML;
      if (button.classList.contains("quick-copy")) button.innerHTML = uiIcon("check");
      else button.textContent = "Copied";
      setTimeout(() => { button.innerHTML = old; delete button.dataset.copying; }, 1400);
    } catch {
      delete button.dataset.copying;
      failure("Clipboard access was blocked. Select the text to copy it.");
    }
  }
  function populatePicker(select, items, label, active, showCount = false) {
    const before = document.createDocumentFragment();
    before.append(new Option(label, ""));
    for (const [name, count] of items) before.append(new Option(name + (showCount ? " · " + formatCount(count) : ""), name));
    select.replaceChildren(before);
    select.value = active || "";
  }
  function countBy(items, fn) {
    const counts = new Map();
    for (const im of items) {
      const key = fn(im);
      if (key) counts.set(key, 1 + (counts.get(key) || 0));
    }
    return Array.from(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  function refreshFacets() {
    const scoped = state.allImages.filter(inLibrary);
    const sources = countBy(scoped, sourceOf);
    if (!sources.some(([key]) => key === state.source)) state.source = "";
    const fromSource = scoped.filter(im => !state.source || sourceOf(im) === state.source);
    const cats = countBy(fromSource, im => im.reference?.category);
    if (!cats.some(([key]) => key === state.category)) state.category = "";
    populatePicker($("source-filter"), sources, "All sources", state.source, true);
    populatePicker($("category-filter"), cats, "All categories", state.category, true);
    $("source-filter").disabled = !sources.length;
    $("category-filter").disabled = !cats.length;
    const filtered = fromSource.filter(im => !state.category || im.reference?.category === state.category);
    state.facetTags = filtered.length === state.allImages.length ? state.allTags : countTags(filtered);
    state.allYears = countBy(filtered, im => im.post_date?.slice(0, 4))
      .map(([year, count]) => ({year, count})).sort((a, b) => b.year.localeCompare(a.year));
    state.allAuthors = countBy(filtered.filter(im => kindOf(im) === "post"), im => im.author_handle)
      .map(([handle, count]) => ({handle, count}));
    els.yearList.closest("section").hidden = !state.allYears.length;
    els.authorList.closest("section").hidden = !state.allAuthors.length;
    if (!state.allYears.some(row => row.year === state.year)) state.year = "";
    if (!state.allAuthors.some(row => row.handle === state.author)) state.author = "";
    renderTags();
    renderYears();
    renderAuthors();
  }
  function refreshArchive() {
    state.catalogueTotal = state.allImages.length;
    state.byId = new Map(state.allImages.map(im => [im.id, im]));
    for (const im of state.allImages) {
      if (!im.media_url) aspects[im.id] = 0.8;
      else if (im.width && im.height) aspects[im.id] = im.width / im.height;
    }
    state.sourceTags = new Set();
    for (const im of state.allImages) {
      if (kindOf(im) !== "atlas") continue;
      const origin = im.reference.source.toLowerCase();
      for (const tag of im.topic_tags) {
        if (origin.includes(tag) || origin.startsWith(tag.split(" ")[0] + " ")) state.sourceTags.add(tag);
      }
    }
    $("category-options").replaceChildren(...countBy(state.allImages, im => im.reference?.category).map(([key]) => new Option(key, key)));
    recomputeTags();
    renderCollections();
    refreshFacets();
  }
  function inLibrary(im) {
    if (state.collection) return collsOf(im).includes(state.collection);
    if (state.scope === "liked") return im.liked;
    return state.scope === "all" || state.scope === kindOf(im);
  }
  function changeLibrary(scope, collection = "") {
    state.scope = scope;
    state.likedOnly = scope === "liked";
    state.collection = collection;
    state.railEdit = null;
    state.source = state.category = state.author = state.year = "";
    state.tags = [];
    state.trait = null;
    renderCollections();
    refreshFacets();
    closeRail();
    if (isCanvasView()) setView("grid"); else render();
    window.scrollTo({ top: 0 });
  }
  function renderLibrary() {
    const labels = [["all", "grid", state.catalogueTotal], ["liked", "heart", likedCount()],
      ["upload", "upload", 0], ["atlas", "layers", 0], ["post", "pictures", 0]];
    const counts = new Map(countBy(state.allImages, kindOf));
    els.libraryList.innerHTML = labels.filter(([key]) => key !== "post" || counts.has("post")).map(([key, icon, count]) =>
      '<button class="rail-row" type="button" data-lib="' + key + '" aria-pressed="' + (!state.collection && state.scope === key) + '">' +
      uiIcon(icon) + '<span class="t">' + libraryLabels[key] + '</span><span class="n">' + formatCount(counts.get(key) || count) + '</span></button>'
    ).join("");
    const name = collById(state.collection)?.name || libraryLabels[state.scope];
    $("scope-name").textContent = name;
    $("scope-name").title = name;
    els.count.textContent = formatCount(state.total);
    els.count.title = state.scope === "atlas" ?
      formatCount(state.images.reduce((n, im) => n + (im.reference?.imageCount || 1), 0)) + " source images" : name;
    const filtered = !els.activeBar.hidden;
    els.empty.textContent = filtered ? "No images match these filters." :
      state.collection ? "Select images in the library to add them to this collection." :
      state.scope === "liked" ? "Like an image to keep it here." :
      state.scope === "atlas" ? "No Atlas references yet. Import an Atlas archive to browse it here." :
      "Drop an image here, paste one or choose Add image.";
  }
  const searchCache = new WeakMap();
  function matchesWords(im, words) {
    if (!words.length) return true;
    if (!searchCache.has(im)) {
      const r = im.reference || {};
      searchCache.set(im, [im.title, im.visual_description, im.author_handle, im.post_text, im.post_url,
        ...im.topic_tags, r.source, r.category, r.collection, r.sref, r.profile, r.prompt, r.notes, r.atlasId]
        .join(" ").toLowerCase());
    }
    const text = searchCache.get(im);
    return words.every(word => text.includes(word));
  }
  $("source-filter").addEventListener("change", event => {
    state.source = event.target.value;
    state.category = "";
    refreshFacets(); render(); window.scrollTo({top: 0});
  });
  $("category-filter").addEventListener("change", event => {
    state.category = event.target.value;
    refreshFacets(); render(); window.scrollTo({top: 0});
  });

  /* ---------- Atlas details and stable links ---------- */
  function showReference(im) {
    const ref = im.reference || {};
    els.lbMeta.textContent = [credit(im), ref.category, im.post_date,
      ref.kind === "atlas" ? formatCount(ref.imageCount) + (ref.imageCount === 1 ? " source image" : " source images") : ""].filter(Boolean).join(" · ");
    els.lbDesc.hidden = kindOf(im) !== "post" || !im.visual_description;
    els.lbPost.closest(".lb-block").hidden = !im.post_text;
    els.lbLink.parentElement.hidden = !im.post_url;
    if (im.post_url) els.lbLink.href = im.post_url;
    else els.lbLink.removeAttribute("href");
    $("lightbox-no-preview").hidden = !!im.media_url;
    els.lbImage.hidden = !im.media_url;
    $("ref-facts").innerHTML = [["Collection", ref.collection], ["SREF", ref.sref], ["Profile", ref.profile]]
      .filter(([,value]) => value).map(([key, value]) =>
        '<dt>' + key + '</dt><dd><button type="button" data-search-fact title="Search for this value">' + escapeHtml(value) + '</button></dd>').join("");
    $("ref-prompt-block").hidden = !ref.prompt;
    $("ref-prompt").textContent = ref.prompt || "";
    $("ref-use").hidden = !ref.prompt;
    $("ref-add").textContent = draft.ids.includes(im.id) ? "Open builder" : "Add to builder";
    $("ref-edit").textContent = ref.kind === "atlas" ? "Edit notes" : "Edit details";
    $("ref-notes").textContent = ref.notes || "";
    const hash = "#ref=" + encodeURIComponent(ref.atlasId || im.id);
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }
  function openFromHash() {
    if (!location.hash.startsWith("#ref=")) return;
    let key;
    try { key = decodeURIComponent(location.hash.slice(5)); } catch { return; }
    const im = state.byId.get(key) || state.byId.get("atlas-" + key);
    if (im) openLightboxById(im.id);
    else notify("This reference isn’t in your library.");
  }
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#ref=")) openFromHash();
    else if (!els.lb.hidden) closeLightbox();
  });
  $("ref-facts").addEventListener("click", e => {
    const fact = e.target.closest("[data-search-fact]");
    if (!fact) return;
    closeLightbox();
    setQueryMode("words");
    els.search.value = state.q = fact.textContent;
    render();
    window.scrollTo({top: 0});
  });
  $("ref-copy").addEventListener("click", () => copyText($("ref-prompt").textContent, $("ref-copy"), notify));
`;
