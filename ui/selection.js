export const SELECTION_JS = String.raw`
  /* ---------- Selection works across filters and layouts ---------- */
  let selecting = false;
  const selected = new Set();
  const maxSelection = 500;
  const printButton = $("selection-print");
  function syncSelection() {
    $("select-mode").setAttribute("aria-pressed", String(selecting));
    $("select-mode").querySelector("span").textContent = selecting ? "Done" : "Select";
    $("selection").hidden = !selecting;
    els.grid.classList.toggle("picking", selecting);
    $("selection-board").disabled = $("selection-prompt").disabled = !selected.size;
    $("selection-clear").disabled = !selected.size;
    printButton.disabled = !selected.size || printButton.hasAttribute("aria-busy");
    $("select-page").disabled = !state.images.length;
    $("selected-count").textContent = formatCount(selected.size) + " selected";
    for (const row of els.grid.children) {
      const on = selected.has(row.dataset.id);
      row.classList.toggle("chosen", on);
      const btn = row.classList.contains("tile") ? row : row.querySelector("[data-open]");
      if (!btn) continue;
      if (selecting) btn.setAttribute("aria-pressed", String(on));
      else btn.removeAttribute("aria-pressed");
    }
  }
  function endSelection() {
    selecting = false;
    selected.clear();
    syncSelection();
  }
  function toggleSelection(id) {
    if (selected.has(id)) selected.delete(id);
    else if (selected.size < maxSelection) selected.add(id);
    else notify("Select up to " + maxSelection + " images at once.");
    syncSelection();
  }
  function pickImage(event) {
    if (!selecting) return;
    const row = event.target.closest("[data-id]");
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    toggleSelection(row.dataset.id);
  }
  els.grid.addEventListener("click", pickImage, true);
  els.grid.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") pickImage(e);
  }, true);
  $("select-mode").addEventListener("click", () => {
    if (selecting) endSelection();
    else { closePop(); selecting = true; syncSelection(); }
  });
  $("selection-clear").addEventListener("click", () => { selected.clear(); syncSelection(); });
  $("select-page").addEventListener("click", () => {
    for (const row of els.grid.children) {
      if (selected.size === maxSelection) { notify("Choose up to 500 images."); break; }
      selected.add(row.dataset.id);
    }
    syncSelection();
  });
  // Build a temporary print tree containing only the selection and its labels.
  // The browser handles PDF output. Nothing is uploaded to a printing service.
  printButton.addEventListener("click", async () => {
    const images = Array.from(selected, id => state.byId.get(id)).filter(Boolean);
    if (!images.length) return;
    printButton.disabled = true;
    printButton.setAttribute("aria-busy", "true");
    printButton.textContent = "Loading…";
    const pages = document.createElement("div");
    pages.className = "print-pages";
    const board = collById(state.collection);
    const title = board && images.every(im => collsOf(im).includes(board.id)) ? board.name : "";
    const perPage = 9;
    const columns = images.length === 1 ? 1 : images.length <= 4 ? 2 : 3;
    const rows = Math.ceil(Math.min(perPage, images.length) / columns);
    const queue = [];
    for (let offset = 0; offset < images.length; offset += perPage) {
      const batch = images.slice(offset, offset + perPage);
      const page = document.createElement("section");
      page.innerHTML = '<header><strong>Contact Sheet</strong><span>' +
        (offset / perPage + 1) + ' / ' + Math.ceil(images.length / perPage) + '</span></header><div></div>';
      if (title) {
        const name = document.createElement("span");
        name.className = "print-title";
        name.textContent = title;
        page.firstElementChild.lastElementChild.before(name);
      }
      const grid = page.lastElementChild;
      grid.style.setProperty("--columns", columns);
      grid.style.setProperty("--rows", rows);
      batch.forEach((im, i) => {
        const fig = document.createElement("figure");
        const caption = document.createElement("figcaption");
        // Atlas titles can be truncated prompt snippets repeated across styles.
        // A printed Atlas ID takes the owner back to the exact search result.
        const label = im.reference?.atlasId || im.title;
        caption.textContent = String(offset + i + 1).padStart(2, "0") + "  " + label;
        if (im.media_url) {
          const img = new Image();
          img.alt = im.title;
          fig.append(img);
          queue.push(() => new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = im.media_url;
          }));
        } else {
          const missing = document.createElement("span");
          missing.textContent = "Preview unavailable";
          fig.append(missing);
        }
        fig.append(caption);
        grid.append(fig);
      });
      pages.append(page);
    }
    function cleanup() {
      pages.remove();
      document.body.classList.remove("printing-selection");
      printButton.removeAttribute("aria-busy");
      printButton.textContent = "Print";
      syncSelection();
      window.removeEventListener("afterprint", cleanup);
    }
    try {
      // Avoid flooding the media endpoint with a whole board of large originals.
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (queue.length) await queue.shift()();
      }));
      document.body.append(pages);
      document.body.classList.add("printing-selection");
      printButton.textContent = "Print";
      window.addEventListener("afterprint", cleanup);
      window.print();
    } catch {
      queue.length = 0;
      cleanup();
      notify("Couldn’t load the sheet for printing. Check your images and try again.");
    }
  });

  function boardPicker(select, createField, allowNone) {
    const entries = state.collections.map(c => new Option(c.name, c.id));
    if (allowNone) entries.unshift(new Option("No collection", ""));
    entries.push(new Option("+ New collection", "new"));
    select.replaceChildren(...entries);
    if (state.collection && allowNone) select.value = state.collection;
    function changed() {
      createField.hidden = select.value !== "new";
      createField.querySelector("input").required = !createField.hidden;
    }
    select.onchange = changed;
    changed();
  }
  const boardForm = $("board-form");
  $("selection-board").addEventListener("click", () => {
    boardForm.reset();
    statusFor(boardForm);
    boardPicker($("board-picker"), $("board-create-field"), false);
    showDialog($("board-dialog"));
  });
  boardForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = boardForm.querySelector("[type=submit]");
    submit.disabled = true;
    const picker = $("board-picker");
    const ids = Array.from(selected);
    try {
      let id = picker.value;
      if (id === "new") {
        const collection = await createCollection(formField(boardForm, "name").value);
        id = collection.id;
        picker.add(new Option(collection.name, id));
        picker.value = id;
        picker.onchange();
      }
      const added = new Set();
      for (let i = 0; i < ids.length; i += 80) {
        const response = await apiSend("/api/collections/" + encodeURIComponent(id) + "/items", "POST", {image_ids: ids.slice(i, i+80)});
        for (const key of response.added) {
          added.add(key);
          const im = state.byId.get(key);
          if (im && !collsOf(im).includes(id)) im.collection_ids.push(id);
          selected.delete(key);
          refreshItemDom(key);
        }
      }
      if (added.size !== ids.length) throw new Error("Some images are no longer available. Refresh your library.");
      $("board-dialog").close();
      notify(added.size + (added.size === 1 ? " image in " : " images in ") + collById(id).name);
      endSelection();
    } catch (error) { statusFor(boardForm, error.message, true); }
    finally {
      submit.disabled = false;
      renderCollections();
      syncSelection();
      if (state.collection) { refreshFacets(); renderKeepScroll(); }
    }
  });
  $("selection-prompt").addEventListener("click", () => {
    const images = Array.from(selected, id => state.byId.get(id)).filter(Boolean);
    if (addReferences(images)) {
      endSelection();
      openBuilder();
    }
  });
`;
