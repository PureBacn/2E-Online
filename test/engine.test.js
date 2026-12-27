import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, newRoom, TERRAINS, cleanScene, sceneFrom, upgradeScene, fogOpen } from '../site/shared/engine.js';
import { TEMPLATES } from '../site/shared/maps.js';

function setup(rolls = []) {
  const box = { gm: [], ann: [], bob: [] };
  const room = new Room(newRoom({ name: 'R', hostId: 'gm', hostName: 'GM', template: 'meadow' }), { send: (u, m) => (box[u] ??= []).push(structuredClone(m)), rng: n => rolls.length ? rolls.shift() : Math.ceil(n / 2) });
  for (const [u, n] of [['gm', 'GM'], ['ann', 'Ann'], ['bob', 'Bob']]) room.join(u, n);
  const last = (u, t) => box[u].findLast(m => m.t === t), scene = room.s.active, S = () => room.s.scenes[scene], ground = () => S().levels.find(l => l.z === 0);
  const act = (u, op, m = {}) => { const n = box[u].length; room.handle(u, { op, ...m }); return box[u].slice(n).find(m => m.t === 'error')?.text ?? null; };
  const npc = (x = {}) => { assert.equal(act('gm', 'token.add', { scene, token: { name: 'Orc', x: 5, y: 5, level: 1, ...x } }), null); return Object.values(room.s.scenes[scene].tokens).at(-1).id; };
  const hero = (u = 'ann') => { act(u, 'char.bring', { id: `char-${u}-1`, data: { name: `Hero ${u}`, cls: 'fighter', ancestry: 'human' } }); act(u, 'token.mine', { x: 1, y: 1 }); return Object.values(room.s.scenes[scene].tokens).find(t => t.owner === u).id; };
  return { room, box, last, act, scene, npc, hero, S, ground };
}

test('players cannot use gamemaster actions', () => {
  const { act, scene, npc, room } = setup(), id = npc();
  for (const [op, m] of [['scene.add', {}], ['scene.show', { scene }], ['fog.set', { scene, on: true }], ['token.add', { scene, token: { x: 0, y: 0 } }], ['token.move', { scene, id, x: 0, y: 0 }], ['token.edit', { scene, id, set: { hp: 0 } }], ['token.del', { scene, id }], ['token.damage', { scene, ids: [id], delta: -5 }], ['tiles.set', { scene, cells: { '0,0': 'lava' } }], ['prop.add', { scene, prop: {} }], ['gm.give', { to: 'ann' }], ['member.kick', { id: 'bob' }], ['init.end', {}], ['room.edit', { name: 'x' }], ['constructor', {}], ['toString', {}]]) assert.ok(act('ann', op, m), op);
  assert.equal(room.s.scenes[scene].tokens[id].x, 5);
});
test('hidden and fogged things never reach players', () => {
  const { box, act, scene, npc, last, ground, S } = setup(), id = npc({ name: 'Ambusher', hidden: true }), level = ground().id, foes = () => box.ann.findLast(m => m.t === 'tokens' || m.t === 'scene'), seen = () => (foes().tokens ?? foes().scene.tokens).filter(t => !t.owner).length;
  act('gm', 'init.add', { scene, ids: [id] }); assert.ok(!JSON.stringify(box.ann).includes('Ambusher')); assert.ok(JSON.stringify(box.gm).includes('Ambusher'));
  act('gm', 'token.edit', { scene, id, set: { hidden: false } }); assert.equal(seen(), 1);
  act('gm', 'tiles.set', { scene, level, cells: { '3,3': 'lava' } }); act('gm', 'fog.set', { scene, on: true }); assert.equal(seen(), 0); assert.deepEqual(last('ann', 'scene').scene.levels[0].tiles, {});
  act('gm', 'tiles.set', { scene, level, cells: { '4,3': 'lava' } }); assert.deepEqual(last('ann', 'tiles').cells, {});
  act('gm', 'fog.set', { scene, level, cells: { '5,5': 1, '3,3': 1 } }); assert.equal(seen(), 1); assert.deepEqual(last('ann', 'fog').tiles, { '3,3': 'lava' });
  act('gm', 'fog.set', { scene, level, all: true }); assert.ok(fogOpen(ground().fog, '20,3')); act('gm', 'fog.set', { scene, level, cells: { '20,3': 0 } }); assert.ok(!fogOpen(ground().fog, '20,3'));
});
test('creature statistics and DCs stay with the gamemaster', () => {
  const { act, npc, last, hero } = setup([15]), id = npc(); hero();
  const t = last('ann', 'tokens').tokens.find(t => t.id === id); for (const k of ['ac', 'hp', 'maxHp', 'attack', 'notes']) assert.equal(t[k], undefined, k);
  act('ann', 'roll', { expr: '1d20+7', label: 'Longsword', target: id });
  assert.equal(last('ann', 'log').entry.dc, undefined); assert.equal(last('ann', 'log').entry.degree, 2); assert.equal(last('gm', 'log').entry.dc, 15);
});
test('secret rolls', () => {
  const { act, last, box } = setup(); act('ann', 'roll', { expr: '1d20', secret: 'blind', label: 'Recall' });
  assert.equal(last('ann', 'log').entry.total, undefined); assert.ok(last('gm', 'log').entry.total); assert.equal(last('bob', 'log'), undefined);
  const n = box.ann.length; act('gm', 'chat', { text: '/gmr 1d20' }); assert.equal(box.ann.length, n);
});
test('damage reaches the sheet, temporary HP first; players cannot edit others', () => {
  const { act, scene, hero, room, last } = setup(), id = hero(); hero('bob');
  act('ann', 'char.edit', { data: { ...room.s.members.ann.char.data, tempHp: 3 } });
  const before = room.s.scenes[scene].tokens[id].hp; act('gm', 'token.damage', { scene, ids: [id], delta: -8 });
  assert.equal(room.s.scenes[scene].tokens[id].hp, before - 5); assert.equal(last('ann', 'char').char.data.hp, before - 5); assert.equal(last('ann', 'char').char.data.tempHp, 0);
  assert.ok(act('ann', 'char.edit', { uid: 'bob', hp: 0 }));
});
test('initiative order, turns, frightened and removal', () => {
  const { act, scene, npc, hero, room } = setup([10, 10]), h = hero(), a = npc(); room.s.scenes[scene].tokens[a].perception = room.s.scenes[scene].tokens[h].perception;
  act('ann', 'init.add', { ids: [h] }); act('gm', 'init.add', { scene, ids: [a] });
  assert.deepEqual(room.s.init.entries.map(e => e.id), [a, h], 'creature wins the tie');
  assert.ok(act('ann', 'init.next')); act('gm', 'init.next'); act('gm', 'token.edit', { scene, id: a, set: { conditions: { frightened: 2 } } });
  assert.ok(act('ann', 'init.next'), 'not Ann’s turn'); act('gm', 'init.next'); assert.equal(room.s.scenes[scene].tokens[a].conditions.frightened, 1); assert.equal(room.s.init.current, h);
  assert.equal(act('ann', 'init.next'), null); assert.equal(room.s.init.round, 2); act('gm', 'token.del', { scene, id: a }); assert.equal(room.s.init.current, h);
});
test('open building lets players edit only what they see', () => {
  const { act, scene, ground } = setup(), level = ground().id; act('gm', 'room.edit', { openBuild: true }); assert.equal(act('ann', 'tiles.set', { scene, level, cells: { '0,0': 'water', '999,1': 'water' } }), null); assert.deepEqual(ground().tiles, { '0,0': 'water' });
  act('gm', 'layer.add', { scene, below: true }); act('gm', 'fog.set', { scene, on: true }); act('ann', 'tiles.set', { scene, level, cells: { '1,1': 'lava' } }); assert.equal(ground().tiles['1,1'], undefined);
  assert.ok(act('gm', 'tiles.set', { scene, level, cells: { '0,0': 'nope' } }));
});
test('handing over the gamemaster role changes what each side sees', () => {
  const { act, npc, last } = setup(); npc({ hidden: true }); act('gm', 'gm.give', { to: 'ann' }); const foes = u => last(u, 'welcome').scene.tokens.filter(t => !t.owner).length; assert.equal(foes('ann'), 1); assert.equal(foes('gm'), 0); assert.equal(act('gm', 'gm.give', { to: 'gm' }), null, 'the host can take it back');
});
test('removed players stay out', () => { const { act, hero, room, last } = setup(); hero(); act('gm', 'member.kick', { id: 'ann' }); room.join('ann', 'Ann'); assert.equal(last('ann', 'refused').t, 'refused'); assert.ok(!room.online.has('ann')); assert.ok(act('ann', 'chat', { text: 'hi' }) === null && !room.s.log.some(e => e.text === 'hi')); });
test('starter maps are valid', () => { for (const [k, t] of Object.entries(TEMPLATES)) { const m = t.build(); for (const o of [m, ...m.layers]) for (const [c, v] of Object.entries(o.tiles)) { assert.ok(TERRAINS.includes(v), `${k} ${v}`); const [x, y] = c.split(',').map(Number); assert.ok(x >= 0 && y >= 0 && x < m.w && y < m.h); } } });
test('state survives saving', () => { const { room, hero, npc } = setup(); hero(); npc(); assert.deepEqual(JSON.parse(JSON.stringify(room.s)), JSON.parse(JSON.stringify(structuredClone(room.s)))); });

test('players appear on the map without doing anything', () => {
  const { room, act, S, last, scene } = setup(), own = u => Object.values(S().tokens).filter(t => t.owner === u);
  assert.equal(own('ann').length, 1); assert.equal(own('bob').length, 1); assert.equal(own('gm').length, 0); assert.notDeepEqual([own('ann')[0].x, own('ann')[0].y], [own('bob')[0].x, own('bob')[0].y]);
  assert.ok(last('ann', 'welcome').scene.tokens.some(t => t.owner === 'ann')); const id = own('ann')[0].id;
  act('ann', 'char.bring', { id: 'char-ann-1', data: { name: 'Hero', cls: 'fighter', ancestry: 'human' } }); assert.equal(own('ann').length, 1); assert.equal(own('ann')[0].id, id); assert.equal(own('ann')[0].name, 'Hero'); assert.ok(own('ann')[0].maxHp > 0);
  act('gm', 'fog.set', { scene, on: true }); assert.ok(last('bob', 'scene').scene.tokens.some(t => t.owner === 'ann'), 'the party stays visible in fog');
  act('gm', 'scene.add', { template: 'crypt' }); const next = last('gm', 'scene').scene.id; act('gm', 'scene.show', { scene: next }); assert.equal(own('ann').length, 0); const there = room.s.scenes[next], t = there.tokens[id]; assert.ok(t); assert.equal(there.levels[0].tiles[`${t.x},${t.y}`], 'stone');
  assert.equal(last('ann', 'scene').scene.id, next); room.leave('ann'); room.join('ann', 'Ann'); assert.equal(Object.values(there.tokens).filter(x => x.owner === 'ann').length, 1);
});
test('tunnels stay secret until a player goes down, by a linked way only', () => {
  const { act, last, S, scene, ground, box, npc } = setup(); act('gm', 'layer.add', { scene, below: true }); const low = S().levels[0], g = ground(); assert.equal(low.z, -1); assert.equal(low.base, 'rock');
  act('gm', 'tiles.set', { scene, level: low.id, cells: { '2,2': 'cave' } }); act('gm', 'token.add', { scene, level: low.id, token: { name: 'Lurker', x: 9, y: 9 } }); act('gm', 'layer.edit', { scene, level: low.id, name: 'Sunken way' });
  assert.ok(!/Lurker|Sunken|cave/.test(JSON.stringify(box.ann)));
  const me = Object.values(S().tokens).find(t => t.owner === 'ann'); act('gm', 'prop.add', { scene, level: g.id, prop: { art: 'p:stairs', x: 4, y: 4, w: 1, h: 1 } }); act('gm', 'prop.link', { scene, level: g.id, id: g.props[0].id, to: low.id }); assert.equal(low.props[0].link, g.id, 'the other end is made for you');
  assert.ok(act('ann', 'token.level', { scene, id: me.id, to: low.id })); act('ann', 'token.move', { scene, id: me.id, x: 4, y: 4 }); assert.equal(act('ann', 'token.level', { scene, id: me.id, to: low.id }), null);
  const v = last('ann', 'scene').scene; assert.deepEqual(v.levels.map(l => l.id), [low.id]); assert.ok(v.tokens.some(t => t.name === 'Lurker')); assert.ok(!last('bob', 'tokens').tokens.some(t => t.name === 'Lurker' || t.owner === 'ann'));
  act('gm', 'layer.del', { scene, level: low.id }); assert.equal(me.level, g.id); assert.equal(g.props[0].link, undefined); assert.ok(act('gm', 'layer.del', { scene, level: g.id }));
});
test('cliff tops show from below; upper floors do not, and they hide what is under them', () => {
  const { act, last, S, scene, ground } = setup(); act('gm', 'layer.add', { scene }); const top = S().levels.at(-1); assert.deepEqual(last('ann', 'scene').scene.levels.map(l => l.z), [0, 1]);
  act('gm', 'layer.edit', { scene, level: top.id, open: false }); assert.deepEqual(last('ann', 'scene').scene.levels.map(l => l.z), [0]);
  act('gm', 'token.add', { scene, level: ground().id, token: { name: 'Cook', x: 3, y: 3 } }); const me = Object.values(S().tokens).find(t => t.owner === 'ann'), sees = () => { const m = act('ann', 'noop') && null; const b = last('ann', 'tokens'); return b.tokens.some(t => t.name === 'Cook'); };
  act('gm', 'token.level', { scene, id: me.id, to: top.id }); act('gm', 'tiles.set', { scene, level: top.id, cells: { '9,9': 'wood' } }); assert.ok(sees()); act('gm', 'tiles.set', { scene, level: top.id, cells: { '3,3': 'wood' } }); assert.ok(!sees());
});
test('maps grow on every side and everything keeps its place', () => {
  const { act, S, scene, ground, npc, last } = setup(), id = npc(), level = ground().id; act('gm', 'tiles.set', { scene, level, cells: { '5,5': 'lava' } }); act('gm', 'prop.add', { scene, level, prop: { art: 'p:rock', x: 5, y: 5, w: 1, h: 1 } }); act('gm', 'fog.set', { scene, level, cells: { '5,5': 1 } });
  const { w, h } = S(); assert.equal(act('gm', 'scene.grow', { scene, left: 10, top: 20, right: 30, bottom: 40 }), null); assert.deepEqual([S().w, S().h], [w + 40, h + 60]); assert.deepEqual(last('ann', 'scene').shift, [10, 20]);
  assert.equal(ground().tiles['15,25'], 'lava'); assert.ok(fogOpen(ground().fog, '15,25')); assert.deepEqual([ground().props[0].x, S().tokens[id].x, S().tokens[id].y], [15, 15, 25]);
  act('gm', 'scene.grow', { scene, left: -10, top: -20 }); assert.equal(ground().tiles['5,5'], 'lava'); assert.ok(act('gm', 'scene.grow', { scene, right: 499 })); assert.ok(act('ann', 'scene.grow', { scene, right: 5 }));
});
test('saved maps come back whole, and damaged ones are refused or cleaned', () => {
  const { act, room, npc, scene, S, last } = setup(); npc({ name: 'Guard dog' }); const copy = cleanScene(JSON.parse(JSON.stringify(S()))); assert.equal(Object.values(copy.tokens).length, 1, 'creatures are kept, players are not'); assert.equal(Object.values(copy.tokens)[0].name, 'Guard dog'); assert.notEqual(copy.id, scene);
  const mine = cleanScene(sceneFrom(TEMPLATES.mine.build())); assert.deepEqual(mine.levels.map(l => l.z), [-1, 0, 1]); assert.equal(mine.levels.flatMap(l => l.props).filter(p => p.link).length, 6); for (const p of mine.levels.flatMap(l => l.props)) if (p.link) assert.ok(mine.levels.some(l => l.id === p.link));
  assert.equal(act('gm', 'scene.add', { data: mine }), null); assert.equal(last('gm', 'scene').scene.name, 'Cliffside mine'); for (const bad of [{}, { w: 5, h: 5, levels: [] }, { levels: 'x' }, 7]) assert.ok(act('gm', 'scene.add', { data: bad }), JSON.stringify(bad)); assert.ok(act('ann', 'scene.add', { data: mine }));
  const dirty = cleanScene({ w: 9999, h: 10, levels: [{ id: 'a', z: 0, tiles: { '1,1': 'evil', '2,2': 'grass', x: 'grass' }, props: [null, { art: 'javascript:1', x: 1, y: 1, w: 1, h: 1 }] }], tokens: {} }); assert.equal(dirty.w, 500); assert.deepEqual(dirty.levels[0].tiles, { '2,2': 'grass' });
});
test('rooms from before layers are upgraded', () => {
  const s = upgradeScene({ id: 'x', name: 'Old', w: 10, h: 10, bg: null, tiles: { '1,1': 'wall' }, props: [], tokens: { t: { id: 't', x: 1, y: 1 } }, fog: { on: true, open: { '1,1': 1 } } }); assert.equal(s.levels[0].tiles['1,1'], 'wall'); assert.ok(s.fogOn && fogOpen(s.levels[0].fog, '1,1')); assert.equal(s.tokens.t.level, s.levels[0].id);
});
test('new players land where the fog is lifted', () => {
  const { room, act, S, scene, ground } = setup(), own = () => Object.values(S().tokens).find(t => t.owner === 'cat'); S().start = { x: 2, y: 2, level: ground().id };
  act('gm', 'fog.set', { scene, on: true }); room.join('cat', 'Cat'); assert.ok(own(), 'still placed when nothing is revealed'); act('gm', 'token.del', { scene, id: own().id });
  act('gm', 'fog.set', { scene, level: ground().id, cells: { '9,9': 1 } }); room.join('cat', 'Cat'); assert.deepEqual([own().x, own().y], [9, 9]);
});

test('icons take any shape and size, follow the character, and are the owner’s to change', () => {
  const { room, act, S, scene, last, npc } = setup(), own = () => Object.values(S().tokens).find(t => t.owner === 'ann'), look = (u, set, id = own().id) => act(u, 'token.look', { scene, id, set });
  assert.equal(look('ann', { art: 'a:abcdefgh12', shape: 'none', scale: 6 }), null); assert.deepEqual([own().art, own().shape, own().scale], ['a:abcdefgh12', 'none', 6]);
  act('ann', 'char.bring', { id: 'char-ann-1', data: { name: 'Hero', portrait: 't:wizard' } }); assert.equal(own().art, 'a:abcdefgh12', 'a look chosen earlier moves onto the character'); assert.equal(last('ann', 'char').char.data.icon.scale, 6);
  look('ann', { scale: .3 }); assert.deepEqual([own().art, own().shape, own().scale], ['a:abcdefgh12', 'none', .3]); assert.equal(last('bob', 'tokens').tokens.find(t => t.owner === 'ann').scale, .3);
  look('ann', { art: null }); assert.equal(own().art, 't:wizard'); look('gm', { shape: 'hexagon' }); assert.equal(own().shape, 'hexagon'); assert.ok(look('bob', { scale: 9 })); look('ann', { scale: 1e9, shape: 'evil' }); assert.deepEqual([own().scale, own().shape], [20, 'circle']);
  const id = npc(); look('gm', { shape: 'square', scale: 2 }, id); const kept = Object.values(cleanScene(JSON.parse(JSON.stringify(S()))).tokens)[0]; assert.deepEqual([kept.shape, kept.scale], ['square', 2]);
});
test('awards arrive exactly once, even over an older or offline sheet', () => {
  const { room, act, last } = setup(), c = u => room.s.members[u].char.data, bring = (u, data) => act(u, 'char.bring', { id: `char-${u}-1`, data }); assert.ok(act('gm', 'award', { ids: ['ann'], xp: 10 })); bring('ann', { name: 'Ada' }); bring('bob', { name: 'Bo' });
  const old = structuredClone(c('ann')); assert.equal(act('gm', 'award', { ids: ['ann', 'bob'], xp: 80, hero: 1 }), null); assert.deepEqual([c('ann').xp, c('ann').hero, c('bob').xp], [80, 2, 80]); assert.equal(last('ann', 'log').entry.text, 'Ada and Bo gain 80 XP and 1 Hero Point.');
  act('ann', 'char.edit', { data: { ...old, notes: 'mid-edit' } }); assert.deepEqual([c('ann').xp, c('ann').hero, c('ann').notes], [80, 2, 'mid-edit']);
  const home = structuredClone(c('ann')); room.leave('ann'); act('gm', 'award', { ids: ['ann'], xp: 40 }); room.join('ann', 'Ann'); bring('ann', { ...home, notes: 'at home', updated: Date.now() + 5 }); assert.deepEqual([c('ann').xp, c('ann').notes], [120, 'at home']); bring('ann', c('ann')); assert.equal(c('ann').xp, 120);
  act('gm', 'award', { ids: ['ann'], hero: 1 }); assert.equal(c('ann').hero, 3); assert.ok(act('gm', 'award', { ids: ['ann'], hero: 1 })); act('gm', 'award', { ids: ['ann'], xp: -500 }); assert.equal(c('ann').xp, 0); assert.ok(act('ann', 'award', { ids: ['ann'], xp: 10 }), 'players can’t award');
  act('gm', 'char.edit', { uid: 'bob', hero: 0, xp: 990 }); assert.deepEqual([c('bob').hero, c('bob').xp], [0, 990]);
});

test('free movement lets players change layers without stairs', () => {
  const { act, S, scene, last } = setup(), me = () => Object.values(S().tokens).find(t => t.owner === 'ann'); act('gm', 'layer.add', { scene, below: true }); const low = S().levels[0].id, go = () => act('ann', 'token.level', { scene, id: me().id, to: low });
  assert.ok(go()); assert.ok(act('ann', 'room.edit', { freeMove: true })); act('gm', 'room.edit', { freeMove: true }); assert.equal(last('ann', 'scene').scene.layerNames.length, 2); assert.equal(go(), null); assert.equal(me().level, low);
});
test('planned moves are shown, then confirmed or dropped', () => {
  const { act, S, scene, last, npc } = setup(), me = () => Object.values(S().tokens).find(t => t.owner === 'ann'), seen = () => last('bob', 'tokens').tokens.find(t => t.owner === 'ann'), { x, y } = me();
  act('ann', 'token.plan', { scene, id: me().id, x: x + 3, y }); assert.deepEqual(seen().plan, { x: x + 3, y }); assert.deepEqual([me().x, me().y], [x, y]); assert.ok(act('bob', 'token.plan', { scene, id: me().id, x: 0, y: 0 }));
  act('ann', 'token.move', { scene, id: me().id, x: x + 3, y }); assert.equal(seen().plan, undefined); assert.equal(seen().x, x + 3); const id = npc({ name: 'Sneak', hidden: true }); act('gm', 'token.plan', { scene, id, x: 1, y: 1 }); assert.ok(!JSON.stringify(last('bob', 'tokens')).includes('Sneak'));
});
test('pointers are shared but never give away hidden things', () => {
  const { room, act, S, scene, ground, box, npc } = setup(), level = ground().id, at = (u, x, y) => { box.bob.length = 0; room.handle(u, { op: 'cursor', scene, level, x, y }); return box.bob.filter(m => m.t === 'cursor'); };
  assert.deepEqual([at('ann', 2.5, 2.5)[0].x, box.ann.some(m => m.t === 'cursor')], [2.5, false]); const id = npc({ hidden: true }), t = S().tokens[id]; at('gm', 0, 0); assert.deepEqual(at('gm', t.x + .5, t.y + .5), [{ t: 'cursor', uid: 'gm', off: true }]); assert.deepEqual(at('gm', t.x + .5, t.y + .5), []);
  act('gm', 'fog.set', { scene, on: true }); assert.deepEqual(at('gm', 2, 2), []); act('gm', 'layer.add', { scene, below: true }); room.handle('gm', { op: 'cursor', scene, level: S().levels[0].id, x: 1, y: 1 }); assert.ok(!box.bob.some(m => m.t === 'cursor')); at('ann', NaN, 'x');
});
test('anyone can highlight squares they see, and clear only their own', () => {
  const { act, S, scene, ground, last } = setup(), level = ground().id, set = (u, cells) => act(u, 'mark.set', { scene, level, cells }), seen = u => last(u, 'marks').marks[level]; set('ann', { '1,1': 1, '2,1': 1, '999,1': 1 }); assert.deepEqual(seen('bob'), { '1,1': 'ann', '2,1': 'ann' });
  set('bob', { '1,1': 0 }); assert.equal(seen('bob')['1,1'], 'ann'); act('bob', 'mark.clear', { scene, all: true }); assert.equal(Object.keys(seen('bob')).length, 2); act('gm', 'scene.grow', { scene, left: 4 }); assert.equal(S().marks[level]['5,1'], 'ann');
  act('gm', 'fog.set', { scene, on: true }); set('gm', { '9,9': 1 }); assert.deepEqual(seen('bob'), {}); act('gm', 'fog.set', { scene, level, cells: { '9,9': 1 } }); assert.deepEqual(seen('bob'), { '9,9': 'gm' }); set('ann', { '0,0': 1 }); assert.equal(S().marks[level]['0,0'], undefined); act('gm', 'mark.clear', { scene, all: true }); assert.deepEqual(S().marks[level], {});
});
test('the gamemaster can give any item, and it lands on the sheet once', () => {
  const { room, act, last } = setup(), c = () => room.s.members.ann.char.data, give = (item, u = 'gm') => act(u, 'item.give', { ids: ['ann'], item }); assert.ok(give({ name: 'Rope' })); act('ann', 'char.bring', { id: 'char-ann-1', data: { name: 'Ada' } }); const old = structuredClone(c()), had = old.gear.length;
  give({ name: 'Moonlit key', qty: 2, bulk: .1 }); assert.equal(last('ann', 'log').entry.text, 'Ada receives Moonlit key × 2.'); give({ name: 'Moonlit key', qty: 1, bulk: .1 }); assert.deepEqual(c().gear.slice(had), [{ name: 'Moonlit key', qty: 3, bulk: .1 }]);
  act('ann', 'char.edit', { data: old }); assert.equal(c().gear.at(-1).qty, 3); give({ name: 'Longsword' }); assert.equal(c().weapons.at(-1).base, 'Longsword'); assert.ok(give({ name: ' ' })); assert.ok(give({ name: 'Crown' }, 'ann'));
});
