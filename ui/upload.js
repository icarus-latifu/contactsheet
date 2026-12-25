export const UPLOAD_JS = String.raw`
  /* ---------- Drop, paste, browse and edit ---------- */
  const uploadDialog = $("upload-dialog");
  const uploadForm = $("upload-form");
  const fileInput = $("file-input");
  const uploadButton = $("upload-save");
  const field = name => formField(uploadForm, name);
  let editing = null;
  let files = [];
  let samples = [];

  function clearSamples() {
    samples.forEach(url => URL.revokeObjectURL(url));
    samples = [];
    $("file-samples").replaceChildren();
  }
  function titleFrom(file) {
    return file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 300) || "Untitled";
  }
  function setFiles(next) {
    const invalid = next.find(f => !f.type.match(/^image\/(jpeg|png|gif|webp)$/) || f.size > 20 * 1024 * 1024 || !f.size);
    if (invalid || next.length > 50) {
      fileInput.value = "";
      setFiles([]);
      statusFor(uploadForm, invalid ? "Choose a JPG, PNG, GIF or WebP up to 20 MB each." : "Choose up to 50 files at a time.", true);
      return;
    }
    statusFor(uploadForm);
    clearSamples();
    files = next;
    const n = files.length;
    $("file-icon").hidden = n !== 0;
    $("file-count").innerHTML = n ? n + (n > 1 ? " images" : " image") + " · <u>Change</u>" : "Drop images, paste or <u>browse</u>";
    $("upload-title-field").hidden = n > 1;
    field("title").required = n === 1;
    field("title").value = n === 1 ? titleFrom(files[0]) : "";
    uploadButton.textContent = n > 1 ? "Save " + n + " images" : "Save image";
    $("upload-title").textContent = n > 1 ? "Add images" : "Add image";
    for (const file of files.slice(0, 5)) {
      const img = document.createElement("img");
      const url = URL.createObjectURL(file);
      samples.push(url);
      img.src = url;
      img.alt = file.name;
      $("file-samples").append(img);
    }
    if (n > 1) statusFor(uploadForm, "File names become titles. These details apply to all " + n + " images.");
  }
  function openUpload(incoming = [], image = null) {
    editing = image;
    const ref = image?.reference || {};
    const atlas = ref.kind === "atlas";
    const original = image && kindOf(image) === "post";
    uploadForm.reset();
    statusFor(uploadForm);
    boardPicker($("upload-board"), $("upload-create-field"), true);
    $("upload-files").hidden = $("upload-tags-field").hidden = $("upload-board-field").hidden = !!image;
    $("upload-title-field").hidden = $("upload-link-field").hidden = !!(atlas || original);
    field("title").required = !atlas && !original;
    $("upload-details").hidden = atlas;
    $("upload-details").open = !!image && !atlas;
    $("upload-source-field").hidden = !!original;
    if (image) {
      $("upload-title").textContent = atlas ? "Edit notes" : "Edit details";
      field("title").value = image.title;
      field("sourceUrl").value = image.post_url || "";
      for (const name of ["notes", "source", "category", "prompt", "sref", "profile"]) field(name).value = ref[name] || "";
      uploadButton.textContent = "Save changes";
    } else setFiles(incoming);
    if (image) els.lb.hidden = true;
    showDialog(uploadDialog);
    if (atlas) field("notes").focus();
  }
  $("upload-open").addEventListener("click", () => openUpload());
  $("ref-edit").addEventListener("click", () => openUpload([], currentLbImage()));
  uploadDialog.addEventListener("close", () => {
    clearSamples();
    files = [];
    if (editing && state.lightboxIndex >= 0) {
      const scroll = $("lb-drawer-body").scrollTop;
      els.lb.hidden = false;
      openLightbox(state.lightboxIndex);
      $("lb-drawer-body").scrollTop = scroll;
      $("ref-edit").focus({preventScroll:true});
    }
    editing = null;
  });
  fileInput.addEventListener("change", () => { if (fileInput.files.length) setFiles(Array.from(fileInput.files)); });
  function receiveFiles(list) {
    if (!list.length || $("upload-open").disabled || uploadButton.disabled || editing) return;
    if (uploadDialog.open) setFiles(list);
    else if (!document.querySelector("dialog[open]") && els.lb.hidden) openUpload(list);
  }
  document.addEventListener("paste", e => {
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length) { e.preventDefault(); receiveFiles(files); }
  });
  document.addEventListener("dragover", e => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (els.lb.hidden && !editing && !uploadButton.disabled && (uploadDialog.open || !document.querySelector("dialog[open]"))) {
      document.body.classList.add("file-drag");
    }
  });
  document.addEventListener("dragleave", e => {
    if (!e.relatedTarget) document.body.classList.remove("file-drag");
  });
  document.addEventListener("drop", e => {
    document.body.classList.remove("file-drag");
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    receiveFiles(Array.from(e.dataTransfer.files));
  });
  async function sendFile(file, metadata) {
    const image = new Image();
    const local = URL.createObjectURL(file);
    image.src = local;
    try { await image.decode(); }
    catch { throw new Error("The browser could not read this image."); }
    finally { URL.revokeObjectURL(local); }
    const data = new FormData();
    data.append("file", file);
    data.append("metadata", JSON.stringify({ ...metadata, width: image.naturalWidth, height: image.naturalHeight }));
    const res = await fetch("/api/references", {method:"POST", credentials:"same-origin", body:data});
    if (res.status === 401) { location.reload(); throw new Error("Sign in again"); }
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Upload failed");
    return out;
  }
  uploadForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (uploadButton.disabled) return;
    if (!editing && !files.length) { statusFor(uploadForm, "Choose an image to save.", true); return; }
    const meta = Object.fromEntries(["title","notes","source","category","sourceUrl","sref","profile","prompt"].map(k => [k, field(k).value.trim()]));
    if (meta.prompt) {
      const parsed = splitPrompt(meta.prompt);
      if (!meta.sref) meta.sref = parsed.sref;
      if (!meta.profile) meta.profile = parsed.profile;
    }
    uploadDialog.setAttribute("aria-busy", "true");
    uploadDialog.querySelectorAll("button, input, textarea, select").forEach(control => { control.disabled = true; });
    const failed = [];
    let inserted = 0, skipped = 0;
    try {
      statusFor(uploadForm);
      if (editing) {
        const result = await apiSend("/api/images/" + encodeURIComponent(editing.id) + "/reference", "PATCH", meta);
        Object.assign(editing, result.image);
        searchCache.delete(editing);
        refreshArchive();
        needsRefresh = true;
        uploadDialog.close();
        notify("Changes saved");
        return;
      }
      const picker = $("upload-board");
      meta.collectionId = picker.value;
      if (meta.collectionId === "new") {
        const board = await createCollection(field("newCollection").value);
        meta.collectionId = board.id;
        picker.add(new Option(board.name, board.id));
        picker.value = board.id;
        picker.onchange();
      }
      meta.tags = splitTags(field("tags").value);
      for (const [index, file] of files.entries()) {
        statusFor(uploadForm, "Saving " + (index + 1) + " of " + files.length + "…");
        try {
          const {image, duplicate} = await sendFile(file, { ...meta, title: files.length > 1 ? titleFrom(file) : meta.title });
          const prev = state.byId.get(image.id);
          if (prev) { Object.assign(prev, image); searchCache.delete(prev); }
          else { state.allImages.unshift(image); state.byId.set(image.id, image); }
          if (duplicate) skipped++; else inserted++;
        } catch (err) { failed.push({file, message: err.message}); }
      }
      if (inserted || skipped) {
        refreshArchive();
        clearAllFilters();
        state.sort = "newest";
        els.sortBtn.textContent = "Newest";
        for (const option of els.sortMenu.children) option.setAttribute("aria-checked", String(option.dataset.sort === "newest"));
        changeLibrary(meta.collectionId ? "all" : "upload", meta.collectionId);
      }
      const summary = [inserted ? inserted + (inserted === 1 ? " image saved" : " images saved") : "",
        skipped ? skipped + " already in the library" : ""].filter(Boolean).join(" · ");
      if (failed.length) {
        const oldTitle = field("title").value;
        setFiles(failed.map(x => x.file));
        if (oldTitle) field("title").value = oldTitle;
        statusFor(uploadForm, [summary, failed.length + " failed", failed[0].file.name + " — " + failed[0].message].filter(Boolean).join(" · "), true);
      } else {
        uploadDialog.close();
        notify(summary);
      }
    } catch (err) {
      statusFor(uploadForm, err.message, true);
    } finally {
      uploadDialog.removeAttribute("aria-busy");
      uploadDialog.querySelectorAll("button, input, textarea, select").forEach(control => { control.disabled = false; });
    }
  });
`;
