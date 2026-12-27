// Everything a person owns is saved in this browser: characters, rooms they host, and uploaded images.
import { normalize } from './shared/rules.js';
import { newId, cleanScene, sceneFrom, upgradeScene } from './shared/engine.js';

const open = new Promise((ok, no) => {
  const r = indexedDB.open('waymeet', 2);
  r.onupgradeneeded = () => { for (const s of ['characters', 'rooms', 'assets', 'visited', 'maps']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: s === 'visited' ? 'code' : 'id' }); };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error); r.onblocked = () => dispatchEvent(new Event('waymeet-blocked'));
});
async function tx(store, mode, fn) {
  const db = await open;
  return new Promise((ok, no) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); });
}
export const get = (s, id) => tx(s, 'readonly', o => o.get(id));
export const all = s => tx(s, 'readonly', o => o.getAll());
export const put = (s, v) => tx(s, 'readwrite', o => o.put(v));
export const del = (s, id) => tx(s, 'readwrite', o => o.delete(id));

// Who you are: a private key kept here. Each room sees a different ID made from it.
export const profile = {
  get name() { return localStorage.getItem('name') ?? ''; }, set name(v) { localStorage.setItem('name', v); },
  get key() { let k = localStorage.getItem('key'); if (!k) localStorage.setItem('key', k = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('')); return k; },
};
const sha = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
export const roomSecret = code => sha(`${profile.key}:${code}`);
export const publicId = async secret => (await sha(`id:${secret}`)).slice(0, 20);

export const saveCharacter = (id, data) => put('characters', { id, data: normalize(data) });
export async function newCharacter(data = {}) { const id = newId(); await saveCharacter(id, { ...data, updated: Date.now() }); return id; }

// ----- Saved maps. Each is a full map of its own, separate from any room that uses a copy. -----
export async function saveMap(scene, id = newId()) { await put('maps', { id, name: scene.name, updated: Date.now(), scene }); navigator.storage?.persist?.(); return id; }
export const newMap = (template, name) => { const s = sceneFrom(template.build()); if (name) s.name = name; return saveMap(s); };
export const mapRefs = s => [...s.levels.flatMap(l => [l.bg, ...l.props.map(p => p.art)]), ...Object.values(s.tokens).map(t => t.art)];
export async function exportMap(id) { const m = await get('maps', id); return { waymeet: 'map', v: 2, data: m.scene, assets: await Promise.all((await packAssets(mapRefs(m.scene))).map(async a => ({ ...a, data: await b64(a.data) }))) }; }

// ----- Images -----
export function sniff(buf) { // trust the bytes, not the label; SVG is refused because it can carry scripts
  const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength)), s = String.fromCharCode(...b);
  return b.length < 12 ? null : s.startsWith('\x89PNG') ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : s.startsWith('GIF8') ? 'image/gif' : s.startsWith('RIFF') && s.slice(8) === 'WEBP' ? 'image/webp' : null;
}
export const MAX_IMAGE = 8 * 1024 * 1024;
const EDGE = { token: 1024, prop: 1024, map: 4096 };
const viaTag = async file => { const url = URL.createObjectURL(file), i = new Image(); try { i.src = url; await i.decode(); i.width = i.naturalWidth || 512; i.height = i.naturalHeight || 512; return i; } finally { setTimeout(() => URL.revokeObjectURL(url), 10000); } };
export async function importImage(file, kind) {
  // Anything the browser can show is accepted. It is redrawn as a plain picture, so nothing but pixels is kept or shared.
  const bmp = await createImageBitmap(file).catch(() => viaTag(file)).catch(() => { throw new Error(`This browser can’t open ${file.name} as an image. Try saving it as PNG or JPEG.`); });
  const k = (/svg/.test(file.type) ? EDGE[kind] : Math.min(EDGE[kind], Math.max(bmp.width, bmp.height))) / Math.max(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', .86));
  if (!blob || blob.size > MAX_IMAGE) throw new Error(`${file.name} is too large, even after shrinking it.`);
  const a = { id: newId() + newId(), name: file.name.replace(/\.\w+$/, '').slice(0, 60), kind, mime: blob.type, w: c.width, h: c.height, data: await blob.arrayBuffer(), created: Date.now() };
  await put('assets', a); navigator.storage?.persist?.(); return a;
}
export const myAssets = async () => (await all('assets')).filter(a => !a.room).sort((a, b) => b.created - a.created);

const b64 = buf => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(new Blob([buf])); });
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const packAssets = async refs => (await Promise.all([...new Set(refs)].filter(r => r?.startsWith('a:')).map(r => get('assets', r.slice(2))))).filter(Boolean);
export async function exportCharacter(id) {
  const c = await get('characters', id), as = await packAssets([c.data.portrait, c.data.icon?.art]);
  return { waymeet: 'character', v: 1, data: c.data, assets: await Promise.all(as.map(async a => ({ ...a, data: await b64(a.data) }))) };
}
export async function exportRoom(id) {
  const r = await get('rooms', id), refs = Object.values(r.scenes).flatMap(s => mapRefs(upgradeScene(s))).concat(Object.values(r.members).flatMap(m => [m.char?.data.portrait, m.char?.data.icon?.art]));
  return { waymeet: 'room', v: 1, data: r, assets: await Promise.all((await packAssets(refs)).map(async a => ({ ...a, data: await b64(a.data) }))) };
}
export async function importFile(file) {
  let j; try { j = JSON.parse(await file.text()); } catch { throw new Error('That file isn’t a 2E Online export.'); }
  if (!['character', 'room', 'map'].includes(j?.waymeet) || !j.data) throw new Error('That file isn’t a 2E Online export.');
  for (const a of j.assets ?? []) { const data = unb64(a.data), mime = sniff(data); if (mime && data.byteLength <= MAX_IMAGE && /^[a-z0-9]{8,40}$/.test(a.id) && !await get('assets', a.id)) await put('assets', { id: a.id, name: String(a.name).slice(0, 60), kind: a.kind, mime, w: +a.w || 1, h: +a.h || 1, data, created: Date.now(), room: a.room }); }
  if (j.waymeet === 'character') return { kind: 'character', id: await newCharacter(j.data) };
  if (j.waymeet === 'map') return { kind: 'map', id: await saveMap(cleanScene(j.data)) };
  const r = j.data; if (!r.scenes?.[r.active] || !r.members || !r.init || !/^[A-Z0-9]{8}$/.test(r.code)) throw new Error('That room file is damaged.');
  // Members keep their places; whoever imports the file becomes the host.
  const me = await publicId(await roomSecret(r.code)); if (me !== r.hostId) { r.members[me] = { name: profile.name, color: '#d1432b', char: null }; if (r.gmId === r.hostId) r.gmId = me; r.hostId = me; }
  await put('rooms', r); return { kind: 'room', code: r.code };
}
export async function deleteRoom(id) { for (const a of await all('assets')) if (a.room === id) await del('assets', a.id); await del('rooms', id); }
