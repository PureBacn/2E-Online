import { h, $, toast, dialog, confirmBox, askText, openFile, saveFile } from './util.js';
import * as store from './store.js';
import { profile } from './store.js';
import { mountSheet, rollCard } from './sheet.js';
import { mountRoom, templateThumb, sceneThumb, hostWith, copyText, roomLink } from './room.js';
import { Images, TOKENS } from './art.js';
import { sceneFrom } from './shared/engine.js';
import { TEMPLATES } from './shared/maps.js';
import { ANCESTRIES, CLASSES } from './shared/data.js';
import { normalize, openChoices } from './shared/rules.js';
import { roll, degree } from './shared/dice.js';

const app = $('#app'); let leave = null, turn = 0;
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
const localImages = () => { const im = new Images(async id => { const a = await store.get('assets', id); if (a) im.arrived(id, a.data, a.mime); }, () => {}); return im; };
const top = (...nav) => h('header.top', h('a.brand', { href: '#/' }, h('img', { src: 'icon.svg', alt: '' }), 'Waymeet'), h('nav', nav, h('button', { onclick: async () => { const n = await askText('Your name', 'What should others at the table call you?', profile.name); if (n) { profile.name = n.slice(0, 24); route(); } } }, profile.name || 'Set your name')));
async function needName() { if (profile.name) return true; const n = await askText('Your name', 'What should others at the table call you?', '', 'Continue'); if (n) profile.name = n.slice(0, 24); return !!n; }

async function home() {
  const [chars, rooms, seen, maps] = await Promise.all([store.all('characters'), store.all('rooms'), store.all('visited'), store.all('maps')]), im = localImages();
  const code = h('input', { placeholder: 'Invite code or link', 'aria-label': 'Invite code or link', autocomplete: 'off' }), hero = h('canvas', { role: 'img', 'aria-label': 'A tavern map made in Waymeet' }); templateThumb(hero, TEMPLATES.tavern, 32);
  const join = e => { e.preventDefault(); const c = /([A-Z0-9]{8})\s*$/i.exec(code.value.trim())?.[1]; if (c) go(`#/room/${c.toUpperCase()}`); else toast('Invite codes are 8 letters and numbers.', true); };
  const create = async () => { const id = await store.newCharacter(); go(`#/character/${id}`); };
  maps.sort((a, b) => b.updated - a.updated);
  // A grid of things to start from: your saved maps first, then the starters.
  const chooser = start => {
    let pick = start; const grid = h('div.maps', [...maps.map(m => [m.id, m.name, c => sceneThumb(c, m.scene), () => m.scene]), ...Object.entries(TEMPLATES).map(([id, t]) => [id, t.label, c => templateThumb(c, t), () => sceneFrom(t.build())])].map(([id, label, thumb, make]) => { const c = h('canvas'); thumb(c); return h('button', { type: 'button', data: { id }, 'aria-pressed': id === start, onclick: e => { pick = id; chosen.make = make; grid.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } }, c, label); }));
    const chosen = { grid, make: () => sceneFrom(TEMPLATES[pick].build()) }; return chosen;
  };
  const host = async () => {
    if (!await needName()) return; const name = h('input', { value: `${profile.name}’s table`, maxLength: 60, required: true }), from = chooser('tavern');
    const d = dialog('Host a room', h('form', { onsubmit: async e => { e.preventDefault(); const code = await hostWith(from.make(), name.value.trim()); d.close(); go(`#/room/${code}`); } }, h('label.field', 'Room name', name), h('p', { style: 'margin:1rem 0 0' }, 'Start from a map. You can change it, or add more, at any time.'), from.grid, h('div.actions', h('button.primary', 'Open the room'))), { wide: true });
  };
  const draw = () => {
    const name = h('input', { value: 'New map', maxLength: 60, required: true }), from = chooser('blank');
    const d = dialog('Create a map', h('form', { onsubmit: async e => { e.preventDefault(); const s = structuredClone(from.make()); s.name = name.value.trim(); const id = await store.saveMap(s); d.close(); go(`#/map/${id}`); } }, h('label.field', 'Map name', name), h('p', { style: 'margin:1rem 0 0' }, 'Start from'), from.grid, h('div.actions', h('button.primary', 'Start drawing'))), { wide: true }); name.select();
  };
  const bringIn = async () => { const f = await openFile('.json,application/json'); if (!f) return; try { const r = await store.importFile(f); toast({ room: 'Room imported.', map: 'Map imported.', character: 'Character imported.' }[r.kind]); route(); } catch (e) { toast(e.message, true); } };
  const others = seen.filter(v => !rooms.some(r => r.code === v.code)).sort((a, b) => b.at - a.at);
  return h('div', top(), h('main.home',
    h('section.hero', h('div', h('h1', 'Gather your party anywhere'), h('p', 'Build a second-edition character, draw the map, and play it out together in your browser.'), h('div.row', h('button.primary', { onclick: host }, 'Host a room'), h('button', { onclick: create }, 'Create a character'), h('button', { onclick: draw }, 'Draw a map')), h('form.join', { onsubmit: join }, code, h('button', 'Join a room'))), hero),
    h('section.shelf', h('header', h('h2', 'Characters'), h('button', { onclick: create }, 'New character'), h('button.quiet', { onclick: bringIn }, 'Import')), chars.length ? h('ul.items', chars.sort((a, b) => b.data.updated - a.data.updated).map(({ id, data: c }) => { const left = openChoices(c).length; return h('li', h('span.face', c.portrait ? im.el(c.portrait) : (c.name || '?')[0]), h('div.main', h('a', { href: `#/character/${id}` }, c.name || 'Unnamed character'), h('small', [`Level ${c.level}`, ANCESTRIES[c.ancestry]?.name, CLASSES[c.cls]?.name].filter(Boolean).join(' '), left ? `, ${left} choice${left > 1 ? 's' : ''} left` : '')), h('button.quiet', { onclick: async () => saveFile(`${c.name || 'character'}.waymeet.json`, await store.exportCharacter(id)) }, 'Export'), h('button.quiet', { onclick: async () => { await store.newCharacter({ ...c, name: `${c.name} (copy)`.slice(0, 60) }); route(); } }, 'Copy'), h('button.quiet', { onclick: async () => { if (await confirmBox('Delete character', `${c.name || 'This character'} will be gone for good. Export first if you might want them back.`, 'Delete character')) { await store.del('characters', id); route(); } } }, 'Delete')); })) : h('p.hint', 'Nobody here yet. Creating a character takes you to a blank sheet, and you fill it in choice by choice.')),
    h('section.shelf', h('header', h('h2', 'Maps'), h('button', { onclick: draw }, 'New map'), h('button.quiet', { onclick: bringIn }, 'Import')), maps.length ? h('ul.items', maps.map(m => { const c = h('canvas.mini'), s = m.scene; sceneThumb(c, s, 6); return h('li', c, h('div.main', h('a', { href: `#/map/${m.id}` }, m.name), h('small', `${s.w} × ${s.h} squares, ${s.levels.length} layer${s.levels.length > 1 ? 's' : ''}`)), h('button.quiet', { onclick: async () => { if (await needName()) go(`#/room/${await hostWith(s)}`); } }, 'Host with this'), h('button.quiet', { onclick: async () => saveFile(`${m.name}.waymeet.json`, await store.exportMap(m.id)) }, 'Export'), h('button.quiet', { onclick: async () => { await store.saveMap({ ...s, name: `${m.name} (copy)`.slice(0, 60) }); route(); } }, 'Copy'), h('button.quiet', { onclick: async () => { if (await confirmBox('Delete map', `“${m.name}” will be gone for good. Rooms already using a copy keep theirs.`, 'Delete map')) { await store.del('maps', m.id); route(); } } }, 'Delete')); })) : h('p.hint', 'Draw maps here ahead of time, save them, and use them in any room. Give them layers for tunnels, cliffs and upper floors.')),
    h('section.shelf', h('header', h('h2', 'Rooms you host'), h('button', { onclick: host }, 'New room'), h('button.quiet', { onclick: bringIn }, 'Import')), rooms.length ? h('ul.items', rooms.sort((a, b) => b.created - a.created).map(r => h('li', h('div.main', h('a', { href: `#/room/${r.code}` }, r.name), h('small', `${Object.keys(r.scenes).length} map${Object.keys(r.scenes).length > 1 ? 's' : ''}, ${Object.keys(r.members).length} at the table. Code ${r.code}`)), h('button.quiet', { onclick: () => copyText(roomLink(r.code)) }, 'Copy invite'), h('button.quiet', { onclick: async () => saveFile(`${r.name}.waymeet.json`, await store.exportRoom(r.id)) }, 'Export'), h('button.quiet', { onclick: async () => { if (await confirmBox('Delete room', `“${r.name}”, its maps and its history will be gone for good.`, 'Delete room')) { await store.deleteRoom(r.id); route(); } } }, 'Delete')))) : h('p.hint', 'Host a room to build maps and run a game. Players can join while you have the room open.')),
    others.length > 0 && h('section.shelf', h('header', h('h2', 'Rooms you’ve joined')), h('ul.items', others.map(v => h('li', h('div.main', h('a', { href: `#/room/${v.code}` }, v.name), h('small', `Code ${v.code}`)), h('button.quiet', { onclick: async () => { await store.del('visited', v.code); route(); } }, 'Forget'))))),
    h('footer.legal', h('p', 'Your characters, maps, rooms and images are saved in this browser only. Clearing its data deletes them, so export anything you’d hate to lose.'), h('p', 'Rooms connect players directly to the host, which means people in a room can learn each other’s IP address. Share invites with people you trust.'), h('p', 'Waymeet is an unofficial fan-made tool, compatible with Pathfinder Second Edition. It is not published or endorsed by Paizo. Game mechanics are used under the ORC License. Links marked “Rules” open Archives of Nethys.'))));
}

async function character(id) {
  const row = await store.get('characters', id); if (!row) return missing('That character isn’t in this browser.');
  let c = normalize(row.data), mode = openChoices(c).length ? 'build' : 'play', view, saving = Promise.resolve(); const im = localImages(), box = h('div'); let timer;
  const show = e => { $('.tray')?.remove(); app.append(h('div.tray', { role: 'status' }, rollCard(e))); clearTimeout(timer); timer = setTimeout(() => $('.tray')?.remove(), 8000); };
  const ctx = {
    get: () => c, get mode() { return mode; }, setMode: m => { mode = m; view.redraw(); }, image: (r, a) => im.el(r, a),
    update: fn => { const n = structuredClone(c); fn(n); n.updated = Math.max(Date.now(), c.updated + 1); c = normalize(n); const snap = c; saving = saving.then(() => store.saveCharacter(id, snap)).catch(() => toast('Couldn’t save. This browser may be out of storage.', true)); },
    roll: m => { const r = roll(m.expr), e = { name: c.name || 'You', label: m.label, ...r }; if (m.double) { e.total *= 2; e.doubled = true; if (m.extra) { const x = roll(m.extra); e.total += x.total; e.terms = [...e.terms, ...x.terms]; } } if (m.type === 'damage') e.total = Math.max(1, e.total); if (m.dc) { e.dc = m.dc; e.degree = degree(e.total, m.dc, r.natural); } show(e); },
    pickPortrait: async () => {
      const mine = (await store.myAssets()).filter(a => a.kind === 'token'), d = dialog('Portrait', [h('div.row.tight', h('button.primary', { onclick: async () => { const f = await openFile('image/png,image/jpeg,image/webp,image/gif'); if (!f) return; try { set(`a:${(await store.importImage(f, 'token')).id}`); } catch (e) { toast(e.message, true); } } }, 'Upload an image')), h('div.swatches', mine.map(a => h('button', { onclick: () => set(`a:${a.id}`) }, im.el(`a:${a.id}`), a.name)), Object.entries(TOKENS).map(([t, [l]]) => h('button', { onclick: () => set(`t:${t}`) }, im.el(`t:${t}`), l)))], { wide: true });
      const set = ref => { ctx.update(x => { x.portrait = ref; }); view.redraw(); d.close(); };
    },
  };
  view = mountSheet(box, ctx);
  return h('div', top(h('button', { onclick: () => print() }, 'Print'), h('button', { onclick: async () => { await saving; saveFile(`${c.name || 'character'}.waymeet.json`, await store.exportCharacter(id)); } }, 'Export')), h('main.page', box));
}
const missing = text => h('div', top(), h('main.page', h('h1', { style: 'margin:3rem 0 1rem' }, text), h('p', h('a', { href: '#/' }, 'Back to the start'))));

async function route() {
  const mine = ++turn; await leave?.(); leave = null; $('.tray')?.remove(); document.querySelectorAll('dialog').forEach(d => d.close());
  const [, page, id] = location.hash.split('/');
  try {
    if (page === 'room' && /^[A-Z0-9]{8}$/i.test(id ?? '')) { if (!await needName()) return go('#/'); if (mine === turn) leave = mountRoom(app, id.toUpperCase()); return; }
    if (page === 'map' && id) { if (mine === turn) leave = mountRoom(app, null, { mapId: id }); return; }
    const el = page === 'character' ? await character(id) : page ? missing('There’s nothing at this address.') : await home(); if (mine === turn) { app.replaceChildren(el); scrollTo(0, 0); }
  } catch (e) { console.error(e); app.replaceChildren(h('main.page', h('h1', { style: 'margin:3rem 0 1rem' }, 'Waymeet couldn’t open'), h('p', 'This browser is blocking saved data. Private windows sometimes do this. Try a normal window.'))); }
}
addEventListener('waymeet-blocked', () => toast('Close your other Waymeet tabs to finish updating.', true));
addEventListener('hashchange', route); route();
