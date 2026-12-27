// Room connections. The host's browser runs the room; everyone else connects straight to it over WebRTC.
// A public PeerJS broker only introduces the browsers to each other; it never sees what happens in the room.
import { Room, upgradeScene } from './shared/engine.js';
import * as store from './store.js';
import { profile } from './store.js';

const PREFIX = 'waymeet-1-', BEAT = 5000, LOST = 25000, ROOM_ASSETS = 300 * 1024 * 1024;
const pack = m => JSON.stringify(m), unpack = s => { try { return typeof s === 'string' ? JSON.parse(s) : null; } catch { return null; } };
const makePeer = id => new window.Peer(id, { debug: 0 });

// Both kinds return { send(op), shareAsset(id), onAsset, close, host }
export async function openRoom(code, on) {
  const mine = (await store.all('rooms')).find(r => r.code === code);
  return mine ? host(mine, on) : join(code, on);
}

// A saved map opened on its own: the same engine and tools, with no players and no network.
export async function openMap(id, on) {
  const row = await store.get('maps', id); if (!row) { on.fatal('That map isn’t in this browser.'); return { send() {}, close() {} }; }
  let release; const held = await new Promise(r => navigator.locks.request(`map-${id}`, { ifAvailable: true }, l => { r(!!l); return l && new Promise(x => release = x); }));
  if (!held) { on.fatal('This map is already open in another tab.'); return { send() {}, close() {} }; }
  const scene = upgradeScene(row.scene), state = { solo: true, code: null, name: scene.name, hostId: 'me', gmId: 'me', members: { me: { name: profile.name, color: '#d1432b', char: null } }, scenes: { [scene.id]: scene }, active: scene.id, init: { on: false, round: 0, current: null, entries: [] }, log: [] };
  let dirty = false, closed = false, saving = Promise.resolve();
  const flush = () => { if (dirty) { dirty = false; const snap = structuredClone(scene); saving = saving.then(() => store.saveMap(snap, id)).then(() => { if (!dirty && !closed) on.status('live', 'Saved'); }).catch(() => on.status('unsaved', 'This browser is out of storage. Export the map, then free some space.')); } return saving; };
  const room = new Room(state, { save: () => { dirty = true; on.status('connecting', 'Saving…'); }, send: (uid, m) => { const copy = structuredClone(m); queueMicrotask(() => !closed && on.message(copy)); } });
  const timer = setInterval(flush, 800), hide = () => flush(); addEventListener('pagehide', hide); document.addEventListener('visibilitychange', hide);
  room.join('me', profile.name || 'You');
  return { host: true, send: m => room.handle('me', structuredClone(m)), shareAsset() {}, wantAsset: async a => { const x = await store.get('assets', a); if (x) on.asset(x.id, x.data); }, async close() { closed = true; clearInterval(timer); removeEventListener('pagehide', hide); document.removeEventListener('visibilitychange', hide); await flush(); release(); } };
}

async function host(state, on) {
  let release; const held = await new Promise(r => navigator.locks.request(`room-${state.code}`, { ifAvailable: true }, l => { r(!!l); return l && new Promise(x => release = x); }));
  if (!held) { on.fatal('This room is already open in another tab.'); return { send() {}, close() {}, host: true }; }
  const me = state.hostId, conns = new Map(); let dirty = false, closed = false, peer, saving = Promise.resolve();
  const flush = () => { if (dirty) { dirty = false; const snap = structuredClone(state); saving = saving.then(() => store.put('rooms', snap)).catch(() => on.status('unsaved', 'This browser is out of storage. Export the room, then free some space.')); } return saving; };
  const room = new Room(state, {
    save: () => { dirty = true; },
    send: (uid, m) => { if (uid === me) { const copy = structuredClone(m); queueMicrotask(() => !closed && on.message(copy)); } else for (const c of conns.get(uid) ?? []) if (c.open) c.send(pack(m)); },
  });
  const timer = setInterval(flush, 1000), hide = () => flush(); addEventListener('pagehide', hide); document.addEventListener('visibilitychange', hide);
  let used = (await store.all('assets')).filter(a => a.room === state.id).reduce((n, a) => n + a.data.byteLength, 0);

  const wanted = new Map(); // images someone asked for before their owner finished sending them
  function accept(conn) {
    let uid = null, seen = Date.now(), budget = 60, moves = 80, asked = false;
    const beat = setInterval(() => { budget = 60; moves = 80; if (Date.now() - seen > LOST) conn.close(); else if (conn.open) conn.send(pack({ t: 'beat' })); }, BEAT);
    const gone = () => { clearInterval(beat); if (!uid) return; const set = conns.get(uid); set?.delete(conn); if (!set?.size) { conns.delete(uid); room.leave(uid); } uid = null; };
    conn.on('close', gone); conn.on('error', gone); conn.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') conn.close(); });
    conn.on('data', async raw => {
      seen = Date.now();
      if (raw && typeof raw === 'object' && raw.asset) return receive(raw.asset);
      if (typeof raw !== 'string' || raw.length > 6_000_000) return;
      const m = unpack(raw); if (!m) return;
      if (m.t === 'hello' && !asked && typeof m.secret === 'string' && m.secret.length === 64) {
        asked = true; const id = await store.publicId(m.secret); if (closed) return;
        if (id === me) return; uid = id; if (!conns.has(uid)) conns.set(uid, new Set()); conns.get(uid).add(conn); room.join(uid, m.name);
        if (!room.online.has(uid)) { const set = conns.get(uid); setTimeout(() => { set?.delete(conn); conn.close(); }, 1000); }
      } else if (uid && m.t === 'asset') { const a = /^[a-z0-9]{8,40}$/.test(m.id) && await store.get('assets', m.id); if (a && conn.open) conn.send({ asset: { id: a.id, data: a.data } }); else if (!a && typeof m.id === 'string' && wanted.size < 500) wanted.set(m.id, (wanted.get(m.id) ?? new Set()).add(conn)); }
      else if (uid && m.op && m.op !== 'constructor' && (m.op === 'cursor' ? moves-- > 0 : budget-- > 0)) room.handle(uid, m);
    });
    async function receive(a) {
      const data = a.data instanceof ArrayBuffer ? a.data : ArrayBuffer.isView(a.data) ? a.data.buffer.slice(a.data.byteOffset, a.data.byteOffset + a.data.byteLength) : null, mime = data && store.sniff(data);
      if (!uid || !mime || data.byteLength > store.MAX_IMAGE || used + data.byteLength > ROOM_ASSETS || !/^[a-z0-9]{8,40}$/.test(a.id) || await store.get('assets', a.id)) return;
      used += data.byteLength; await store.put('assets', { id: a.id, name: 'Shared image', kind: 'token', mime, w: 1, h: 1, data, created: Date.now(), room: state.id });
      if (!closed) on.asset(a.id, data); for (const c of wanted.get(a.id) ?? []) if (c.open) c.send({ asset: { id: a.id, data } }); wanted.delete(a.id);
    }
  }
  let tries = 0;
  (function listen() {
    if (closed) return; on.status('connecting', 'Opening the room to players…');
    peer = makePeer(PREFIX + state.code);
    peer.on('open', () => { tries = 0; on.status('live', 'Open to players'); });
    peer.on('connection', accept);
    peer.on('disconnected', () => { if (!closed && !peer.destroyed) { on.status('connecting', 'Reconnecting to the lobby…'); setTimeout(() => !closed && !peer.destroyed && peer.reconnect(), 2000); } });
    peer.on('error', e => { if (closed || ['peer-unavailable', 'webrtc'].includes(e.type)) return; on.status('offline', 'Players can’t join right now. Retrying…'); if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type) && !conns.size) { peer.destroy(); setTimeout(listen, Math.min(15000, 2000 * ++tries)); } });
  })();
  room.join(me, profile.name);
  return {
    host: true, send: m => room.handle(me, structuredClone(m)), shareAsset() {}, wantAsset: async id => { const a = await store.get('assets', id); if (a) on.asset(a.id, a.data); },
    async close() { closed = true; clearInterval(timer); removeEventListener('pagehide', hide); document.removeEventListener('visibilitychange', hide); for (const s of conns.values()) for (const c of s) if (c.open) c.send(pack({ t: 'closing' })); await flush(); setTimeout(() => peer?.destroy(), 200); release(); },
  };
}

async function join(code, on) {
  const secret = await store.roomSecret(code), shared = new Set(), waiting = new Set(); let peer, conn, closed = false, seen = 0, tries = 0, timer, stop = false;
  const retry = why => { if (closed || stop || timer) return; conn = null; on.status('offline', why); timer = setTimeout(() => { timer = null; peer?.destroy(); dial(); }, Math.min(10000, 1500 * ++tries)); };
  function dial() {
    if (closed) return; on.status('connecting', 'Finding the host…');
    const p = peer = makePeer(undefined), mineStill = fn => (...a) => { if (p === peer && !closed) fn(...a); };
    p.on('error', mineStill(e => retry(e.type === 'peer-unavailable' ? 'The host doesn’t have this room open. We’ll keep trying.' : 'Connection trouble. Retrying…')));
    p.on('open', mineStill(() => {
      const c = conn = p.connect(PREFIX + code, { reliable: true }); seen = Date.now();
      c.on('open', mineStill(() => { shared.clear(); c.send(pack({ t: 'hello', secret, name: profile.name })); for (const id of waiting) c.send(pack({ t: 'asset', id })); }));
      c.on('close', mineStill(() => retry('Lost the host. Reconnecting…'))); c.on('error', mineStill(() => retry('Couldn’t reach the host. Retrying…')));
      c.on('data', mineStill(raw => {
        seen = Date.now();
        if (raw?.asset) { const d = raw.asset.data, data = d instanceof ArrayBuffer ? d : ArrayBuffer.isView(d) ? d.slice().buffer : null; if (data && waiting.delete(raw.asset.id) && store.sniff(data)) on.asset(raw.asset.id, data); return; }
        const m = unpack(raw); if (!m || m.t === 'beat') return;
        if (m.t === 'refused') { stop = true; on.fatal(m.text); return; }
        if (m.t === 'closing') { on.status('offline', 'The host closed the room. We’ll reconnect when it reopens.'); return; }
        if (m.t === 'welcome') { tries = 0; on.status('live', 'Connected'); }
        on.message(m);
      }));
    }));
  }
  const beat = setInterval(() => { if (conn?.open) conn.send(pack({ t: 'beat' })); if (conn && Date.now() - seen > LOST) { conn.close(); retry('Lost the host. Reconnecting…'); } }, BEAT);
  dial();
  return {
    host: false, send: m => { if (conn?.open) conn.send(pack(m)); else on.message({ t: 'error', text: 'Not connected yet. Try again in a moment.' }); },
    async shareAsset(id) { if (shared.has(id) || !conn?.open) return; const a = await store.get('assets', id); if (a && conn?.open) { shared.add(id); conn.send({ asset: { id, data: a.data } }); } },
    async wantAsset(id) { const a = await store.get('assets', id); if (a) return on.asset(id, a.data); if (!waiting.has(id)) { waiting.add(id); if (conn?.open) conn.send(pack({ t: 'asset', id })); } },
    async close() { closed = true; clearInterval(beat); clearTimeout(timer); peer?.destroy(); },
  };
}
