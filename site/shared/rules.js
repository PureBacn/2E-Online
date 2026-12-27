import { ANCESTRIES, BACKGROUNDS, CLASSES, SKILLS, ATTRS, WEAPONS, ARMOR, SHIELDS, CONDITIONS } from './data.js';
import { plus } from './dice.js';

const A6 = Object.keys(ATTRS), LETTER = { T: 1, E: 2, M: 3, L: 4 };
export const rankAt = (track, level) => (track ?? '').split(' ').filter(Boolean)
  .reduce((r, t) => Number(t.slice(1)) <= level ? Math.max(r, LETTER[t[0]]) : r, 0);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k) ? k : null;

// ---------- Saved shape. Every character passes through here, so the rest of the code can trust it. ----------
const int = (v, lo, hi, d = lo) => Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
const num = (v, lo, hi, d = lo) => Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d;
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const list = (v, n) => Array.isArray(v) ? v.slice(0, n) : [];
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const attrs = (v, n) => { const a = list(v, n).map(x => own(ATTRS, x)); return Array.from({ length: n }, (_, i) => a[i] ?? null); };
export const cleanConditions = v => Object.fromEntries(Object.entries(obj(v)).filter(([k, x]) => own(CONDITIONS, k) && +x > 0).map(([k, x]) => [k, CONDITIONS[k][0] ? int(x, 1, 20) : 1]));
// How a token looks: its own picture (or null for the portrait), outline, and size compared with its space on the grid.
export const SHAPES = { circle: 'Circle', square: 'Square', rounded: 'Rounded', hexagon: 'Hexagon', diamond: 'Diamond', none: 'No frame' };
export const cleanShape = v => typeof v === 'string' && Object.hasOwn(SHAPES, v) ? v : 'circle';
export const cleanScale = v => typeof v === 'number' && Number.isFinite(v) ? Math.max(.1, Math.min(20, Math.round(v * 100) / 100)) : 1;
export const XP_LEVEL = 1000;
export const cleanArt = v => typeof v === 'string' && /^[pta]:[\w-]{1,48}$/.test(v) ? v : null;
export const LEVEL_BOOSTS = [5, 10, 15, 20];

export function normalize(raw) {
  const c = obj(raw), b = obj(c.boosts), k = obj(c.know);
  return {
    v: 1, updated: num(c.updated, 0, 1e15, 0), name: str(c.name, 60), pronouns: str(c.pronouns, 30), portrait: cleanArt(c.portrait), icon: c.icon && typeof c.icon === 'object' ? { art: cleanArt(c.icon.art), shape: cleanShape(c.icon.shape), scale: cleanScale(c.icon.scale) } : null, notes: str(c.notes, 8000),
    level: int(c.level, 1, 20, 1), ancestry: own(ANCESTRIES, c.ancestry), heritage: str(c.heritage, 40) || null, background: own(BACKGROUNDS, c.background), cls: own(CLASSES, c.cls), sub: str(c.sub, 40) || null,
    altBoosts: !!c.altBoosts,
    boosts: { anc: attrs(b.anc, 2), bg: attrs(b.bg, 2), cls: attrs(b.cls, 1), free: attrs(b.free, 4), ...Object.fromEntries(LEVEL_BOOSTS.map(l => [l, attrs(b[l], 4)])) },
    skills: [...new Set(list(c.skills, 16).filter(s => own(SKILLS, s)))], increases: Object.fromEntries(Object.entries(obj(c.increases)).filter(([l, s]) => +l > 1 && +l <= 20 && own(SKILLS, s))),
    lores: list(c.lores, 10).map(l => ({ name: str(l?.name, 40), rank: int(l?.rank, 0, 4, 1) })),
    feats: Object.fromEntries(Object.entries(obj(c.feats)).slice(0, 80).map(([s, f]) => [str(s, 20), str(f, 80)])), featNotes: str(c.featNotes, 4000),
    weapons: list(c.weapons, 20).filter(w => own(WEAPONS, w?.base)).map(w => ({ base: w.base, name: str(w.name, 40), potency: int(w.potency, 0, 3), striking: int(w.striking, 0, 3), bonus: int(w.bonus, -20, 40, 0) })),
    armor: { base: own(ARMOR, obj(c.armor).base) ?? 'Unarmored', potency: int(obj(c.armor).potency, 0, 3), resilient: int(obj(c.armor).resilient, 0, 3) },
    shield: own(SHIELDS, c.shield) ?? 'None', shieldUp: !!c.shieldUp, fighterGroup: str(c.fighterGroup, 20) || null,
    gear: list(c.gear, 100).map(g => ({ name: str(g?.name, 60), qty: int(g?.qty, 0, 9999, 1), bulk: num(g?.bulk, 0, 50, 0) })), gold: num(c.gold, 0, 1e7, 15),
    spells: list(c.spells, 200).map(s => ({ name: str(s?.name, 60), rank: int(s?.rank, 0, 10, 0), note: str(s?.note, 500) })), slotsUsed: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, int(obj(c.slotsUsed)[i + 1], 0, 9)])),
    focus: int(c.focus, 0, 3), focusMax: int(c.focusMax, 0, 3),
    adjust: Object.fromEntries(['per', 'fort', 'ref', 'will', 'atk', 'arm', 'dc', 'spell'].map(p => [p, int(obj(c.adjust)[p], 0, 4)])), hpBonus: int(c.hpBonus, -500, 500, 0), speedBonus: int(c.speedBonus, -60, 200, 0),
    hp: c.hp === null || c.hp === undefined ? null : int(c.hp, 0, 9999), tempHp: int(c.tempHp, 0, 999), hero: int(c.hero, 0, 3, 1), xp: int(c.xp, 0, 1e6, 0), got: list(c.got, 200).map(x => str(x, 12)), conditions: cleanConditions(c.conditions),
    know: { languages: str(k.languages, 300) },
  };
}

// ---------- Choices still open at this level ----------
export const classOf = c => { const k = CLASSES[c.cls]; return k ? { ...k, ...(k.subs[c.sub] ?? {}) } : null; };
export const skillIncreaseLevels = c => Array.from({ length: Math.max(0, c.level - 1) }, (_, i) => i + 2).filter(l => classOf(c)?.allSkills || (l > 2 && l % 2));
export function fixedSkills(c) {
  const k = classOf(c), f = [...(k?.skills ?? [])];
  if (k?.skill) f.push(k.skill);
  if (BACKGROUNDS[c.background]?.skill) f.push(BACKGROUNDS[c.background].skill);
  if (c.ancestry === 'orc' && c.heritage === 'Battle-Ready') f.push('intimidation');
  return f;
}
export function skillPicks(c) {
  const f = fixedSkills(c), k = classOf(c);
  if (!k) return 0;
  // Training you already had becomes a free pick, as the rules allow.
  return k.n + Math.max(0, abilityMods(c, 1).int) + (f.length - new Set(f).size) + (c.heritage === 'Skilled' && c.ancestry === 'human' ? 1 : 0) + (c.background && !BACKGROUNDS[c.background].skill ? 1 : 0);
}
export function featSlots(c) {
  const out = [], add = (level, type) => out.push({ id: `${type}${level}`, level, type });
  const early = ['alchemist', 'barbarian', 'champion', 'fighter', 'investigator', 'monk', 'ranger', 'rogue', 'swashbuckler'].includes(c.cls);
  for (let l = 1; l <= c.level; l++) {
    if (l % 4 === 1) add(l, 'ancestry');
    if (l === 1 ? early : l % 2 === 0) add(l, 'class');
    if (l % 4 === 3 || (l === 1 && c.ancestry === 'human' && c.heritage === 'Versatile')) add(l, 'general');
    if (l % 2 === 0 || (c.cls === 'rogue') || (l > 2 && c.cls === 'investigator')) add(l, 'skill');
  }
  return out;
}
export const ancestryPicks = c => c.altBoosts ? 2 : ANCESTRIES[c.ancestry]?.free ?? 0;

export function abilityMods(c, level = c.level) {
  const m = Object.fromEntries(A6.map(a => [a, 0])), up = a => { if (a) m[a] += m[a] >= 4 ? .5 : 1; };
  const anc = ANCESTRIES[c.ancestry];
  if (anc && !c.altBoosts) { anc.boosts.forEach(up); if (anc.flaw) m[anc.flaw]--; }
  c.boosts.anc.slice(0, ancestryPicks(c)).forEach(up); c.boosts.bg.forEach(up); c.boosts.cls.forEach(up); c.boosts.free.forEach(up);
  for (const l of LEVEL_BOOSTS) if (l <= level) c.boosts[l].forEach(up);
  for (const a of A6) m[a] = Math.floor(m[a]);
  return m;
}

export function openChoices(c) {
  const out = [], need = (step, text) => out.push({ step, text });
  const dup = a => { const x = a.filter(Boolean); return new Set(x).size !== x.length; };
  if (!c.name.trim()) need('details', 'Name your character');
  const anc = ANCESTRIES[c.ancestry], back = BACKGROUNDS[c.background], k = classOf(c);
  if (!anc) need('ancestry', 'Choose an ancestry'); else if (!Object.hasOwn(anc.heritages, c.heritage ?? '')) need('ancestry', 'Choose a heritage');
  if (!back) need('background', 'Choose a background');
  if (!k) need('class', 'Choose a class'); else if (k.subLabel && !Object.hasOwn(k.subs, c.sub ?? '')) need('class', `Choose a ${k.subLabel.toLowerCase()}`);
  const b = c.boosts, ap = b.anc.slice(0, ancestryPicks(c));
  if (anc) { if (ap.some(x => !x)) need('abilities', 'Assign ancestry boosts'); else if (dup([...(c.altBoosts ? [] : anc.boosts), ...ap])) need('abilities', 'Ancestry boosts must all differ'); }
  if (back) { if (b.bg.some(x => !x)) need('abilities', 'Assign background boosts'); else if (dup(b.bg)) need('abilities', 'Background boosts must differ'); else if (!b.bg.some(x => back.boosts.includes(x))) need('abilities', `One background boost must be ${back.boosts.map(x => ATTRS[x]).join(' or ')}`); }
  if (k && !keyOptions(c).includes(b.cls[0])) need('abilities', 'Assign the class boost');
  for (const [key, label] of [['free', 'level 1'], ...LEVEL_BOOSTS.filter(l => l <= c.level).map(l => [l, `level ${l}`])]) if (b[key].some(x => !x)) need('abilities', `Assign four ${label} boosts`); else if (dup(b[key])) need('abilities', `The ${label} boosts must differ`);
  if (k) {
    const fixed = fixedSkills(c), left = skillPicks(c) - c.skills.filter(s => !fixed.includes(s)).length;
    if (left) need('skills', left > 0 ? `Train ${left} more skill${left > 1 ? 's' : ''}` : `Untrain ${-left} skill${left < -1 ? 's' : ''}`);
    const inc = skillIncreaseLevels(c).filter(l => !c.increases[l]).length; if (inc) need('skills', `Spend ${inc} skill increase${inc > 1 ? 's' : ''}`);
    const f = featSlots(c).filter(s => !c.feats[s.id]?.trim()).length; if (f) need('feats', `Pick ${f} feat${f > 1 ? 's' : ''}`);
  }
  return out;
}
export const keyOptions = c => { const k = CLASSES[c.cls]; return k ? [...new Set([...k.key, ...(k.subs[c.sub]?.key ? [k.subs[c.sub].key] : [])])] : []; };

export function skillRanks(c) {
  const r = Object.fromEntries(Object.keys(SKILLS).map(s => [s, 0]));
  for (const s of [...fixedSkills(c), ...c.skills]) r[s] = 1;
  for (const l of skillIncreaseLevels(c)) { const s = c.increases[l]; if (s) r[s] = Math.min(r[s] + 1, l >= 15 ? 4 : l >= 7 ? 3 : 2); }
  return r;
}

// ---------- Conditions. Status penalties do not stack; the worst one applies. ----------
export function conditionPenalty(cond, attr, extra = 0) {
  const by = { dex: cond.clumsy, str: cond.enfeebled, con: cond.drained, int: cond.stupefied, wis: cond.stupefied, cha: cond.stupefied }[attr];
  return Math.max(0, extra, cond.frightened ?? 0, cond.sickened ?? 0, by ?? 0);
}
const offGuard = c => c['off-guard'] || c.prone || c.grabbed || c.restrained || c.unconscious || c.dying ? 2 : 0;
const out = c => c.unconscious || c.dying ? 4 : 0;
export const acPenalty = c => offGuard(c) + conditionPenalty(c, 'dex', Math.max(c.fatigued ? 1 : 0, out(c)));

// ---------- Everything on the sheet ----------
const sum = parts => ({ parts: parts.filter(p => p[1]), mod: parts.reduce((a, p) => a + p[1], 0) });
export function derive(c) {
  const k = classOf(c), anc = ANCESTRIES[c.ancestry], L = c.level, m = abilityMods(c), cond = c.conditions, feats = new Set(Object.values(c.feats).map(f => f.trim().toLowerCase()));
  const rank = (key, track = k?.[key]) => Math.max(c.adjust[key] ?? 0, rankAt(track, L)), prof = r => r ? L + 2 * r : 0;
  const pen = (a, x) => ['Conditions', -conditionPenalty(cond, a, x)], attr = a => [ATTRS[a], m[a]];
  const profPart = r => [RANK[r], prof(r)];

  const ancHp = !anc ? 0 : c.heritage === 'Unbreakable' ? 10 : c.heritage === 'Hold-Scarred' ? 12 : anc.hp;
  const hpMax = Math.max(1, ancHp + ((k?.hp ?? 0) + m.con) * L + (feats.has('toughness') ? L : 0) + c.hpBonus - (cond.drained ?? 0) * L);

  const ar = ARMOR[c.armor.base], strong = m.str >= ar.str;
  const wearable = { unarmored: true, light: /[lmh]/.test(k?.armor ?? ''), medium: /[mh]/.test(k?.armor ?? ''), heavy: /h/.test(k?.armor ?? '') };
  const armRank = wearable[ar.cat] || (c.adjust.arm && k) ? rank('arm', ar.cat === 'unarmored' ? k?.armU ?? k?.arm : k?.arm) : 0;
  const shield = SHIELDS[c.shield];
  const ac = sum([['Base', 10], ['Dexterity', Math.min(m.dex, ar.cap)], profPart(armRank), ['Armor', ar.ac + c.armor.potency], ['Raised shield', c.shieldUp ? shield.ac : 0], ['Conditions', -acPenalty(cond)]]);

  const save = (key, a) => { const r = rank(key); return { rank: r, ...sum([attr(a), profPart(r), ['Resilient', c.armor.resilient], pen(a, Math.max(cond.fatigued ? 1 : 0, key === 'ref' ? out(cond) : 0))]) }; };
  const saves = { fort: save('fort', 'con'), ref: save('ref', 'dex'), will: save('will', 'wis') };
  const perR = rank('per'), per = { rank: perR, ...sum([attr('wis'), profPart(perR), pen('wis', out(cond))]) };

  const sr = skillRanks(c), check = strong ? 0 : ar.check;
  const improv = feats.has('untrained improvisation') ? (L >= 7 ? L : L >= 5 ? L - 1 : L - 2) : 0;
  const skill = (a, r) => ({ attr: a, rank: r, ...sum([attr(a), r ? profPart(r) : ['Untrained', Math.max(0, improv)], ['Armor', a === 'str' || a === 'dex' ? check : 0], pen(a)]) });
  const skills = Object.fromEntries(Object.entries(SKILLS).map(([s, a]) => [s, skill(a, sr[s])]));
  const lores = [...(BACKGROUNDS[c.background]?.lore ? [{ name: BACKGROUNDS[c.background].lore, rank: 1 }] : []), ...c.lores.filter(l => l.name.trim())].map(l => ({ name: `${l.name} Lore`, ...skill('int', l.rank) }));

  const strikes = [{ base: 'Fist', name: '', potency: 0, striking: 0, bonus: 0 }, ...c.weapons].map(w => strike(c, w, { k, m, L, rank, cond, prof }));
  const keyAttr = c.boosts.cls[0] ?? k?.key[0], dcR = rank('dc');
  const classDC = k ? { rank: dcR, ...sum([['Base', 10], attr(keyAttr), profPart(dcR), pen(keyAttr)]) } : null;
  const spR = rank('spell'), castAttr = k?.spell ? k.key[0] : keyAttr;
  const spell = k && spR ? { trad: k.trad ?? null, cast: k.cast ?? null, rank: spR, attack: sum([attr(castAttr), profPart(spR), pen(castAttr, cond.stupefied), ['Prone', cond.prone ? -2 : 0]]), dc: sum([['Base', 10], attr(castAttr), profPart(spR), pen(castAttr, cond.stupefied)]), slots: k.cast ? slots(k.slots, L) : {} } : null;

  const bulk = c.gear.reduce((a, g) => a + g.qty * g.bulk, 0) + c.weapons.reduce((a, w) => a + WEAPONS[w.base].bulk, 0) + ar.bulk + (shield.bulk ?? 0);
  const speed = Math.max(5, (anc?.speed ?? 25) + c.speedBonus + (feats.has('fleet') ? 5 : 0) + (feats.has('nimble elf') ? 5 : 0) + Math.min(0, ar.speed + (strong ? 5 : 0)));
  return { level: L, mods: m, hpMax, hp: Math.min(c.hp ?? hpMax, hpMax), ac: { rank: armRank, ...ac }, saves, per, initiative: per.mod + (feats.has('incredible initiative') ? 2 : 0), skills, lores, strikes, classDC, spell, speed, bulk: Math.floor(bulk + 1e-6), bulkMax: 5 + m.str, size: anc?.size ?? 'Medium', vision: anc ? (/^(Cavern|Umbral|Fungus)$/.test(c.heritage ?? '') ? 'Darkvision' : c.heritage === 'Twilight' ? 'Low-light vision' : anc.vision) : 'Normal', shield, dyingMax: Math.max(1, (feats.has('diehard') ? 5 : 4) - (cond.doomed ?? 0)) };
}
const RANK = ['Untrained', 'Trained', 'Expert', 'Master', 'Legendary'];

function strike(c, w, { k, m, L, rank, cond, prof }) {
  const b = WEAPONS[w.base], has = t => b.traits.some(x => x.startsWith(t)), ranged = b.ranged;
  const trained = b.cat === 'simple' || b.cat === 'unarmed' || (b.cat === 'martial' && k?.mart && L >= k.mart) || c.adjust.atk;
  let r = trained ? rank('atk') : b.cat === 'advanced' ? rankAt(k?.adv, L) : 0;
  if (c.cls === 'fighter' && c.fighterGroup === b.group && b.cat !== 'advanced') r = Math.max(r, rankAt('M5 L13', L));
  const a = ranged || (has('finesse') && m.dex > m.str) ? 'dex' : 'str';
  const s = sum([[ATTRS[a], m[a]], [RANK[r], prof(r)], ['Potency', w.potency], ['Conditions', -conditionPenalty(cond, a)], ['Prone', cond.prone ? -2 : 0]]);
  const thief = c.cls === 'rogue' && c.sub === 'Thief' && has('finesse') && !ranged;
  const strDmg = ranged && !has('thrown') ? (has('propulsive') ? (m.str > 0 ? Math.floor(m.str / 2) : m.str) : 0) : thief ? Math.max(m.dex, m.str) : m.str;
  const spec = r >= 2 ? (k?.gws && L >= k.gws ? 2 : k?.ws && L >= k.ws ? 1 : 0) * r : 0;
  const flat = strDmg + spec + w.bonus - (!ranged && !thief ? cond.enfeebled ?? 0 : 0);
  const n = 1 + w.striking, die = c.cls === 'monk' && w.base === 'Fist' ? 'd6' : b.die, tail = flat ? plus(flat) : '';
  const deadly = b.traits.find(t => t.startsWith('deadly'))?.slice(7), fatal = b.traits.find(t => t.startsWith('fatal'))?.slice(6);
  const map = has('agile') ? 4 : 5;
  return { name: w.name || w.base, base: w.base, rank: r, attr: a, ...s, map: [0, -map, -2 * map], damage: `${n}${die}${tail}`, type: b.type, traits: b.traits, range: b.range, hands: b.hands,
    crit: { expr: `${n}${fatal ?? die}${tail}`, extra: fatal ? `1${fatal}` : deadly ? `${Math.max(1, w.striking)}${deadly}` : '' } };
}

export function slots(per, level) {
  const s = {};
  for (let r = 1; r <= 9; r++) { const first = 2 * r - 1; if (level >= first) s[r] = level === first ? per - 1 : per; }
  if (level >= 19) s[10] = 1;
  return s;
}
export const cantripRank = level => Math.ceil(level / 2);
export function heighten(roll, base, castRank) { // "2d6" plus "2d6" per rank above base
  if (!roll?.dmg) return null;
  if (roll.at) return Object.entries(roll.at).reduce((d, [r, x]) => castRank >= +r ? x : d, roll.dmg);
  const steps = Math.max(0, Math.floor((castRank - Math.max(1, base)) / (roll.every ?? 1)));
  return roll.per && steps ? [roll.dmg, ...Array(steps).fill(roll.per)].join('+') : roll.dmg;
}

// Suggested numbers for a creature of a given level. The gamemaster can change any of them.
export function npcStats(level) {
  const l = int(level, -1, 24, 1), hp = [8, 15, 20, 30, 45, 60, 75][l + 1] ?? 75 + (l - 5) * 20;
  return { level: l, hp, maxHp: hp, ac: 14 + Math.floor(1.5 * Math.max(l, 0)), perception: 5 + Math.round(1.4 * l), attack: 6 + Math.round(1.45 * Math.max(l, 0)), damage: `${1 + Math.floor(Math.max(l, 0) / 4)}d6${plus(2 + Math.floor(Math.max(l, 0) * .8))}`, save: 5 + Math.round(1.4 * l), speed: 25 };
}
// Square-grid distance: every second diagonal costs 10 feet.
export function gridFeet(dx, dy) { const a = Math.abs(dx), b = Math.abs(dy), d = Math.min(a, b); return 5 * (Math.max(a, b) + Math.floor(d / 2)); }
