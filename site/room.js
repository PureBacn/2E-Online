import { h, $, cap, option, toast, dialog, confirmBox, picker, openFile, saveFile } from './util.js';
import * as store from './store.js';
import { openRoom, openMap } from './net.js';
import { MapView, thumbnail } from './map.js';
import { Images, TERRAIN, PROPS, TOKENS, paintTile } from './art.js';
import { mountSheet, rollCard } from './sheet.js';
import { TEMPLATES } from './shared/maps.js';
import { MAX_SIDE, newRoom, sceneFrom } from './shared/engine.js';
import { CREATURES, CONDITIONS, CLASSES, rulesLink, WEAPONS, ARMOR, SHIELDS, GEAR } from './shared/data.js';
import { npcStats, normalize, conditionPenalty, SHAPES, XP_LEVEL, gridFeet } from './shared/rules.js';
import { plus, signed } from './shared/dice.js';

const ICON = { select: 'M5 3l13 8-6 1.5L9 19z', point: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2', brush: 'M4 20c4 0 6-2 5-5l-1-1c-3 0-3 4-4 6zM10 13L19 3l2 2-9 10', box: 'M4 5h16v14H4z', erase: 'M4 15L13 5l7 6-8 9H8zM9 10l7 6', stamp: 'M12 3l7 12H5zM12 15v6', reveal: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 .1 0', plan: 'M5 19h.01M9 15h.01M13 11h.01M14 4h6v6M20 4l-4 4', mark: 'M4 20h7M14 4l6 6-8 8H8l-3-3z', resize: 'M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6', start: 'M6 21V4M6 4h12l-3 4 3 4H6', cover: 'M3 3l18 18M6 6c-3 2-4 6-4 6s4 7 10 7c2 0 4-.7 5-1.500M10 5c7-1 12 7 12 7l-2 3', undo: 'M8 5L3 10l5 5M3 10h11a6 6 0 0 1 0 12h-3' };
const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[n]); s.append(p); return s; };
export const roomLink = code => `${location.origin}${location.pathname}#/room/${code}`;
export async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Invite link copied.'); } catch { dialog('Invite link', h('input', { value: t, readOnly: true, onfocus: e => e.target.select() })); } }

export function mountRoom(root, code, { mapId } = {}) {
  const solo = !!mapId;
  const R = { you: null, gmId: null, members: [], scenes: [], active: null, scene: null, init: { entries: [] }, log: [], chars: {} };
  const ui = { tab: solo ? 'build' : 'talk', ghost: true, target: null, secret: false, group: 'Terrain', assets: [], ready: false }; let net, sheetView, gmSheet;
  const isGM = () => R.gmId === R.you, canBuild = () => isGM() || R.openBuild, send = m => net?.send(m), me = () => R.members.find(m => m.id === R.you), viewing = m => send({ scene: R.scene.id, level: map.level.id, ...m });
  const images = new Images(id => net?.wantAsset(id), () => map.draw()), readout = h('div.readout', { hidden: true });
  const canvas = h('canvas', { tabIndex: 0, 'aria-label': 'Map. Arrow keys move the selected token.' });
  const map = new MapView(canvas, { images, isGM, canBuild, you: () => R.you, send, select: () => { drawPane(); }, target: () => ui.target, turn: () => R.init.on ? R.init.current : null, readout: t => { readout.textContent = t; readout.hidden = !t; }, changed: () => { drawTools(); drawLayers(); }, ghost: () => ui.ghost, note: t => toast(t, true), resize: by => grow(by), pointer: p => sharePointer(p), color: uid => R.members?.find(m => m.id === uid)?.color ?? '#6b7a7d', escape: () => { setTool('select'); map.pick(null); } });
  const bar = h('header.roombar'), tools = h('nav.tools', { 'aria-label': 'Map tools' }), turns = h('div.turns'), layers = h('div.layers', { role: 'group', 'aria-label': 'Layers' }), tabs = h('div.tabs'), pane = h('div.pane'), status = h('span.status', { role: 'status' }, 'Connecting…');
  root.replaceChildren(h('div.room', bar, tools, h('main.stage', canvas, turns, layers, readout, h('div.zoom', h('button', { 'aria-label': 'Zoom out', onclick: () => map.zoom(1 / 1.3) }, '−'), h('button', { onclick: () => map.fit() }, 'Fit'), h('button', { 'aria-label': 'Zoom in', onclick: () => map.zoom(1.3) }, '+'))), h('aside.panel', tabs, pane)));
  const waiting = t => { if (!ui.ready && !solo) pane.replaceChildren(h('p.hint', t), h('p.hint', 'A room is open while its host has it open in their browser. Leave this page up and you’ll join as soon as they arrive.')); };

  // ----- Pointers: everyone sees where everyone else is pointing -----
  let sentAt = 0, trailing, shown = false; try { ui.share = localStorage.getItem('2e-pointer') !== 'off'; } catch { ui.share = true; }
  const hidePointer = () => { clearTimeout(trailing); trailing = null; if (shown) { shown = false; send({ op: 'cursor', off: true }); } };
  function sharePointer(p) {
    if (solo || !ui.ready || !ui.share || R.members.filter(m => m.online).length < 2) return; const now = performance.now(); clearTimeout(trailing);
    if (now - sentAt < 110) { trailing = setTimeout(() => sharePointer(p), 120); return; } sentAt = now; shown = true; send({ op: 'cursor', scene: R.scene.id, level: map.level.id, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
  }
  canvas.addEventListener('pointerleave', hidePointer);

  // ----- Messages from the room -----
  const on = {
    message(m) {
      if (m.t === 'welcome') { Object.assign(R, m); ui.ready = true; map.setScene(R.scene); if (!solo) store.put('visited', { code: m.code, name: m.name, at: Date.now() }); document.title = `${m.name} · 2E Online`; if (!solo) adoptCharacter(); if (!isGM() && ['foes', 'maps'].includes(ui.tab)) ui.tab = 'talk'; if (!canBuild()) setTool('select'); drawAll(); }
      else if (m.t === 'error') toast(m.text, true);
      else if (!ui.ready) return; // the welcome that follows carries everything
      else if (m.t === 'scene') { if (m.look || m.scene.id === R.scene.id) { R.scene = m.scene; if (solo) { R.name = m.scene.name; document.title = `${R.name} · 2E Online`; } map.setScene(m.scene, m.shift); drawBar(); drawLayers(); drawPane(); } }
      else if (m.t === 'tiles' && m.scene === R.scene.id) map.setTiles(m.level, m.cells);
      else if (m.t === 'fog' && m.scene === R.scene.id) map.setFog(m.level, m.cells, m.tiles);
      else if (m.t === 'layer' && m.scene === R.scene.id) { map.look(m.level); drawPane(); }
      else if (m.t === 'props' && m.scene === R.scene.id) { const l = R.scene.levels.find(x => x.id === m.level); if (l) l.props = m.props; map.keepSel(); map.draw(); if (map.sel?.kind === 'prop') drawPane(); }
      else if (m.t === 'tokens' && m.scene === R.scene.id) { const on = l => l.some(t => t.charId && t.owner === R.you), moved = on(R.scene.tokens) !== on(m.tokens); R.scene.tokens = m.tokens; if (moved && ui.tab === 'sheet') drawPane(true); if (ui.target && !m.tokens.some(t => t.id === ui.target)) ui.target = null; map.keepSel(); map.draw(); if (map.sel?.kind === 'token' && !pane.contains(document.activeElement)) drawPane(); else if (map.sel?.kind === 'token') drawPane(true); }
      else if (m.t === 'scenes') { R.scenes = m.scenes; R.active = m.active; drawBar(); if (ui.tab === 'maps') drawPane(); }
      else if (m.t === 'init') { const was = R.init.current; R.init = m.init; drawTurns(); map.draw(); if (ui.tab === 'party') drawPane(); const t = R.scene.tokens.find(x => x.id === m.init.current); if (m.init.on && m.init.current !== was && t?.owner === R.you) toast('It’s your turn.'); }
      else if (m.t === 'members') { R.members = m.members; R.gmId = m.gmId; drawBar(); if (ui.tab === 'party') drawPane(); }
      else if (m.t === 'room') { R.name = m.name; R.openBuild = m.openBuild; R.freeMove = m.freeMove; if (!canBuild()) setTool('select'); drawAll(); }
      else if (m.t === 'log') { R.log.push(m.entry); if (R.log.length > 300) R.log.shift(); if (ui.tab === 'talk') { const l = pane.querySelector('.log'); if (l) { l.append(logItem(m.entry)); l.scrollTop = 1e9; } } else if (m.entry.kind === 'roll') peek(m.entry); }
      else if (m.t === 'ping') map.ping(m);
      else if (m.t === 'marks' && m.scene === R.scene.id) { R.scene.marks = m.marks; map.draw(); }
      else if (m.t === 'cursor') { const who = R.members.find(x => x.id === m.uid); if (m.off || !who) map.cursors.delete(m.uid); else map.cursors.set(m.uid, { ...m, name: who.name, color: who.color }); map.draw(); }
      else if (m.t === 'char') { const cur = R.chars[m.uid]; if (!m.char) delete R.chars[m.uid]; else if (!cur || cur.id !== m.char.id || m.char.data.updated >= cur.data.updated) { R.chars[m.uid] = m.char; if (m.uid === R.you) keep(m.char); } if (m.uid === R.you) { if (sheetView && cur?.id === m.char?.id) sheetView.redraw(); else if (ui.tab === 'sheet') drawPane(); } if (gmSheet?.uid === m.uid) gmSheet.view.redraw(); if (ui.tab === 'party' && isGM()) drawPane(true); }
    },
    status(kind, text) { status.className = `status ${kind}`; status.textContent = text; if (kind !== 'live') waiting(text); },
    fatal(text) { status.className = 'status offline'; status.textContent = 'Closed'; ui.ready = false; pane.replaceChildren(h('h2', text), h('p', h('a', { href: '#/' }, 'Back to your rooms'))); tabs.replaceChildren(); },
    asset(id, data) { images.arrived(id, data, store.sniff(data)); },
  };
  const keep = async ch => { if (await store.get('characters', ch.id)) store.saveCharacter(ch.id, ch.data); };
  async function adoptCharacter() { const ch = R.chars[R.you]; if (!ch) return; const mine = await store.get('characters', ch.id); if (mine && mine.data.updated > ch.data.updated) bring(mine); else keep(ch); }
  async function bring(row) { await share(row.data.portrait); await share(row.data.icon?.art); send({ op: 'char.bring', id: row.id, data: row.data }); }
  const share = ref => ref?.startsWith('a:') ? net.shareAsset(ref.slice(2)) : null;
  let peekTimer; function peek(e) { $('.tray')?.remove(); const t = h('div.tray', rollCard(e)); root.append(t); clearTimeout(peekTimer); peekTimer = setTimeout(() => t.remove(), 5000); }

  // ----- Frame -----
  function drawAll() { drawBar(); drawTools(); drawLayers(); drawTabs(); drawTurns(); drawPane(); map.draw(); }
  function drawBar() {
    bar.replaceChildren(h('a.brand', { href: '#/', 'aria-label': '2E Online home' }, h('img', { src: 'icon.svg', alt: '' })), h('h1', R.name ?? (solo ? 'Map' : 'Room')), ...(solo && R.you ? [h('button', { onclick: async () => { const r = await hostWith(R.scene); location.hash = `#/room/${r}`; } }, 'Host a room with this map'), h('button', { onclick: async () => saveFile(`${R.name}.2e-online.json`, await store.exportMap(mapId)) }, 'Export')] : []), ...(R.code ? [h('button', { onclick: () => copyText(roomLink(R.code)) }, `Copy invite, ${R.code}`)] : []),
      ...(isGM() && R.scene && !solo ? [h('select', { 'aria-label': 'Map you are viewing', value: R.scene.id, onchange: e => send({ op: 'scene.look', scene: e.target.value }) }, R.scenes.map(s => option(s.id, s.id === R.active ? `${s.name} (players here)` : s.name))), R.scene.id !== R.active && h('button', { onclick: () => viewing({ op: 'scene.show' }) }, 'Bring players here')].filter(Boolean) : []),
      status, solo ? '' : h('span', isGM() ? 'You are the gamemaster' : R.gmId ? `Gamemaster: ${R.members.find(m => m.id === R.gmId)?.name ?? ''}` : ''));
  }
  function setTool(t) { map.tool = t; if (t === 'resize') map.fit(.78); canvas.style.cursor = t === 'select' ? 'default' : 'crosshair'; drawTools(); map.draw(); }
  function drawTools() {
    if (!R.you) return tools.replaceChildren();
    const b = (id, label, tip) => h('button', { 'aria-pressed': map.tool === id, title: tip, onclick: () => { setTool(id); if (['brush', 'box'].includes(id)) { ui.tab = 'build'; ui.group = 'Terrain'; drawTabs(); drawPane(); } if (id === 'stamp') { ui.tab = 'build'; if (ui.group === 'Terrain') ui.group = 'Nature'; drawTabs(); drawPane(); } } }, icon(id), label);
    tools.replaceChildren(b('select', 'Move', 'Select and move. Drag empty ground to pan.'), b('point', 'Measure', 'Drag to measure. Click to point something out.'), ...(solo ? [] : [b('plan', 'Plan', 'Drag a token to show everyone where it might go. It stays put until you confirm.'), b('mark', 'Highlight', 'Highlight squares for everyone. Start on one of yours to remove it. Hold Shift for a rectangle.'), ...(map.tool === 'mark' ? [h('button', { onclick: () => viewing({ op: 'mark.clear' }) }, 'Clear mine'), ...(isGM() ? [h('button', { onclick: () => viewing({ op: 'mark.clear', all: true }) }, 'Clear all')] : [])] : [])]), ...(canBuild() ? [h('hr'), b('brush', 'Paint', 'Paint terrain. Hold Shift for a rectangle.'), b('box', 'Fill box', 'Fill a rectangle with terrain'), b('erase', 'Erase', 'Erase terrain'), b('stamp', 'Objects', 'Place objects. Press R to rotate.')] : []), ...(isGM() ? [h('hr'), b('reveal', 'Reveal', 'Uncover fog for players'), b('cover', 'Cover', 'Cover squares with fog'), b('start', 'Start', 'Click where players should appear'), b('resize', 'Map size', 'Drag any side or corner of the map to expand it')] : []), ...(canBuild() ? [h('hr'), h('button', { disabled: !map.undoStack.length, onclick: () => map.undo() }, icon('undo'), 'Undo')] : []));
  }
  function drawTabs() { tabs.replaceChildren(...[...(solo ? [] : [['talk', 'Talk'], ['party', 'Party'], ['sheet', 'Sheet']]), ...(canBuild() ? [['build', 'Build']] : []), ...(isGM() ? [['foes', 'Foes'], ['maps', solo ? 'Map' : 'Maps']] : [])].map(([id, l]) => h('button', { 'aria-pressed': ui.tab === id, onclick: () => { ui.tab = id; drawTabs(); drawPane(); } }, l))); }
  // Layers run top to bottom, the way they sit in the world.
  function drawLayers() {
    if (!R.scene) return layers.replaceChildren(); const gm = isGM(), can = gm ? R.scene.levels : R.scene.levels.filter(l => R.scene.vantage.includes(l.id));
    if (!gm && can.length < 2) return layers.replaceChildren();
    const party = id => R.scene.tokens.filter(t => t.level === id && t.owner).length;
    layers.replaceChildren(...[gm && h('button.quiet', { title: 'Add a cliff top or floor above', onclick: () => addLayer(false) }, '+ Above'), ...[...can].reverse().map(l => h('button', { 'aria-pressed': map.level.id === l.id, title: l.z > 0 ? l.open ? 'Visible from below' : 'Hidden from below' : l.z < 0 ? 'Underground' : 'Ground level', onclick: () => { map.look(l.id); drawPane(); } }, l.name, party(l.id) > 0 && h('small', `${party(l.id)} here`))), gm && h('button.quiet', { title: 'Add tunnels below', onclick: () => addLayer(true) }, '+ Below'), gm && h('button.quiet', { onclick: editLayer }, 'Layer settings')].filter(Boolean));
  }
  function addLayer(below) {
    if (below) return viewing({ op: 'layer.add', below: true }); const add = open => { viewing({ op: 'layer.add', open }); d.close(); };
    const d = dialog('Add a layer above', [h('p', 'What are you building?'), h('div.choices', h('button', { onclick: () => add(true) }, h('strong', 'Cliff or hill'), h('span', 'Raised ground. Players below can see it, and its edges are drawn as rock faces.')), h('button', { onclick: () => add(false) }, h('strong', 'Upper floor'), h('span', 'A storey, roof or deck. Players see it only when they’re on it.')))]);
  }
  function editLayer() {
    const l = map.level, set = m => send({ op: 'layer.edit', scene: R.scene.id, level: l.id, ...m });
    const d = dialog(l.name, [h('label.field', 'Name', h('input', { value: l.name, maxLength: 40, onchange: e => set({ name: e.target.value }) })), h('label.field', { style: 'margin-top:.7rem' }, 'Fill empty squares with', h('select', { value: l.base ?? '', onchange: e => set({ base: e.target.value || null }) }, option('', l.z > 0 ? 'Nothing, so the layer below shows' : 'Nothing'), Object.entries(TERRAIN).map(([id, [n]]) => option(id, n)))),
      l.z > 0 && h('label.tick', h('input', { type: 'checkbox', checked: l.open, onchange: e => set({ open: e.target.checked }) }), 'Players below can see this layer, like a cliff'), l.z < 0 && h('label.tick', h('input', { type: 'checkbox', checked: ui.ghost, onchange: e => { ui.ghost = e.target.checked; map.draw(); } }), 'Show me the ground faintly, to line things up'),
      l.z !== 0 ? h('div.actions', h('button.danger', { onclick: async () => { d.close(); if (await confirmBox('Delete this layer', `Everything built on “${l.name}” will be gone for good. Tokens on it move to the ground.`, 'Delete layer')) send({ op: 'layer.del', scene: R.scene.id, level: l.id }); } }, 'Delete layer')) : h('p.hint', { style: 'margin-top:.8rem' }, 'The ground layer can’t be deleted.')]);
  }
  function drawTurns() {
    const i = R.init, mine = R.scene?.tokens.find(t => t.id === i.current)?.owner === R.you;
    turns.replaceChildren(...(i.on ? [h('span.turn', `Round ${i.round}`), ...i.entries.map(e => { const t = R.scene.tokens.find(x => x.id === e.id); return h('span.turn', { class: e.id === i.current ? 'now' : '' }, t && images.el(t.art), e.name, h('small', { style: 'color:inherit' }, e.score)); }), (isGM() || mine) && h('button', { class: 'primary', onclick: () => send({ op: 'init.next' }) }, isGM() ? 'Next turn' : 'End my turn')].filter(Boolean) : []));
  }

  // ----- Panel -----
  function drawPane(gentle) {
    if (!ui.ready) return; if (gentle && document.activeElement?.matches('input, textarea, select') && pane.contains(document.activeElement)) return;
    const y = pane.scrollTop; sheetView = null; pane.className = `pane ${ui.tab === 'talk' ? 'talk' : ''}`;
    const card = selectedCard(); pane.replaceChildren(...[card && ui.tab === 'talk' ? h('div', { style: 'padding:.8rem .8rem 0;overflow:auto;max-height:60%' }, card) : card, ...[{ talk, party, sheet: sheetPane, build, foes, maps }[ui.tab]()].flat(9)].filter(Boolean));
    if (ui.tab === 'talk') { const l = pane.querySelector('.log'); l.scrollTop = 1e9; } else pane.scrollTop = y;
  }
  const roll = m => { const c = R.chars[R.you]?.data; send({ op: 'roll', scene: R.scene.id, as: m.as ?? (isGM() ? undefined : c?.name), ...m, target: m.target === true ? ui.target ?? undefined : m.target, secret: m.secret ?? (ui.secret ? isGM() ? 'gm' : 'blind' : undefined) }); };

  function logItem(e) {
    if (e.kind === 'note') return h('li.note', e.text);
    if (e.kind === 'chat') return h('li', { class: e.secret ? 'secret' : '' }, h('strong', e.name, e.secret && ' (to the gamemaster)'), h('p', e.text));
    const act = (label, f) => h('button', { onclick: () => { const id = e.targetId && R.scene.tokens.some(t => t.id === e.targetId) ? e.targetId : map.sel?.kind === 'token' ? map.sel.id : null; if (!id) return toast('Select a token on the map first.'); viewing({ op: 'token.damage', ids: [id], delta: Math.floor(e.total * f) * (e.type === 'heal' ? 1 : -1) }); } }, label);
    return h('li', { class: e.secret ? 'secret' : '' }, rollCard(e), isGM() && e.type && h('div.rolls', e.type === 'heal' ? act('Heal target', 1) : [act('Apply', 1), act('Half', .5), act('Double', 2)]));
  }
  function talk() {
    const input = h('input', { placeholder: 'Message, or /r 2d6+3', maxLength: 2000, 'aria-label': 'Message', autocomplete: 'off' });
    return [h('ul.log', R.log.map(logItem)), h('div.talkbox', h('div.quick', ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'].map(d => h('button', { onclick: () => roll({ expr: `1${d}`, label: d }) }, d)), h('label.inline', h('input', { type: 'checkbox', checked: ui.secret, onchange: e => { ui.secret = e.target.checked; } }), 'Secret')), h('form', { onsubmit: e => { e.preventDefault(); if (input.value.trim()) send({ op: 'chat', text: input.value }); input.value = ''; } }, input, h('button.primary', 'Send')), h('small', isGM() ? '/gmr rolls where only you can see.' : '/gm sends a private message to the gamemaster.'))];
  }

  function party() {
    const i = R.init, heroes = R.scene.tokens.filter(t => t.charId), mine = heroes.find(t => t.owner === R.you);
    return [h('h2', 'Encounter'), h('ul.fight', i.entries.map(e => h('li', { class: e.id === i.current ? 'now' : '' }, h('div.main', h('strong', e.name)), isGM() ? [h('input', { type: 'number', value: e.score, 'aria-label': `Initiative for ${e.name}`, onchange: x => send({ op: 'init.set', id: e.id, score: +x.target.value }) }), h('button.icon', { 'aria-label': `Remove ${e.name}`, onclick: () => send({ op: 'init.remove', id: e.id }) }, '×')] : h('b', e.score)))), !i.entries.length && h('p.hint', isGM() ? 'Add everyone on the map to roll initiative. You can also add one token at a time from its card.' : 'No fight yet.'),
      h('div.row.tight', isGM() ? [h('button', { onclick: () => viewing({ op: 'init.add', ids: R.scene.tokens.map(t => t.id) }) }, 'Roll for everyone'), i.entries.length > 0 && h('button.primary', { onclick: () => send({ op: 'init.next' }) }, i.on ? 'Next turn' : 'Start'), i.entries.length > 0 && h('button.quiet', { onclick: () => send({ op: 'init.end' }) }, 'End encounter')] : mine && !i.entries.some(e => e.id === mine.id) && h('button', { onclick: () => send({ op: 'init.add', ids: [mine.id] }) }, 'Roll my initiative')),
      h('h2', 'In this room'), h('ul.people', R.members.map(m => h('li', { class: m.online ? '' : 'off' }, h('i.dot', { style: `background:${m.color}` }), h('div.main', h('strong', m.name, m.id === R.you && ' (you)'), h('small', [m.id === R.gmId && 'Gamemaster', m.char && `${m.char.name || 'Unnamed'}, level ${m.char.level} ${CLASSES[m.char.cls]?.name ?? 'adventurer'}`, !m.online && 'away'].filter(Boolean).join('. '))), R.scene.tokens.some(t => t.owner === m.id) && h('button', { onclick: () => find(m.id) }, 'Find'), isGM() && R.chars[m.id] && m.id !== R.you && h('button', { onclick: () => openSheet(m) }, 'Sheet'), (isGM() || R.hostId === R.you) && m.id !== R.gmId && h('button.quiet', { onclick: async () => { if (await confirmBox('Change the gamemaster', `${m.name} will see everything hidden and control the room.${R.hostId === R.you ? ' You can take the role back at any time.' : ''}`, `Make ${m.name} gamemaster`)) send({ op: 'gm.give', to: m.id }); } }, m.id === R.you ? 'Take back the role' : 'Make gamemaster'), isGM() && m.id !== R.hostId && m.id !== R.you && h('button.quiet', { onclick: async () => { if (await confirmBox('Remove from the room', `${m.name} and their tokens will be removed, and they won’t be able to rejoin.`, 'Remove')) send({ op: 'member.kick', id: m.id }); } }, 'Remove')))),
      isGM() && awards(),
      isGM() && h('div.row.tight', h('button', { onclick: () => send({ op: 'scene.gather' }) }, 'Gather everyone at the start')),
      isGM() && h('label.tick', h('input', { type: 'checkbox', checked: !!R.openBuild, onchange: e => send({ op: 'room.edit', openBuild: e.target.checked }) }), 'Let players help build the map'),
      isGM() && h('br'), isGM() && h('label.tick', h('input', { type: 'checkbox', checked: !!R.freeMove, onchange: e => send({ op: 'room.edit', freeMove: e.target.checked }) }), 'Let players move anywhere'), isGM() && h('p.hint', 'Players can always drag their own tokens any distance. This also lets them change layers without stairs or a ladder, and shows them the names of every layer.'),
      h('label.tick', h('input', { type: 'checkbox', checked: ui.share, onchange: e => { ui.share = e.target.checked; try { localStorage.setItem('2e-pointer', ui.share ? 'on' : 'off'); } catch {} if (!ui.share) hidePointer(); } }), 'Show my pointer to everyone')];
  }
  function awards() {
    const who = R.members.filter(m => R.chars[m.id]), all = who.map(m => m.id), xp = h('input', { type: 'number', step: 10, value: ui.xp ?? 80, 'aria-label': 'XP to give', oninput: e => { ui.xp = e.target.value; } });
    const give = (ids, what) => send({ op: 'award', ids, ...what }), giveXp = ids => { const n = Math.round(+xp.value); if (n) give(ids, { xp: n }); else xp.focus(); };
    if (!who.length) return [h('h2', 'Awards'), h('p.hint', 'Once players bring characters, you can give them XP and Hero Points here.')];
    return [h('h2', 'Awards'), h('div.row.tight', h('label.inline', 'XP', xp), h('button', { onclick: () => giveXp(all) }, 'Give to everyone'), h('button', { onclick: () => give(all, { hero: 1 }) }, 'Hero Point to everyone'), h('button', { onclick: () => giveItem(all, 'everyone') }, 'Item to everyone')), h('p.hint', 'Use a negative amount to take XP back.'),
      h('ul.people', who.map(m => { const c = R.chars[m.id].data, n = c.name || m.name; return h('li', h('div.main', h('strong', n), h('small', `${c.xp.toLocaleString('en')} XP${c.xp >= XP_LEVEL && c.level < 20 ? ', ready to level up' : ''}`)), h('button', { onclick: () => giveXp([m.id]) }, 'Give XP'), h('button', { onclick: () => giveItem([m.id], n) }, 'Give item'), h('span.inline', h('button.icon', { 'aria-label': `Take a Hero Point from ${n}`, disabled: c.hero <= 0, onclick: () => give([m.id], { hero: -1 }) }, '−'), h('span', h('b', c.hero), ' Hero'), h('button.icon', { 'aria-label': `Give ${n} a Hero Point`, disabled: c.hero >= 3, onclick: () => give([m.id], { hero: 1 }) }, '+'))); }))];
  }
  async function giveItem(ids, who) {
    const size = b => b === .1 ? 'light' : b ? `${b} Bulk` : 'no Bulk', row = cat => ([n, i]) => ({ value: { name: n, bulk: i.bulk ?? 0 }, title: n, cat, meta: `${i.level ? `Level ${i.level}. ` : ''}${i.price ?? 0} gp, ${size(i.bulk ?? 0)}`, link: rulesLink(n) });
    const all = [...Object.entries(WEAPONS).filter(([n]) => n !== 'Fist').map(row('weapon')), ...Object.entries(ARMOR).filter(([n]) => n !== 'Unarmored').map(row('armor')), ...Object.entries(SHIELDS).filter(([n]) => n !== 'None').map(row('armor')), ...Object.entries(GEAR).map(([n, [bulk, price, level]]) => row('gear')([n, { bulk, price, level }]))];
    const pick = await picker(`Give an item to ${who}`, all, { custom: q => ({ name: q, bulk: 0 }), filters: [{ id: 'all', label: 'All' }, ...[['weapon', 'Weapons'], ['armor', 'Armor and shields'], ['gear', 'Gear']].map(([id, label]) => ({ id, label, test: i => i.cat === id }))] }); if (!pick) return;
    const name = h('input', { value: pick.name, maxLength: 60, required: true }), qty = h('input', { type: 'number', min: 1, max: 9999, value: 1, required: true }), bulk = h('input', { type: 'number', min: 0, max: 50, step: .1, value: pick.bulk });
    const d = dialog(`Give to ${who}`, h('form', { onsubmit: e => { e.preventDefault(); send({ op: 'item.give', ids, item: { name: name.value, qty: Math.round(+qty.value), bulk: +bulk.value } }); d.close(); } }, h('label.field', 'Item', name), h('div.grid3', h('label.field', 'How many', qty), h('label.field', 'Bulk each', bulk)), h('p.hint', 'Weapons from the list become strikes on the sheet. Everything else goes in the pack.'), h('div.actions', h('button.primary', 'Give item'))));
  }
  function openSheet(m) { const box = h('div'), d = dialog(`${m.char.name || m.name}`, box, { wide: true }); gmSheet = { uid: m.id, view: mountSheet(box, { get: () => R.chars[m.id].data, mode: 'play', setMode: null, image: (r, a) => images.el(r, a), roll: x => roll({ ...x, as: m.char.name }), update: fn => { const c = structuredClone(R.chars[m.id].data); const was = structuredClone(c); fn(c); send({ op: 'char.edit', uid: m.id, ...(c.hp !== null ? { hp: c.hp } : {}), conditions: c.conditions, ...(c.hero !== was.hero ? { hero: c.hero } : {}), ...(c.xp !== was.xp ? { xp: c.xp } : {}) }); } }) }; d.addEventListener('close', () => { gmSheet = null; }); }

  function sheetPane() {
    const ch = R.chars[R.you], choose = async () => { const all = await store.all('characters'); if (!all.length) return toast('Create a character on the home page first.'); const id = await picker('Bring a character', all.sort((a, b) => b.data.updated - a.data.updated).map(c => ({ value: c.id, title: c.data.name || 'Unnamed', meta: `Level ${c.data.level} ${CLASSES[c.data.cls]?.name ?? ''}` }))); if (id) { bring(all.find(c => c.id === id)); } };
    if (!ch) return [h('h2', 'Your character'), map.myToken() && h('div.row.tight', h('button', { onclick: findMe }, 'Find my token'), h('button', { onclick: myIcon }, 'Change my icon')), h('p', isGM() ? 'You’re running the game, so you don’t need one. You can still bring a character along.' : 'Bring a character to play in this room.'), h('div.row.tight', h('button.primary', { onclick: choose }, 'Choose a character'), h('a', { href: '#/', target: '_blank' }, 'Create one in a new tab'))];
    const box = h('div'); queueMicrotask(() => { sheetView = mountSheet(box, { get: () => R.chars[R.you].data, mode: ui.sheetMode ?? 'play', setMode: m => { ui.sheetMode = m; drawPane(); }, image: (r, a) => images.el(r, a), roll, update: fn => { const cur = R.chars[R.you], c = structuredClone(cur.data); fn(c); c.updated = Math.max(Date.now(), cur.data.updated + 1); cur.data = normalize(c); store.get('characters', cur.id).then(x => x && store.saveCharacter(cur.id, cur.data)); send({ op: 'char.edit', data: cur.data }); } }); });
    const placed = R.scene.tokens.some(t => t.charId === ch.id && t.owner === R.you);
    return [h('div.row.tight', h('button', { class: placed ? '' : 'primary', onclick: () => { const v = map, p = v.at({ offsetX: v.w / 2, offsetY: v.h / 2 }); send({ op: 'token.mine', x: Math.floor(p.x), y: Math.floor(p.y), level: map.level.id }); } }, placed ? 'Move my token to the center' : 'Place my token'), placed && h('button', { onclick: findMe }, 'Find my token'), placed && h('button', { onclick: myIcon }, 'Change my icon'), h('button.quiet', { onclick: choose }, 'Switch character')), box];
  }

  function findMe() { find(R.you); }
  function myIcon() { ui.look = true; findMe(); drawPane(); pane.scrollTop = 0; }
  // Picture, outline and size for the selected token. Changes show on the map at once.
  function lookEditor(o) {
    const now = () => map.selected() ?? o, set = (m, redraw = true) => { viewing({ op: 'token.look', id: o.id, set: m }); if (m.art !== null) Object.assign(now(), m); map.draw(); if (redraw) drawPane(); }, scale = o.scale ?? 1, box = h('div');
    const pct = h('input', { type: 'number', min: 10, max: 2000, step: 5, value: Math.round(scale * 100), 'aria-label': 'Icon size, percent', onchange: e => { const v = Math.max(10, Math.min(2000, +e.target.value || 100)) / 100; e.target.value = v * 100; slide.value = Math.log2(v); set({ scale: v }, false); } });
    const slide = h('input', { type: 'range', min: -3, max: 4, step: .05, value: Math.log2(scale), 'aria-label': 'Icon size', oninput: e => { const v = Math.round(100 * 2 ** +e.target.value) / 100; pct.value = Math.round(v * 100); now().scale = v; map.draw(); }, onchange: () => set({ scale: +pct.value / 100 }, false) });
    if (ui.look) uploads(box, 'token', a => a, a => set({ art: `a:${a.id}` }), true);
    return h('details', { open: !!ui.look, ontoggle: e => { if (!!ui.look !== e.target.open) { ui.look = e.target.open; drawPane(); } } }, h('summary', 'Icon, shape and size'), ui.look && [
      h('div.looksize', h('span', 'Size'), slide, h('label.inline', pct, '%'), h('button.quiet', { onclick: () => set({ scale: 1 }) }, 'Reset')),
      h('div.rolls', Object.entries(SHAPES).map(([id, l]) => h('button', { 'aria-pressed': (o.shape ?? 'circle') === id, onclick: () => set({ shape: id }) }, l))), h('p.hint', '“No frame” shows the whole picture in its own outline, best with a transparent background.'),
      box, h('div.swatches', Object.entries(TOKENS).map(([id, [l]]) => h('button', { 'aria-pressed': o.art === `t:${id}`, onclick: () => set({ art: `t:${id}` }) }, images.el(`t:${id}`), l))), o.charId && h('button.quiet', { onclick: () => set({ art: null }) }, 'Use the portrait from the sheet')]);
  }
  function find(uid) { const t = R.scene.tokens.find(x => x.owner === uid); if (!t) return toast('They aren’t on the map you’re looking at.'); if (isGM() || R.scene.vantage.includes(t.level)) map.lv = t.level; map.pick({ kind: 'token', id: t.id }); map.focusOn(t); drawLayers(); }
  function build() {
    const groups = ['Terrain', ...new Set(Object.values(PROPS).map(p => p[1])), 'Uploads'];
    const useStamp = (s, el) => { map.stamp = { ...s }; setTool('stamp'); pane.querySelectorAll('.swatches button').forEach(b => b.setAttribute('aria-pressed', b === el)); };
    let body;
    if (ui.group === 'Terrain') body = [h('label.inline', 'Brush size', h('input', { type: 'range', min: 1, max: 6, value: map.size, oninput: e => { map.size = +e.target.value; e.target.nextSibling.textContent = `${map.size} × ${map.size}`; } }), h('span', `${map.size} × ${map.size}`)), h('div.swatches', Object.entries(TERRAIN).map(([id, [l]]) => { const c = h('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) paintTile(g, id, x, y, 48, () => id); return h('button', { 'aria-pressed': map.brush === id, onclick: () => { map.brush = id; if (!['brush', 'box'].includes(map.tool)) setTool('brush'); drawPane(); } }, c, l); }))];
    else if (ui.group === 'Uploads') { const box = h('div'); body = box; uploads(box, 'prop', a => ({ art: `a:${a.id}`, w: a.w >= a.h ? 2 : Math.max(.5, Math.round(4 * a.w / a.h) / 2), h: a.h >= a.w ? 2 : Math.max(.5, Math.round(4 * a.h / a.w) / 2), rot: 0 }), useStamp); }
    else body = h('div.swatches', Object.entries(PROPS).filter(([, p]) => p[1] === ui.group).map(([id, [l, , w, hh]]) => h('button', { 'aria-pressed': map.tool === 'stamp' && map.stamp?.art === `p:${id}`, onclick: e => useStamp({ art: `p:${id}`, w, h: hh, rot: 0 }, e.currentTarget) }, images.el(`p:${id}`), l)));
    return [h('div.tabs', groups.map(g => h('button', { 'aria-pressed': ui.group === g, onclick: () => { ui.group = g; drawPane(); } }, g))), h('p.hint', { style: 'margin:.6rem 0' }, ui.group === 'Ways' ? 'Place one of these, then select it with Move and choose which layer it leads to.' : ui.group === 'Terrain' ? 'Pick a terrain, then paint on the map. Hold Shift to fill a rectangle. Paint past the edge to make the map bigger.' : 'Pick an object, then click the map. Press R to rotate. Use Move to adjust it afterward.'), body];
  }
  async function uploads(box, kind, stamp, use, extra) {
    const mine = (await store.myAssets()).filter(a => a.kind === kind);
    const add = async () => { const f = await openFile('image/*'); if (!f) return; try { const a = await store.importImage(f, kind); toast(`${f.name} added.`); if (extra) { await share(`a:${a.id}`); return use(stamp(a)); } uploads(box, kind, stamp, use, extra); } catch (e) { toast(e.message, true); } };
    box.replaceChildren(h('div.row.tight', h('button', { onclick: add }, 'Upload an image')), h('div.swatches', mine.map(a => h('div.up', h('button', { onclick: async e => { const el = e.currentTarget; await share(`a:${a.id}`); use(stamp(a), el); } }, images.el(`a:${a.id}`), a.name), h('button.icon', { 'aria-label': `Delete ${a.name}`, onclick: async () => { if (await confirmBox('Delete this image', `“${a.name}” will disappear from every map that uses it. This can’t be undone.`, 'Delete image')) { await store.del('assets', a.id); uploads(box, kind, stamp, use, extra); } } }, '×')))), !mine.length && h('p.hint', 'Any image your browser can open, of any size. Large ones are shrunk to fit, and animated ones become still. Images stay in your browser and are sent only to people in this room.'));
  }

  function foes() {
    const box = h('div'), use = (s, el) => { map.stamp = s; setTool('stamp'); pane.querySelectorAll('.swatches button').forEach(b => b.setAttribute('aria-pressed', b === el)); }, hid = h('input', { type: 'checkbox', checked: ui.hid, onchange: e => { ui.hid = e.target.checked; if (map.stamp?.token) map.stamp.token.hidden = ui.hid; } }), lvl = h('input', { type: 'number', min: -1, max: 24, value: ui.lvl ?? 1, onchange: e => { ui.lvl = +e.target.value; if (map.stamp?.own) map.stamp.token.level = ui.lvl; } });
    const tok = (name, level, art, size, own) => ({ art, w: size, h: size, own, token: { name, level, art, size, hidden: !!ui.hid } }), pick = (...a) => e => use(tok(...a), e.currentTarget);
    uploads(box, 'token', a => tok(a.name, ui.lvl ?? 1, `a:${a.id}`, 1, true), use);
    return [h('p.hint', 'Pick a creature, then click the map to place it. Select it afterward to change its numbers.'), h('label.tick', hid, 'Place hidden from players'), h('h2', 'Ready to fight'), h('div.swatches', CREATURES.map(c => h('button', { onclick: pick(c.name, c.level, `t:${c.art}`, c.size) }, images.el(`t:${c.art}`), c.name, h('small', `Level ${c.level}`)))), h('h2', 'Make your own'), h('label.inline', 'Level', lvl), h('div.swatches', Object.entries(TOKENS).map(([id, [l]]) => h('button', { onclick: e => pick(l, ui.lvl ?? 1, `t:${id}`, 1, true)(e) }, images.el(`t:${id}`), l))), h('h2', 'Your own portraits'), box];
  }

  async function saveCopy() {
    for (const ref of store.mapRefs(R.scene)) if (ref?.startsWith('a:')) { const id = ref.slice(2), a = await store.get('assets', id), raw = images.raw.get(id); if (a?.room) await store.put('assets', { ...a, room: undefined }); else if (!a && raw) await store.put('assets', { id, name: 'Map image', kind: 'prop', mime: store.sniff(raw), w: 1, h: 1, data: raw, created: Date.now() }); }
    const { vantage, ...scene } = structuredClone(R.scene); scene.tokens = Object.fromEntries(scene.tokens.filter(t => !t.owner).map(t => [t.id, t])); await store.saveMap(scene); toast(`“${scene.name}” is saved to your maps.`); if (ui.tab === 'maps') drawPane();
  }
  async function savedMaps(box) {
    const all = (await store.all('maps')).sort((a, b) => b.updated - a.updated);
    box.replaceChildren(all.length ? h('div.maps', all.map(m => { const c = h('canvas'); sceneThumb(c, m.scene); return h('button', { onclick: async () => { for (const ref of store.mapRefs(m.scene)) await share(ref); send({ op: 'scene.add', data: m.scene }); toast(`“${m.name}” added. Players stay where they are until you bring them.`); } }, c, m.name); })) : h('p.hint', 'Nothing saved yet. Save this map, or create one from the home page.'));
  }
  async function grow(by) { // shrinking removes things, so it asks first
    if (Object.values(by).some(n => n < 0) && !await confirmBox('Trim the map', 'Everything in the squares you’re removing will be gone from every layer. This can’t be undone.', 'Trim')) { map.draw(); return drawPane(); }
    viewing({ op: 'scene.grow', ...by });
  }
  function maps() {
    const s = R.scene, l = map.level, box = h('div'), saved = h('div'), edit = set => viewing({ op: 'scene.edit', ...set }), n = h('input', { type: 'number', min: 1, max: 200, value: ui.grow ?? 10, 'aria-label': 'Squares to add or remove', onchange: e => { ui.grow = Math.max(1, Math.round(+e.target.value) || 1); } });
    const resizeTo = (k, by) => { by = Math.round(by); const size = (k === 'right' ? s.w : s.h) + by; if (!(size >= 5 && size <= MAX_SIDE)) { toast(`Use a size from 5 to ${MAX_SIDE}.`, true); return drawPane(); } if (by) grow({ [k]: by }); };
    const side = (k, label) => h('div.side', h('span', label), h('button', { 'aria-label': `Add squares on the ${label.toLowerCase()}`, onclick: () => viewing({ op: 'scene.grow', [k]: +n.value }) }, 'Add'), h('button', { 'aria-label': `Trim squares from the ${label.toLowerCase()}`, onclick: () => grow({ [k]: -n.value }) }, 'Trim'));
    uploads(box, 'map', a => a, a => viewing({ op: 'layer.edit', bg: `a:${a.id}` })); if (!solo) savedMaps(saved);
    return [h('h2', 'This map'), h('label.field', 'Name', h('input', { value: s.name, maxLength: 60, onchange: e => edit({ name: e.target.value }) })), !solo && h('div.row.tight', h('button.primary', { onclick: saveCopy }, 'Save to my maps')),
      h('h2', 'Size'), h('div.grid3', h('label.field', 'Width', h('input', { type: 'number', min: 5, max: MAX_SIDE, value: s.w, onchange: e => resizeTo('right', +e.target.value - s.w) })), h('label.field', 'Height', h('input', { type: 'number', min: 5, max: MAX_SIDE, value: s.h, onchange: e => resizeTo('bottom', +e.target.value - s.h) }))), h('div.row.tight', h('button', { onclick: () => setTool('resize') }, 'Drag the edges on the map')), h('p.hint', `Up to ${MAX_SIDE} squares each way. Width grows to the right and height grows downward. To add space on a certain side, use the buttons below.`), h('label.inline', 'Squares at a time', n), h('div.sides', side('left', 'Left'), side('right', 'Right'), side('top', 'Top'), side('bottom', 'Bottom')),
      h('h2', 'Fog'), h('label.tick', h('input', { type: 'checkbox', checked: s.fogOn, onchange: e => viewing({ op: 'fog.set', on: e.target.checked }) }), 'Players see only what you reveal'), s.fogOn && h('div.row.tight', h('button', { onclick: () => viewing({ op: 'fog.set', all: true }) }, `Reveal all of ${l.name}`), h('button', { onclick: () => viewing({ op: 'fog.set', all: false }) }, 'Cover all of it')),
      !solo && s.id !== R.active && h('div.row.tight', h('button.danger', { onclick: async () => { if (await confirmBox('Delete this map', `“${s.name}” and everything on it will be removed from this room. Copies in your maps are kept.`, 'Delete map')) { send({ op: 'scene.look', scene: R.active }); send({ op: 'scene.del', scene: s.id }); } } }, 'Delete this map')),
      h('h2', `Background image for ${l.name}`), h('p.hint', 'Use a finished map you already have. It stretches to fill the grid, so set the size to match. Players’ browsers receive the whole image, even under fog.'), l.bg && h('button.quiet', { onclick: () => viewing({ op: 'layer.edit', bg: null }) }, 'Remove background'), box,
      !solo && [h('h2', 'Add one of your maps'), saved, h('h2', 'Add a starter map'), h('div.maps', Object.entries(TEMPLATES).map(([id, t]) => { const c = h('canvas'); templateThumb(c, t); return h('button', { onclick: () => send({ op: 'scene.add', template: id }) }, c, t.label); }))]];
  }

  function selectedCard() {
    const o = map.selected(); if (!o) return null;
    if (map.sel.kind === 'prop') return h('section.selected', h('header', images.el(o.art), h('h2', PROPS[o.art.slice(2)]?.[0] ?? 'Your image')), h('div.rolls', h('button', { onclick: () => map.editProp({ rot: ((o.rot ?? 0) + 45) % 360 }) }, 'Rotate'), h('button', { onclick: () => map.editProp({ w: o.w * 1.25, h: o.h * 1.25 }) }, 'Larger'), h('button', { onclick: () => map.editProp({ w: o.w / 1.25, h: o.h / 1.25 }) }, 'Smaller'), h('button', { onclick: () => map.editProp({}, true) }, 'To front'), h('button', { onclick: () => { map.stamp = { art: o.art, w: o.w, h: o.h, rot: o.rot }; setTool('stamp'); } }, 'Copy'), h('button.danger', { onclick: () => map.remove() }, 'Delete')),
      isGM() && (R.scene.levels.length > 1 ? h('label.field', { style: 'margin-top:.6rem' }, 'Leads to', h('select', { value: o.link ?? '', onchange: e => viewing({ op: 'prop.link', id: o.id, to: e.target.value || null }) }, option('', 'Nowhere'), R.scene.levels.filter(l => l.id !== map.level.id).reverse().map(l => option(l.id, l.name)))) : PROPS[o.art.slice(2)]?.[1] === 'Ways' && h('p.hint', { style: 'margin:.6rem 0 0' }, 'Add a layer above or below to make this lead somewhere.')));
    const gm = isGM(), own = gm || o.owner === R.you, npc = !o.owner, here = R.scene.levels.find(l => l.id === o.level), ways = here && own ? here.props.filter(p => p.link && p.x < o.x + o.size && p.y < o.y + o.size && p.x + p.w > o.x && p.y + p.h > o.y) : [], goTo = to => viewing({ op: 'token.level', id: o.id, to }), edit = set => viewing({ op: 'token.edit', id: o.id, set }), cond = o.conditions ?? {};
    const num = (l, k) => h('label.field', l, h('input', { type: 'number', value: o[k] ?? 0, onchange: e => edit({ [k]: +e.target.value }) })), dmg = h('input', { type: 'number', min: 0, placeholder: '0', 'aria-label': 'Damage or healing amount' }), hurt = s => { const n = Math.abs(Math.round(+dmg.value)); if (n) viewing({ op: 'token.damage', ids: [o.id], delta: s * n }); else dmg.focus(); };
    const bad = conditionPenalty(cond, 'str'), check = (label, mod, more) => h('button', { onclick: () => roll({ expr: `1d20${plus(mod)}`, label, as: o.name, secret: o.hidden ? 'gm' : undefined, ...more }) }, `${label} ${signed(mod)}`), others = ui.target && ui.target !== o.id ? ui.target : undefined;
    const setC = (n, v) => { const c = { ...cond }; if (v > 0) c[n] = v; else delete c[n]; edit({ conditions: c }); };
    return h('section.selected', h('header', images.el(o.art), h('h2', o.name), h('button', { 'aria-pressed': ui.target === o.id, onclick: () => { ui.target = ui.target === o.id ? null : o.id; map.draw(); drawPane(); } }, ui.target === o.id ? 'Untarget' : 'Target'), h('button.icon', { 'aria-label': 'Close', onclick: () => map.pick(null) }, '×')),
      o.maxHp > 0 && h('p.facts', h('b', o.hp), ` of ${o.maxHp} HP${gm ? `. AC ${o.ac}` : ''}`),
      ways.length > 0 && h('div.row.tight', ways.map(p => h('button.primary', { onclick: () => goTo(p.link) }, `Take the ${(PROPS[p.art.slice(2)]?.[0] ?? 'way through').toLowerCase()}${gm ? ` to ${R.scene.levels.find(l => l.id === p.link)?.name}` : ''}`))),
      o.plan && h('div.row.tight', h('span', `Planned move: ${gridFeet(o.plan.x - o.x, o.plan.y - o.y)} feet`), own && [h('button.primary', { onclick: () => viewing({ op: 'token.move', id: o.id, ...o.plan }) }, 'Move there'), h('button', { onclick: () => viewing({ op: 'token.plan', id: o.id, off: true }) }, 'Cancel')]),
      !gm && own && R.scene.layerNames?.length > 1 && h('label.inline', 'Layer', h('select', { value: o.level, onchange: e => goTo(e.target.value) }, [...R.scene.layerNames].reverse().map(l => option(l.id, l.name)))),
      gm && R.scene.levels.length > 1 && h('label.inline', 'Layer', h('select', { value: o.level, onchange: e => goTo(e.target.value) }, [...R.scene.levels].reverse().map(l => option(l.id, l.name)))),
      gm && o.maxHp > 0 && h('div.row.tight', dmg, h('button', { onclick: () => hurt(-1) }, 'Damage'), h('button', { onclick: () => hurt(1) }, 'Heal'), !solo && !R.init.entries.some(e => e.id === o.id) && h('button', { onclick: () => viewing({ op: 'init.add', ids: [o.id] }) }, 'Roll initiative')),
      gm && npc && !solo && [h('div.rolls', [0, -5, -10].map((m, i) => check(['Attack', '2nd', '3rd'][i], o.attack + m - bad - (cond.prone ? 2 : 0), { target: others, label: i ? `Attack ${i + 1}` : 'Attack' })), h('button', { onclick: () => roll({ expr: o.damage, label: 'Damage', type: 'damage', as: o.name, target: others }) }, o.damage), check('Save', o.save - conditionPenalty(cond, 'x')), check('Perception', o.perception - conditionPenalty(cond, 'wis'))), !others && h('small', 'Target someone else first to compare attacks with their AC.')],
      h('div.conds', Object.entries(cond).map(([n, v]) => h('span.cond', { title: CONDITIONS[n]?.[1] }, cap(n), CONDITIONS[n]?.[0] && h('b', v), own && [CONDITIONS[n]?.[0] && h('button', { 'aria-label': `Increase ${n}`, onclick: () => setC(n, v + 1) }, '+'), h('button', { 'aria-label': `Reduce or remove ${n}`, onclick: () => setC(n, CONDITIONS[n]?.[0] ? v - 1 : 0) }, '−')])), own && h('button.quiet', { onclick: async () => { const n = await picker('Add a condition', Object.entries(CONDITIONS).map(([k, [, t]]) => ({ value: k, title: cap(k), text: t, link: rulesLink(k) }))); if (n) setC(n, (cond[n] ?? 0) + 1); } }, 'Add condition')),
      gm && h('div.row.tight', h('label.tick', h('input', { type: 'checkbox', checked: o.hidden, onchange: e => edit({ hidden: e.target.checked }) }), 'Hidden from players'), h('label.inline', 'Space', h('select', { value: o.size, onchange: e => edit({ size: +e.target.value }) }, [[1, 'Medium or smaller'], [2, 'Large'], [3, 'Huge'], [4, 'Gargantuan']].map(([v, l]) => option(v, l))))),
      own && lookEditor(o),
      gm && npc && h('details', { open: ui.stats, ontoggle: e => { ui.stats = e.target.open; } }, h('summary', 'Numbers and notes'), h('label.field', 'Name', h('input', { value: o.name, maxLength: 60, onchange: e => edit({ name: e.target.value }) })), h('div.grid3', num('Max HP', 'maxHp'), num('AC', 'ac'), num('Perception', 'perception'), num('Attack', 'attack'), h('label.field', 'Damage', h('input', { value: o.damage, onchange: e => edit({ damage: e.target.value }) })), num('Saves', 'save')), h('div.row.tight', h('label.inline', 'Level', h('input', { type: 'number', min: -1, max: 24, value: o.rank, onchange: e => { const { level, ...n } = npcStats(+e.target.value); edit({ ...n, rank: level }); } })), h('small', 'Changing the level resets these to typical numbers.')), h('label.field', 'Notes, only for you', h('textarea', { value: o.notes, rows: 3, onchange: e => edit({ notes: e.target.value }) }))),
      own && h('div.actions', h('button.danger', { onclick: () => map.remove() }, 'Remove from map')));
  }

  drawBar(); waiting('Connecting…'); (solo ? openMap(mapId, on) : openRoom(code, on)).then(n => { if (dead) n.close(); else { net = n; for (const ref of images.map.keys()) if (ref?.startsWith('a:') && !images.map.get(ref).ok) n.wantAsset(ref.slice(2)); } });
  let dead = false; if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.waymeet = { R, map, send, ui };
  return () => { dead = true; document.title = '2E Online'; return net?.close(); };
}
const thumbImages = []; export const templateThumb = (c, t, S) => sceneThumb(c, sceneFrom(t.build()), S);
export async function hostWith(scene, name) { const r = newRoom({ name: name ?? scene.name, hostName: store.profile.name || 'Host', hostId: '', scene: { ...scene, tokens: Array.isArray(scene.tokens) ? Object.fromEntries(scene.tokens.map(t => [t.id, t])) : scene.tokens } }), me = await store.publicId(await store.roomSecret(r.code)); r.members = { [me]: r.members[''] }; r.hostId = r.gmId = me; await store.put('rooms', r); navigator.storage?.persist?.(); return r.code; }
export function sceneThumb(c, scene, S = 12) { const im = new Images(async id => { const a = await store.get('assets', id); if (a) im.arrived(id, a.data, a.mime); }, () => { cancelAnimationFrame(c.raf); c.raf = requestAnimationFrame(() => thumbnail(c, scene, im, S)); }); thumbImages.push(im); if (thumbImages.length > 30) thumbImages.shift(); thumbnail(c, scene, im, S); }
