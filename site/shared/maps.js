// Starter maps. Each returns { name, w, h, base, tiles: {"x,y": terrain}, props, start, layers }.
// base fills every square that has no tile of its own, so a map can grow without repainting.
const make = (name, w, h, base) => {
  const tiles = {}, props = [];
  const fill = (x, y, fw, fh, t) => { for (let j = y; j < y + fh; j++) for (let i = x; i < x + fw; i++) if (i >= 0 && j >= 0 && i < w && j < h) tiles[`${i},${j}`] = t; };
  const room = (x, y, rw, rh, wall, floor) => { fill(x, y, rw, rh, wall); fill(x + 1, y + 1, rw - 2, rh - 2, floor); };
  const put = (art, x, y, pw = 1, ph = pw, rot = 0) => props.push({ art: `p:${art}`, x, y, w: pw, h: ph, rot });
  return { name, w, h, base: base ?? null, tiles, props, fill, room, put };
};
const done = ({ name, w, h, base, tiles, props }, x, y, layers = []) => ({ name, w, h, base, tiles, props, start: { x: x ?? w >> 1, y: y ?? h >> 1 }, layers });

export const TEMPLATES = {
  blank: { label: 'Blank grid', build: () => done(make('New map', 30, 20)) },
  meadow: { label: 'Open meadow', build: () => done(make('Meadow', 30, 20, 'grass')) },
  tavern: { label: 'Roadside tavern', build: () => {
    const m = make('Roadside tavern', 28, 20, 'grass');
    m.fill(0, 17, 28, 2, 'dirt'); m.fill(12, 14, 2, 3, 'dirt');
    m.room(4, 2, 19, 13, 'woodwall', 'wood'); m.fill(16, 3, 1, 11, 'woodwall'); m.fill(17, 8, 5, 1, 'woodwall');
    for (const [x, y] of [[12, 14], [13, 14], [16, 5], [16, 11]]) m.fill(x, y, 1, 1, 'wood');
    m.put('door', 12, 14, 2, 1); m.put('door', 16, 5, 1, 1, 90); m.put('door', 16, 11, 1, 1, 90);
    for (const [x, y] of [[6, 5], [6, 10], [11, 10]]) { m.put('table', x, y, 2, 2); m.put('stool', x - 1, y); m.put('stool', x + 2, y + 1); m.put('stool', x, y + 2); }
    m.put('rug', 10, 5, 3, 2); m.put('hearth', 13, 3, 2, 1); m.put('barrel', 5, 3); m.put('barrel', 6, 3); m.put('crate', 7, 3);
    m.put('bed', 20, 3, 1, 2); m.put('chest', 18, 3); m.put('bed', 20, 9, 1, 2); m.put('bookshelf', 17, 13, 2, 1);
    m.put('tree', 0, 4, 3); m.put('pine', 24, 8, 3); m.put('bush', 24, 14); m.put('well', 24, 3, 2); m.put('wagon', 18, 17, 3, 2);
    return done(m, 12, 16); } },
  forest: { label: 'Forest crossing', build: () => {
    const m = make('Forest crossing', 32, 22, 'grass');
    for (let y = 0; y < 22; y++) { const x = Math.round(18 + 3 * Math.sin(y / 4)); m.fill(x - 1, y, 5, 1, 'sand'); m.fill(x, y, 3, 1, 'water'); }
    for (let x = 0; x < 32; x++) m.fill(x, Math.round(11 + 1.5 * Math.sin(x / 5)), 1, 2, 'dirt');
    m.fill(17, 10, 6, 3, 'dirt'); m.put('bridge', 17, 10, 6, 3);
    for (const [i, [x, y]] of [[1, 1], [5, 3], [9, 0], [2, 6], [12, 4], [25, 1], [28, 5], [24, 6], [1, 15], [6, 17], [11, 15], [13, 18], [25, 15], [28, 18], [23, 18]].entries()) m.put(i % 3 ? 'tree' : 'pine', x, y, 3);
    m.put('campfire', 8, 8); m.put('tent', 5, 8, 2); m.put('log', 9, 9, 2, 1); m.put('rock', 15, 8); m.put('rock', 23, 14, 2); m.put('bush', 11, 9); m.put('mushrooms', 4, 14); m.put('bush', 27, 14);
    return done(m, 6, 12); } },
  crypt: { label: 'Buried crypt', build: () => {
    const m = make('Buried crypt', 32, 22, 'rock');
    m.room(1, 7, 8, 8, 'wall', 'stone'); m.room(12, 1, 9, 8, 'wall', 'stone'); m.room(12, 13, 9, 8, 'wall', 'stone'); m.room(23, 5, 9, 12, 'wall', 'stone');
    m.fill(8, 10, 9, 2, 'stone'); m.fill(16, 8, 1, 6, 'stone'); m.fill(16, 10, 8, 2, 'stone');
    for (const [x, y, r] of [[8, 10, 90], [23, 10, 90], [16, 8, 0], [16, 13, 0]]) m.put('door', x, y, 1, 1, r);
    m.put('stairs', 2, 10, 2); m.put('statue', 14, 3); m.put('statue', 18, 3); m.put('bookshelf', 15, 2, 3, 1); m.put('chest', 19, 6);
    for (const [x, y] of [[14, 15], [18, 15], [14, 18], [18, 18]]) m.put('sarcophagus', x, y, 1, 2);
    m.put('altar', 28, 10, 1, 2); for (const [x, y] of [[25, 7], [29, 7], [25, 14], [29, 14]]) m.put('pillar', x, y);
    m.put('brazier', 27, 9); m.put('brazier', 27, 12); m.put('bones', 5, 12); m.put('web', 6, 8); m.put('bones', 26, 15); m.put('trap', 13, 10);
    return done(m, 4, 11); } },
  cave: { label: 'Crystal cave', build: () => {
    const m = make('Crystal cave', 30, 22, 'rock');
    for (let y = 0; y < 22; y++) for (let x = 0; x < 30; x++) {
      const e = 1 + .16 * Math.sin(3 * Math.atan2(y - 11, x - 15)) + .1 * Math.sin(7 * Math.atan2(y - 11, x - 15)), d = Math.hypot((x - 15) / 13, (y - 11) / 9.5);
      if (d < e * .92) m.fill(x, y, 1, 1, 'cave');
      if (Math.hypot((x - 19) / 5, (y - 12) / 3.2) < 1) m.fill(x, y, 1, 1, 'water');
    }
    m.fill(0, 10, 5, 3, 'cave');
    for (const [x, y, s] of [[13, 4, 2], [22, 7, 1], [9, 15, 2], [16, 17, 1]]) m.put('crystal', x, y, s);
    m.put('mushrooms', 8, 7); m.put('mushrooms', 11, 9); m.put('rock', 7, 12); m.put('rock', 12, 13, 2); m.put('bones', 18, 6); m.put('web', 5, 9); m.put('chest', 24, 11);
    return done(m, 1, 11); } },
  mine: { label: 'Cliffs and tunnels', build: () => {
    const m = make('Cliffside mine', 36, 26, 'grass'), top = make('Cliff top', 36, 26), low = make('Tunnels', 36, 26, 'rock');
    for (let x = 0; x < 36; x++) m.fill(x, Math.round(17 + Math.sin(x / 5)), 1, 2, 'dirt');
    m.fill(26, 13, 2, 5, 'dirt'); m.put('cavemouth', 26, 12, 2, 1); m.put('ladder', 19, 12); m.put('trapdoor', 5, 21);
    for (const [x, y] of [[1, 2], [6, 6], [2, 11], [30, 20], [13, 21]]) m.put('tree', x, y, 3);
    m.put('campfire', 11, 14); m.put('tent', 8, 13, 2); m.put('wagon', 29, 16, 3, 2); m.put('rock', 22, 14); m.put('bush', 4, 19); m.put('crate', 24, 15);
    for (let y = 1; y < 12; y++) { const l = Math.round(13 + 2 * Math.sin(y / 2)), e = Math.round(34 + Math.sin(y)); top.fill(l, y, e - l, 1, 'grass'); }
    top.fill(17, 11, 5, 1, 'dirt'); top.put('ladder', 19, 11, 1, 2); top.put('pine', 24, 2, 3); top.put('pine', 29, 5, 3); top.put('rock', 17, 4, 2); top.put('signpost', 21, 9);
    low.fill(26, 11, 2, 7, 'cave'); low.fill(12, 16, 16, 2, 'cave'); low.fill(4, 19, 10, 3, 'cave'); low.fill(12, 16, 2, 5, 'cave'); low.fill(16, 6, 8, 6, 'cave'); low.fill(19, 11, 2, 6, 'cave'); low.fill(17, 7, 3, 3, 'water');
    low.put('stairs', 26, 11, 2); low.put('ladder', 5, 20); low.put('crystal', 22, 7); low.put('crystal', 21, 10); low.put('chest', 23, 6); low.put('barrel', 14, 17); low.put('mushrooms', 9, 20); low.put('bones', 18, 11); low.put('web', 12, 16);
    const link = (o, art, to) => { o.props.find(p => p.art === `p:${art}`).to = to; };
    link(m, 'cavemouth', -1); link(m, 'ladder', 1); link(m, 'trapdoor', -1); link(top, 'ladder', 0); link(low, 'stairs', 0); link(low, 'ladder', 0);
    return done(m, 10, 17, [{ z: 1, open: true, ...top }, { z: -1, open: false, ...low }]); } },
};
