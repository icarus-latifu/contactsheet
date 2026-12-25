// Native controls, one small outline icon set and no remote scripts.
const glyphs = {
  grid: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  heart: '<path d="M20.5 4.8a5.7 5.7 0 0 0-8.1 0l-.4.5-.4-.5a5.7 5.7 0 0 0-8.1 8.1L12 21l8.5-8.1a5.7 5.7 0 0 0 0-8.1Z"/>',
  upload: '<path d="M12 16V3m-6 6 6-6 6 6M3 16v4h18v-4"/>',
  folder: '<path d="M2 5h8l2 2.5h10V20H2z"/>',
  search: '<circle cx="10" cy="10" r="7.5"/><path d="m16 16 6 6"/>',
  sliders: '<path d="M2 5h5m4 0h11M2 12h12m4 0h4M2 19h6m4 0h10"/><circle cx="9" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="19" r="2"/>',
  theme: '<circle cx="12" cy="12" r="9.5"/><path fill="currentColor" d="M12 2.5a9.5 9.5 0 0 0 0 19Z"/>',
  exit: '<path d="M11 3H3v18h8M9 12h13m-5-5 5 5-5 5"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  plus: '<path d="M12 3v18M3 12h18"/>',
  select: '<rect x="2.5" y="2.5" width="19" height="19" stroke-dasharray="4.75 2.15" stroke-dashoffset="2"/>',
  filters: '<path d="M2 5h20M5 12h14M9 19h6"/>',
  copy: '<path d="M8 8h13v13H8zM4 16H2V2h14v2"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  check: '<path d="m3 12 6 6L21 6"/>',
  previous: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  next: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  more: '<g stroke="none" fill="currentColor"><circle cx="4" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="20" cy="12" r="1.8"/></g>',
  pictures: '<path d="M2 4h20v16H2zM2 17l6-6 4 4 4-4 6 6"/><circle cx="15" cy="8" r="1"/>'
};
const defs = Object.entries(glyphs).map(([name, shapes]) =>
  `<symbol id="icon-${name}" viewBox="0 0 24 24">${shapes}</symbol>`).join("");

export function icon(name) {
  return `<svg class="icon" aria-hidden="true" focusable="false"><use href="#icon-${name}"></use></svg>`;
}

export const MARK = `<svg class="mark" viewBox="0 0 22 22" aria-hidden="true"><path fill="currentColor" d="M0 0h10v10H0zM12 0h10v10H12zM0 12h10v10H0zM12 12h10v10H12z"/></svg>`;

export const HEADER = `
  <svg aria-hidden="true" width="0" height="0" style="position:absolute"><defs>${defs}</defs></svg>
  <header class="top">
    <div class="brand">
      ${MARK}
      <h1 class="wordmark">Contact Sheet</h1>
    </div>
    <div class="search">
      ${icon("search")}
      <div class="qmode" role="group" aria-label="Search mode" hidden>
        <button type="button" id="qm-words" aria-label="Search words" title="Search words" aria-pressed="true">${icon("search")}<span>Words</span></button>
        <button type="button" id="qm-pics" aria-label="Search pictures" title="Search pictures" aria-pressed="false">${icon("pictures")}<span>Pictures</span></button>
      </div>
      <label class="sr-only" for="search">Search images, prompts, SREF codes</label>
      <input id="search" type="search" placeholder="Search images, prompts, SREF codes" autocomplete="off" spellcheck="false">
      <kbd class="kbd" aria-hidden="true">⌘ K</kbd>
    </div>
    <div class="top-actions">
      <button class="action" id="prompt-open" type="button" aria-label="Prompt builder" title="Prompt builder">${icon("sliders")}<span>Prompt</span><span id="prompt-count" hidden></span></button>
      <button class="action primary" id="upload-open" type="button" aria-label="Add image" title="Add image">${icon("plus")}<span>Add image</span></button>
      <button class="icon-button" id="theme-toggle" type="button" aria-label="Dark mode" title="Dark mode">${icon("theme")}</button>
      <button class="icon-button" id="sign-out" type="button" aria-label="Sign out" title="Sign out">${icon("exit")}</button>
    </div>
  </header>`;

export const FACETS = `<section class="facets">
  <label class="field" for="source-filter">Source
    <span class="select-box"><select id="source-filter"><option value="">All sources</option></select>${icon("down")}</span>
  </label>
  <label class="field" for="category-filter">Category
    <span class="select-box"><select id="category-filter"><option value="">All categories</option></select>${icon("down")}</span>
  </label>
</section>`;

export const TOOLBAR = `<div class="gallery-bar">
    <div class="scope-title">
      <h2 id="scope-name">All images</h2><span class="count" id="count-badge" aria-live="polite"></span>
    </div>
    <div class="gallery-actions">
      <button class="filters-btn" id="filters-btn" type="button" aria-controls="rail" aria-expanded="false">
        ${icon("filters")}Filters<span class="badge" id="filters-badge" hidden></span>
      </button>
      <div class="sortwrap viewwrap">
        <button class="sortb" id="view-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="View layout">Grid</button>
        <div class="sortmenu" id="view-menu" role="menu" hidden>
          ${["Grid", "List", "Cards", "Headlines", "Moodboard"].map(name =>
            `<button type="button" role="menuitemradio" data-layout="${name.toLowerCase()}" aria-checked="${name === "Grid"}">${name}</button>`).join("")}
          <div id="view-switch" aria-label="Visual index" role="group" hidden>
            ${["Map", "Look", "Content", "Links"].map(name =>
              `<button type="button" role="menuitemradio" data-view="${name.toLowerCase()}" aria-checked="false">${name}</button>`).join("")}
          </div>
        </div>
      </div>
      <div class="sortwrap">
        <button class="sortb" id="sort-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Sort">Newest</button>
        <div class="sortmenu" id="sort-menu" role="menu" hidden>
          ${["Newest", "Oldest", "Author", "Shuffle"].map(name =>
            `<button type="button" role="menuitemradio" data-sort="${name.toLowerCase()}" aria-checked="${name === "Newest"}">${name}</button>`).join("")}
        </div>
      </div>
      <button type="button" id="select-mode" class="sortb" aria-pressed="false">${icon("select")}<span>Select</span></button>
    </div>
  </div>
  <div id="selection" class="selection" hidden>
    <span id="selected-count" role="status"></span>
    <button type="button" class="mini-link" id="select-page">Select shown</button>
    <button type="button" class="mini-link" id="selection-clear">Clear</button>
    <button type="button" class="mini-link" id="selection-print" title="Print or save the selection as a PDF">Print</button>
    <div class="selection-actions">
      <button class="action" id="selection-board" type="button">Add to collection</button>
      <button class="action primary" id="selection-prompt" type="button">Build prompt</button>
    </div>
  </div>`;

export const DETAIL = `<div class="lb-block reference-info" id="reference-info">
    <dl id="ref-facts" class="ref-facts"></dl>
    <div id="ref-prompt-block">
      <div class="split-line"><span class="lb-label">Original prompt</span>
        <button type="button" class="mini-link" id="ref-copy">Copy prompt</button>
      </div>
      <p id="ref-prompt" class="code-box"></p>
    </div>
    <div class="ref-actions">
      <button type="button" class="action primary" id="ref-use">Use prompt</button>
      <button type="button" class="action" id="ref-add">Add to builder</button>
    </div>
    <div class="split-line"><span class="lb-label">Notes</span>
      <button type="button" class="mini-link" id="ref-edit">Edit details</button>
    </div>
    <p id="ref-notes"></p>
  </div>`;
