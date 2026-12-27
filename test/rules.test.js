import test from 'node:test';
import assert from 'node:assert/strict';
import { roll, degree } from '../site/shared/dice.js';
import { normalize, derive, openChoices, featSlots, slots, gridFeet, skillPicks, abilityMods, heighten } from '../site/shared/rules.js';
import { CLASSES, ANCESTRIES, BACKGROUNDS, WEAPONS, SPELLS, FEATS, ARMOR } from '../site/shared/data.js';

const seq = (...v) => () => v.shift();
const fighter = (x = {}) => normalize({ name: 'Test', level: 1, ancestry: 'dwarf', heritage: 'Rock', background: 'warrior', cls: 'fighter', boosts: { anc: ['str'], bg: ['str', 'con'], cls: ['str'], free: ['str', 'con', 'dex', 'wis'] }, skills: ['acrobatics', 'medicine', 'society'], feats: { ancestry1: 'Rock Runner', class1: 'Double Slice' }, weapons: [{ base: 'Longsword' }], armor: { base: 'Full Plate' }, ...x });

test('dice notation', () => {
  assert.equal(roll('2d6+3', seq(4, 5)).total, 12);
  assert.equal(roll('2d20kh1 - 1', seq(4, 17)).total, 16);
  assert.equal(roll('2d20kl1', seq(4, 17)).natural, 4);
  for (const bad of ['', 'abc', '2d6 3', '999d6', '1d1', '2d6+', '1d20;x']) assert.throws(() => roll(bad), bad);
});
test('degrees of success', () => {
  assert.equal(degree(25, 15, 12), 3); assert.equal(degree(15, 15, 5), 2); assert.equal(degree(14, 15, 5), 1); assert.equal(degree(5, 15, 3), 0);
  assert.equal(degree(24, 25, 20), 2, 'a natural 20 raises a failure'); assert.equal(degree(16, 15, 1), 1, 'a natural 1 lowers a success'); assert.equal(degree(40, 15, 20), 3);
});
test('level 1 dwarf fighter', () => {
  const c = fighter(), d = derive(c);
  assert.deepEqual(d.mods, { str: 4, dex: 1, con: 3, int: 0, wis: 2, cha: -1 });
  assert.equal(d.hpMax, 10 + 10 + 3); assert.equal(d.ac.mod, 10 + 0 + 3 + 6); assert.equal(d.saves.fort.mod, 3 + 5); assert.equal(d.per.mod, 2 + 5);
  assert.equal(d.speed, 15, 'full plate slows by 10, reduced by 5 for enough Strength');
  const s = d.strikes[1]; assert.equal(s.mod, 4 + 5); assert.equal(s.damage, '1d8+4'); assert.deepEqual(s.map, [0, -5, -10]);
  assert.deepEqual(openChoices(c), []);
});
test('runes, specialization and weapon group at level 7', () => {
  const s = derive(fighter({ level: 7, fighterGroup: 'sword', weapons: [{ base: 'Longsword', potency: 1, striking: 1 }] })).strikes[1];
  assert.equal(s.mod, 4 + 7 + 6 + 1); assert.equal(s.damage, '2d8+7');
});
test('boosts above +4 count half', () => {
  const b = { ...fighter().boosts, 5: ['str', 'con', 'dex', 'wis'], 10: ['str', 'con', 'dex', 'wis'] };
  assert.equal(abilityMods(fighter({ level: 5, boosts: b })).str, 4); assert.equal(abilityMods(fighter({ level: 10, boosts: b })).str, 5);
});
test('conditions: worst status penalty applies, off-guard is separate', () => {
  const base = derive(fighter()), d = derive(fighter({ conditions: { frightened: 1, clumsy: 2, 'off-guard': 1 } }));
  assert.equal(d.ac.mod, base.ac.mod - 4); assert.equal(d.saves.ref.mod, base.saves.ref.mod - 2); assert.equal(d.saves.fort.mod, base.saves.fort.mod - 1);
  assert.equal(derive(fighter({ level: 3, conditions: { drained: 2 } })).hpMax, derive(fighter({ level: 3 })).hpMax - 6);
});
test('warpriest gains martial weapons at 3; wizards never', () => {
  const at = (cls, sub, level) => derive(normalize({ cls, sub, level, weapons: [{ base: 'Longsword' }] })).strikes[1].rank;
  assert.equal(at('cleric', 'Warpriest', 2), 0); assert.equal(at('cleric', 'Warpriest', 3), 1); assert.equal(at('cleric', 'Warpriest', 7), 2); assert.equal(at('wizard', null, 20), 0);
});
test('deadly and fatal criticals', () => {
  const [, rapier, pick] = derive(fighter({ weapons: [{ base: 'Rapier', striking: 2 }, { base: 'Pick' }] })).strikes;
  assert.equal(rapier.crit.extra, '2d8'); assert.deepEqual(pick.crit, { expr: '1d10+4', extra: '1d10' });
});
test('spell slots', () => {
  assert.deepEqual(slots(3, 1), { 1: 2 }); assert.deepEqual(slots(3, 4), { 1: 3, 2: 3 }); assert.deepEqual(slots(4, 5), { 1: 4, 2: 4, 3: 3 }); assert.equal(slots(3, 20)[10], 1);
});
test('duplicate training becomes a free pick', () => {
  const c = x => normalize({ cls: 'ranger', background: x }); assert.equal(skillPicks(c('hunter')), skillPicks(c('guard')) + 1);
});
test('feat schedule', () => {
  assert.equal(featSlots(normalize({ cls: 'wizard', level: 1 })).length, 1); assert.deepEqual(featSlots(normalize({ cls: 'rogue', level: 2 })).map(s => s.id), ['ancestry1', 'class1', 'skill1', 'class2', 'skill2']);
});
test('every combination derives finite numbers at every level', () => {
  for (const cls of Object.keys(CLASSES)) for (const sub of [null, ...Object.keys(CLASSES[cls].subs)]) for (let level = 1; level <= 20; level++) {
    const d = derive(normalize({ cls, sub, level, ancestry: Object.keys(ANCESTRIES)[level % 16], background: Object.keys(BACKGROUNDS)[level % 20], weapons: Object.keys(WEAPONS).slice(level * 4, level * 4 + 20).map(base => ({ base })) }));
    for (const n of [d.hpMax, d.ac.mod, d.per.mod, d.speed, ...Object.values(d.saves).map(s => s.mod), ...Object.values(d.skills).map(s => s.mod), ...d.strikes.map(s => s.mod)]) assert.ok(Number.isFinite(n), `${cls} ${sub} ${level}`);
    for (const s of d.strikes) roll(s.damage);
  }
});
test('hostile saved data is made safe', () => {
  for (const bad of [null, 5, 'x', [], { boosts: 7, skills: 'no', level: 'NaN', hp: {}, armor: null, weapons: [null, { base: '__proto__' }], cls: 'constructor', conditions: { toString: 4 } }]) derive(normalize(bad));
});
test('grid distance alternates diagonals', () => { assert.equal(gridFeet(1, 1), 5); assert.equal(gridFeet(2, 2), 15); assert.equal(gridFeet(3, 1), 15); assert.equal(gridFeet(4, 4), 30); });
test('imported data has the expected shape', () => {
  assert.equal(Object.keys(ANCESTRIES).length, 16); assert.ok(FEATS.length > 1500); assert.ok(ARMOR['Full Plate'] && WEAPONS.Longsword.cat === 'martial');
  for (const [n, s] of Object.entries(SPELLS)) for (let r = Math.max(1, s.rank); r <= 10; r++) { const d = heighten(s.roll, s.rank, r); if (d) assert.doesNotThrow(() => roll(d), `${n} at ${r}: ${d}`); }
  assert.equal(heighten(SPELLS.Fireball.roll, 3, 5), '6d6+2d6+2d6');
});
test('thrown and ranged weapons', () => {
  const [, dagger, javelin, bow] = derive(fighter({ weapons: [{ base: 'Dagger' }, { base: 'Javelin' }, { base: 'Longbow' }] })).strikes;
  assert.equal(dagger.attr, 'str'); assert.equal(javelin.attr, 'dex'); assert.equal(javelin.damage, '1d6+4'); assert.equal(bow.damage, '1d8');
});
