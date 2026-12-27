// The room itself. Runs in the host's browser and is the only authority on what happened.
// Players receive nothing they should not see: hidden tokens, covered squares and secret rolls never leave the host.
import { roll, degree, cryptoRng } from './dice.js';
import { normalize, derive, acPenalty, cleanConditions, cleanArt, cleanShape, cleanScale, npcStats } from './rules.js';
import { WEAPONS } from './data.js';
import { TEMPLATES } from './maps.js';

class Oops extends Error {}
const need = (ok, msg = 'You can’t do that here.') => { if (!ok) throw new Oops(msg); };
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const int = (v, lo, hi) => { need(typeof v === 'number' && Number.isFinite(v), 'That number is not valid.'); return Math.max(lo, Math.min(hi, Math.round(v))); };
const half = (v, lo, hi) => { need(typeof v === 'number' && Number.isFinite(v), 'That number is not valid.'); return Math.max(lo, Math.min(hi, Math.round(v * 4) / 4)); };
const str = (v, n) => String(v ?? '').trim().slice(0, n);
export const TERRAINS = ['grass', 'dirt', 'sand', 'snow', 'swamp', 'water', 'lava', 'stone', 'wood', 'cave', 'wall', 'woodwall', 'rock'];
export const PLAYER_COLORS = ['#d1432b', '#1f6f8b', '#c98a12', '#5b7f2b', '#7a4a9e', '#b0486f', '#2f7d68', '#8a5a34'];
const SOLID = ['wall', 'woodwall', 'rock', 'water', 'lava'];
const LOG_MAX = 300;

export const MAX_SIDE = 500, MAX_LAYERS = 12;
// A map is a stack of layers sharing one grid. z 0 is the ground; below it are tunnels, above it cliffs and floors.
// open: the layer is terrain you can see from below, like a cliff top. Otherwise it is a floor, hidden from below.
const newLayer = (z, x = {}) => ({ id: newId(), name: x.name ?? (z === 0 ? 'Ground' : z < 0 ? 'Tunnels' : 'Cliff top'), z, open: z > 0 && x.open !== false, base: x.base ?? null, bg: null, tiles: x.tiles ?? {}, props: (x.props ?? []).map(({ to, ...p }) => ({ id: newId(), ...p, to })), fog: { all: false, cells: {} } });
export const fogOpen = (fog, k) => fog.all ? !fog.cells[k] : !!fog.cells[k];
export function sceneFrom(t) {
  const levels = [newLayer(0, { base: t.base, tiles: t.tiles, props: t.props }), ...(t.layers ?? []).map(l => newLayer(l.z, l))].sort((a, b) => a.z - b.z);
  for (const l of levels) for (const p of l.props) { const to = p.to; delete p.to; if (to !== undefined) p.link = levels.find(x => x.z === to)?.id; }
  return { v: 2, id: newId(), name: t.name, w: t.w, h: t.h, fogOn: false, start: t.start ? { ...t.start, level: levels.find(l => l.z === 0).id } : null, levels, tokens: {} };
}
// Rooms saved before layers existed become a single ground layer.
export function upgradeScene(s) {
  if (s.levels) return s;
  const g = { ...newLayer(0), bg: s.bg ?? null, tiles: s.tiles, props: s.props, fog: { all: false, cells: s.fog?.open ?? {} } };
  for (const t of Object.values(s.tokens)) t.level = g.id;
  return { v: 2, id: s.id, name: s.name, w: s.w, h: s.h, fogOn: !!s.fog?.on, start: null, levels: [g], tokens: s.tokens };
}
const inside = (k, w, h) => { const m = /^(\d{1,3}),(\d{1,3})$/.exec(k); return m && +m[1] < w && +m[2] < h; };
// Maps arriving from a file or another person are rebuilt field by field.
export function cleanScene(raw) {
  need(raw && typeof raw === 'object' && Array.isArray(raw.levels ?? []) && raw.tokens !== null, 'That map is damaged.');
  const r = raw.levels ? raw : upgradeScene({ tiles: {}, props: [], ...structuredClone(raw), tokens: raw.tokens ?? {} });
  const w = int(r.w, 5, MAX_SIDE), h = int(r.h, 5, MAX_SIDE), ids = new Map(), s = { v: 2, id: newId(), name: str(r.name, 60) || 'Map', w, h, fogOn: !!r.fogOn, start: null, levels: [], tokens: {} };
  const seen = new Set(), src = r.levels.filter(l => l && Number.isInteger(l.z) && !seen.has(l.z) && seen.add(l.z)).sort((a, b) => a.z - b.z).slice(0, MAX_LAYERS); need(src.some(l => l.z === 0), 'That map has no ground layer.');
  const ground = src.findIndex(l => l.z === 0);
  src.forEach((l, i) => { const n = newLayer(i - ground, { name: str(l.name, 40) || undefined, open: !!l.open, base: TERRAINS.includes(l.base) ? l.base : null }); n.bg = cleanArt(l.bg); ids.set(l.id, n.id); for (const [k, v] of Object.entries(l.tiles ?? {})) if (inside(k, w, h) && TERRAINS.includes(v)) n.tiles[k] = v; n.fog.all = !!l.fog?.all; for (const k of Object.keys(l.fog?.cells ?? {})) if (inside(k, w, h)) n.fog.cells[k] = 1; s.levels.push(n); });
  src.forEach((l, i) => { for (const p of (Array.isArray(l.props) ? l.props : []).slice(0, 2000)) if (p && typeof p === 'object') { const q = { id: newId(), ...cleanProp(p, s) }; if (ids.has(p.link)) q.link = ids.get(p.link); s.levels[i].props.push(q); } });
  for (const t of Object.values(r.tokens ?? {}).slice(0, 200)) if (t && !t.owner) { const n = blankToken(t); n.level = ids.get(t.level) ?? s.levels[ground].id; n.x = Number(t.x) || 0; n.y = Number(t.y) || 0; place(n, s); const { x, y, ...rest } = t; for (const k of Object.keys(rest)) if (typeof rest[k] === 'object' || rest[k] === undefined) delete rest[k]; editToken(n, rest); n.conditions = cleanConditions(t.conditions); s.tokens[n.id] = n; }
  if (r.start && ids.has(r.start.level)) { s.start = { x: r.start.x, y: r.start.y, level: ids.get(r.start.level) }; place(s.start, s); }
  return s;
}
const blankToken = t => ({ ...npcStats(typeof t.rank === 'number' ? t.rank : typeof t.level === 'number' ? t.level : 1), id: newId(), name: str(t.name, 60) || 'Creature', x: t.x, y: t.y, size: [1, 2, 3, 4].includes(t.size) ? t.size : 1, art: cleanArt(t.art) ?? 't:goblin', color: '#4a5a5e', owner: null, charId: null, hidden: !!t.hidden, conditions: {}, notes: '' });
export function newRoom({ name, hostId, hostName, template, scene }) {
  const s = scene ? cleanScene(scene) : sceneFrom((Object.hasOwn(TEMPLATES, template) ? TEMPLATES[template] : TEMPLATES.blank).build());
  return { v: 1, id: newId(), code: newId().slice(0, 8).toUpperCase(), name: str(name, 60) || 'Untitled room', hostId, gmId: hostId, openBuild: false, created: Date.now(), members: { [hostId]: { name: hostName, color: PLAYER_COLORS[0], char: null } }, scenes: { [s.id]: s }, active: s.id, init: { on: false, round: 0, current: null, entries: [] }, log: [] };
}

export class Room {
  constructor(state, { send, save = () => {}, rng = cryptoRng }) { Object.assign(this, { s: state, send, save, rng, online: new Set(), sent: new Map(), pointing: new Set() }); for (const [id, x] of Object.entries(state.scenes)) state.scenes[id] = upgradeScene(x); }
  isGM(uid) { return uid === this.s.gmId; }
  canBuild(uid) { return this.isGM(uid) || this.s.openBuild; }
  each(fn) { for (const uid of this.online) { const m = fn(uid); if (m) this.send(uid, m); } }

  join(uid, name) {
    const m = this.s.members;
    if (this.s.banned?.includes(uid)) return this.send(uid, { t: 'refused', text: 'The gamemaster removed you from this room.' });
    if (!m[uid]) {
      if (Object.keys(m).length >= 24) return this.send(uid, { t: 'refused', text: 'This room is full.' });
      const used = Object.values(m).map(x => x.color);
      m[uid] = { name: '', color: PLAYER_COLORS.find(c => !used.includes(c)) ?? PLAYER_COLORS[Object.keys(m).length % 8], char: null };
    }
    m[uid].name = str(name, 24) || 'Player';
    this.online.add(uid); this.appear(uid); this.welcome(uid); this.members(); this.save();
  }
  leave(uid) { if (this.online.delete(uid)) { this.each(() => ({ t: 'cursor', uid, off: true })); this.members(); } }
  welcome(uid) {
    const s = this.s, gm = this.isGM(uid);
    this.send(uid, { t: 'welcome', you: uid, code: s.code, name: s.name, hostId: s.hostId, gmId: s.gmId, openBuild: s.openBuild, freeMove: !!s.freeMove, members: this.memberView(), active: s.active, scenes: this.sceneList(gm), scene: this.sceneView(s.scenes[s.active], uid), init: this.initView(uid), log: s.log.map(e => this.logView(e, uid)).filter(Boolean), chars: Object.fromEntries(Object.entries(s.members).filter(([id, m]) => m.char && (gm || id === uid)).map(([id, m]) => [id, m.char])) });
  }
  memberView() { return Object.entries(this.s.members).map(([id, m]) => ({ id, name: m.name, color: m.color, online: this.online.has(id), char: m.char ? { id: m.char.id, name: m.char.data.name, cls: m.char.data.cls, level: m.char.data.level, portrait: m.char.data.portrait } : null })); }
  members() { const v = this.memberView(); this.each(() => ({ t: 'members', members: v, gmId: this.s.gmId })); }
  sceneList(gm) { const l = Object.values(this.s.scenes).map(x => ({ id: x.id, name: x.name, w: x.w, h: x.h })); return gm ? l : l.filter(x => x.id === this.s.active); }

  // ----- What each person may see -----
  ground(s) { return s.levels.find(l => l.z === 0); }
  // Players look out from the layers their tokens stand on, or from the starting layer if they have none.
  vantage(s, uid) { const own = [...new Set(Object.values(s.tokens).filter(t => t.owner === uid).map(t => t.level))]; return own.length ? own : [s.start?.level ?? this.ground(s).id]; }
  // From the surface you see down to the ground and up to open cliff tops. Underground you see only that layer.
  visibleFrom(s, id) { const v = s.levels.find(l => l.id === id) ?? this.ground(s); return v.z < 0 ? [v] : s.levels.filter(l => l.z >= 0 && (l.z <= v.z || l.open)); }
  layersFor(s, uid) { if (this.isGM(uid)) return s.levels; const ids = new Set(this.vantage(s, uid).flatMap(v => this.visibleFrom(s, v).map(l => l.id))); return s.levels.filter(l => ids.has(l.id)); }
  sees(scene, uid, level, x, y, w = 1, h = w) {
    if (this.isGM(uid)) return true; if (!this.layersFor(scene, uid).includes(level)) return false; if (!scene.fogOn) return true;
    for (let j = Math.floor(y); j < y + h; j++) for (let i = Math.floor(x); i < x + w; i++) if (i >= 0 && j >= 0 && i < scene.w && j < scene.h && fogOpen(level.fog, `${i},${j}`)) return true;
    return false;
  }
  // A floor or cliff between you and something lower hides it.
  covered(s, t, uid) { const at = s.levels.find(l => l.id === t.level); return this.vantage(s, uid).every(id => { const v = s.levels.find(l => l.id === id); if (!v || v === at) return !v; if (!this.visibleFrom(s, id).includes(at)) return true; if (at.z > v.z) return false; return s.levels.some(l => l.z > at.z && l.z <= v.z && (l.bg || l.base || l.tiles[`${t.x},${t.y}`])); }); }
  tokenVisible(scene, t, uid) {
    if (this.isGM(uid) || t.owner === uid) return true; const l = scene.levels.find(x => x.id === t.level);
    if (t.hidden || this.covered(scene, t, uid)) return false;
    return !!t.owner || this.sees(scene, uid, l, t.x, t.y, Math.max(1, t.size)); // the party can always find each other, even in fog
  }
  tokenView(t, uid) {
    if (this.isGM(uid) || t.owner === uid) return t;
    const { ac, hp, maxHp, notes, attack, damage, save, perception, rank, hidden, tempHp, ...rest } = t;
    return t.charId ? { ...rest, hp, maxHp } : { ...rest, down: maxHp > 0 && hp <= 0 };
  }
  tokensView(scene, uid) { return Object.values(scene.tokens).filter(t => this.tokenVisible(scene, t, uid)).map(t => this.tokenView(t, uid)); }
  propsView(scene, level, uid) { return level.props.filter(p => this.sees(scene, uid, level, p.x, p.y, p.w, p.h)); }
  sceneView(s, uid) {
    const gm = this.isGM(uid), levels = this.layersFor(s, uid).map(l => ({ ...l, tiles: gm || !s.fogOn ? l.tiles : Object.fromEntries(Object.entries(l.tiles).filter(([k]) => fogOpen(l.fog, k))), props: this.propsView(s, l, uid) }));
    if (!gm) this.sent.set(uid, this.sightKey(s, uid));
    return { id: s.id, name: s.name, w: s.w, h: s.h, fogOn: s.fogOn, start: gm ? s.start : null, levels, vantage: gm ? s.levels.map(l => l.id) : this.vantage(s, uid), tokens: this.tokensView(s, uid), marks: this.marksView(s, uid), ...(this.s.freeMove ? { layerNames: s.levels.map(l => ({ id: l.id, name: l.name })) } : {}) };
  }
  // Highlighted squares, by layer: { levelId: { "x,y": member id } }. Players get only those on squares they can see.
  marksView(s, uid) { return Object.fromEntries(Object.entries(s.marks ?? {}).map(([id, cells]) => { const l = s.levels.find(x => x.id === id); return [id, l ? Object.fromEntries(Object.entries(cells).filter(([k]) => { const [x, y] = k.split(',').map(Number); return this.sees(s, uid, l, x, y); })) : {}]; })); }
  pushMarks(s) { this.watch(s, uid => ({ t: 'marks', scene: s.id, marks: this.marksView(s, uid) })); }
  // Where someone is pointing. Never saved, and never shown over something the other person can’t see.
  cursor(uid, m) {
    const s = typeof m.scene === 'string' && Object.hasOwn(this.s.scenes, m.scene) ? this.s.scenes[m.scene] : null, l = s?.levels.find(x => x.id === m.level), ok = !m.off && l && s.id === this.s.active && Number.isFinite(m.x) && Number.isFinite(m.y), x = Math.floor(m.x), y = Math.floor(m.y);
    const under = ok ? Object.values(s.tokens).filter(t => t.level === l.id && x >= t.x && y >= t.y && x < t.x + t.size && y < t.y + t.size) : [];
    for (const to of this.online) if (to !== uid) { const show = ok && this.sees(s, to, l, x, y) && under.every(t => this.tokenVisible(s, t, to)), k = `${uid} ${to}`; if (show) { this.pointing.add(k); this.send(to, { t: 'cursor', uid, scene: s.id, level: l.id, x: m.x, y: m.y }); } else if (this.pointing.delete(k)) this.send(to, { t: 'cursor', uid, off: true }); }
  }
  sightKey(s, uid) { return s.id + this.vantage(s, uid).sort().join(); }
  initView(uid) {
    const i = this.s.init, byToken = id => Object.values(this.s.scenes).find(s => s.tokens[id]);
    const entries = i.entries.filter(e => { const s = byToken(e.id); return this.isGM(uid) || (s && s.id === this.s.active && this.tokenVisible(s, s.tokens[e.id], uid)); });
    return { ...i, entries, current: entries.some(e => e.id === i.current) ? i.current : null };
  }
  logView(e, uid) {
    const gm = this.isGM(uid), mine = e.by === uid;
    if (e.secret && !gm) return mine && e.secret === 'blind' ? { id: e.id, at: e.at, by: e.by, name: e.name, label: e.label, blind: true, kind: 'roll' } : mine ? e : null;
    if (e.dc !== undefined && !gm && !e.dcOpen) { const { dc, ...rest } = e; return rest; }
    return e;
  }

  // ----- Pushing changes -----
  watch(scene, fn) { this.each(uid => this.isGM(uid) || scene.id === this.s.active ? fn(uid) : null); }
  pushScene(scene, extra) { this.watch(scene, uid => ({ t: 'scene', scene: this.sceneView(scene, uid), ...extra })); }
  pushTokens(scene) { this.watch(scene, uid => !this.isGM(uid) && this.sent.get(uid) !== this.sightKey(scene, uid) ? { t: 'scene', scene: this.sceneView(scene, uid) } : { t: 'tokens', scene: scene.id, tokens: this.tokensView(scene, uid) }); if (this.s.init.entries.length) this.pushInit(); }
  pushProps(scene, level) { this.watch(scene, uid => this.layersFor(scene, uid).includes(level) ? { t: 'props', scene: scene.id, level: level.id, props: this.propsView(scene, level, uid) } : null); }
  pushInit() { this.each(uid => ({ t: 'init', init: this.initView(uid) })); }
  pushScenes() { this.each(uid => ({ t: 'scenes', scenes: this.sceneList(this.isGM(uid)), active: this.s.active })); }
  pushChar(uid) { const m = this.s.members[uid]; for (const to of new Set([uid, this.s.gmId])) if (this.online.has(to)) this.send(to, { t: 'char', uid, char: m?.char ?? null }); }
  log(e) {
    const entry = { id: newId(), at: Date.now(), ...e };
    this.s.log.push(entry); if (this.s.log.length > LOG_MAX) this.s.log.splice(0, this.s.log.length - LOG_MAX);
    this.each(uid => { const v = this.logView(entry, uid); return v && { t: 'log', entry: v }; });
  }

  // ----- Characters and their tokens -----
  // Everyone but the gamemaster has a token on the map the group is looking at.
  appear(uid) {
    const m = this.s.members[uid], s = this.s.scenes[this.s.active]; if (!m || this.isGM(uid) || this.s.solo) return;
    let t = Object.values(s.tokens).find(x => x.owner === uid); const from = Object.values(this.s.scenes).find(x => x !== s && Object.values(x.tokens).some(y => y.owner === uid));
    if (!t) {
      t = from ? Object.values(from.tokens).find(y => y.owner === uid) : { id: newId(), name: m.name, size: 1, art: 't:knight', color: m.color, owner: uid, charId: null, hidden: false, conditions: {}, hp: 0, maxHp: 0, perception: 0 };
      if (from) { delete t.plan; delete from.tokens[t.id]; this.pushTokens(from); }
      Object.assign(t, this.openSpot(s)); s.tokens[t.id] = t;
    }
    t.name = m.char?.data.name || m.name; t.charId = m.char?.id ?? null; if (!m.char) Object.assign(t, { hp: 0, maxHp: 0 });
    if (m.char) this.syncChar(uid); else this.pushTokens(s);
  }
  openSpot(s) {
    const at = s.start ?? Object.values(s.tokens).find(t => t.owner && t.x >= 0) ?? { x: s.w >> 1, y: s.h >> 1, level: this.ground(s).id }, l = s.levels.find(x => x.id === at.level) ?? this.ground(s), taken = new Set(Object.values(s.tokens).filter(t => t.level === l.id).flatMap(t => Array.from({ length: t.size ** 2 }, (_, i) => `${t.x + i % t.size},${t.y + Math.floor(i / t.size)}`)));
    let fallback = null, dark = null; // with fog on, a revealed square beats a closer covered one
    for (let r = 0; r < Math.max(s.w, s.h); r++) for (let y = at.y - r; y <= at.y + r; y++) for (let x = at.x - r; x <= at.x + r; x++) {
      if (Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) !== r || x < 0 || y < 0 || x >= s.w || y >= s.h || taken.has(`${x},${y}`)) continue;
      fallback ??= { x, y, level: l.id }; if (!SOLID.includes(l.tiles[`${x},${y}`] ?? l.base)) { if (!s.fogOn || fogOpen(l.fog, `${x},${y}`)) return { x, y, level: l.id }; dark ??= { x, y, level: l.id }; }
    }
    return dark ?? fallback ?? { x: at.x, y: at.y, level: l.id };
  }
  syncChar(uid) {
    const m = this.s.members[uid]; if (!m?.char) return;
    const c = m.char.data, d = derive(c);
    for (const s of Object.values(this.s.scenes)) {
      let hit = false;
      for (const t of Object.values(s.tokens)) if (t.charId === m.char.id && t.owner === uid) { Object.assign(t, { name: c.name || m.name, art: c.icon?.art ?? c.portrait ?? 't:knight', shape: c.icon?.shape ?? 'circle', scale: c.icon?.scale ?? 1, hp: d.hp, maxHp: d.hpMax, tempHp: c.tempHp, ac: d.ac.mod, perception: d.initiative, conditions: c.conditions }); hit = true; }
      if (hit) this.pushTokens(s);
    }
  }
  editChar(uid, fn) { const ch = this.s.members[uid]?.char; if (!ch) return; fn(ch.data); ch.data = normalize({ ...ch.data, updated: Math.max(Date.now(), ch.data.updated + 1) }); this.syncChar(uid); this.pushChar(uid); }
  // Awards carry ids, so a sheet edited elsewhere gets each one exactly once.
  settle(uid) { const m = this.s.members[uid], c = m?.char?.data, due = (m?.awards ?? []).filter(a => a.char === m.char?.id && !c.got.includes(a.id)); if (due.length) this.editChar(uid, x => { for (const a of due) { x.hero = Math.max(0, Math.min(3, x.hero + a.hero)); x.xp = Math.max(0, x.xp + a.xp); if (a.item) receive(x, a.item); x.got = [...x.got, a.id].slice(-200); } }); }
  vitals(scene, t, { hp, conditions }) {
    if (t.charId) return this.editChar(t.owner, c => { if (hp !== undefined) { c.hp = hp; } if (conditions) c.conditions = conditions; });
    if (hp !== undefined) t.hp = hp; if (conditions) t.conditions = conditions;
    this.pushTokens(scene);
  }
  damage(scene, t, delta) {
    const c = t.charId ? this.s.members[t.owner]?.char?.data : null;
    let d = delta;
    if (d < 0 && c?.tempHp) { const soak = Math.min(c.tempHp, -d); c.tempHp -= soak; d += soak; }
    this.vitals(scene, t, { hp: Math.max(0, Math.min(t.maxHp, t.hp + d)) });
  }

  handle(uid, msg) {
    if (!this.online.has(uid) || !msg || typeof msg !== 'object') return; if (msg.op === 'cursor') return this.cursor(uid, msg);
    const fn = Object.hasOwn(OPS, msg.op) ? OPS[msg.op] : null;
    try { need(fn, 'Unknown action.'); fn.call(this, uid, msg); this.save(); }
    catch (e) { if (!(e instanceof Oops) && !/roll|dice/i.test(e.message)) console.error(e); this.send(uid, { t: 'error', text: e instanceof Oops || /roll|dice/i.test(e.message) ? e.message : 'That didn’t work.' }); }
  }
  scene(id) { need(typeof id === 'string' && Object.hasOwn(this.s.scenes, id), 'That map is gone.'); return this.s.scenes[id]; }
  buildScene(uid, id) { need(this.canBuild(uid), 'Only the gamemaster can edit the map.'); const s = this.scene(id); need(this.isGM(uid) || s.id === this.s.active); return s; }
  token(scene, id, uid) { need(typeof id === 'string' && Object.hasOwn(scene.tokens, id), 'That token is gone.'); const t = scene.tokens[id]; need(this.isGM(uid) || (t.owner === uid && scene.id === this.s.active), 'That token isn’t yours.'); return t; }
  layer(s, id) { const l = s.levels.find(x => x.id === id); need(l, 'That layer is gone.'); return l; }
  buildLayer(uid, m) { const s = this.buildScene(uid, m.scene), l = this.layer(s, m.level ?? this.ground(s).id); need(this.layersFor(s, uid).includes(l)); return [s, l]; }
  gm(uid) { need(this.isGM(uid), 'Only the gamemaster can do that.'); }
}

const cleanProp = (p, s) => ({ art: cleanArt(p.art) ?? 'p:crate', x: half(p.x, -20, s.w + 20), y: half(p.y, -20, s.h + 20), w: half(p.w, .5, 40), h: half(p.h, .5, 40), rot: int(p.rot ?? 0, -360, 360) % 360 });
// Weapons from the list become usable strikes; everything else goes in the pack.
function receive(c, { name, qty, bulk }) { if (Object.hasOwn(WEAPONS, name) && c.weapons.length + qty <= 20) { for (let i = 0; i < qty; i++) c.weapons.push({ base: name, name: '', potency: 0, striking: 0, bonus: 0 }); return; } const g = c.gear.find(x => x.name === name && x.bulk === bulk); if (g) g.qty += qty; else c.gear.push({ name, qty, bulk }); }
const cellKeys = (cells, s) => { need(cells && typeof cells === 'object'); const e = Object.entries(cells); need(e.length <= 60000, 'That is too much at once.'); return e.filter(([k]) => inside(k, s.w, s.h)); };
function resize(s, left, top, w, h) { // moves everything when squares are added or removed on the left or top
  const re = o => Object.fromEntries(Object.entries(o).map(([k, v]) => { const [x, y] = k.split(',').map(Number); return [x + left, y + top, v]; }).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h).map(([x, y, v]) => [`${x},${y}`, v]));
  s.w = w; s.h = h; for (const id in s.marks) s.marks[id] = re(s.marks[id]);
  for (const l of s.levels) { l.tiles = re(l.tiles); l.fog.cells = re(l.fog.cells); for (const p of l.props) { p.x += left; p.y += top; } l.props = l.props.filter(p => p.x + p.w > 0 && p.y + p.h > 0 && p.x < w && p.y < h); }
  for (const t of [...Object.values(s.tokens), ...(s.start ? [s.start] : [])]) { t.x += left; t.y += top; delete t.plan; place(t, s); }
}
const place = (t, s) => { t.x = int(t.x ?? 0, 0, s.w - 1); t.y = int(t.y ?? 0, 0, s.h - 1); };

const OPS = {
  // ----- Room -----
  'room.edit'(uid, m) { this.gm(uid); if (m.name !== undefined) this.s.name = str(m.name, 60) || this.s.name; if (m.openBuild !== undefined) this.s.openBuild = !!m.openBuild; if (m.freeMove !== undefined) this.s.freeMove = !!m.freeMove; this.each(() => ({ t: 'room', name: this.s.name, openBuild: this.s.openBuild, freeMove: !!this.s.freeMove })); if (m.freeMove !== undefined) this.pushScene(this.s.scenes[this.s.active]); },
  'gm.give'(uid, m) { need(uid === this.s.hostId || this.isGM(uid), 'Only the host or gamemaster can do that.'); need(Object.hasOwn(this.s.members, m.to), 'They are not in this room.'); const old = this.s.gmId; this.s.gmId = m.to; for (const x of Object.values(this.s.scenes)) for (const t of Object.values(x.tokens)) if (t.owner === m.to && !t.charId) this.dropToken(x, t.id); if (this.online.has(old)) this.appear(old); for (const u of this.online) this.welcome(u); this.log({ kind: 'note', text: `${this.s.members[m.to].name} is now the gamemaster.` }); },
  'member.kick'(uid, m) {
    this.gm(uid); need(Object.hasOwn(this.s.members, m.id) && m.id !== this.s.hostId && m.id !== uid, 'You can’t remove that person.');
    for (const s of Object.values(this.s.scenes)) { for (const t of Object.values(s.tokens)) if (t.owner === m.id) this.dropToken(s, t.id); this.pushTokens(s); }
    (this.s.banned ??= []).push(m.id); delete this.s.members[m.id]; this.send(m.id, { t: 'refused', text: 'The gamemaster removed you from this room.' }); this.online.delete(m.id); this.members();
  },

  // ----- Characters -----
  'char.bring'(uid, m) { need(/^[\w-]{6,40}$/.test(m.id ?? '') && JSON.stringify(m.data ?? '').length < 100_000, 'That character could not be read.'); const data = normalize(m.data), plain = Object.values(this.s.scenes).flatMap(s => Object.values(s.tokens)).find(t => t.owner === uid && !t.charId && t.custom);
    if (!data.icon && plain) { data.icon = { art: plain.art, shape: cleanShape(plain.shape), scale: cleanScale(plain.scale) }; data.updated = Math.max(Date.now(), data.updated + 1); } // keep the look chosen before bringing a character
    this.s.members[uid].char = { id: m.id, data }; if (this.isGM(uid)) this.syncChar(uid); else this.appear(uid); this.settle(uid); this.members(); this.pushChar(uid);
  },
  'item.give'(uid, m) {
    this.gm(uid); need(Array.isArray(m.ids)); const i = m.item ?? {}, bulk = Number(i.bulk ?? 0), item = { name: str(i.name, 60), qty: int(i.qty ?? 1, 1, 9999), bulk: bulk >= 0 && bulk <= 50 ? Math.round(bulk * 10) / 10 : 0 }, names = []; need(item.name, 'Give the item a name.');
    for (const id of new Set(m.ids)) { const x = Object.hasOwn(this.s.members, id) && this.s.members[id]; if (!x?.char) continue; need(x.char.data.gear.length < 100, `${x.char.data.name || x.name} can’t carry another kind of item.`); x.awards = [...(x.awards ?? []), { id: newId(), char: x.char.id, hero: 0, xp: 0, item }].slice(-30); this.settle(id); names.push(x.char.data.name || x.name); }
    need(names.length, 'Nobody there has brought a character yet.'); this.log({ kind: 'note', text: `${new Intl.ListFormat('en').format(names)} ${names.length > 1 ? 'each receive' : 'receives'} ${item.name}${item.qty > 1 ? ` × ${item.qty}` : ''}.` });
  },
  award(uid, m) {
    this.gm(uid); need(Array.isArray(m.ids)); const hero = int(m.hero ?? 0, -3, 3), xp = int(m.xp ?? 0, -100000, 100000), names = []; need(hero || xp, 'Enter an amount first.');
    const ready = [...new Set(m.ids)].filter(id => Object.hasOwn(this.s.members, id) && this.s.members[id].char); need(ready.length, 'Nobody there has brought a character yet.');
    for (const id of ready) { const x = this.s.members[id], c = x.char.data; if (!xp && (hero > 0 ? c.hero >= 3 : c.hero <= 0)) continue; x.awards = [...(x.awards ?? []), { id: newId(), char: x.char.id, hero, xp }].slice(-30); this.settle(id); names.push(c.name || x.name); }
    need(names.length, hero > 0 ? 'They already have 3 Hero Points, the most anyone can hold.' : 'They have no Hero Points to lose.'); this.members();
    const verb = n => (n > 0 ? 'gain' : 'lose') + (names.length > 1 ? '' : 's'), say = (n, what) => n && `${xp && hero && n === hero && xp > 0 === hero > 0 ? '' : `${verb(n)} `}${Math.abs(n).toLocaleString('en')} ${what}`;
    this.log({ kind: 'note', text: `${new Intl.ListFormat('en').format(names)} ${[say(xp, 'XP'), say(hero, Math.abs(hero) > 1 ? 'Hero Points' : 'Hero Point')].filter(Boolean).join(' and ')}.` });
  },
  'char.edit'(uid, m) { // the gamemaster may adjust anyone's hit points and conditions; players send their whole sheet
    const to = m.uid ?? uid; need(to === uid || this.isGM(uid)); const ch = this.s.members[to]?.char; need(ch, 'No character there.');
    this.editChar(to, c => { if (to === uid && m.data) Object.assign(c, normalize(m.data)); else { if (m.hp !== undefined) c.hp = int(m.hp, 0, derive(c).hpMax); if (m.hero !== undefined) c.hero = int(m.hero, 0, 3); if (m.xp !== undefined) c.xp = int(m.xp, 0, 1e6); if (m.conditions) c.conditions = cleanConditions(m.conditions); } }); this.settle(to); this.members();
  },
  'token.mine'(uid, m) {
    const s = this.scene(this.s.active), ch = this.s.members[uid].char; need(ch, 'Bring a character into the room first.'); let old = null;
    for (const x of Object.values(this.s.scenes)) for (const t of Object.values(x.tokens)) if (t.owner === uid) { old ??= t; delete x.tokens[t.id]; if (x !== s) this.pushTokens(x); }
    const lv = this.layersFor(s, uid).some(l => l.id === m.level) && (this.isGM(uid) || m.level === old?.level || !old) ? m.level : old?.level && s.levels.some(l => l.id === old.level) ? old.level : this.ground(s).id;
    const t = { id: old?.id ?? newId(), name: ch.data.name, x: m.x, y: m.y, level: lv, size: 1, art: ch.data.portrait ?? 't:knight', color: this.s.members[uid].color, owner: uid, charId: ch.id, hidden: false, conditions: {} };
    place(t, s); s.tokens[t.id] = t; this.syncChar(uid);
  },

  // ----- Maps -----
  'scene.add'(uid, m) {
    this.gm(uid); need(Object.keys(this.s.scenes).length < 30, 'This room has 30 maps. Delete one first.');
    const s = m.data ? cleanScene(m.data) : sceneFrom((Object.hasOwn(TEMPLATES, m.template) ? TEMPLATES[m.template] : TEMPLATES.blank).build()); if (m.name) s.name = str(m.name, 60);
    this.s.scenes[s.id] = s; this.pushScenes(); this.send(uid, { t: 'scene', scene: this.sceneView(s, uid), look: true });
  },
  'scene.edit'(uid, m) { this.gm(uid); const s = this.scene(m.scene); if (m.name !== undefined) s.name = str(m.name, 60) || s.name; if (m.start) { const st = { x: m.start.x, y: m.start.y, level: this.layer(s, m.start.level).id }; place(st, s); s.start = st; } this.pushScene(s); this.pushScenes(); },
  'scene.grow'(uid, m) { // positive adds squares on that side, negative trims them
    const s = this.buildScene(uid, m.scene), n = k => int(m[k] ?? 0, -MAX_SIDE, MAX_SIDE), [l, r, t, b] = ['left', 'right', 'top', 'bottom'].map(n);
    if (Math.min(l, r, t, b) < 0) this.gm(uid); const w = s.w + l + r, h = s.h + t + b; need(w >= 5 && h >= 5, 'A map needs at least 5 squares each way.'); need(w <= MAX_SIDE && h <= MAX_SIDE, `Maps can be up to ${MAX_SIDE} squares each way.`);
    resize(s, l, t, w, h); this.pushScene(s, { shift: [l, t] }); this.pushScenes();
  },
  'scene.look'(uid, m) { this.gm(uid); this.send(uid, { t: 'scene', scene: this.sceneView(this.scene(m.scene), uid), look: true }); },
  'scene.show'(uid, m) { this.gm(uid); const s = this.scene(m.scene); this.s.active = s.id; for (const id of Object.keys(this.s.members)) this.appear(id); this.pushScenes(); this.watch(s, u => ({ t: 'scene', scene: this.sceneView(s, u), look: true })); this.pushInit(); },
  'scene.gather'(uid) { this.gm(uid); const s = this.scene(this.s.active); for (const x of Object.values(this.s.scenes)) for (const t of Object.values(x.tokens)) if (t.owner && t.owner !== this.s.gmId && x === s) { t.x = -9; t.y = -9; } for (const t of Object.values(s.tokens)) if (t.owner && t.x === -9) Object.assign(t, this.openSpot(s)); for (const id of Object.keys(this.s.members)) this.appear(id); this.pushTokens(s); },
  'scene.del'(uid, m) { this.gm(uid); const s = this.scene(m.scene); need(s.id !== this.s.active, 'Players are on this map. Show them another one first.'); for (const id of Object.keys(s.tokens)) this.dropToken(s, id); delete this.s.scenes[s.id]; this.pushScenes(); this.pushInit(); },

  // ----- Layers -----
  'layer.add'(uid, m) { this.gm(uid); const s = this.scene(m.scene); need(s.levels.length < MAX_LAYERS, `Maps can have ${MAX_LAYERS} layers.`); const z = m.below ? s.levels[0].z - 1 : s.levels.at(-1).z + 1, l = newLayer(z, { base: z < 0 ? 'rock' : null, open: m.open !== false, name: z < -1 ? `Tunnels, depth ${-z}` : z > 0 && m.open === false ? `Floor ${z + 1}` : z > 1 ? `Cliff top, height ${z}` : undefined }); if (z < 0) s.levels.unshift(l); else s.levels.push(l); this.pushScene(s); this.send(uid, { t: 'layer', scene: s.id, level: l.id }); },
  'layer.edit'(uid, m) { this.gm(uid); const s = this.scene(m.scene), l = this.layer(s, m.level); if (m.name !== undefined) l.name = str(m.name, 40) || l.name; if (m.open !== undefined) l.open = l.z > 0 && !!m.open; if (m.base !== undefined) { need(m.base === null || TERRAINS.includes(m.base), 'Unknown terrain.'); l.base = m.base; } if (m.bg !== undefined) l.bg = cleanArt(m.bg); this.pushScene(s); },
  'layer.del'(uid, m) { this.gm(uid); const s = this.scene(m.scene), l = this.layer(s, m.level); need(l.z !== 0, 'The ground layer has to stay.'); const g = this.ground(s); if (s.marks) delete s.marks[l.id]; s.levels = s.levels.filter(x => x !== l); for (const x of s.levels) { if (l.z > 0 && x.z > l.z) x.z--; if (l.z < 0 && x.z < l.z) x.z++; for (const p of x.props) if (p.link === l.id) delete p.link; } for (const t of [...Object.values(s.tokens), ...(s.start ? [s.start] : [])]) if (t.level === l.id) t.level = g.id; this.pushScene(s); this.pushInit(); },

  'tiles.set'(uid, m) {
    const [s, l] = this.buildLayer(uid, m), cells = {}, can = this.isGM(uid) || !s.fogOn;
    for (const [k, v] of cellKeys(m.cells, s)) { if (!can && !fogOpen(l.fog, k)) continue; if (v === null) delete l.tiles[k]; else { need(TERRAINS.includes(v), 'Unknown terrain.'); l.tiles[k] = v; } cells[k] = v; }
    this.watch(s, u => !this.layersFor(s, u).includes(l) ? null : ({ t: 'tiles', scene: s.id, level: l.id, cells: this.isGM(u) || !s.fogOn ? cells : Object.fromEntries(Object.entries(cells).filter(([k]) => fogOpen(l.fog, k))) }));
    if (l.z > 0) this.pushTokens(s);
  },
  'prop.add'(uid, m) { const [s, l] = this.buildLayer(uid, m); need(s.levels.reduce((n, x) => n + x.props.length, 0) < 2000, 'This map has 2,000 objects. Remove some first.'); const id = /^[a-z0-9]{6,12}$/.test(m.prop?.id ?? '') && !l.props.some(p => p.id === m.prop.id) ? m.prop.id : newId(), p = { id, ...cleanProp(m.prop ?? {}, s) }; if (s.levels.some(x => x.id === m.prop?.link)) p.link = m.prop.link; l.props.push(p); this.pushProps(s, l); },
  'prop.edit'(uid, m) { const [s, l] = this.buildLayer(uid, m), p = l.props.find(x => x.id === m.id); need(p, 'That object is gone.'); need(this.sees(s, uid, l, p.x, p.y, p.w, p.h)); Object.assign(p, cleanProp({ ...p, ...m.set }, s)); if (m.top) { l.props.splice(l.props.indexOf(p), 1); l.props.push(p); } this.pushProps(s, l); },
  'prop.del'(uid, m) { const [s, l] = this.buildLayer(uid, m), i = l.props.findIndex(x => x.id === m.id); need(i >= 0, 'That object is gone.'); const p = l.props[i]; need(this.sees(s, uid, l, p.x, p.y, p.w, p.h)); l.props.splice(i, 1); this.pushProps(s, l); },
  'prop.link'(uid, m) { // makes an object a way between layers, and puts the matching end on the other layer
    this.gm(uid); const [s, l] = this.buildLayer(uid, m), p = l.props.find(x => x.id === m.id); need(p, 'That object is gone.');
    if (!m.to) { delete p.link; return this.pushProps(s, l); } const to = this.layer(s, m.to); need(to !== l, 'Pick a different layer.'); p.link = to.id;
    if (!wayBack(to, l, p)) { to.props.push({ id: newId(), art: p.art, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, link: l.id }); this.pushProps(s, to); } this.pushProps(s, l);
  },
  'fog.set'(uid, m) {
    this.gm(uid); const s = this.scene(m.scene);
    if (m.on !== undefined || m.all !== undefined) { if (m.on !== undefined) s.fogOn = !!m.on; if (m.all !== undefined) this.layer(s, m.level).fog = { all: !!m.all, cells: {} }; this.pushScene(s); return this.pushInit(); }
    const l = this.layer(s, m.level), cells = {}, tiles = {}; for (const [k, v] of cellKeys(m.cells, s)) { if (!!v !== l.fog.all) l.fog.cells[k] = 1; else delete l.fog.cells[k]; cells[k] = v ? 1 : 0; if (v && l.tiles[k]) tiles[k] = l.tiles[k]; }
    this.watch(s, u => this.layersFor(s, u).includes(l) ? { t: 'fog', scene: s.id, level: l.id, cells, tiles } : null); this.pushProps(s, l); this.pushTokens(s); if (s.marks) this.pushMarks(s); this.pushInit();
  },

  // ----- Tokens -----
  'token.add'(uid, m) {
    this.gm(uid); const s = this.scene(m.scene), t = m.token ?? {}; need(Object.keys(s.tokens).length < 200, 'This map has 200 tokens.');
    const n = blankToken({ ...t, level: t.level ?? 1 }), stats = n.level; n.rank = stats; n.level = this.layer(s, m.level ?? this.ground(s).id).id;
    const same = Object.values(s.tokens).filter(x => x.name.replace(/ \d+$/, '') === n.name).length; if (same) n.name += ` ${same + 1}`;
    place(n, s); s.tokens[n.id] = n; if (t.set) editToken(n, t.set); this.pushTokens(s);
  },
  'token.move'(uid, m) { const s = this.scene(m.scene), t = this.token(s, m.id, uid); t.x = m.x; t.y = m.y; delete t.plan; place(t, s); this.pushTokens(s); },
  'token.plan'(uid, m) { const s = this.scene(m.scene), t = this.token(s, m.id, uid); if (m.off) delete t.plan; else { const p = { x: m.x, y: m.y }; place(p, s); if (p.x === t.x && p.y === t.y) delete t.plan; else t.plan = p; } this.pushTokens(s); },
  'mark.set'(uid, m) { // anyone can highlight squares they can see; only the gamemaster clears someone else’s
    const s = this.scene(m.scene), l = this.layer(s, m.level); need(this.isGM(uid) || s.id === this.s.active); const c = ((s.marks ??= {})[l.id] ??= {});
    for (const [k, v] of cellKeys(m.cells, s)) { const [x, y] = k.split(',').map(Number); if (!this.sees(s, uid, l, x, y)) continue; if (v) { if (c[k] || Object.keys(c).length < 5000) c[k] = uid; } else if (c[k] === uid || this.isGM(uid)) delete c[k]; } this.pushMarks(s);
  },
  'mark.clear'(uid, m) { const s = this.scene(m.scene); need(this.isGM(uid) || s.id === this.s.active); const all = m.all && this.isGM(uid); for (const c of Object.values(s.marks ?? {})) for (const k of Object.keys(c)) if (all || c[k] === uid) delete c[k]; this.pushMarks(s); },
  'token.level'(uid, m) { // the gamemaster moves anyone; players need stairs, a ladder or similar underfoot
    const s = this.scene(m.scene), t = this.token(s, m.id, uid), from = this.layer(s, t.level), to = this.layer(s, m.to), under = from.props.find(p => p.link === to.id && p.x < t.x + t.size && p.y < t.y + t.size && p.x + p.w > t.x && p.y + p.h > t.y);
    need(this.isGM(uid) || this.s.freeMove || (under && this.sees(s, uid, from, under.x, under.y, under.w, under.h)), 'Stand on stairs, a ladder or an opening to change layers.');
    const end = under && wayBack(to, from, under); t.level = to.id; delete t.plan; if (end) { t.x = Math.floor(end.x); t.y = Math.floor(end.y); place(t, s); } this.pushTokens(s);
  },
  'token.look'(uid, m) { // players change their own icon freely; the gamemaster can change any
    const s = this.scene(m.scene), t = this.token(s, m.id, uid), set = m.set ?? {}, mix = was => ({ art: set.art === undefined ? was.art ?? null : cleanArt(set.art), shape: cleanShape(set.shape ?? was.shape), scale: cleanScale(set.scale ?? was.scale) });
    if (t.charId) return this.editChar(t.owner, c => { c.icon = mix(c.icon ?? {}); });
    const n = mix(t); Object.assign(t, n, { art: n.art ?? (t.owner ? 't:knight' : t.art), custom: true }); this.pushTokens(s);
  },
  'token.edit'(uid, m) {
    const s = this.scene(m.scene), t = this.token(s, m.id, uid), set = m.set ?? {};
    if (set.hp !== undefined || set.conditions) this.vitals(s, t, { hp: set.hp !== undefined ? int(set.hp, 0, t.maxHp) : undefined, conditions: set.conditions ? cleanConditions(set.conditions) : undefined });
    if (this.isGM(uid)) { const { hp, conditions, ...rest } = set; editToken(t, rest); } this.pushTokens(s);
  },
  'token.del'(uid, m) { const s = this.scene(m.scene), t = this.token(s, m.id, uid); this.dropToken(s, t.id); this.pushTokens(s); this.pushInit(); },
  'token.damage'(uid, m) { this.gm(uid); const s = this.scene(m.scene), d = int(m.delta, -9999, 9999); need(Array.isArray(m.ids)); for (const id of m.ids.slice(0, 50)) { const t = this.token(s, id, uid); this.damage(s, t, d); this.log({ kind: 'note', text: d < 0 ? `${t.name} takes ${-d} damage.` : `${t.name} regains ${d} Hit Points.`, secret: t.hidden ? 'gm' : undefined }); } },
  ping(uid, m) { const s = this.scene(this.s.active), me = this.s.members[uid]; const p = { t: 'ping', x: Number(m.x) || 0, y: Number(m.y) || 0, name: me.name, color: me.color }; this.watch(s, () => p); },

  // ----- Dice and talk -----
  chat(uid, m) {
    const text = String(m.text ?? '').trim().slice(0, 2000); if (!text) return;
    const r = /^\/(r|roll|gmr|gmroll)\s+([^#]+)(?:#(.*))?$/is.exec(text);
    if (r) return OPS.roll.call(this, uid, { expr: r[2], label: r[3], secret: r[1].toLowerCase().startsWith('gm') });
    const w = /^\/gm\s+(.+)$/is.exec(text);
    this.log({ kind: 'chat', by: uid, name: this.s.members[uid].name, text: w ? w[1] : text, secret: w ? 'gm' : undefined });
  },
  roll(uid, m) {
    const res = roll(m.expr, this.rng), me = this.s.members[uid], e = { kind: 'roll', by: uid, name: str(m.as, 60) || me.name, label: str(m.label, 80), expr: res.expr, terms: res.terms, total: res.total, natural: res.natural };
    if (m.double) { e.doubled = true; e.total *= 2; if (m.extra) { const x = roll(m.extra, this.rng); e.expr = `2 × (${res.expr}) + ${x.expr}`; e.terms.push(...x.terms); e.total += x.total; } else e.expr = `2 × (${res.expr})`; }
    if (m.type === 'damage' || m.type === 'heal') { e.type = m.type; e.total = Math.max(m.type === 'damage' ? 1 : 0, e.total); }
    if (typeof m.dc === 'number') { e.dc = int(m.dc, 0, 100); e.dcOpen = true; }
    else if (m.target) {
      const s = this.isGM(uid) && Object.hasOwn(this.s.scenes, m.scene ?? '') ? this.s.scenes[m.scene] : this.scene(this.s.active), t = Object.hasOwn(s.tokens, m.target) ? s.tokens[m.target] : null;
      need(t && this.tokenVisible(s, t, uid), 'Your target is gone. Pick another.');
      e.target = t.name; e.targetId = t.id;
      if (!m.type) e.dc = t.charId ? t.ac : t.ac - acPenalty(t.conditions); // a character's AC already counts conditions
    }
    if (e.dc !== undefined && res.natural !== null) e.degree = degree(e.total, e.dc, res.natural);
    if (m.secret) e.secret = this.isGM(uid) ? 'gm' : m.secret === 'blind' ? 'blind' : 'gm';
    this.log(e);
  },

  // ----- Encounter mode -----
  'init.add'(uid, m) {
    const s = this.scene(m.scene ?? this.s.active), i = this.s.init; need(Array.isArray(m.ids));
    for (const id of m.ids.slice(0, 60)) { const t = this.token(s, id, uid); if (i.entries.some(e => e.id === id)) continue; const bonus = t.charId ? t.perception ?? 0 : (t.perception ?? 0) - Math.max(t.conditions.frightened ?? 0, t.conditions.sickened ?? 0), r = roll(`1d20${bonus < 0 ? '-' : '+'}${Math.abs(bonus)}`, this.rng); i.entries.push({ id, name: t.name, score: r.total, npc: !t.owner }); this.log({ kind: 'roll', by: uid, name: t.name, label: 'Initiative', expr: r.expr, terms: r.terms, total: r.total, natural: r.natural, secret: t.hidden || !this.tokenVisibleToPlayers(s, t) ? 'gm' : undefined }); }
    this.sortInit(); this.pushInit();
  },
  'init.set'(uid, m) { this.gm(uid); const e = this.s.init.entries.find(x => x.id === m.id); need(e, 'They are not in this fight.'); e.score = int(m.score, -20, 100); this.sortInit(); this.pushInit(); },
  'init.remove'(uid, m) { this.gm(uid); this.dropInit(m.id); this.pushInit(); },
  'init.next'(uid) {
    const i = this.s.init; need(i.entries.length, 'Add someone to the fight first.');
    const cur = i.entries.findIndex(e => e.id === i.current), tok = id => { for (const s of Object.values(this.s.scenes)) if (s.tokens[id]) return [s, s.tokens[id]]; return []; };
    if (!i.on) { this.gm(uid); Object.assign(i, { on: true, round: 1, current: i.entries[0].id }); }
    else {
      const [s, t] = tok(i.current); need(this.isGM(uid) || t?.owner === uid, 'It isn’t your turn.');
      if (t?.conditions.frightened) { const c = { ...t.conditions }; if (--c.frightened <= 0) delete c.frightened; this.vitals(s, t, { conditions: c }); }
      const n = (cur + 1) % i.entries.length; if (n === 0) i.round++; i.current = i.entries[n].id;
    }
    this.pushInit();
  },
  'init.end'(uid) { this.gm(uid); this.s.init = { on: false, round: 0, current: null, entries: [] }; this.pushInit(); },
};
Object.assign(Room.prototype, {
  sortInit() { this.s.init.entries.sort((a, b) => b.score - a.score || b.npc - a.npc); }, // creatures act first on a tie
  dropInit(id) { const i = this.s.init, n = i.entries.findIndex(e => e.id === id); if (n < 0) return; i.entries.splice(n, 1); if (i.current === id) { if (n >= i.entries.length && i.entries.length) i.round++; i.current = i.entries[n % (i.entries.length || 1)]?.id ?? null; } if (!i.entries.length) Object.assign(i, { on: false, round: 0, current: null }); },
  dropToken(s, id) { delete s.tokens[id]; this.dropInit(id); },
  tokenVisibleToPlayers(s, t) { return s.id === this.s.active && this.tokenVisible(s, t, '\0nobody'); },
});
const wayBack = (to, from, near) => to.props.filter(p => p.link === from.id).map(p => [Math.hypot(p.x - near.x, p.y - near.y), p]).filter(([d]) => d < 8).sort((a, b) => a[0] - b[0])[0]?.[1];
function editToken(t, set) {
  const text = { name: 60, notes: 2000, damage: 40 }, nums = { maxHp: [0, 9999], hp: [0, 9999], ac: [0, 80], perception: [-10, 60], attack: [-10, 60], save: [-10, 60], rank: [-1, 30], speed: [0, 200] };
  const locked = t.owner ? ['name', 'maxHp', 'hp', 'ac', 'perception'] : [];
  for (const [k, v] of Object.entries(set)) {
    if (locked.includes(k)) continue;
    if (Object.hasOwn(text, k)) t[k] = str(v, text[k]) || (k === 'name' ? t.name : ''); else if (Object.hasOwn(nums, k)) t[k] = int(v, ...nums[k]);
    else if (k === 'hidden') t.hidden = !!v; else if (k === 'size' && [1, 2, 3, 4].includes(v)) t.size = v; else if (k === 'shape') t.shape = cleanShape(v); else if (k === 'scale') t.scale = cleanScale(v); else if (k === 'art') t.art = cleanArt(v) ?? t.art;
  }
  if (t.hp > t.maxHp) t.hp = t.maxHp;
}

