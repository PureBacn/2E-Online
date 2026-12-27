// Builds site/shared/srd.js from a local checkout of github.com/foundryvtt/pf2e.
//   node tools/import-srd.mjs <checkout>/packs/pf2e
// Takes only facts (names, levels, traits, numbers) from entries tagged ORC in the two player rulebooks.
// Descriptions, artwork and anything tagged OGL are deliberately left out.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.argv[2], BOOKS = ['Pathfinder Player Core', 'Pathfinder Player Core 2'];
async function load(dir) {
  const files = (await readdir(join(root, dir), { recursive: true })).filter(f => f.endsWith('.json') && !f.includes('_folders')), out = [];
  for (let i = 0; i < files.length; i += 64) out.push(...await Promise.all(files.slice(i, i + 64).map(async f => JSON.parse(await readFile(join(root, dir, f), 'utf8')))));
  return out.filter(j => { const p = j.system?.publication; return p?.license === 'ORC' && p.remaster && BOOKS.includes(p.title); }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
const [feats, spells, equipment, backgrounds, heritages, ancestries] = await Promise.all(['feats', 'spells/spells', 'equipment', 'backgrounds', 'heritages', 'ancestries'].map(load));
const gp = p => { const v = p?.value ?? {}; return +((v.pp ?? 0) * 10 + (v.gp ?? 0) + (v.sp ?? 0) / 10 + (v.cp ?? 0) / 100).toFixed(2); };
const trait = t => /^(deadly|fatal|fatal-aim|two-hand|jousting)-d\d+$/.test(t) ? t.replace(/-(d\d+)$/, ' $1') : t.replace(/^versatile-(\w)$/, (_, x) => `versatile ${x.toUpperCase()}`).replace(/^(volley|thrown)-(\d+)$/, '$1 $2 ft').replaceAll('-', ' ').replace(/^off guard$/, 'off-guard');
const ATTR = Object.keys({ str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }), short = b => Object.values(b ?? {}).map(x => x.value).filter(v => v.length && v.length < 6);
const T = { bludgeoning: 'B', piercing: 'P', slashing: 'S' }, SIZE = { sm: 'Small', med: 'Medium', lg: 'Large', tiny: 'Tiny' }, VIS = { normal: 'Normal', darkvision: 'Darkvision', 'low-light-vision': 'Low-light vision', lowLightVision: 'Low-light vision' };

const out = {};
out.feats = feats.map(({ name, system: s }) => [name, s.category, s.level.value, s.traits.value.map(trait), s.prerequisites.value.map(p => p.value).join('; '), s.actionType.value === 'action' ? s.actions.value : { reaction: 'R', free: 'F' }[s.actionType.value] ?? 0, s.traits.rarity === 'common' ? 0 : s.traits.rarity]);
out.spells = spells.map(({ name, system: s }) => {
  const cantrip = s.traits.value.includes('cantrip'), dmg = Object.values(s.damage ?? {}).map(d => d.formula).filter(Boolean).join('+'), h = s.heightening;
  const roll = { ...(s.defense?.save ? { save: { fortitude: 'fort', reflex: 'ref', will: 'will' }[s.defense.save.statistic], basic: s.defense.save.basic ? 1 : undefined } : {}), ...(s.traits.value.includes('attack') ? { attack: 1 } : {}), ...(dmg ? { dmg } : {}), ...(Object.values(s.damage ?? {}).some(d => d.kinds?.includes('healing')) ? { heal: 1 } : {}) };
  if (dmg && h?.type === 'interval') { const per = Object.values(h.damage ?? {}).filter(x => x && x !== '0').join('+'); if (per) Object.assign(roll, { per, every: h.interval }); }
  if (dmg && h?.type === 'fixed') { const at = Object.entries(h.levels).map(([l, v]) => [l, Object.values(v.damage ?? {}).map(d => d.formula).filter(Boolean).join('+')]).filter(x => x[1]); if (at.length) roll.at = Object.fromEntries(at); }
  return [name, cantrip ? 0 : s.level.value, (s.traits.traditions ?? []).map(t => t[0]).join(''), s.time.value, s.range?.value ?? '', s.area ? `${s.area.value}-foot ${s.area.type}` : '', s.duration?.value ? (s.duration.sustained ? 'sustained, ' : '') + s.duration.value : '', roll, s.traits.value.filter(t => t !== 'cantrip').map(trait)];
}).filter(s => s[2]);
const plain = (t, max = 0) => equipment.filter(e => e.type === t && e.system.level.value <= max && !e.system.traits.value.some(x => ['magical', 'alchemical', 'invested'].includes(x)) && !(e.system.runes?.potency || e.system.runes?.striking));
out.weapons = Object.fromEntries(plain('weapon', 1).filter(e => e.system.damage?.die && T[e.system.damage.damageType] && ['simple', 'martial', 'advanced'].includes(e.system.category)).map(({ name, system: s }) => { const th = s.traits.value.find(t => /^thrown-\d/.test(t)); return [name, { cat: s.category, die: s.damage.die, type: T[s.damage.damageType], hands: /two-hands/.test(s.usage.value) ? 2 : s.group === 'bow' ? 2 : 1, group: s.group, traits: [...s.traits.value.map(trait), ...(Number(s.reload?.value) ? [`reload ${s.reload.value}`] : [])], range: s.range ?? (th ? Number(th.split('-')[1]) : 0), ranged: !!s.range, bulk: s.bulk.value, price: gp(s.price) }]; }));
out.armor = Object.fromEntries(plain('armor', 2).filter(e => ['light', 'medium', 'heavy'].includes(e.system.category)).map(({ name, system: s }) => [name, { cat: s.category, ac: s.acBonus, cap: s.dexCap, check: s.checkPenalty ?? 0, speed: s.speedPenalty ?? 0, str: s.strength ?? 0, bulk: s.bulk.value, price: gp(s.price) }]));
out.shields = Object.fromEntries(plain('shield').map(({ name, system: s }) => [name, { ac: s.acBonus, hard: s.hardness, hp: s.hp.max, bulk: s.bulk.value, price: gp(s.price) }]));
out.gear = Object.fromEntries(equipment.filter(e => ['equipment', 'consumable', 'backpack', 'ammo'].includes(e.type)).map(({ name, system: s }) => [name, [s.bulk?.value ?? 0, gp(s.price), s.level.value]]));
out.backgrounds = Object.fromEntries(backgrounds.map(({ name, system: s }) => [name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''), { name, boosts: short(s.boosts)[0] ?? ATTR, skill: s.trainedSkills.value[0] ?? null, lore: (s.trainedSkills.lore[0] ?? '').replace(/ Lore$/, ''), feat: Object.values(s.items ?? {})[0]?.name ?? '' }]));
out.ancestries = Object.fromEntries(ancestries.map(({ name, system: s }) => { const b = Object.values(s.boosts).map(x => x.value); return [name.toLowerCase(), { name, hp: s.hp, size: SIZE[s.size], speed: s.speed, boosts: b.filter(v => v.length === 1).map(v => v[0]), free: b.filter(v => v.length === 6).length, flaw: Object.values(s.flaws ?? {}).flatMap(x => x.value)[0] ?? null, vision: VIS[s.vision] ?? 'Normal', heritages: heritages.filter(h => h.system.ancestry?.slug === name.toLowerCase()).map(h => h.name.replace(new RegExp(` ${name}$`), '')) }]; }));
out.versatile = heritages.filter(h => !h.system.ancestry).map(h => h.name);

const js = `// Generated by tools/import-srd.mjs. Do not edit by hand.\n// Game mechanics from Pathfinder Player Core and Player Core 2, used under the ORC License. See NOTICE.md.\n` + Object.entries(out).map(([k, v]) => `export const ${k.toUpperCase()} = ${Array.isArray(v) ? `[\n${v.map(x => JSON.stringify(x)).join(',\n')}\n]` : `{\n${Object.entries(v).map(([n, x]) => `${JSON.stringify(n)}: ${JSON.stringify(x)}`).join(',\n')}\n}`};`).join('\n');
await writeFile(join(import.meta.dirname, '../site/shared/srd.js'), js + '\n');
console.log(Object.entries(out).map(([k, v]) => `${k}: ${Object.keys(v).length}`).join(', '), `${Math.round(js.length / 1024)} KB`);
