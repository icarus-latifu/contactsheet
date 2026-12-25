import { icon } from "./shell.js";

const close = `<button type="button" class="icon-button" data-close aria-label="Close">${icon("close")}</button>`;
const cancel = `<button type="button" class="action" data-close>Cancel</button>`;
const options = id => `<span class="select-box"><select id="${id}"></select>${icon("down")}</span>`;
const feedback = `<p class="form-status" role="status"></p>`;
const codeField = (name, label, placeholder, max) => `
  <div class="field code-field" data-codes="${name}">
    <label for="codes-${name}">${label}</label>
    <div class="code-list" hidden></div>
    <textarea id="codes-${name}" rows="1" name="${name}" maxlength="${max}" placeholder="${placeholder}" spellcheck="false"></textarea>
    <button class="mini-link" type="button" aria-controls="codes-${name}" hidden>Edit</button>
  </div>`;
const parameterFields = `
  <label class="field">Original prompt<textarea name="prompt" rows="3" maxlength="8000" spellcheck="false"></textarea></label>
  <label class="field">Style references<input name="sref" maxlength="4096" placeholder="SREF codes" spellcheck="false"></label>
  <label class="field">Profiles<input name="profile" maxlength="1024" spellcheck="false"></label>`;

export const DIALOGS = `
  <dialog id="upload-dialog" class="studio" aria-labelledby="upload-title">
    <form id="upload-form">
      <div class="dialog-heading"><h2 id="upload-title">Add image</h2>${close}</div>
      <div class="form-stack">
        <div id="upload-files">
          <label class="drop-zone" for="file-input">
            <input type="file" id="file-input" accept="image/jpeg,image/png,image/webp,image/gif" multiple class="sr-only">
            <span id="file-samples"></span>
            <span id="file-icon">${icon("upload")}</span>
            <span id="file-count">Drop images, paste or <u>browse</u></span>
            <span class="hint">JPG, PNG, WebP or GIF · 20 MB each</span>
          </label>
        </div>
        <label class="field" id="upload-title-field">Title<input name="title" maxlength="300" required placeholder="What’s in the image?"></label>
        <label class="field" id="upload-tags-field">Tags<input name="tags" placeholder="Separate with commas" maxlength="2400" autocomplete="off"></label>
        <label class="field">Notes<textarea name="notes" rows="2" maxlength="4000" placeholder="What do you want to remember?"></textarea></label>
        <label class="field" id="upload-link-field">Source link<input name="sourceUrl" type="url" maxlength="2048" placeholder="https://" inputmode="url"></label>
        <label class="field" id="upload-board-field" for="upload-board">Collection${options("upload-board")}</label>
        <label class="field" id="upload-create-field" hidden>New collection<input name="newCollection" maxlength="80"></label>
        <details class="disclosure" id="upload-details">
          <summary>Midjourney details</summary>
          <div class="form-stack">
            <label class="field" id="upload-source-field">Source name<input name="source" maxlength="160"></label>
            <label class="field">Category<input name="category" maxlength="120" list="category-options"></label>
            <datalist id="category-options"></datalist>
            ${parameterFields}
          </div>
        </details>
      </div>
      ${feedback}
      <div class="dialog-actions">${cancel}<button type="submit" class="action primary" id="upload-save">Save image</button></div>
    </form>
  </dialog>

  <dialog id="prompt-dialog" class="studio" aria-labelledby="prompt-title">
    <form id="prompt-form">
      <div class="dialog-heading"><h2 id="prompt-title">Prompt builder</h2>${close}</div>
      <div class="recipe-toolbar">
        <label class="sr-only" for="prompt-picker">Saved prompts</label>
        ${options("prompt-picker")}
        <button type="button" class="mini-link" id="prompt-new">New</button>
        <button type="button" class="mini-link danger" id="prompt-delete" hidden>Delete</button>
      </div>
      <div class="form-stack">
        <div class="field">References
          <div class="swatches" id="prompt-refs"></div>
          <p id="prompt-hint" class="hint"></p>
        </div>
        <label class="field">Subject<textarea name="subject" rows="2" maxlength="8000" placeholder="Describe the image you want to make"></textarea></label>
        ${codeField("sref", "Style references", "SREF codes or public image URLs", 16000)}
        ${codeField("profile", "Profiles", "Optional profile codes", 4096)}
        <div class="form-pair">
          <label class="field">Style weight<input type="number" min="0" max="1000" name="weight" placeholder="100"></label>
          <label class="field">Aspect ratio<input name="ratio" maxlength="15" placeholder="Default" list="ratio-options" pattern="[1-9][0-9]*:[1-9][0-9]*" title="Use a ratio such as 4:5"></label>
          <datalist id="ratio-options">
            ${["1:1", "4:5", "2:3", "3:2", "16:9", "9:16", "4:3", "3:4", "21:9"].map(r => `<option value="${r}"></option>`).join("")}
          </datalist>
        </div>
        <details class="disclosure" id="other-params">
          <summary>Additional parameters</summary>
          <label class="field"><span class="sr-only">Additional parameters</span>
            <textarea rows="2" name="extra" maxlength="4000" spellcheck="false" placeholder="--stylize 200"></textarea>
          </label>
        </details>
        <label class="field">Prompt<output id="prompt-output" class="code-box"></output></label>
      </div>
      ${feedback}
      <div class="dialog-actions">
        <button type="submit" class="action" id="prompt-save">Save</button>
        <button type="button" class="action primary" id="prompt-copy">${icon("copy")}Copy prompt</button>
      </div>
    </form>
  </dialog>

  <dialog id="save-dialog" class="studio compact" aria-labelledby="save-title">
    <form id="save-form">
      <div class="dialog-heading"><h2 id="save-title">Save prompt</h2>${close}</div>
      <label class="field">Name<input name="name" required maxlength="100" autocomplete="off"></label>
      ${feedback}
      <div class="dialog-actions">
        <button type="button" id="save-copy" class="action">Save as new</button>
        <button type="submit" class="action primary" id="save-confirm">Save</button>
      </div>
    </form>
  </dialog>

  <dialog id="board-dialog" class="studio compact" aria-labelledby="board-title">
    <form id="board-form">
      <div class="dialog-heading"><h2 id="board-title">Add to collection</h2>${close}</div>
      <div class="form-stack">
        <label class="field" for="board-picker">Collection${options("board-picker")}</label>
        <label class="field" id="board-create-field">Collection name<input name="name" maxlength="80" autocomplete="off"></label>
      </div>
      ${feedback}
      <div class="dialog-actions">${cancel}<button type="submit" class="action primary">Add images</button></div>
    </form>
  </dialog>

  <dialog id="confirm-dialog" class="studio compact" aria-labelledby="confirm-title">
    <form method="dialog">
      <div class="dialog-heading"><h2 id="confirm-title"></h2>${close}</div>
      <p id="confirm-text"></p>
      <div class="dialog-actions">${cancel}<button type="submit" class="action primary" id="confirm-action" value="yes">Continue</button></div>
    </form>
  </dialog>
  <div id="notice" role="status" hidden></div>`;
