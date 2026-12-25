export const WORKSPACE_CSS = String.raw`

/* Gallery chrome */
:root {
  --rail: clamp(224px, 17.1vw, 268px);
  --gut: clamp(18px, 1.55vw, 26px);
  --top: clamp(68px, 5.2vw, 82px);
  --line: #bdbdbd;
  --bar-height: clamp(76px, 6.5vw, 100px);
}
html[data-theme=dark] { --line: #545454; color-scheme: dark; }
button, input, select, textarea, dialog { border-radius: 0; }
input, select, textarea { min-width: 0; }
button:disabled, select:disabled { opacity: .45; cursor: default; }
button:focus-visible, a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.icon { display: block; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.65; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.action, .icon-button, .sortb, .filters-btn, .mode button, .rail-row, .coll-menu-btn {
  border: 0; background: none; padding: 0; color: inherit;
  display: inline-flex; justify-content: center; align-items: center; gap: 9px;
  font: 400 14px/1.3 var(--mono);
}
.action {
  border: 1px solid var(--ink); color: var(--ink); background: var(--bg);
  padding: 10px 18px; min-height: 42px; text-transform: uppercase; letter-spacing: .03em;
}
.action.primary { background: var(--ink); color: var(--bg); }
.action:enabled:hover, .icon-button:hover { background: var(--chip); }
.action.primary:enabled:hover { opacity: .8; }
.action .icon { width: 18px; height: 18px; }
.icon-button { height: 40px; width: 36px; flex: none; }
.icon-button .icon { width: 25px; height: 25px; }
.top {
  z-index: 30; position: sticky; top: 0; display: flex; align-items: center;
  gap: clamp(16px, 1.65vw, 30px); height: var(--top); padding: 0 var(--gut);
  background: var(--bg); border-bottom: 1px solid var(--line);
}
.brand, .search, .top-actions, .gallery-bar, .gallery-actions, .scope-title, .split-line, .rail-title {
  display: flex; align-items: center;
}
.brand { gap: 12px; white-space: nowrap; }
.brand .wordmark { font-size: clamp(20px, 2.17vw, 36px); line-height: 1; letter-spacing: -.033em; word-spacing: .103em; }
.mark { flex: none; width: clamp(23px, 2.3vw, 36px); }
.search { min-width: 0; gap: 11px; flex: 1; height: 42px; border-bottom: 1px solid var(--ink); }
.search:focus-within { border-bottom-width: 2px; }
.search .icon { width: 23px; height: 23px; }
.search input {
  flex: 1; width: 100%; height: 100%; border: 0; padding: 0; outline: none;
  background: none; font: 400 clamp(14px, 1.05vw, 16px)/1.3 var(--mono);
}
.search input::placeholder { opacity: 1; color: var(--muted); }
.kbd { color: var(--muted); font: 400 15px var(--mono); white-space: nowrap; }
.top-actions { gap: clamp(8px, 1.15vw, 18px); }
.top-actions .action { padding-inline: clamp(12px, 1.26vw, 21px); white-space: nowrap; font-size: clamp(13px,1vw,16px); }
.top-actions .icon-button .icon { width: 28px; height: 28px; }
@media (min-width: 1250px) {
  .brand { padding-right: 1.7vw; border-right: 1px solid var(--line); min-height: 42px; }
  .top-actions { padding-left: 1.4vw; border-left: 1px solid var(--line); }
}
.ctl { min-height: 36px; background: none; border: 0; font: 400 13px var(--mono); }
.filters-btn { display: none; }
.layout { display: grid; grid-template-columns: var(--rail) minmax(0,1fr); padding: 0 0 80px; }
.content { padding: 0 var(--gut); min-width: 0; }
.gallery-bar { min-height: var(--bar-height); justify-content: space-between; gap: 18px; }
.scope-title { min-width: 0; gap: clamp(12px, 1.3vw, 21px); }
.scope-title h2, .studio h2 {
  margin: 0; text-transform: uppercase; font: 900 clamp(23px, 2.42vw, 38px)/1.18 var(--display);
  letter-spacing: -.027em; word-spacing: .12em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.count { font: 400 clamp(14px, 1.24vw, 19px)/1.2 var(--mono); color: var(--muted); font-variant-numeric: tabular-nums; }
.gallery-actions { flex: none; gap: clamp(12px, 1.6vw, 24px); }
.sortwrap { position: relative; }
.sortwrap::after { content: ""; width: 1px; background: var(--line); height: 24px; margin-left: clamp(4px, 1vw, 18px); }
.sortwrap, .viewwrap { display: flex; align-items: center; gap: 6px; }
.sortb { min-height: 40px; font-size: clamp(14px, 1.04vw, 16px); text-transform: none; letter-spacing: normal; }
.sortb:hover, .sortb[aria-pressed=true] { text-decoration: underline; text-underline-offset: 5px; }
.sortwrap .sortb::after { content: ""; width: 8px; height: 8px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: translateY(-2px) rotate(45deg); margin: 0 3px 0 5px; }
.sortmenu { display: grid; position: absolute; z-index: 23; top: 100%; right: 0; min-width: 160px; background: var(--bg); border: 1px solid var(--ink); }
.sortmenu button { width: 100%; background: none; border: none; text-align: left; padding: 10px 14px; font: 400 14px var(--mono); }
.sortmenu button:hover { background: var(--chip); }
.sortmenu button[aria-checked=true] { text-decoration: underline; text-underline-offset: 4px; }
#view-switch { display: grid; border-top: 1px solid var(--line); }
.active-chip { background: var(--chip); border: none; padding: 6px 9px; font: 400 13px/1.25 var(--mono); max-width: 100%; overflow-wrap: anywhere; }
.active-bar { align-items: center; gap: 8px; margin: 0 0 16px; padding: 0; border: 0; }
.showing { padding: 8px 0; }
.grid, .grid[class*="lay-"] { margin-top: 0; }
.rail {
  position: sticky; top: var(--topH); height: calc(100dvh - var(--topH)); overflow-y: auto;
  padding: clamp(22px,1.9vw,30px) var(--gut) 40px; border-right: 1px solid var(--line);
  scrollbar-width: thin; scrollbar-color: var(--hair) transparent; overscroll-behavior: contain;
}
.rail-head { display: none; }
.rail section { padding: 0 0 23px; }
.rail section + section { padding-top: 22px; border-top: 1px solid var(--line); }
.rail-title, .split-line { justify-content: space-between; gap: 8px; }
.rail-title { margin-bottom: 8px; min-height: 21px; }
.rail h2, .field, .disclosure summary {
  margin: 0; font: 400 14px/1.3 var(--mono); letter-spacing: .08em; text-transform: uppercase;
  -webkit-text-stroke: .4px;
}
.rail h2 { font-size: clamp(14px, 1.03vw, 16px); }
.mode { display: flex; align-items: center; gap: 14px; }
.mode button { font-size: 13px; color: var(--muted); text-transform: uppercase; min-height: 24px; }
.mode button[aria-pressed=true], .mode button:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 5px; }
#coll-new-btn { color: var(--ink); width: 26px; margin: -3px -4px -3px 0; height: 28px; }
#coll-new-btn:hover { background: var(--chip); }
.rail-list { display: flex; flex-direction: column; }
.rail-row {
  min-height: 31px; justify-content: flex-start; gap: 11px; width: 100%;
  font-size: clamp(13px,.94vw,15px); text-align: left; text-transform: none; letter-spacing: 0;
}
.rail-row[aria-pressed=true] .t { text-decoration: underline; text-underline-offset: 4px; }
.rail-row .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rail-row .n { margin-left: auto; color: var(--muted); font-size: clamp(12px,.9vw,14px); font-variant-numeric: tabular-nums; }
.rail-row:hover { background: var(--chip); }
.rail-row .icon { width: 21px; height: 21px; stroke-width: 1.5; }
.rail-lib .rail-row, .rail-colls .rail-row { min-height: 38px; font-size: clamp(14px,1vw,16px); padding: 5px 9px; gap: 13px; }
.rail-colls .rail-list, .rail-lib .rail-list { margin-inline: -9px; }
.rail-lib .rail-row[aria-pressed=true], .coll-item.active .coll-line { color: var(--bg); background: var(--ink); }
.rail-lib .rail-row[aria-pressed=true] .n, .coll-item.active .rail-row .n, .coll-item.active .coll-menu-btn { color: inherit; }
.rail-lib .rail-row[aria-pressed=true] .t, .coll-item.active .t { text-decoration: none; }
.rail-colls .coll-line { align-items: center; gap: 0; }
.rail-colls .rail-row { padding-right: 4px; gap: 9px; }
.rail-colls .rail-row .t { white-space: normal; overflow-wrap: anywhere; text-align: left; }
.rail-colls .rail-row .n { flex: none; }
.rail-colls .coll-menu-btn { min-width: 28px; min-height: 36px; }
.rail-colls .coll-item.active .rail-row { background: transparent; }
.rail-colls .coll-edit { padding: 10px; }
.rail .rail-empty { margin: 0; padding: 4px 0; font: italic 300 16px/1.4 var(--serif); color: var(--muted); }
#tag-find { margin: 3px 0 8px; }
.rail-colls .rail-list > .rail-empty { padding-inline: 9px; }
.rail-row[data-tag] { overflow: hidden; }
#tag-list .rail-row::before { content: ""; width: 12px; height: 12px; flex: none; border: 1px solid var(--ink); }
#tag-list .rail-row[aria-pressed=true]::before { background: var(--ink); }
.tile .cap { text-transform: none; font-size: 12px; }
.status-line:empty { display: none; }
#catalogue-loading { container-type: inline-size; max-height: calc(100dvh - var(--top) - var(--bar-height)); overflow: hidden; }
.loading-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.loading-grid span { aspect-ratio: 4/5; background: var(--chip); }
@container (width < 1070px) { .loading-grid { grid-template-columns: repeat(4, 1fr); } }
@container (width < 800px) { .loading-grid { grid-template-columns: repeat(3, 1fr); } }
@container (width < 540px) { .loading-grid { grid-template-columns: repeat(2, 1fr); } }
.layout[aria-busy=true] :is(.rail, .gallery-actions, .scope-title) { visibility: hidden; }
:is(.lrow,.hrow,.card) { cursor: pointer; }
:is(.lrow,.hrow):hover { background: var(--chip); }
.coll-menu-btn .icon { width: 19px; }
.card-desc:empty, .row-desc:empty { display: none; }
:is(.row-date,.row-author,.row-meta) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* A board already tells you these pictures belong to it. Show the folder on hover. */
.in-collection :is(.tile,.mb-item):not(:hover):not(:focus-within):not(.is-liked) .tile-tools {
  opacity: 0; pointer-events: none;
}
.tile-tools .quick-copy { width: 24px; height: 24px; }
.tile-tools .quick-copy svg { width: 16px; height: 16px; }
:is(.tile,.mb-item):not(:hover):not(:focus-within) .quick-copy { display: none; }
.card .card-ref { display: flex; gap: 12px; align-items: center; border-top: 1px solid var(--hair); padding-top: 8px; }
.card-ref code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px var(--mono); }
.card-ref .mini-link { flex: none; margin-left: auto; padding: 6px; }
.card-foot .row-author { min-width: 0; }
.row-tag { max-width: 100%; overflow-wrap: anywhere; }
.row-title { min-width: 0; }
@media (hover: none), (max-width: 640px) { .tile-tools .quick-copy { display: none; } }
#view-switch { max-height: 39dvh; overflow: auto; }
.sortmenu { max-height: 62dvh; overflow: auto; }

.facets { display: grid; gap: 21px; }
.facets .field { font-size: clamp(14px,1.03vw,16px); }
.facets select { height: 38px; padding: 6px 30px 6px 10px; font: 400 14px var(--mono); }
.rail .more-toggle, .rail .clear-link, .mini-link { font-size: 12px; font-weight: 400; }
.rail .clear-link { position: sticky; bottom: 0; background: var(--bg); padding: 12px 0; width: 100%; border-top: 1px solid var(--line); }
.text-ref { display: grid; place-items: center; width: 100%; height: 100%; min-height: 64px; padding: 12%; font: 400 14px/1.4 var(--mono); text-align: center; overflow-wrap: anywhere; }
.selection {
  position: sticky; top: var(--topH); z-index: 10; display: flex; gap: 18px; align-items: center;
  padding: 12px 0; background: var(--bg); border-block: 1px solid var(--line); margin-bottom: 16px; font: 400 14px var(--mono);
}
.selection-actions { margin-left: auto; display: flex; gap: 10px; }
.selection .action { min-height: 36px; padding: 8px 12px; font-size: 13px; }
.picking > *:not(.tile) { position: relative; }
.picking > *, .picking button { cursor: pointer; }
.picking .tile-tools, .picking .row-acts { visibility: hidden; }
.picking > *::after {
  position: absolute; z-index: 3; right: 10px; top: 10px; content: ""; background: white; width: 20px; height: 20px;
  border: 1px solid #111; outline: 1px solid white; pointer-events: none;
}
.picking .chosen::after { color: #fff; background: #111; }
.picking .chosen::before {
  position: absolute; top: 14px; right: 17px; content: ""; width: 6px; height: 11px; transform: rotate(45deg);
  border: solid #fff; border-width: 0 2px 2px 0; z-index: 4; pointer-events: none;
}
.picking .chosen { outline: 3px solid var(--ink); outline-offset: -3px; }
.picking .chosen img { opacity: .75 !important; }
.tile:focus-visible { outline-offset: -2px; }
.tile:hover, .tile:hover img { transform: none; }
.file-drag:not(:has(dialog[open]))::after {
  content: "Drop images to save"; position: fixed; inset: 12px; z-index: 45; display: grid; place-items: center;
  font: 800 clamp(18px,3vw,42px) var(--display); text-transform: uppercase; pointer-events: none;
  background: var(--bg); opacity: .95; border: 2px dashed var(--ink);
}
#notice { position: fixed; bottom: 28px; left: 50%; transform: translateX(-50%); max-width: 92vw; width: max-content;
  z-index: 90; background: var(--ink); color: var(--bg); border: 1px solid var(--bg); padding: 12px 20px; font: 400 14px/1.45 var(--mono); pointer-events: none; }


.print-pages { display: none; }
@page contact-sheet { size: A4 portrait; margin: 12mm; }
@media print {
  .printing-selection { background: white; color: black; margin: 0; padding: 0; }
  .printing-selection > :not(.print-pages) { display: none !important; }
  .print-pages { display: block; page: contact-sheet; font: 400 9pt var(--mono); }
  .print-pages section { height: 265mm; break-inside: avoid; display: grid; grid-template-rows: 11mm 1fr; gap: 5mm; }
  .print-pages section + section { break-before: page; }
  .print-pages header { display: flex; gap: 5mm; align-items: baseline; border-bottom: 1pt solid; white-space: nowrap; }
  .print-pages header > :last-child { margin-left: auto; }
  .print-pages .print-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 11pt; }
  .print-pages strong { font: 900 15pt var(--display); letter-spacing: -.03em; word-spacing: .12em; text-transform: uppercase; }
  .print-pages section > div {
    display: grid; gap: 4mm; grid-template-columns: repeat(var(--columns), minmax(0,1fr));
    grid-template-rows: repeat(var(--rows), minmax(0,1fr)); min-height: 0;
  }
  .print-pages figure { margin: 0; display: grid; grid-template-rows: minmax(0,1fr) auto; min-width: 0; }
  .print-pages img { width: 100%; height: 100%; min-height: 0; min-width: 0; object-fit: contain; }
  .print-pages figure > span { place-self: center; }
  .print-pages figcaption { min-width: 0; padding-top: 2mm; white-space: pre; overflow: hidden; text-overflow: ellipsis; }
}
`;
