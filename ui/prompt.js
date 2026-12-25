export const PROMPT_JS = String.raw`
  /* ---------- Prompt builder ---------- */
  const promptForm = $("prompt-form");
  const promptDialog = $("prompt-dialog");
  const promptPicker = $("prompt-picker");
  const promptName = $("prompt-name");
  const draftFields = ["subject", "sref", "profile", "weight", "ratio", "extra"];
  let draft = blankPrompt();
  let activePrompt = "";
  let activeName = "";
  let baseline = JSON.stringify(draft);
  let promptRequest = 0;

  function promptChanged() {
    return baseline !== JSON.stringify(draft) || promptName.value.trim() !== activeName;
  }
  async function mayReplace() {
    return !promptChanged() || await confirmAction("Discard your unsaved changes?", "Discard changes");
  }
  function syncDraftCount() {
    $("prompt-count").textContent = draft.ids.length;
    $("prompt-count").hidden = !draft.ids.length;
  }
  function drawPrompt() {
    const output = $("prompt-output");
    const copy = $("prompt-copy");
    statusFor(promptForm);
    try {
      const command = composePrompt(draft);
      output.textContent = command || "Add a subject or style reference to start.";
      output.classList.toggle("muted", !command);
      copy.disabled = !command;
      $("prompt-save").disabled = !command && !draft.ids.length;
    } catch (error) {
      output.textContent = "";
      copy.disabled = $("prompt-save").disabled = true;
      statusFor(promptForm, error.message, true);
    }
    formField(promptForm, "weight").disabled = !draft.sref.trim() && !/--sref\s/.test(draft.subject);
    promptName.placeholder = draft.subject.trim().replace(/\s+/g, " ").slice(0,72) ||
      state.byId.get(draft.ids[0])?.title.slice(0,72) || "Untitled prompt";
    $("prompt-save").textContent = activePrompt ? "Update prompt" : "Save prompt";
    $("save-copy").hidden = !activePrompt;
    $("save-copy").disabled = $("prompt-save").disabled;
    $("prompt-delete").hidden = !activePrompt;
  }
  function drawReferences() {
    const tray = $("prompt-refs");
    let visual = 0;
    let absent = 0;
    tray.innerHTML = draft.ids.map(id => {
      const im = state.byId.get(id);
      if (!im) absent++;
      else if (!im.reference?.sref && !im.reference?.profile) visual++;
      const title = escapeHtml(im?.title || "Unavailable image");
      const img = im?.media_url ? '<img src="' + escapeHtml(thumbUrl(id)) + '" alt="' + title + '">' : '<span>' + title + '</span>';
      return '<div class="swatch" title="' + title + '">' + img + '<button type="button" class="remove-swatch" data-remove-ref="' +
        escapeHtml(id) + '" aria-label="Remove ' + title + '">' + uiIcon("close") + '</button></div>';
    }).join("") + '<button type="button" class="add-swatch" id="browse-refs">' + uiIcon("plus") + 'Browse</button>';
    const hints = [];
    if (visual) hints.push("Images without codes stay in the draft. Their private links won’t be copied.");
    if (absent) hints.push("A saved image is unavailable. Its saved text is still editable.");
    $("prompt-hint").textContent = hints.join(" ");
    syncDraftCount();
  }
  // A long mix can be revised one code at a time, or edited as plain text.
  function renderCodes(name, edit = false) {
    const field = formField(promptForm, name);
    const row = field.closest(".code-field");
    const list = row.querySelector(".code-list");
    const toggle = row.querySelector(".mini-link");
    const prefix = name === "sref" ? /^--sref\s+/i : /^--(?:profile|personalize|p)\s+/i;
    const values = tokens(draft[name].trim().replace(prefix, ""));
    field.hidden = values.length > 0 && !edit;
    list.hidden = !field.hidden;
    toggle.hidden = !values.length && !edit;
    toggle.textContent = field.hidden ? "Edit" : "Done";
    toggle.setAttribute("aria-label", (field.hidden ? "Edit " : "Finish editing ") + row.querySelector("label").textContent.toLowerCase());
    list.replaceChildren();
    if (!field.hidden) return;
    values.forEach((value, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.title = "Remove " + value;
      button.setAttribute("aria-label", button.title);
      button.innerHTML = "<span>" + escapeHtml(value) + "</span>" + uiIcon("close");
      button.addEventListener("click", () => {
        values.splice(index, 1);
        draft[name] = field.value = values.join(" ");
        renderCodes(name);
        drawPrompt();
        (list.children[Math.min(index, values.length - 1)] || field).focus();
      });
      list.append(button);
    });
  }
  for (const row of promptForm.querySelectorAll(".code-field")) {
    const name = row.dataset.codes;
    const field = formField(promptForm, name);
    const toggle = row.querySelector(".mini-link");
    function changeMode(edit) {
      renderCodes(name, edit);
      (field.hidden ? toggle : field).focus();
    }
    toggle.addEventListener("click", () => changeMode(field.hidden));
    row.querySelector("label").addEventListener("click", () => { if (field.hidden) changeMode(true); });
    field.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        changeMode(false);
      }
    });
  }
  function populateForm() {
    for (const name of draftFields) formField(promptForm, name).value = draft[name];
    renderCodes("sref");
    renderCodes("profile");
    $("other-params").open = !!draft.extra;
    promptPicker.value = activePrompt;
    drawReferences();
    drawPrompt();
  }
  function addReferences(images) {
    if (new Set([...draft.ids, ...images.map(im => im.id)]).size > 24) {
      notify("Choose up to 24 references for one prompt.");
      return false;
    }
    for (const im of images) includeStyle(draft, im);
    syncDraftCount();
    return true;
  }
  async function listPrompts() {
    const request = ++promptRequest;
    try {
      const { prompts } = await api("/api/prompts");
      if (request !== promptRequest) return;
      promptPicker.replaceChildren(new Option("Saved prompts", ""), ...prompts.map(item => new Option(item.name, item.id)));
      promptPicker.value = activePrompt;
    } catch { statusFor(promptForm, "Saved prompts couldn’t load. Reopen the builder to retry.", true); }
  }
  function openBuilder() {
    populateForm();
    showDialog(promptDialog);
    listPrompts();
  }
  function resetPrompt() {
    draft = blankPrompt();
    activePrompt = activeName = promptName.value = "";
    baseline = JSON.stringify(draft);
    populateForm();
  }
  $("prompt-open").addEventListener("click", openBuilder);
  $("ref-use").addEventListener("click", async () => {
    const im = currentLbImage();
    if (!im || !await mayReplace()) return;
    resetPrompt();
    draft = draftFor(im);
    closeLightbox();
    openBuilder();
    if (/^\[(?:your prompt(?: here)?|subject)\]$|^\.$/i.test(draft.subject)) {
      // Make source placeholders easy to replace without editing the original.
      const subject = formField(promptForm, "subject");
      subject.focus();
      subject.select();
    }
  });
  $("ref-add").addEventListener("click", () => {
    const im = currentLbImage();
    if (!im || !addReferences([im])) return;
    closeLightbox();
    openBuilder();
  });
  $("prompt-refs").addEventListener("click", e => {
    if (e.target.closest("#browse-refs")) {
      promptDialog.close();
      if (isCanvasView()) setView("grid");
      selecting = true;
      syncSelection();
      window.scrollTo({top:0});
      notify("Select images, then choose Build prompt.");
      return;
    }
    const button = e.target.closest("[data-remove-ref]");
    if (!button) return;
    const id = button.dataset.removeRef;
    const keep = draft.ids.filter(key => key !== id).map(key => state.byId.get(key)).filter(Boolean);
    excludeStyle(draft, state.byId.get(id) || {id}, keep);
    populateForm();
  });
  promptForm.addEventListener("input", e => {
    if (!draftFields.includes(e.target.name)) return;
    draft[e.target.name] = e.target.value;
    drawPrompt();
  });
  formField(promptForm, "subject").addEventListener("change", e => {
    if (!/(?:^|\s)--[a-z]/i.test(e.target.value)) return;
    const pasted = splitPrompt(e.target.value);
    draft.subject = pasted.subject;
    draft.sref = uniqueTokens(draft.sref, pasted.sref);
    draft.profile = uniqueTokens(draft.profile, pasted.profile);
    draft.extra = [draft.extra, pasted.extra].filter(Boolean).join(" ");
    if (pasted.ratio) draft.ratio = pasted.ratio;
    if (pasted.weight) draft.weight = pasted.weight;
    populateForm();
  });
  $("prompt-copy").addEventListener("click", e => {
    copyText($("prompt-output").textContent, e.currentTarget, text => statusFor(promptForm, text, true));
  });
  $("prompt-new").addEventListener("click", async () => {
    if (await mayReplace()) {
      resetPrompt();
      formField(promptForm, "subject").focus();
    }
  });
  promptPicker.addEventListener("change", async () => {
    const id = promptPicker.value;
    if (!id || !await mayReplace()) { promptPicker.value = activePrompt; return; }
    promptPicker.disabled = true;
    try {
      const {prompt} = await api("/api/prompts/" + encodeURIComponent(id));
      activePrompt = prompt.id;
      activeName = promptName.value = prompt.name;
      draft = prompt.draft;
      baseline = JSON.stringify(draft);
      populateForm();
    } catch { statusFor(promptForm, "Couldn’t open that prompt.", true); promptPicker.value = activePrompt; }
    finally { promptPicker.disabled = false; }
  });
  $("prompt-delete").addEventListener("click", async () => {
    if (!activePrompt || !await confirmAction("Delete “" + activeName + "”? Your images will stay in the library.", "Delete prompt")) return;
    try {
      await apiSend("/api/prompts/" + encodeURIComponent(activePrompt), "DELETE");
      resetPrompt();
      await listPrompts();
      statusFor(promptForm, "Prompt deleted.");
    } catch (err) { statusFor(promptForm, err.message, true); }
  });
  promptForm.addEventListener("submit", async event => {
    event.preventDefault();
    if ($("prompt-save").disabled || promptDialog.hasAttribute("aria-busy")) return;
    const updating = activePrompt && event.submitter !== $("save-copy");
    let name = promptName.value.trim() || promptName.placeholder;
    if (event.submitter === $("save-copy") && name === activeName) name = name.slice(0, 93) + " (copy)";
    const path = "/api/prompts" + (updating ? "/" + encodeURIComponent(activePrompt) : "");
    const controls = Array.from(promptForm.querySelectorAll("button,input,select,textarea")).filter(el => !el.disabled);
    controls.forEach(el => { el.disabled = true; });
    promptDialog.setAttribute("aria-busy", "true");
    try {
      const {prompt} = await apiSend(path, updating ? "PUT" : "POST", { name, draft });
      activePrompt = prompt.id;
      activeName = promptName.value = prompt.name;
      baseline = JSON.stringify(draft);
      $("prompt-delete").hidden = false;
      $("save-copy").hidden = false;
      $("prompt-save").textContent = "Update prompt";
      statusFor(promptForm, "Saved “" + prompt.name + "”.");
      await listPrompts();
    } catch (err) { statusFor(promptForm, err.message, true); }
    finally {
      promptDialog.removeAttribute("aria-busy");
      controls.forEach(el => { el.disabled = false; });
    }
  });
`;
