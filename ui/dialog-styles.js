export const DIALOG_CSS = String.raw`

/* Details and editing */
.lightbox { grid-template-columns: minmax(0,1fr) clamp(396px,32vw,512px); }
.lightbox .lb-stage img { width: 100%; height: 100%; }
.lb-btn .icon { width: 28px; height: 28px; }
.lb-drawer-body { scrollbar-width: thin; gap: 18px; }
.lb-drawer-body > * { flex-shrink: 0; }
.lb-drawer h2 { letter-spacing: -.02em; word-spacing: .05em; font-size: clamp(20px,1.65vw,28px); }
.lb-label, .lb-meta, .lb-tags button, .lb-like, .lb-count { font-size: 12px; font-weight: 400; }
.lb-meta { overflow-wrap: anywhere; }
.lb-like { padding: 8px 12px; }
.lb-tag { max-width: 100%; align-items: center; }
.lb-tag button { overflow-wrap: anywhere; }
.lb-tag .rm { min-height: 28px; min-width: 20px; font-size: 16px; }
.lb-tagadd input, .lb-coll-new input, .coll-check, .mini-input, .author-find { font-size: 14px; text-transform: none; }
.lb-label { margin: 0 0 8px; }
.split-line .lb-label { margin: 0; }
.reference-info { display: grid; gap: 16px; min-width: 0; }
.ref-facts { display: grid; grid-template-columns: auto minmax(0,1fr); gap: 8px 12px; margin: 0; font: 400 13px/1.5 var(--mono); }
.ref-facts:empty, #ref-notes:empty, .form-status:empty, .hint:empty { display: none; }
.ref-facts dt { color: var(--muted); text-transform: uppercase; font-size: 12px; }
.ref-facts dd { margin: 0; max-height: 94px; overflow: auto; }
.ref-facts button { background: none; text-align: left; border: none; padding: 0; overflow-wrap: anywhere; max-width: 100%; }
.ref-facts button:hover { text-decoration: underline; }
.ref-actions { display: flex; gap: 8px; }
.ref-actions .action { flex: 1; padding-inline: 8px; font-size: 13px; }
#ref-notes { margin: -6px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.code-box { display: block; background: var(--chip); padding: 12px 14px; color: var(--ink); font: 400 14px/1.5 var(--mono); overflow-wrap: anywhere; white-space: pre-wrap; user-select: text; }
.code-box.muted { color: var(--muted); }
#ref-prompt { margin: 8px 0 0; max-height: 190px; overflow-y: auto; font-size: 13px; }
body:has(dialog[open]), body.filter-open { overflow: hidden; }
.studio {
  position: fixed; margin: auto; width: min(664px, 96vw); max-width: 100vw; padding: 0;
  max-height: 95dvh; border: 1px solid var(--ink); color: var(--ink); background: var(--bg);
  overscroll-behavior: contain; overflow-x: hidden; overflow-y: auto; scrollbar-width: thin;
}
.studio::backdrop { background: rgb(0 0 0 / .48); }
.studio.compact { width: min(460px, 96vw); }
.studio form { padding: 26px 28px 0; }
.studio h2 { font-size: clamp(21px, 2.25vw, 31px); }
.studio.compact h2 { font-size: 22px; }
.dialog-heading, .dialog-actions, .recipe-toolbar, .form-pair { display: flex; align-items: center; gap: 14px; }
.dialog-heading { justify-content: space-between; margin-bottom: 18px; }
.dialog-heading .icon-button { margin-right: -6px; }
.dialog-actions {
  position: sticky; bottom: 0; z-index: 1; padding: 16px 0 23px; background: var(--bg); margin-top: 4px;
}
.dialog-actions .action { flex: 1; padding: 11px 9px; min-height: 44px; letter-spacing: .055em; -webkit-text-stroke: .3px; }
.form-status, .hint { font: 400 13px/1.45 var(--mono); overflow-wrap: anywhere; letter-spacing: normal; text-transform: none; -webkit-text-stroke: 0; }
.form-status { margin: 14px 0 0; scroll-margin-bottom: 110px; }
.hint { margin: 0; color: var(--muted); }
.form-status.error { color: var(--danger); }
.form-stack { display: grid; gap: 15px; grid-template-columns: minmax(0,1fr); }
.field { display: grid; grid-template-columns: minmax(0,1fr); gap: 7px; width: 100%; min-width: 0; font-size: 13px; }
.field input, .field textarea, .select-box select {
  display: block; width: 100%; padding: 8px 10px; border: 1px solid var(--line);
  font: 400 16px/1.35 var(--serif); color: var(--ink); background: var(--bg); text-transform: none; letter-spacing: normal;
  -webkit-text-stroke: 0;
}
.field input, .select-box select { min-height: 40px; }
.field textarea { resize: vertical; min-height: 42px; }
.field input:focus, .field textarea:focus, .select-box select:focus { outline: 1px solid var(--ink); outline-offset: -1px; }
.field input::placeholder, .field textarea::placeholder { color: var(--muted); opacity: 1; }
.field .code-box { text-transform: none; letter-spacing: normal; -webkit-text-stroke: 0; }
.form-pair > * { flex: 1; }
.code-field {
  grid-template-columns: 161px minmax(0,1fr) auto; align-items: center; gap: 10px;
  border-top: 1px solid var(--line); padding-top: 12px;
}
.code-field label { cursor: text; }
.code-field textarea { field-sizing: content; max-height: 136px; }
.code-field .mini-link { font-size: 12px; padding-block: 7px; }
.code-list { display: flex; gap: 6px; flex-wrap: wrap; max-height: 132px; overflow-y: auto; }
.code-list button {
  display: inline-flex; align-items: center; max-width: 100%; gap: 6px; cursor: pointer;
  background: var(--bg); border: 1px solid var(--line); padding: 5px 6px 5px 9px;
  font: 400 14px/1.25 var(--mono); color: var(--ink); text-transform: none;
}
.code-list button:hover { border-color: var(--ink); }
.code-list span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.code-list .icon { width: 15px; height: 15px; }
.code-list button:focus-visible { outline-offset: -2px; }
.select-box { position: relative; display: block; min-width: 0; }
.select-box select { padding-right: 32px; appearance: none; cursor: pointer; text-overflow: ellipsis; font: 400 14px/1.35 var(--mono); }
.select-box .icon { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); width: 17px; height: 17px; pointer-events: none; }
.disclosure { padding: 1px 0; border-block: 1px solid var(--line); }
.disclosure summary { display: flex; gap: 12px; align-items: center; font-size: 13px; cursor: pointer; padding: 11px 0; list-style: none; }
.disclosure summary::-webkit-details-marker { display: none; }
.disclosure summary::before { content: "+"; font-size: 20px; line-height: 1; }
.disclosure[open] summary::before { content: "−"; }
.disclosure[open] { padding-bottom: 16px; }
.drop-zone {
  display: flex; align-items: center; justify-content: center; flex-direction: column;
  border: 1px dashed var(--ink); gap: 8px; padding: 16px; min-height: 165px; cursor: pointer; text-align: center;
}
.drop-zone:hover, .drop-zone:focus-within, .file-drag .drop-zone { background: var(--chip); }
.drop-zone:focus-within { outline: 1px solid var(--ink); outline-offset: 2px; }
#file-icon .icon { width: 45px; height: 45px; stroke-width: 1.3; }
#file-count { font: 400 clamp(19px, 1.55vw, 23px)/1.3 var(--serif); }
#file-count u { text-underline-offset: 4px; }
#file-samples { display: flex; max-width: 100%; justify-content: center; gap: 6px; }
#file-samples:empty { display: none; }
#file-samples img { min-width: 0; max-width: 100%; height: 88px; object-fit: contain; }
.recipe-toolbar { border-bottom: 1px solid var(--line); margin-bottom: 16px; padding-bottom: 16px; gap: 20px; }
.recipe-toolbar .select-box { flex: 1; max-width: 65%; }
.recipe-toolbar .mini-link { text-transform: none; font-size: 14px; min-height: 36px; }
.recipe-toolbar .danger { margin-left: auto; }
.swatches { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; max-height: 280px; overflow-y: auto; }
.swatch, .add-swatch { position: relative; aspect-ratio: 4/5; max-height: 144px; display: grid; place-items: center; width: 100%; overflow: hidden; background: var(--chip); }
.swatch img { width: 100%; height: 100%; position: absolute; inset: 0; object-fit: contain; }
.swatch span { font: 400 11px/1.3 var(--mono); padding: 10px; max-height: 100%; overflow-wrap: anywhere; }
.remove-swatch { position: absolute; right: 5px; top: 5px; background: white; border: 1px solid #111; color: black; width: 25px; height: 25px; padding: 3px; }
.remove-swatch .icon { width: 17px; height: 17px; }
.add-swatch { align-content: center; gap: 7px; background: var(--bg); border: 1px solid var(--line); text-transform: uppercase; font: 400 13px var(--mono); }
.add-swatch:hover { border-color: var(--ink); }
.add-swatch .icon { width: 26px; height: 26px; }
.swatches button:focus-visible { outline-offset: -2px; }
#prompt-form [name=sref], #prompt-form [name=profile], #prompt-form [name=extra] { font: 400 14px/1.5 var(--mono); }
#prompt-output { max-height: 180px; overflow: auto; }
#prompt-form textarea { field-sizing: content; max-height: 122px; }
#prompt-form [name=subject] { min-height: 60px; }
#prompt-form [name=sref], #prompt-form [name=extra] { min-height: 40px; }
#prompt-form .form-stack { gap: 13px; }
#prompt-dialog input, #prompt-dialog textarea { scroll-margin-block: 50px 100px; }
#prompt-dialog .form-status:not(:empty) { background: var(--bg); }
#upload-dialog textarea { scroll-margin-bottom: 100px; }
.action:focus-visible { outline-color: var(--ink); }
.inline-question { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 0 16px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.inline-question p { width: 100%; margin: 0 0 4px; font: 400 14px/1.45 var(--mono); overflow-wrap: anywhere; }
.inline-question .action { padding: 8px 10px; font-size: 13px; }
#prompt-name::placeholder { text-overflow: ellipsis; }
#prompt-form .dialog-actions { gap: 8px; }
#prompt-form .action { letter-spacing: .02em; }
@media (max-width: 520px) {
  #prompt-form .dialog-actions:has(#save-copy:not([hidden])) { display: grid; grid-template-columns: 1fr 1fr; }
  #prompt-form .dialog-actions:has(#save-copy:not([hidden])) #prompt-copy { grid-column: 1/-1; }
}
@media (max-width: 1290px) {
  .top { gap: 12px; }
  .top-actions { gap: 8px; }
  .search .kbd { display: none; }
}
@media (min-width: 900px) and (max-width: 1060px) {
  .top-actions .action { padding: 8px 10px; }
  .top-actions .action .icon { width: 16px; }
  .top-actions .action { gap: 4px; font-size: 12px; }
  .search input { font-size: 13px; }
  .search .icon { width: 18px; }
  .brand .wordmark { font-size: 19px; }
}
@media (max-width: 1120px) {
  .top-actions .action { padding-inline: 10px; gap: 6px; }
  .top-actions .icon-button { width: 30px; }
  .kbd { display: none; }
  .gallery-actions { gap: 11px; }
  .selection { gap: 10px; flex-wrap: wrap; }
  .brand { gap: 8px; }
  .gallery-bar { gap: 12px; }
}
@media (max-width: 899px) {
  :root { --gut: 16px; --bar-height: 64px; }
  .top { flex-wrap: wrap; height: auto; padding-block: 10px; row-gap: 6px; }
  .brand .wordmark { font-size: 22px; }
  .search { order: 3; flex-basis: 100%; height: 38px; }
  .top-actions { margin-left: auto; gap: 10px; }
  .search input { font-size: 15px; }
  .filters-btn { display: flex; text-transform: none; text-decoration: none; }
  .layout { display: block; padding-bottom: 50px; }
  .rail {
    position: fixed; left: 0; top: 0; height: 100dvh; width: min(330px,90vw); visibility: hidden;
    background: var(--bg); padding: 0 20px 40px; z-index: 46; transform: translateX(-105%);
  }
  .rail.open { visibility: visible; transform: none; }
  .rail-head { position: sticky; display: flex; align-items: center; justify-content: space-between; top:0; z-index: 2; padding: 10px 0;
    background: var(--bg); font: 400 14px var(--mono); text-transform: uppercase; border-bottom: 1px solid var(--line); margin-bottom: 18px; }
  .rail-row { min-height: 37px; font-size: 14px; }
  .rail-lib .rail-row, .rail-colls .rail-row { min-height: 42px; font-size: 15px; }
  .filter-open .scrim { z-index: 44; }
  .lb-stage img { max-height: 100%; }
  .lightbox .lb-stage { min-height: 0; flex: 1 1 0; padding: 38px 36px 10px; }
  .lb-drawer { max-height: 55dvh; }
  .lb-drawer-toggle { flex: none; z-index: 2; }
  .lb-drawer-body { gap: 14px; }
  .lb-sheet-toggle { z-index: 4; }
  .lb-btn { width: 36px; height: 46px; }
  .lb-close { right: 6px; top: 0; }
  .lb-prev { left: 0; }
  .lb-next { right: 0; }
  .lb-count { top: 12px; left: 14px; }
  .lb-open { min-height: 40px; padding-block: 8px; }
}
@media (min-width: 681px) and (min-height: 960px) {
  .swatch, .add-swatch { max-height: 180px; }
  .field, .disclosure summary { font-size: 14px; }
  .studio h2 { font-size: 33px; }
  .drop-zone { min-height: 192px; }
  .studio .dialog-actions .action { min-height: 48px; font-size: 16px; }
}
@media (max-width: 680px) {
  :root { --gut: 13px; }
  .top { gap: 4px; padding-block: 6px 9px; }
  .top-actions { gap: 6px; }
  .brand .wordmark { font-size: clamp(15px,4.14vw,21px); }
  .mark { width: clamp(17px,4.6vw,22px); }
  .top-actions .action { position: relative; width: 36px; min-height: 36px; padding: 0; border: 0; }
  .top-actions .action .icon, .top-actions .icon-button .icon { width: 21px; height: 21px; }
  .top-actions .action span:not(#prompt-count) { display: none; }
  #prompt-count { position: absolute; top: -1px; right: -1px; font-size: 10px; background: var(--ink); color: var(--bg); padding: 0 2px; }
  .gallery-bar { flex-wrap: wrap; gap: 3px; padding-block: 15px 7px; }
  .scope-title { flex-basis: 100%; }
  .scope-title h2 { font-size: 23px; }
  .gallery-actions { width: 100%; justify-content: space-between; gap: 4px; }
  .sortwrap::after { display: none; }
  .gallery-actions button { font-size: 13px; gap: 6px; }
  .gallery-actions .icon { width: 16px; height: 16px; }
  .sortwrap .sortb::after { width: 6px; height: 6px; margin-left: 2px; }
  .viewwrap .sortmenu { left: -30px; right: auto; }
  .selection { gap: 10px; padding: 8px 0; font-size: 13px; }
  .selection-actions { flex-basis: 100%; }
  .selection .action { padding: 8px; flex: 1; font-size: 12px; }
  .selection .mini-link { font-size: 11px; }
  .studio { max-height: 100dvh; width: 100vw; border-inline: 0; }
  .studio.compact { width: 94vw; border: 1px solid var(--ink); }
  .studio form { padding: 16px 16px 0; }
  .dialog-heading { margin-bottom: 10px; }
  .search input { font-size: 16px; }
  .search input::placeholder { font-size: clamp(12px,3.5vw,15px); }
  .studio h2 { font-size: clamp(17px,5vw,22px); }
  .recipe-toolbar .select-box { max-width: 56%; }
  #prompt-form [name=sref], #prompt-form [name=profile], #prompt-form [name=extra] { font-size: 16px; }
  .lb-btn .icon { width: 22px; height: 22px; }
  .dialog-actions { padding-bottom: calc(14px + env(safe-area-inset-bottom,0px)); gap: 10px; }
  .dialog-actions .action { font-size: 13px; gap: 6px; }
  .swatches { gap: 6px; max-height: 216px; }
  .add-swatch { font-size: 11px; }
  .drop-zone { min-height: 134px; }
  .form-stack { gap: 12px; }
  .field, .disclosure summary { font-size: 12px; }
  .form-pair { gap: 12px; }
  .code-field { grid-template-columns: minmax(0,1fr) auto; gap: 5px; padding-top: 8px; }
  .code-field .mini-link { grid-row: 1; grid-column: 2; padding: 3px 0; }
  .code-field textarea, .code-field .code-list { grid-row: 2; grid-column: 1 / -1; }
  .code-list button { min-height: 34px; }
  .hint { font-size: 12px; }
  .studio input, .studio textarea, .studio select { font-size: 16px; }
  .recipe-toolbar { gap: 12px; }
  .card-title { font-size: 16px; }
  .grid.lay-moodboard { columns: 2; }
}
@media (max-width: 370px) {
  :root { --gut: 10px; }
  .brand .wordmark { font-size: 14px; }
  .brand { gap: 5px; }
  .top-actions { gap: 2px; }
  .top-actions .action, .top-actions .icon-button { width: 30px; }
  .gallery-actions button { font-size: 12px; gap: 4px; }
  .gallery-actions .icon { width: 14px; height: 14px; }
  .selection-actions .action, .dialog-actions .action { font-size: 11px; }
}

`;
