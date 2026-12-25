import { WORKSPACE_CSS } from "./workspace-styles.js";
import { DIALOG_CSS } from "./dialog-styles.js";

export const UI_CSS = `
:root {
  --bg: #ffffff;
  --ink: #111111;
  --muted: #6b6b6b;
  --hair: #e4e4e4;
  --chip: #f2f2f2;
  --inv-bg: #111111;
  --inv-ink: #ffffff;
  --stage: #0a0a0a;
  --danger: #b3261e;
  --display: "Unbounded", "Arial Black", "Helvetica Neue", Arial, sans-serif;
  --serif: "Fraunces", Georgia, "Times New Roman", serif;
  --mono: "DM Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --top: 56px;
  --topH: 56px;
  --rail: 230px;
  --gut: clamp(16px, 2.4vw, 32px);
  --gap: 6px;
}
html[data-theme="dark"] {
  --bg: #0a0a0a;
  --ink: #ffffff;
  --muted: #999999;
  --hair: #242424;
  --chip: #181818;
  --inv-bg: #ffffff;
  --inv-ink: #0a0a0a;
  --stage: #050505;
  --danger: #ff8a80;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
html { background: var(--bg); color: var(--ink); scrollbar-gutter: stable; }
* { scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
body {
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font: 300 16px/1.45 var(--serif);
  -webkit-font-smoothing: antialiased;
}
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
img { max-width: 100%; display: block; }
a { color: inherit; }
[hidden] { display: none !important; }
:focus-visible { outline: 1px solid var(--ink); outline-offset: 3px; }

.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); border: 0;
}
.mono, .ctl, .lbl, .count, .rail h2, .rail-row, .mode button, .active-item, .showing,
.filters-btn, .sortb, .lb-meta, .lb-tags button, .lb-label, .kbd, .status-line, .login-card label {
  font-family: var(--mono);
  font-weight: 300;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

/* ---------- sign in ---------- */
.login-shell { min-height: 100svh; display: grid; place-items: center; padding: 32px var(--gut); }
.login-card { width: min(390px, 100%); }
.wordmark {
  font-family: var(--display);
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: -0.03em;
  margin: 0;
}
.login-card .wordmark { font-size: clamp(34px, 10vw, 54px); line-height: .95; margin-bottom: 36px; }
.login-card .wordmark .mark { width: .76em; margin-left: .16em; }
.login-card form { border-top: 1px solid var(--ink); padding-top: 18px; }
.login-card label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
.login-card input[type="password"] {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--ink);
  border-radius: 0;
  background: transparent;
  padding: 12px 0;
  font: 400 18px var(--mono);
  outline: none;
}
.login-card input[type="password"]:focus { border-bottom-width: 2px; padding-bottom: 11px; }
.login-card button[type="submit"] {
  margin-top: 22px;
  width: 100%;
  min-height: 50px;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: var(--ink);
  color: var(--bg);
  font: 400 13px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.login-card button[type="submit"]:hover { background: var(--bg); color: var(--ink); }
.login-error { min-height: 2.8em; margin: 12px 0 0; color: var(--danger); font: 400 14px/1.4 var(--mono); }

.more-toggle, .clear-link {
  border: 0; background: none; padding: 6px 0; margin-top: 4px;
  font: 300 11px var(--mono); text-transform: uppercase; letter-spacing: 0.02em;
  color: var(--muted); text-decoration: underline; text-underline-offset: 4px;
}
.more-toggle:hover, .clear-link:hover { color: var(--ink); }
.author-find {
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--hair);
  border-radius: 0;
  background: none;
  outline: none;
  padding: 6px 0;
  margin-bottom: 6px;
  font: 300 12px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.author-find:focus { border-bottom-color: var(--ink); }
.author-find::placeholder { color: var(--muted); }
.author-list { max-height: 46vh; overflow-y: auto; scrollbar-width: thin; }
.rail-empty { font: italic 300 14px var(--serif); color: var(--muted); padding: 4px 0; }
.scrim { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 44; }

/* ---------- content ---------- */
.content { min-width: 0; padding-top: 26px; }
.active-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 18px;
  padding-bottom: 14px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--hair);
}
.active-item {
  border: 0; background: none; padding: 2px 0;
  font-size: 11px;
  text-decoration: underline; text-underline-offset: 4px;
  display: inline-flex; gap: 6px; align-items: baseline;
}
.active-item .x { text-decoration: none; font-size: 13px; }
.showing { margin-left: auto; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.status-line { margin: 0 0 10px; font-size: 11px; color: var(--muted); }

.grid { position: relative; width: 100%; margin-top: 18px; }
.tile {
  position: absolute;
  left: 0; top: 0;
  padding: 0;
  border: 0;
  background: var(--chip);
  overflow: hidden;
  cursor: zoom-in;
  display: block;
  transition: transform 0.35s cubic-bezier(.2,.7,.2,1);
  will-change: transform;
}
.tile img { width: 100%; height: 100%; object-fit: contain; display: block; opacity: 0; transition: opacity 0.25s ease, transform 0.45s cubic-bezier(.2,.7,.2,1); }
.tile img.ok { opacity: 1; }
.tile .cap {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  padding: 7px 10px;
  font: 300 11px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #fff;
  text-align: left;
  background: rgb(0 0 0 / .74);
  opacity: 0;
  transition: opacity 0.18s ease;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
@media (hover: hover) {
  .tile:hover { transform: scale(1.02); z-index: 2; }
  .tile:hover img { transform: scale(1.02); }
  .tile:hover .cap, .tile:focus-visible .cap { opacity: 1; }
}
@media (hover: none) {
  .tile .cap { opacity: 1; padding: 5px 8px; }
}
.empty { padding: 60px 0; color: var(--muted); font: italic 300 22px/1.3 var(--serif); max-width: 40ch; }
.load-more-wrap { display: flex; justify-content: center; padding: 40px 0 0; }

/* ---------- lightbox ---------- */
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: none;
  grid-template-columns: minmax(0, 1fr) 360px;
  background: var(--stage);
  color: #fff;
}
.lightbox.open { display: grid; }
.lb-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  padding: 28px 72px;
  background: var(--stage);
}
.lb-stage img { max-width: 100%; max-height: calc(100vh - 56px); width: auto; height: auto; object-fit: contain; }
.lb-btn {
  position: absolute;
  border: 0;
  background: none;
  color: #fff;
  opacity: 0.7;
  width: 48px;
  height: 48px;
  font: 300 26px/1 var(--mono);
  display: grid;
  place-items: center;
  z-index: 2;
}
.lb-btn:hover { opacity: 1; }
.lb-prev { left: 12px; top: 50%; transform: translateY(-50%); }
.lb-next { right: 12px; top: 50%; transform: translateY(-50%); }
.lb-close { right: 12px; top: 10px; }
.lb-count { position: absolute; left: 20px; top: 18px; font: 300 11px var(--mono); letter-spacing: 0.02em; color: rgba(255,255,255,0.6); }
.lb-drawer {
  background: var(--bg);
  color: var(--ink);
  border-left: 1px solid var(--ink);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  padding: 0;
}
.lb-drawer-body {
  flex: 1 1 auto;
  overflow-y: auto;
  min-height: 0;
  padding: 26px 28px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.lb-drawer-foot {
  flex: 0 0 auto;
  background: var(--bg);
  border-top: 1px solid var(--hair);
  padding: 14px 28px 18px;
  display: flex;
}
.lb-drawer-toggle { display: none; }
.lb-drawer h2 {
  margin: 0;
  font: 800 20px/1.1 var(--display);
  text-transform: uppercase;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
.lb-meta { margin: 0; font-size: 11px; color: var(--muted); }
.lb-desc { margin: 0; font: 300 16px/1.5 var(--serif); }
.lb-label { display: block; font-size: 10px; color: var(--muted); margin-bottom: 6px; }
.lb-tags { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.lb-tags button {
  border: 0; background: none; padding: 2px 0; font-size: 11px; opacity: 0.7;
}
.lb-tags button:hover { opacity: 1; text-decoration: underline; text-underline-offset: 4px; }
.lb-block { border-top: 1px solid var(--hair); padding-top: 14px; }
.lb-post { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 300 15px/1.5 var(--serif); color: var(--ink); }
.lb-open {
  position: static;
  flex: 1 1 auto;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 0;
  min-height: 48px;
  padding: 12px 18px;
  background: var(--ink);
  color: var(--bg);
  border: 1px solid var(--ink);
  text-decoration: none;
  font: 400 12px var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.lb-open:hover { background: var(--bg); color: var(--ink); }

/* ---------- responsive ---------- */
@media (max-width: 899px) {
  .filters-btn .badge { font-size: 10px; border: 1px solid var(--ink); padding: 0 4px; line-height: 15px; text-decoration: none; }
  .lightbox.open { display: flex; flex-direction: column; }
  .lb-stage { flex: 1 1 auto; padding: 52px 44px 16px; }
  .lb-stage img { max-height: calc(100vh - 150px); }
  .lb-drawer {
    flex: none;
    border-left: 0;
    border-top: 1px solid var(--ink);
    max-height: 62vh;
    padding: 0;
  }
  .lb-drawer-body { padding: 0 18px 14px; gap: 12px; }
  .lb-drawer-foot { padding: 10px 18px calc(10px + env(safe-area-inset-bottom, 0px)); }
  .lb-drawer-toggle {
    display: flex; align-items: center; justify-content: space-between;
    position: sticky; top: 0; background: var(--bg);
    border: 0; width: 100%; padding: 14px 18px;
    font: 300 12px var(--mono); text-transform: uppercase; letter-spacing: 0.02em;
  }
  .lb-drawer-toggle::after { content: "\u25B4"; }
  .lightbox.sheet-collapsed .lb-drawer { max-height: none; overflow: hidden; }
  .lightbox.sheet-collapsed .lb-drawer > :not(.lb-drawer-toggle) { display: none; }
  .lightbox.sheet-collapsed .lb-drawer-toggle::after { content: "\u25BE"; }
  .lightbox.sheet-collapsed .lb-stage img { max-height: calc(100vh - 130px); }
  .lb-open { margin-top: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .tile, .tile img, .tile .cap, .rail { transition: none; }
}

.tile img { opacity: 1 !important; }

/* ---------- Search Words / Pictures toggle ---------- */
.qmode { display: inline-flex; align-items: center; gap: 12px; flex: none; padding-right: 12px; border-right: 1px solid var(--line); }
.search:has(.qmode:not([hidden])) > .icon { display: none; }
.qmode button {
  display: inline-flex; align-items: center; justify-content: center; min-height: 30px;
  padding: 0; background: none; border: 0; font: 400 13px var(--mono); color: var(--muted);
}
.qmode button:hover, .qmode button[aria-pressed="true"] { color: var(--ink); }
.qmode button[aria-pressed="true"] { text-decoration: underline; text-underline-offset: 5px; }
.search .qmode .icon { display: none; }
@media (max-width: 1480px) {
  .qmode button { min-width: 32px; }
  .qmode button[aria-pressed="true"] { background: var(--chip); box-shadow: inset 0 -2px var(--ink); }
  .qmode button span { display: none; }
  .search .qmode .icon { display: block; width: 19px; height: 19px; }
  .search .qmode { padding-right: 6px; gap: 4px; }
}

/* ---------- Canvas stage (Map / Look / Content / Links) ---------- */
.canvas-wrap {
  position: relative;
  width: 100%;
  height: calc(100dvh - var(--topH) - 36px);
  min-height: 520px;
  background: var(--bg);
  border: 1px solid var(--rule);
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
.canvas-wrap[hidden] { display: none; }
.canvas-wrap canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
}
.canvas-wrap canvas.dragging { cursor: grabbing; }
.canvas-wrap canvas.pointer { cursor: pointer; }

.canvas-hud-top {
  position: absolute;
  top: 12px;
  left: 14px;
  right: 14px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
  z-index: 4;
}
.canvas-note {
  pointer-events: auto;
  background: var(--bg);
  border: 1px solid var(--rule);
  padding: 5px 10px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .04em;
  color: var(--muted);
}
.canvas-subctl {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  background: var(--bg);
  border: 1px solid var(--rule);
  padding: 5px 12px;
}
.canvas-subctl[hidden] { display: none; }
.canvas-subctl .sub-lbl {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--muted);
}
.canvas-subctl button {
  background: none;
  border: 0;
  padding: 2px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--muted);
  cursor: pointer;
  position: relative;
}
.canvas-subctl button:hover { color: var(--fg); }
.canvas-subctl button[aria-pressed="true"] { color: var(--fg); }
.canvas-subctl button[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1px;
  background: var(--fg);
}

.canvas-zoom {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--rule);
  z-index: 4;
}
.canvas-zoom button {
  width: 34px;
  height: 34px;
  background: var(--bg);
  color: var(--fg);
  border: 0;
  border-bottom: 1px solid var(--rule);
  font-family: var(--mono);
  font-size: 14px;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.canvas-zoom button:last-child { border-bottom: 0; }
.canvas-zoom button:hover { background: var(--fg); color: var(--bg); }

.canvas-tip {
  position: absolute;
  pointer-events: none;
  z-index: 6;
  max-width: 260px;
  background: var(--bg);
  color: var(--fg);
  border: 1px solid var(--fg);
  padding: 7px 10px;
  font-size: 12px;
  line-height: 1.35;
}
.canvas-tip[hidden] { display: none; }
.canvas-tip .tip-meta {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: .04em;
  color: var(--muted);
  margin-bottom: 2px;
}
.canvas-tip .tip-title {
  font-family: var(--serif);
  font-size: 12.5px;
  color: var(--fg);
}

.links-bar {
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--bg);
  border: 1px solid var(--fg);
  padding: 7px 12px;
  z-index: 5;
  max-width: calc(100% - 80px);
}
.links-bar[hidden] { display: none; }
.links-bar .lb-info {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.links-bar button {
  background: none;
  border: 0;
  border-bottom: 1px solid var(--fg);
  padding: 1px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--fg);
  cursor: pointer;
  white-space: nowrap;
}
.links-bar button:hover { opacity: .65; }

/* ---------- Lightbox Similar & Traits ---------- */
.lb-similar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.lb-sim-btn {
  padding: 0;
  border: 1px solid var(--rule);
  background: var(--well);
  aspect-ratio: 1 / 1;
  overflow: hidden;
  cursor: pointer;
  display: block;
}
.lb-sim-btn img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform .18s ease;
}
.lb-sim-btn:hover { border-color: var(--fg); }
.lb-sim-btn:hover img { transform: scale(1.04); }
.lb-traits {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
}
.lb-trait-btn {
  background: none;
  border: 0;
  border-bottom: 1px solid var(--rule);
  padding: 1px 0;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--muted);
  cursor: pointer;
}
.lb-trait-btn:hover { color: var(--fg); border-bottom-color: var(--fg); }

/* ---------- Responsive adjustments for new controls ---------- */
@media (max-width: 1120px) {
  .qmode { gap: 7px; margin-right: 7px; padding-right: 7px; }
}
@media (max-width: 899px) {
  .canvas-wrap { height: calc(100dvh - var(--topH) - 20px); min-height: 440px; }
  .canvas-subctl { overflow-x: auto; max-width: 100%; }
}

/* ---------- Curation: likes, collections, tags, view layouts ---------- */
:root { --rule: var(--hair); --fg: var(--ink); --well: var(--chip); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.viewwrap { position: relative; display: flex; align-items: center; gap: 6px; }
.viewwrap .lbl { font-size: 11px; color: var(--muted); }
.viewwrap .sortmenu { min-width: 150px; }

/* action icons */
.ic { display: inline-grid; place-items: center; border: 0; background: none; padding: 0; color: inherit; cursor: pointer; }
.ic svg { width: 15px; height: 15px; display: block; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; }
.like-btn { opacity: 0.55; width: 26px; height: 26px; }
.like-btn:hover, .like-btn:focus-visible { opacity: 1; }
.like-btn[aria-pressed="true"] { opacity: 1; }
.like-btn[aria-pressed="true"] svg { fill: currentColor; }
.coll-btn { opacity: 0.55; min-width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; gap: 3px; border: 0; background: none; padding: 0 2px; font: 300 11px var(--mono); color: inherit; cursor: pointer; }
.coll-btn:hover, .coll-btn:focus-visible { opacity: 1; }
.coll-btn svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.2; }
.coll-btn .cn { font-size: 10px; font-variant-numeric: tabular-nums; }
.coll-btn.in-coll svg { fill: currentColor; fill-opacity: 0.18; }

/* grid & moodboard hover tools */
.tile { cursor: zoom-in; }
.tile-tools { position: absolute; top: 6px; right: 6px; display: flex; gap: 2px; padding: 1px 3px; background: rgba(255,255,255,0.92); color: #111; border: 1px solid rgba(17,17,17,0.25); opacity: 0; transition: opacity 0.15s ease; z-index: 3; }
.tile-tools .like-btn, .tile-tools .coll-btn { width: 24px; height: 24px; min-width: 24px; opacity: 0.75; }
.tile-tools .like-btn:hover, .tile-tools .coll-btn:hover { opacity: 1; }
.tile:hover .tile-tools, .tile:focus-within .tile-tools, .tile.is-liked .tile-tools, .tile.in-coll .tile-tools { opacity: 1; }
.tile.is-liked .tile-tools .coll-btn, .tile.in-coll .tile-tools .like-btn { }
@media (hover: none) { .tile .tile-tools { opacity: 1; background: rgba(255,255,255,0.8); } }
.tile-tools .like-btn[aria-pressed="false"] , .tile-tools .coll-btn { }
.tile.is-liked .tile-tools, .tile.in-coll .tile-tools { }
.tile:not(:hover):not(:focus-within).is-liked .tile-tools .coll-btn:not(.in-coll),
.tile:not(:hover):not(:focus-within).in-coll .tile-tools .like-btn[aria-pressed="false"] { display: none; }
@media (hover: none) {
  .tile:not(.is-liked) .tile-tools .coll-btn:not(.in-coll) { display: inline-flex; }
}

/* list */
.grid.lay-list { display: flex; flex-direction: column; border-top: 1px solid var(--ink); margin-top: 14px; }
.lrow { display: grid; grid-template-columns: 64px minmax(0, 1fr) minmax(0, 220px) 120px 84px auto; align-items: center; gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--hair); }
.lrow-thumb, .hrow-thumb, .crow-thumb { padding: 0; border: 0; background: var(--chip); cursor: zoom-in; overflow: hidden; display: block; }
.lrow-thumb { width: 64px; height: 64px; }
.lrow-thumb img, .hrow-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.lrow-main { min-width: 0; }
.row-title { display: block; width: 100%; border: 0; background: none; padding: 0; text-align: left; font: 400 15px/1.3 var(--serif); color: var(--ink); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-title:hover { text-decoration: underline; text-underline-offset: 3px; }
.row-desc { margin: 2px 0 0; font: 300 13px/1.35 var(--serif); color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-tags { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; min-width: 0; }
.row-tag { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; letter-spacing: 0.02em; }
.row-tag:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.tag-add-btn { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; letter-spacing: 0.02em; opacity: 0.7; }
.tag-add-btn:hover { opacity: 1; color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.row-author, .row-date { font: 300 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: 0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-acts { display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end; }
.inline-tag-form { display: flex; gap: 6px; align-items: center; margin-top: 4px; }
.inline-tag-form input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--ink); background: none; outline: none; font: 300 12px var(--mono); color: var(--ink); padding: 3px 0; text-transform: lowercase; }
.inline-err { font: 300 11px var(--mono); color: var(--danger); text-transform: uppercase; letter-spacing: 0.02em; }
.inline-err:empty { display: none; }

/* cards */
.grid.lay-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 22px 18px; margin-top: 18px; align-items: start; }
.card { border: 1px solid var(--hair); display: flex; flex-direction: column; background: var(--bg); min-width: 0; }
.card:hover { border-color: var(--ink); }
.card .crow-thumb { width: 100%; background: var(--chip); }
.card .crow-thumb img { width: 100%; height: auto; display: block; }
.card-body { padding: 12px 14px 12px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--hair); }
.card-title { font: 700 13px/1.2 var(--display); text-transform: uppercase; letter-spacing: -0.01em; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.card-desc { margin: 0; font: 300 13px/1.4 var(--serif); color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 2px; }

/* headlines */
.grid.lay-headlines { display: flex; flex-direction: column; border-top: 1px solid var(--ink); margin-top: 14px; }
.hrow { display: grid; grid-template-columns: 40px minmax(0, 1.6fr) minmax(0, 1fr) minmax(150px, auto) auto; align-items: center; gap: 16px; padding: 6px 0; border-bottom: 1px solid var(--hair); }
.hrow-thumb { width: 40px; height: 40px; }
.hrow .row-title { font: 800 17px/1.05 var(--display); text-transform: uppercase; letter-spacing: -0.025em; }
.hrow .row-meta { font: 300 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: 0.02em; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* moodboard */
.grid.lay-moodboard { columns: 5 200px; column-gap: 4px; margin-top: 14px; }
.mb-item { position: relative; break-inside: avoid; margin: 0 0 4px; background: var(--chip); overflow: hidden; cursor: zoom-in; }
.mb-item img { width: 100%; height: auto; display: block; }
.mb-open { position: absolute; inset: 0; border: 0; background: none; padding: 0; cursor: zoom-in; }
.mb-item .tile-tools { top: 6px; right: 6px; }
.mb-item:hover .tile-tools, .mb-item:focus-within .tile-tools, .mb-item.is-liked .tile-tools, .mb-item.in-coll .tile-tools { opacity: 1; }
.mb-item:not(:hover):not(:focus-within).is-liked .tile-tools .coll-btn:not(.in-coll),
.mb-item:not(:hover):not(:focus-within).in-coll .tile-tools .like-btn[aria-pressed="false"] { display: none; }
@media (hover: none) { .mb-item .tile-tools { opacity: 1; background: rgba(255,255,255,0.8); } }

/* rail: library + collections */
.rail-lib .rail-row .heart-mini { width: 12px; height: 12px; }
.coll-item { display: flex; flex-direction: column; }
.coll-line { display: flex; align-items: baseline; gap: 6px; }
.coll-line .rail-row { flex: 1; min-width: 0; }
.coll-menu-btn { border: 0; background: none; padding: 0 2px; font: 300 14px var(--mono); color: var(--muted); cursor: pointer; opacity: 0; line-height: 1; }
.coll-item:hover .coll-menu-btn, .coll-item.active .coll-menu-btn, .coll-menu-btn:focus-visible, .coll-menu-btn[aria-expanded="true"] { opacity: 1; }
@media (hover: none) { .coll-menu-btn { opacity: 0.7; } }
.coll-edit { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 10px; }
.coll-edit[hidden], .coll-new[hidden] { display: none; }
.coll-edit .acts, .coll-new .acts { display: flex; gap: 14px; align-items: baseline; flex-wrap: wrap; }
.mini-link { border: 0; background: none; padding: 2px 0; font: 300 11px var(--mono); text-transform: uppercase; letter-spacing: 0.02em; color: var(--ink); text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.mini-link.muted { color: var(--muted); }
.mini-link.danger { color: var(--danger); }
.mini-input { width: 100%; border: 0; border-bottom: 1px solid var(--ink); border-radius: 0; background: none; outline: none; padding: 5px 0; font: 300 12px var(--mono); color: var(--ink); }
.coll-new { padding: 6px 0 8px; display: flex; flex-direction: column; gap: 6px; }
.confirm-txt { font: italic 300 13px/1.3 var(--serif); color: var(--ink); margin: 0; }

/* collection popover */
.coll-pop { position: fixed; z-index: 80; width: 250px; max-width: calc(100vw - 16px); background: var(--bg); color: var(--ink); border: 1px solid var(--ink); padding: 10px 12px 12px; }
.coll-pop[hidden] { display: none; }
.coll-pop-head { display: flex; justify-content: space-between; align-items: baseline; font: 300 10px var(--mono); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding-bottom: 6px; border-bottom: 1px solid var(--hair); margin-bottom: 4px; }
.coll-pop-head button { border: 0; background: none; color: var(--muted); font: 300 14px var(--mono); cursor: pointer; padding: 0; }
.coll-pop-list { max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; }
.coll-check { display: flex; align-items: center; gap: 10px; padding: 6px 0; border: 0; background: none; text-align: left; font: 300 12px var(--mono); text-transform: uppercase; letter-spacing: 0.02em; color: var(--ink); cursor: pointer; width: 100%; }
.coll-check .box { width: 12px; height: 12px; border: 1px solid var(--ink); flex: none; display: inline-block; }
.coll-check[aria-checked="true"] .box { background: var(--ink); box-shadow: inset 0 0 0 2px var(--bg); }
.coll-check .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.coll-check .n { margin-left: auto; color: var(--muted); font-size: 11px; }
.coll-pop-empty { font: italic 300 13px var(--serif); color: var(--muted); padding: 6px 0; margin: 0; }
.coll-pop form { display: flex; gap: 8px; align-items: baseline; margin-top: 6px; border-top: 1px solid var(--hair); padding-top: 6px; }
.coll-pop form input { flex: 1; min-width: 0; }

/* lightbox curation */
.lb-like { display: flex; align-items: center; gap: 10px; border: 1px solid var(--ink); background: none; color: var(--ink); padding: 9px 14px; font: 400 11px var(--mono); text-transform: uppercase; letter-spacing: 0.04em; cursor: pointer; align-self: flex-start; }
.lb-like:hover { background: var(--chip); }
.lb-like svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linejoin: round; }
.lb-like[aria-pressed="true"] svg { fill: currentColor; }
.lb-like kbd { font: 300 10px var(--mono); color: var(--muted); border: 1px solid var(--hair); padding: 0 4px; margin-left: 4px; }
.lb-tag { display: inline-flex; align-items: baseline; gap: 4px; }
.lb-tag .rm { border: 0; background: none; padding: 0 2px; font: 300 12px var(--mono); color: var(--muted); cursor: pointer; opacity: 0.6; }
.lb-tag .rm:hover { opacity: 1; color: var(--danger); }
.lb-tagadd { display: flex; align-items: baseline; gap: 6px; margin-top: 8px; position: relative; }
.lb-tagadd .plus { font: 300 12px var(--mono); color: var(--muted); }
.lb-tagadd input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--hair); background: none; outline: none; padding: 4px 0; font: 300 12px var(--mono); color: var(--ink); }
.lb-tagadd input:focus { border-bottom-color: var(--ink); }
.lb-tagadd input::placeholder { color: var(--muted); }
.tag-sugg { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; }
.tag-sugg:empty { display: none; }
.tag-sugg button { border: 0; background: none; padding: 0; font: 300 11px var(--mono); color: var(--muted); cursor: pointer; text-transform: uppercase; }
.tag-sugg button:hover, .tag-sugg button.active { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.lb-msg { margin: 6px 0 0; font: 300 11px var(--mono); color: var(--danger); text-transform: uppercase; letter-spacing: 0.02em; }
.lb-msg:empty { display: none; }
.lb-colls { display: flex; flex-direction: column; }
.lb-coll-new { display: flex; gap: 8px; align-items: baseline; margin-top: 6px; }
.lb-coll-new input { flex: 1; min-width: 0; border: 0; border-bottom: 1px solid var(--hair); background: none; outline: none; padding: 4px 0; font: 300 12px var(--mono); color: var(--ink); }
.lb-coll-new input:focus { border-bottom-color: var(--ink); }
.lb-coll-new input::placeholder { color: var(--muted); }
.lb-remove-coll { align-self: flex-start; }

@media (max-width: 1120px) {
  .lrow { grid-template-columns: 56px minmax(0, 1fr) 110px auto; }
  .lrow .row-tags, .lrow .row-date { display: none; }
  .lrow .inline-tag-form, .lrow .inline-err { grid-column: 2 / -1; }
  .hrow { grid-template-columns: 40px minmax(0, 1fr) auto auto; }
  .hrow .row-tags { display: none; }
  .grid.lay-moodboard { columns: 4 180px; }
}
@media (max-width: 899px) {
  .viewwrap .lbl { display: none; }
}
@media (max-width: 599px) {
  .lrow { grid-template-columns: 52px minmax(0, 1fr) auto; gap: 10px; }
  .lrow-thumb { width: 52px; height: 52px; }
  .lrow .row-author { display: none; }
  .row-desc { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .hrow { grid-template-columns: 36px minmax(0, 1fr) auto; gap: 10px; }
  .hrow .row-meta { display: none; }
  .hrow .row-title { font-size: 14px; }
  .grid.lay-cards { grid-template-columns: 1fr; }
  .grid.lay-moodboard { columns: 2; }
}

/* touch / narrow screens: no overlay pills on Grid or Moodboard thumbnails */
@media (max-width: 640px), (hover: none) {
  .tile .tile-tools, .mb-item .tile-tools { display: none; }
  .tile.is-liked .tile-tools, .mb-item.is-liked .tile-tools {
    display: flex; opacity: 1; pointer-events: none;
    top: 5px; right: 5px; padding: 0; gap: 0;
    background: none; border: 0;
  }
  .tile.is-liked .tile-tools .coll-btn, .mb-item.is-liked .tile-tools .coll-btn { display: none; }
  .tile.is-liked .tile-tools .like-btn, .mb-item.is-liked .tile-tools .like-btn {
    width: 14px; height: 14px; min-width: 14px; opacity: 0.9;
    color: #fff; filter: drop-shadow(0 0 1.5px rgba(0,0,0,0.65));
  }
  .tile.is-liked .tile-tools .like-btn svg, .mb-item.is-liked .tile-tools .like-btn svg { width: 12px; height: 12px; }
}
${WORKSPACE_CSS}
${DIALOG_CSS}
`;
