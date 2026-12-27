// Draws a map and turns pointer and keyboard input into room actions.
import { paintTile, paintDrop, paintRim, TERRAIN } from './art.js';
import { gridFeet, cleanShape } from './shared/rules.js';
import { fogOpen, MAX_SIDE } from './shared/engine.js';

const CH = 16, solidInk = '#0b1b20', key = (x, y) => `${x},${y}`;
const drawArt = (g, img, p, S) => { g.save(); g.translate((p.x + p.w / 2) * S, (p.y + p.h / 2) * S); g.rotate((p.rot ?? 0) * Math.PI / 180); if (img) g.drawImage(img, -p.w * S / 2, -p.h * S / 2, p.w * S, p.h * S); else { g.strokeStyle = '#8fa3a3'; g.setLineDash([4, 4]); g.strokeRect(-p.w * S / 2, -p.h * S / 2, p.w * S, p.h * S); } g.restore(); };
const shapePath = (g, shape, x, y, r) => { g.beginPath(); if (shape === 'circle') g.arc(x, y, r, 0, 7); else if (shape === 'square') g.rect(x - r, y - r, 2 * r, 2 * r); else if (shape === 'hexagon' || shape === 'diamond') { const n = shape === 'hexagon' ? 6 : 4; for (let i = 0; i < n; i++) g.lineTo(x + r * Math.sin(i * 2 * Math.PI / n), y - r * Math.cos(i * 2 * Math.PI / n)); g.closePath(); } else g.roundRect(x - r, y - r, 2 * r, 2 * r, r * .3); };
const tileAt = (s, l, x, y) => x < 0 || y < 0 || x >= s.w || y >= s.h ? undefined : l.tiles[key(x, y)] ?? l.base ?? undefined;
// kind 'top' paints the layer's own squares; 'drop' paints the cliff faces and shadows it casts on the layer below.
function paintCell(g, s, l, x, y, S, kind) {
  const near = (dx, dy) => tileAt(s, l, x + dx, y + dy), t = near(0, 0);
  if (kind === 'drop') { if (!t && S > 4) paintDrop(g, x, y, S, near, l.open); return; }
  if (!t) return; if (S < 7) { g.fillStyle = TERRAIN[t][1]; g.fillRect(x * S, y * S, S + .5, S + .5); return; }
  paintTile(g, t, x, y, S, near); if (l.z > 0) paintRim(g, x, y, S, near);
}
export function layersInView(s, id) { const v = s.levels.find(l => l.id === id) ?? s.levels.find(l => l.z === 0) ?? s.levels[0]; return v.z < 0 ? [v] : s.levels.filter(l => l.z >= 0 && (l.z <= v.z || l.open)); }
export function thumbnail(canvas, scene, images, S = 16) {
  S = Math.min(S, 900 / Math.max(scene.w, scene.h)); canvas.width = Math.ceil(scene.w * S); canvas.height = Math.ceil(scene.h * S); const g = canvas.getContext('2d'); g.fillStyle = '#cfd8cf'; g.fillRect(0, 0, canvas.width, canvas.height); const ls = layersInView(scene);
  ls.forEach((l, i) => { const bg = l.bg && images.get(l.bg), each = (lv, kind) => { for (let y = 0; y < scene.h; y++) for (let x = 0; x < scene.w; x++) paintCell(g, scene, lv, x, y, S, kind); }; if (bg) g.drawImage(bg, 0, 0, canvas.width, canvas.height); each(l, 'top'); if (ls[i + 1]) each(ls[i + 1], 'drop'); for (const p of l.props) drawArt(g, images.get(p.art), p, S); });
}

// host: { images, isGM(), canBuild(), you(), send(op), select({kind,id}|null), target(), readout(text), changed() }
export class MapView {
  constructor(canvas, host) {
    Object.assign(this, { c: canvas, g: canvas.getContext('2d'), host, scene: null, cam: { x: 0, y: 0, z: 1 }, tool: 'select', brush: 'grass', size: 1, stamp: null, sel: null, undoStack: [], pings: [], cursors: new Map(), drag: null, ptrs: new Map(), hover: null, lv: null, chunks: new Map(), masks: new Map() });
    new ResizeObserver(() => { const d = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const first = !this.w, asFit = this.fitted === JSON.stringify(this.cam), dx = (w - this.w) / 2, dy = (h - this.h) / 2; canvas.width = w * d; canvas.height = h * d; this.w = w; this.h = h; this.d = d; if (first && this.scene) { this.fit(); if (this.later) { this.focusOn(this.later); this.later = null; } } else if (this.scene && asFit) this.fit(); else if (this.scene) { this.cam.x += dx; this.cam.y += dy; } this.draw(); }).observe(canvas);
    const on = (e, f, o) => canvas.addEventListener(e, f, o);
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e)); on('pointerup', e => this.up(e)); on('pointercancel', e => { this.ptrs.delete(e.pointerId); this.drag = null; this.draw(); });
    on('pointerleave', () => { this.hover = null; this.draw(); }); on('contextmenu', e => e.preventDefault());
    on('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * .0015), e.offsetX, e.offsetY); }, { passive: false });
    on('keydown', e => this.keys(e));
  }
  get level() { return this.scene?.levels.find(l => l.id === this.lv) ?? this.scene?.levels.find(l => l.z === 0) ?? this.scene?.levels[0]; }
  myToken() { return this.scene?.tokens.find(t => t.owner === this.host.you()); }
  setScene(s, shift) {
    const fresh = this.scene?.id !== s.id, grew = this.scene && (this.scene.w !== s.w || this.scene.h !== s.h), was = this.myToken()?.level; this.scene = s; this.chunks.clear(); this.masks.clear();
    const mine = this.myToken(), can = this.host.isGM() ? s.levels.map(l => l.id) : s.vantage;
    if (!this.host.isGM() && mine && (fresh || mine.level !== was)) this.lv = mine.level; if (!can.includes(this.lv)) this.lv = can.find(id => s.levels.find(l => l.id === id)?.z === 0) ?? can[0];
    if (shift && !fresh) { const S = 50 * this.cam.z; this.cam.x -= shift[0] * S; this.cam.y -= shift[1] * S; if (shift[0] || shift[1]) this.shiftUndo(...shift); }
    if (fresh) { this.undoStack = []; this.pick(null); this.fit(); const at = this.host.isGM() ? Math.max(s.w, s.h) > 70 && (s.tokens.find(t => t.owner && t.level === this.lv) ?? s.start) : mine; if (at) this.focusOn(at, this.host.isGM() ? .5 : undefined); } if (this.tool === 'resize' && (fresh || grew)) this.fit(.78); this.keepSel(); this.draw();
  }
  shiftUndo(dx, dy) { for (const ops of this.undoStack) for (const m of ops) { if (m.cells) m.cells = Object.fromEntries(Object.entries(m.cells).map(([k, v]) => { const [x, y] = k.split(',').map(Number); return [key(x + dx, y + dy), v]; })); for (const o of [m.set, m.prop]) if (o?.x !== undefined) { o.x += dx; o.y += dy; } } }
  look(id) { this.lv = id; this.pick(null); this.host.changed(); this.draw(); }
  focusOn(t, z = Math.max(this.cam.z, .9)) { if (!this.w) { this.later = t; return; } this.cam = { z, x: this.w / 2 - (t.x + .5) * 50 * z, y: this.h / 2 - (t.y + .5) * 50 * z }; this.draw(); }
  stale(level, k) { const [x, y] = k.split(',').map(Number); for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = `${Math.floor((x + a) / CH)},${Math.floor((y + b) / CH)}`; for (const kind of ['top', 'drop']) for (const T of [40, 12, 4]) this.chunks.delete(`${level}:${kind}:${T}:${c}`); } }
  setTiles(level, cells) { const l = this.scene.levels.find(x => x.id === level); if (!l) return; for (const [k, v] of Object.entries(cells)) { if (v) l.tiles[k] = v; else delete l.tiles[k]; this.stale(level, k); } this.draw(); }
  setFog(level, cells, tiles) { const l = this.scene.levels.find(x => x.id === level); if (!l) return; const m = this.masks.get(level), g = m?.getContext('2d'); if (g) g.fillStyle = '#0c2026'; for (const [k, v] of Object.entries(cells)) { if (!!v !== l.fog.all) l.fog.cells[k] = 1; else delete l.fog.cells[k]; const [x, y] = k.split(',').map(Number); if (g) { if (v) g.clearRect(x, y, 1, 1); else g.fillRect(x, y, 1, 1); } } if (Object.keys(tiles).length) this.setTiles(level, tiles); this.draw(); }
  chunk(l, kind, T, cx, cy) {
    const id = `${l.id}:${kind}:${T}:${cx},${cy}`; let c = this.chunks.get(id);
    if (c === undefined) { c = document.createElement('canvas'); c.width = c.height = CH * T; const g = c.getContext('2d'); g.translate(-cx * CH * T, -cy * CH * T); for (let y = cy * CH; y < Math.min(this.scene.h, (cy + 1) * CH); y++) for (let x = cx * CH; x < Math.min(this.scene.w, (cx + 1) * CH); x++) paintCell(g, this.scene, l, x, y, T, kind); }
    else this.chunks.delete(id); this.chunks.set(id, c); return c;
  }
  ground(g, l, kind, S, view) { const T = S > 22 ? 40 : S > 7 ? 12 : 4; for (let cy = Math.floor(view.y0 / CH); cy * CH < view.y1; cy++) for (let cx = Math.floor(view.x0 / CH); cx * CH < view.x1; cx++) { const a = Math.round(cx * CH * S), b = Math.round(cy * CH * S); g.drawImage(this.chunk(l, kind, T, cx, cy), a, b, Math.round((cx + 1) * CH * S) - a, Math.round((cy + 1) * CH * S) - b); } }
  mask(l) { let m = this.masks.get(l.id); if (!m) { const s = this.scene; m = document.createElement('canvas'); m.width = s.w; m.height = s.h; const g = m.getContext('2d'); g.fillStyle = '#0c2026'; if (!l.fog.all) g.fillRect(0, 0, s.w, s.h); for (const k of Object.keys(l.fog.cells)) { const [x, y] = k.split(',').map(Number); if (l.fog.all) g.fillRect(x, y, 1, 1); else g.clearRect(x, y, 1, 1); } this.masks.set(l.id, m); } return m; }
  keepSel() { if (this.sel && !this.selected()) this.pick(null); }
  selected() { const s = this.scene; return !this.sel || !s ? null : this.sel.kind === 'token' ? s.tokens.find(t => t.id === this.sel.id) : this.level.props.find(p => p.id === this.sel.id); }
  pick(sel) { this.sel = sel; this.host.select(sel); this.draw(); }
  // Which edges of the map the pointer is on: a side, a corner, or nothing.
  edges(e) { const S = 50 * this.cam.z, s = this.scene, x = e.offsetX - this.cam.x, y = e.offsetY - this.cam.y, W = s.w * S, H = s.h * S, n = 22, o = { left: Math.abs(x) < n, right: Math.abs(x - W) < n, top: Math.abs(y) < n, bottom: Math.abs(y - H) < n }; if (x < -n || y < -n || x > W + n || y > H + n) return null; if (o.left && o.right) o.left = false; if (o.top && o.bottom) o.top = false; return Object.values(o).some(Boolean) ? o : null; }
  fit(room = .96) { const s = this.scene; if (!s || !this.w) return; const z = Math.min(this.w / (s.w * 50), this.h / (s.h * 50)) * room; this.cam = { z, x: (this.w - s.w * 50 * z) / 2, y: (this.h - s.h * 50 * z) / 2 }; this.fitted = JSON.stringify(this.cam); this.draw(); }
  zoom(f, x = this.w / 2, y = this.h / 2) { const c = this.cam, z = Math.max(.02, Math.min(4, c.z * f)); c.x = x - (x - c.x) * z / c.z; c.y = y - (y - c.y) * z / c.z; c.z = z; this.draw(); }
  at(e) { const S = 50 * this.cam.z; return { x: (e.offsetX - this.cam.x) / S, y: (e.offsetY - this.cam.y) / S }; }
  canMove(t) { return this.host.isGM() || t.owner === this.host.you(); }
  hitToken(p) { const shown = new Set(layersInView(this.scene, this.lv).map(l => l.id)), all = this.scene.tokens.filter(t => shown.has(t.level)); const order = [...all.filter(t => t.level !== this.level.id), ...all.filter(t => t.level === this.level.id)], within = grow => t => { const o = t.size * (grow ? Math.max(1, t.scale ?? 1) - 1 : 0) / 2; return p.x >= t.x - o && p.y >= t.y - o && p.x < t.x + t.size + o && p.y < t.y + t.size + o; }; return order.findLast(within(false)) ?? order.findLast(within(true)); }
  hitProp(p) { return this.level.props.findLast(o => { const a = -(o.rot ?? 0) * Math.PI / 180, dx = p.x - o.x - o.w / 2, dy = p.y - o.y - o.h / 2; return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= o.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= o.h / 2; }); }
  op(op, m = {}) { this.host.send({ op, scene: this.scene.id, level: this.level.id, ...m }); }
  remember(...ops) { this.undoStack.push(ops.map(o => ({ level: this.level.id, ...o }))); if (this.undoStack.length > 100) this.undoStack.shift(); this.host.changed(); }
  undo() { const o = this.undoStack.pop(); if (o) for (const m of o) this.host.send({ scene: this.scene.id, ...m }); this.host.changed(); }

  brushCells(p) { const n = this.tool === 'mark' ? 1 : this.size, x0 = Math.round(p.x - n / 2), y0 = Math.round(p.y - n / 2), out = []; for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (this.inReach(x, y)) out.push(key(x, y)); return out; }
  // Painting past the edge makes the map bigger, except with fog tools.
  inReach(x, y) { const s = this.scene, m = this.tool === 'brush' || this.tool === 'box' ? 60 : 0; return x >= -m && y >= -m && x < s.w + m && y < s.h + m; }
  // Returns how far the map must grow for these squares, then asks for it. Later coordinates move by the result.
  growFor(x0, y0, x1, y1) { const s = this.scene, pad = n => n > 0 ? n + 3 : 0; let left = pad(-x0), top = pad(-y0), right = pad(x1 - s.w), bottom = pad(y1 - s.h); if (!(left || top || right || bottom)) return [0, 0]; if (s.w + left + right > MAX_SIDE || s.h + top + bottom > MAX_SIDE) { this.host.note(`Maps can be up to ${MAX_SIDE} squares each way.`); return null; } this.op('scene.grow', { left, right, top, bottom }); return [left, top]; }
  boxCells(a, b) { const out = [], f = Math.floor; for (let y = f(Math.min(a.y, b.y)); y <= f(Math.max(a.y, b.y)); y++) for (let x = f(Math.min(a.x, b.x)); x <= f(Math.max(a.x, b.x)); x++) if (this.inReach(x, y)) out.push(key(x, y)); return out; }
  isTerrain() { return ['brush', 'box', 'erase'].includes(this.tool); } isFog() { return ['reveal', 'cover'].includes(this.tool); }

  down(e) {
    if (!this.scene) return; this.c.focus({ preventScroll: true }); try { this.c.setPointerCapture(e.pointerId); } catch {} this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (this.ptrs.size === 2) { this.drag = { kind: 'pinch' }; return; }
    const p = this.at(e), pan = { kind: 'pan', x: e.offsetX, y: e.offsetY, cx: this.cam.x, cy: this.cam.y };
    if (e.button === 1 || e.button === 2) { this.drag = pan; return; }
    if (this.tool === 'select' || this.tool === 'plan') {
      const t = this.hitToken(p), o = !t && this.tool === 'select' && this.host.canBuild() && this.hitProp(p);
      if (t) { this.pick({ kind: 'token', id: t.id }); this.drag = this.canMove(t) ? { kind: 'token', plan: this.tool === 'plan' || e.altKey, t, from: { x: t.x, y: t.y }, dx: p.x - t.x, dy: p.y - t.y, x: t.x, y: t.y } : null; }
      else if (o) { this.pick({ kind: 'prop', id: o.id }); this.drag = { kind: 'prop', o, dx: p.x - o.x, dy: p.y - o.y, x: o.x, y: o.y }; }
      else { this.pick(null); this.drag = pan; }
    } else if (this.tool === 'resize') { const on = this.edges(e); this.drag = on ? { kind: 'size', on, a: p, by: { left: 0, right: 0, top: 0, bottom: 0 } } : pan; }
    else if (this.tool === 'point') this.drag = { kind: 'ruler', a: p, b: p };
    else if (this.tool === 'stamp' && this.stamp) this.place(p);
    else if (this.tool === 'start') { this.op('scene.edit', { start: { x: Math.floor(p.x), y: Math.floor(p.y), level: this.level.id } }); this.host.escape(); }
    else if (this.isTerrain() || this.isFog() || this.tool === 'mark') { this.drag = { kind: this.tool === 'box' || e.shiftKey ? 'box' : 'stroke', a: p, b: p, cells: new Set() }; this.stroke(p, p); }
    this.draw();
  }
  stroke(a, b) { const d = this.drag; if (d.kind !== 'stroke') return; const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2)); for (let i = 0; i <= n; i++) for (const k of this.brushCells({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n })) d.cells.add(k); }
  move(e) {
    if (!this.scene) return; const p = this.at(e), d = this.drag; this.hover = p; this.host.pointer(p);
    if (this.ptrs.has(e.pointerId)) { const old = [...this.ptrs.values()], a = structuredClone(old); this.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (d?.kind === 'pinch' && this.ptrs.size === 2) { const b = [...this.ptrs.values()], mid = q => ({ x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 }), len = q => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) || 1, m = mid(b), o = mid(a); this.cam.x += m.x - o.x; this.cam.y += m.y - o.y; this.zoom(len(b) / len(a), m.x, m.y); return; } }
    if (!d && this.tool === 'resize') { const o = this.edges(e), x = o?.left || o?.right, y = o?.top || o?.bottom; this.c.style.cursor = !o ? 'grab' : x && y ? (o.left === o.top ? 'nwse-resize' : 'nesw-resize') : x ? 'ew-resize' : 'ns-resize'; return; }
    if (!d) { if (this.tool !== 'select' && this.tool !== 'point') this.draw(); return; }
    if (d.kind === 'pan') { this.cam.x = d.cx + e.offsetX - d.x; this.cam.y = d.cy + e.offsetY - d.y; }
    else if (d.kind === 'size') { const s = this.scene, lim = (v, n) => Math.max(5 - n, Math.min(MAX_SIDE - n, v)), dx = Math.round(p.x - d.a.x), dy = Math.round(p.y - d.a.y), b = d.by; if (d.on.left) b.left = lim(-dx, s.w); if (d.on.right) b.right = lim(dx, s.w); if (d.on.top) b.top = lim(-dy, s.h); if (d.on.bottom) b.bottom = lim(dy, s.h); this.host.readout(`${s.w + b.left + b.right} × ${s.h + b.top + b.bottom} squares`); }
    else if (d.kind === 'token') { const s = this.scene; d.x = Math.max(0, Math.min(s.w - 1, Math.round(p.x - d.dx))); d.y = Math.max(0, Math.min(s.h - 1, Math.round(p.y - d.dy))); this.host.readout(`${gridFeet(d.x - d.from.x, d.y - d.from.y)} feet`); }
    else if (d.kind === 'prop') { const q = e.altKey ? 4 : 2; d.x = Math.round((p.x - d.dx) * q) / q; d.y = Math.round((p.y - d.dy) * q) / q; }
    else if (d.kind === 'ruler') { d.b = p; this.host.readout(`${gridFeet(Math.floor(p.x) - Math.floor(d.a.x), Math.floor(p.y) - Math.floor(d.a.y))} feet`); }
    else if (d.kind === 'stroke') { this.stroke(d.b, p); d.b = p; } else if (d.kind === 'box') d.b = p;
    this.draw();
  }
  up(e) {
    this.ptrs.delete(e.pointerId); const d = this.drag; if (!d) return; if (d.kind === 'pinch' && this.ptrs.size) return; this.drag = null; this.host.readout('');
    if (d.kind === 'token' && d.plan) { if (d.x !== d.from.x || d.y !== d.from.y) { d.t.plan = { x: d.x, y: d.y }; this.op('token.plan', { id: d.t.id, x: d.x, y: d.y }); } }
    else if (d.kind === 'token' && (d.x !== d.from.x || d.y !== d.from.y)) { this.op('token.move', { id: d.t.id, x: d.x, y: d.y }); Object.assign(d.t, { x: d.x, y: d.y }); }
    if (d.kind === 'prop' && (d.x !== d.o.x || d.y !== d.o.y)) { this.remember({ op: 'prop.edit', id: d.o.id, set: { x: d.o.x, y: d.o.y } }); this.op('prop.edit', { id: d.o.id, set: { x: d.x, y: d.y } }); Object.assign(d.o, { x: d.x, y: d.y }); }
    if (d.kind === 'size' && Object.values(d.by).some(Boolean)) this.host.resize(d.by);
    if (d.kind === 'ruler' && Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < .4) this.op('ping', { x: d.a.x, y: d.a.y });
    if (d.kind === 'stroke' || d.kind === 'box') { const cells = d.kind === 'box' ? this.boxCells(d.a, d.b) : [...d.cells]; const l = this.level;
      if (this.tool === 'mark') { const have = this.scene.marks?.[l.id] ?? {}, me = this.host.you(), off = have[key(Math.floor(d.a.x), Math.floor(d.a.y))] === me, ch = cells.filter(k => (have[k] === me) === off); if (ch.length) this.op('mark.set', { cells: Object.fromEntries(ch.map(k => [k, off ? 0 : 1])) }); }
      else if (this.isFog()) { const v = this.tool === 'reveal' ? 1 : 0, ch = cells.filter(k => fogOpen(l.fog, k) !== !!v); if (ch.length) { this.remember({ op: 'fog.set', cells: Object.fromEntries(ch.map(k => [k, v ? 0 : 1])) }); this.op('fog.set', { cells: Object.fromEntries(ch.map(k => [k, v])) }); } }
      else { const v = this.tool === 'erase' ? null : this.brush, ch = cells.filter(k => (l.tiles[k] ?? null) !== v); if (ch.length) { const at = ch.map(k => k.split(',').map(Number)); let x0 = 0, y0 = 0, x1 = 0, y1 = 0; for (const [x, y] of at) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); } const mv = this.growFor(x0, y0, x1, y1); if (mv) { this.remember({ op: 'tiles.set', cells: Object.fromEntries(ch.map(k => [k, l.tiles[k] ?? null])) }); this.op('tiles.set', { cells: Object.fromEntries(at.map(([x, y]) => [key(x + mv[0], y + mv[1]), v])) }); } } } }
    this.draw();
  }
  stampBox(p) { const s = this.stamp, w = s.w, h = s.h; return { ...s, x: s.token ? Math.floor(p.x) : Math.round((p.x - w / 2) * 2) / 2, y: s.token ? Math.floor(p.y) : Math.round((p.y - h / 2) * 2) / 2 }; }
  place(p) { const s = this.stampBox(p); if (s.token) this.op('token.add', { token: { ...s.token, x: Math.max(0, Math.min(this.scene.w - 1, s.x)), y: Math.max(0, Math.min(this.scene.h - 1, s.y)) } }); else { const id = Math.random().toString(36).slice(2, 11).padEnd(9, '0'), mv = this.growFor(Math.floor(s.x), Math.floor(s.y), Math.ceil(s.x + s.w), Math.ceil(s.y + s.h)); if (!mv) return; this.remember({ op: 'prop.del', id }); this.op('prop.add', { prop: { id, art: s.art, x: s.x + mv[0], y: s.y + mv[1], w: s.w, h: s.h, rot: s.rot ?? 0 } }); } }
  remove() { const o = this.selected(); if (!o) return; if (this.sel.kind === 'prop') { this.remember({ op: 'prop.add', prop: { ...o } }); this.op('prop.del', { id: o.id }); } else if (this.canMove(o)) this.op('token.del', { id: o.id }); }
  editProp(set, top) { const o = this.selected(); if (!o || this.sel.kind !== 'prop') return; this.remember({ op: 'prop.edit', id: o.id, set: { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot } }); this.op('prop.edit', { id: o.id, set, top }); }
  keys(e) {
    if (!this.scene) return; const o = this.selected(), arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow) { e.preventDefault(); if (o && this.sel.kind === 'token' && this.canMove(o)) this.op('token.move', { id: o.id, x: o.x + arrow[0], y: o.y + arrow[1] }); else if (o && this.sel.kind === 'prop') this.editProp({ x: o.x + arrow[0] / 2, y: o.y + arrow[1] / 2 }); else { this.cam.x -= arrow[0] * 50; this.cam.y -= arrow[1] * 50; this.draw(); } }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); }
    else if (e.key === 'Enter' && o?.plan && this.canMove(o)) { e.preventDefault(); this.op('token.move', { id: o.id, ...o.plan }); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(); }
    else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) { if (this.tool === 'stamp' && this.stamp && !this.stamp.token) { this.stamp.rot = ((this.stamp.rot ?? 0) + 45) % 360; this.draw(); } else if (o && this.sel.kind === 'prop') this.editProp({ rot: ((o.rot ?? 0) + 45) % 360 }); }
    else if (e.key === 'Escape') { this.host.escape(); } else if (e.key === '+' || e.key === '=') this.zoom(1.2); else if (e.key === '-') this.zoom(1 / 1.2);
  }
  ping(p) { p.t0 = performance.now(); this.pings.push(p); const go = () => { this.pings = this.pings.filter(q => performance.now() - q.t0 < 2200); this.draw(); if (this.pings.length) requestAnimationFrame(go); }; go(); }

  draw() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.render(); }); }
  render() {
    const { g, scene: s, cam } = this; if (!s || !this.w) return; const S = 50 * cam.z, gm = this.host.isGM(), d = this.drag, im = this.host.images;
    g.setTransform(this.d, 0, 0, this.d, 0, 0); g.fillStyle = solidInk; g.fillRect(0, 0, this.w, this.h); g.translate(cam.x, cam.y); g.imageSmoothingQuality = 'high';
    const x0 = Math.max(0, Math.floor(-cam.x / S)), x1 = Math.min(s.w, Math.ceil((this.w - cam.x) / S)), y0 = Math.max(0, Math.floor(-cam.y / S)), y1 = Math.min(s.h, Math.ceil((this.h - cam.y) / S)), view = { x0, x1, y0, y1 };
    const cur = this.level, shown = layersInView(s, this.lv), editing = this.isTerrain() || this.tool === 'stamp' || this.tool === 'erase', W = s.w * S, H = s.h * S;
    g.fillStyle = cur.z < 0 ? '#2a2f2f' : '#d5ddd4'; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    shown.forEach((l, i) => {
      const above = l.z > cur.z, bg = l.bg && im.get(l.bg), next = shown[i + 1], fade = q => gm && editing && q.z > cur.z ? .3 : 1; g.globalAlpha = fade(l);
      if (bg) g.drawImage(bg, 0, 0, W, H); this.ground(g, l, 'top', S, view); if (next) { g.globalAlpha = fade(next); this.ground(g, next, 'drop', S, view); g.globalAlpha = fade(l); }
      for (const p of l.props) if (p.x < x1 && p.y < y1 && p.x + p.w > x0 && p.y + p.h > y0) drawArt(g, im.get(p.art), d?.kind === 'prop' && d.o.id === p.id ? { ...p, x: d.x, y: d.y } : p, S);
      if (s.fogOn) { g.imageSmoothingEnabled = false; if (gm) g.globalAlpha = above ? .25 : .55; if (l.z === cur.z || !gm) if (l.z <= cur.z || gm) g.drawImage(this.mask(l), 0, 0, W, H); g.imageSmoothingEnabled = true; }
      g.globalAlpha = 1; if (l.z < cur.z) { g.fillStyle = 'rgba(10,28,34,.2)'; g.fillRect(0, 0, W, H); }
    });
    if (gm && cur.z < 0 && this.host.ghost()) { const g0 = s.levels.find(l => l.z === 0); g.globalAlpha = .2; this.ground(g, g0, 'top', S, view); for (const p of g0.props) drawArt(g, im.get(p.art), p, S); g.globalAlpha = 1; }
    if (S > 9) { g.strokeStyle = cur.z < 0 ? 'rgba(200,220,220,.16)' : 'rgba(12,28,32,.24)'; g.lineWidth = 1; g.beginPath(); for (let x = x0; x <= x1; x++) { g.moveTo(Math.round(x * S) + .5, y0 * S); g.lineTo(Math.round(x * S) + .5, y1 * S); } for (let y = y0; y <= y1; y++) { g.moveTo(x0 * S, Math.round(y * S) + .5); g.lineTo(x1 * S, Math.round(y * S) + .5); } g.stroke(); }
    g.restore(); while (this.chunks.size > 420) this.chunks.delete(this.chunks.keys().next().value);
    for (const [k, uid] of Object.entries(s.marks?.[cur.id] ?? {})) { const [x, y] = k.split(',').map(Number); if (x < x0 || y < y0 || x >= x1 || y >= y1) continue; g.fillStyle = this.host.color(uid); g.globalAlpha = .38; g.fillRect(x * S, y * S, S, S); g.globalAlpha = .95; g.strokeStyle = g.fillStyle; g.lineWidth = 2; g.strokeRect(x * S + 1, y * S + 1, S - 2, S - 2); g.globalAlpha = 1; }
    if (this.tool === 'resize') {
      const b = d?.kind === 'size' ? d.by : { left: 0, right: 0, top: 0, bottom: 0 }, X = -b.left * S, Y = -b.top * S, X2 = W + b.right * S, Y2 = H + b.bottom * S; g.fillStyle = 'rgba(246,207,93,.28)'; g.beginPath(); g.rect(X, Y, X2 - X, Y2 - Y); g.rect(0, 0, W, H); g.fill('evenodd');
      g.strokeStyle = '#f6cf5d'; g.lineWidth = 3; g.strokeRect(X, Y, X2 - X, Y2 - Y); const mx = (X + X2) / 2, my = (Y + Y2) / 2;
      for (const [x, y] of [[X, my], [X2, my], [mx, Y], [mx, Y2], [X, Y], [X2, Y], [X, Y2], [X2, Y2]]) { const side = y === my || x === mx, r = side ? 13 : 8; g.fillStyle = '#f6cf5d'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); if (!side) continue; g.fillStyle = '#10252b'; const v = x === mx ? 1 : 0; for (const q of [-1, 1]) { g.beginPath(); for (const [a, c] of [[q * 9, 0], [q * 3, -5], [q * 3, 5]]) g.lineTo(x + (v ? c : a), y + (v ? a : c)); g.fill(); } }
    }
    for (const p of cur.props) if (p.link && S > 14) this.badge(g, s.levels.find(l => l.id === p.link), p, S, cur);
    if (gm && s.start && s.start.level === cur.id) { const x = (s.start.x + .5) * S, y = (s.start.y + .5) * S; g.strokeStyle = '#d1432b'; g.lineWidth = 3; g.setLineDash([5, 4]); g.strokeRect(s.start.x * S, s.start.y * S, S, S); g.setLineDash([]); if (S > 20) this.label(g, 'Players start here', x, y - S * .8, '#a52e1a'); }
    const now = this.host.turn(); const ids = new Set(shown.map(l => l.id)), z = t => s.levels.find(l => l.id === t.level)?.z ?? 0; for (const t of s.tokens.filter(t => ids.has(t.level)).sort((a, b) => (a.level === cur.id) - (b.level === cur.id) || z(a) - z(b) || b.size * (b.scale ?? 1) - a.size * (a.scale ?? 1))) this.token(g, d?.kind === 'token' && d.t.id === t.id ? { ...t, x: d.x, y: d.y } : t, S, now);
    if (d?.kind === 'token') this.line(g, { x: d.from.x + .5, y: d.from.y + .5 }, { x: d.x + .5, y: d.y + .5 }, S);
    if (d?.kind === 'ruler') this.line(g, { x: Math.floor(d.a.x) + .5, y: Math.floor(d.a.y) + .5 }, { x: Math.floor(d.b.x) + .5, y: Math.floor(d.b.y) + .5 }, S);
    const o = this.selected(); if (o && this.sel.kind === 'prop') { const q = d?.kind === 'prop' ? { ...o, x: d.x, y: d.y } : o; g.save(); g.translate((q.x + q.w / 2) * S, (q.y + q.h / 2) * S); g.rotate((q.rot ?? 0) * Math.PI / 180); g.strokeStyle = '#d1432b'; g.lineWidth = 2.5; g.strokeRect(-q.w * S / 2, -q.h * S / 2, q.w * S, q.h * S); g.restore(); }
    if (this.isTerrain() || this.isFog() || this.tool === 'mark') { const cells = d?.kind === 'box' ? this.boxCells(d.a, d.b) : d?.kind === 'stroke' ? d.cells : this.hover ? this.brushCells(this.hover) : []; g.fillStyle = this.tool === 'erase' || this.tool === 'cover' ? 'rgba(20,20,20,.4)' : 'rgba(255,255,255,.42)'; for (const k of cells) { const [x, y] = k.split(',').map(Number); g.fillRect(x * S, y * S, S, S); } }
    if (this.tool === 'stamp' && this.stamp && this.hover) { g.globalAlpha = .65; const b = this.stampBox(this.hover); drawArt(g, im.get(b.art), b, S); g.globalAlpha = 1; }
    for (const t of s.tokens) if (t.plan && t.level === cur.id) this.plan(g, t, t.plan, S);
    for (const c of this.cursors.values()) if (c.scene === s.id && ids.has(c.level)) this.pointer(g, c, S);
    for (const p of this.pings) { const a = (performance.now() - p.t0) / 2200; g.globalAlpha = 1 - a; g.strokeStyle = p.color; g.lineWidth = 4; for (const k of [0, .33]) { g.beginPath(); g.arc(p.x * S, p.y * S, S * (.2 + ((a * 2 + k) % 1) * 1.1), 0, 7); g.stroke(); } this.label(g, p.name, p.x * S, p.y * S - S * .9, p.color); g.globalAlpha = 1; }
  }
  // A move someone is considering: a faint copy of the token, a dashed line and the distance.
  plan(g, t, to, S) {
    const n = t.size, a = { x: (t.x + n / 2) * S, y: (t.y + n / 2) * S }, b = { x: (to.x + n / 2) * S, y: (to.y + n / 2) * S }; g.save(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.setLineDash([10, 7]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.strokeStyle = t.color; g.lineWidth = 3; g.stroke(); g.restore();
    g.save(); g.fillStyle = t.color; g.globalAlpha = .3; g.fillRect(to.x * S, to.y * S, n * S, n * S); g.restore(); const img = this.host.images.get(t.art); if (img) { const k = n * S * .8 / Math.max(img.width, img.height); g.save(); g.globalAlpha = .6; g.drawImage(img, b.x - img.width * k / 2, b.y - img.height * k / 2, img.width * k, img.height * k); g.restore(); }
    this.label(g, `${t.name}: ${gridFeet(to.x - t.x, to.y - t.y)} feet`, b.x, (to.y + n) * S + 12, '#1f6f8b');
  }
  pointer(g, c, S) { const x = c.x * S, y = c.y * S; g.save(); g.fillStyle = c.color; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); for (const [a, b] of [[0, 0], [0, 19], [5, 14.5], [8.5, 22], [12, 20.5], [8.5, 13], [15, 13]]) g.lineTo(x + a, y + b); g.closePath(); g.fill(); g.stroke(); g.restore(); g.font = "700 14px 'Alegreya Sans', sans-serif"; this.label(g, c.name, x + 20 + g.measureText(c.name).width / 2, y + 28, c.color); }
  badge(g, to, p, S, cur) { const x = (p.x + p.w / 2) * S, y = p.y * S - 4; this.label(g, to ? `${to.z > cur.z ? 'Up' : 'Down'} to ${to.name}` : 'Way through', x, y, '#1f6f8b'); }
  line(g, a, b, S) { g.strokeStyle = '#fff'; g.lineWidth = 5; const go = () => { g.beginPath(); g.moveTo(a.x * S, a.y * S); g.lineTo(b.x * S, b.y * S); g.stroke(); }; go(); g.strokeStyle = '#d1432b'; g.lineWidth = 2.5; g.setLineDash([9, 6]); go(); g.setLineDash([]); if (a.x !== b.x || a.y !== b.y) this.label(g, `${gridFeet(Math.round(b.x - a.x), Math.round(b.y - a.y))} ft`, b.x * S, b.y * S - S * .75, '#17323a'); }
  label(g, text, x, y, bg) { g.font = "700 14px 'Alegreya Sans', sans-serif"; const w = g.measureText(text).width + 12; g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - 10, w, 20, 4); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y); }
  token(g, t, S, now) {
    const n = t.size, r = n * S / 2 * .92 * (t.scale ?? 1), shape = cleanShape(t.shape), bare = shape === 'none', path = q => shapePath(g, shape, cx, cy, q), cx = (t.x + n / 2) * S, cy = (t.y + n / 2) * S, img = this.host.images.get(t.art), mine = this.sel?.id === t.id; g.save(); const off = this.scene.levels.find(l => l.id === t.level), up = off ? off.z - this.level.z : 0; if (t.hidden) g.globalAlpha = .5; else if (up < 0) g.globalAlpha = .72;
    if (!bare) { g.fillStyle = 'rgba(8,16,18,.4)'; shapePath(g, shape, cx + S * .04, cy + S * .06, r); g.fill(); }
    g.save(); if (!bare) { path(r); g.clip(); g.fillStyle = '#dbe5df'; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); } if (img) { const k = 2 * r / Math[bare ? 'max' : 'min'](img.width, img.height); g.drawImage(img, cx - img.width * k / 2, cy - img.height * k / 2, img.width * k, img.height * k); } g.restore();
    const down = t.down || (t.maxHp > 0 && t.hp <= 0); if (down) { g.strokeStyle = '#a52e1a'; g.lineWidth = Math.max(3, S * .09); g.beginPath(); g.moveTo(cx - r * .6, cy - r * .6); g.lineTo(cx + r * .6, cy + r * .6); g.moveTo(cx + r * .6, cy - r * .6); g.lineTo(cx - r * .6, cy + r * .6); g.stroke(); }
    if (!bare) { g.strokeStyle = t.color; g.lineWidth = Math.max(2, S * .065); path(r); g.stroke(); }
    if (now === t.id) { g.strokeStyle = '#f6cf5d'; g.lineWidth = 3; path(r + 4); g.stroke(); } if (mine) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.setLineDash([6, 4]); path(r + 7); g.stroke(); g.setLineDash([]); }
    if (this.host.target() === t.id) { g.strokeStyle = '#d1432b'; g.lineWidth = 3; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .785; g.beginPath(); g.moveTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12)); g.lineTo(cx + Math.cos(a) * r * .75, cy + Math.sin(a) * r * .75); g.stroke(); } }
    if (t.maxHp > 0 && S > 16) { const w = Math.max(14, r * 1.74), y = cy + r - 3; g.fillStyle = '#10252b'; g.fillRect(cx - w / 2 - 1, y - 1, w + 2, 7); g.fillStyle = t.hp <= t.maxHp / 3 ? '#e0593f' : '#8bc26a'; g.fillRect(cx - w / 2, y, w * Math.max(0, t.hp / t.maxHp), 5); }
    const cs = Object.entries(t.conditions ?? {}); if (cs.length && S > 20) { g.font = `700 ${Math.max(9, S * .2)}px 'Alegreya Sans', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; cs.slice(0, 5).forEach(([k, v], i) => { const a = -2.4 + i * .55, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; g.fillStyle = '#a52e1a'; g.beginPath(); g.arc(x, y, Math.max(7, S * .15), 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillText(v > 1 ? v : k[0].toUpperCase(), x, y); }); }
    g.restore(); if (S > 26 || mine) this.label(g, (t.name.length > 22 ? `${t.name.slice(0, 21)}…` : t.name) + (up ? `, ${off.name}` : ''), cx, cy + r + 14, t.hidden ? '#6b7a7d' : '#17323a');
  }
}
