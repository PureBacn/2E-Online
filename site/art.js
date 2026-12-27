// Original artwork: terrain painted on canvas, objects and portraits drawn as SVG.
const rnd = (x, y, n) => { let h = Math.imul(x * 374761393 + y * 668265263 + n * 2147483647, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export const TERRAIN = {
  grass: ['Grass', '#7f9a55'], dirt: ['Dirt', '#a88a62'], sand: ['Sand', '#d8c48f'], snow: ['Snow', '#e6ecee'], swamp: ['Swamp', '#5e6d47'], water: ['Water', '#4d8ba3'], lava: ['Lava', '#d5542a'], stone: ['Stone floor', '#a3a49c'], wood: ['Wood floor', '#a87a4c'], cave: ['Cave floor', '#86796b'], wall: ['Stone wall', '#454b4c'], woodwall: ['Wood wall', '#573c26'], rock: ['Solid rock', '#2e302f'],
};
export function paintTile(g, t, x, y, S, near) {
  const X = x * S, Y = y * S, r = n => rnd(x, y, n), dot = (n, col, size) => { g.fillStyle = col; for (let i = 0; i < n; i++) { g.beginPath(); g.ellipse(X + r(i) * S, Y + r(i + 50) * S, size * (.5 + r(i + 90)), size * (.4 + r(i + 70) * .5), r(i + 30) * 3, 0, 7); g.fill(); } };
  g.save(); g.beginPath(); g.rect(X, Y, S, S); g.clip();
  g.fillStyle = TERRAIN[t][1]; g.fillRect(X, Y, S, S);
  const shade = r(1) - .5; g.fillStyle = shade > 0 ? `rgba(255,255,255,${shade * .1})` : `rgba(0,0,0,${-shade * .1})`; g.fillRect(X, Y, S, S);
  const line = (col, w, ...p) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); p.forEach(([a, b], i) => i ? g.lineTo(X + a * S, Y + b * S) : g.moveTo(X + a * S, Y + b * S)); g.stroke(); };
  if (t === 'grass' || t === 'swamp') { for (let i = 0; i < 7; i++) { const a = r(i), b = r(i + 9); line(i % 2 ? 'rgba(45,70,25,.35)' : 'rgba(225,235,160,.3)', S * .025, [a, b], [a + (r(i + 3) - .5) * .12, b - .1 - r(i + 5) * .08]); } if (t === 'swamp') dot(2, 'rgba(50,80,85,.4)', S * .2); }
  if (t === 'dirt' || t === 'sand' || t === 'cave') dot(6, t === 'sand' ? 'rgba(140,110,50,.22)' : 'rgba(40,25,10,.2)', S * .045);
  if (t === 'snow') dot(4, 'rgba(130,160,180,.2)', S * .09);
  if (t === 'water' || t === 'lava') { const c = t === 'water' ? 'rgba(225,245,250,.4)' : 'rgba(255,220,110,.7)'; for (let i = 0; i < 3; i++) { const a = r(i) * .6, b = .15 + i * .3 + r(i + 4) * .1; g.strokeStyle = c; g.lineWidth = S * .035; g.beginPath(); g.moveTo(X + a * S, Y + b * S); g.quadraticCurveTo(X + (a + .15) * S, Y + (b - .09) * S, X + (a + .3) * S, Y + b * S); g.stroke(); } }
  if (t === 'stone') { line('rgba(40,45,45,.4)', S * .03, [0, 0], [1, 0], [1, 1]); const m = .3 + r(2) * .4; r(3) > .5 ? line('rgba(40,45,45,.3)', S * .025, [m, 0], [m, 1]) : line('rgba(40,45,45,.3)', S * .025, [0, m], [1, m]); if (r(4) > .8) line('rgba(40,45,45,.4)', S * .02, [.2, .1], [.4, .35], [.35, .6]); }
  if (t === 'wood') { for (let i = 0; i < 4; i++) { g.fillStyle = `rgba(60,30,10,${r(i + 20) * .16})`; g.fillRect(X, Y + i * S / 4, S, S / 4); line('rgba(55,30,10,.5)', S * .025, [0, i / 4], [1, i / 4]); const j = r(i + 8); line('rgba(55,30,10,.5)', S * .025, [j, i / 4], [j, (i + 1) / 4]); } }
  if (t === 'wall') { for (let i = 0; i < 3; i++) for (let j = -1; j < 2; j++) { g.fillStyle = `hsl(195 4% ${36 + r(i * 5 + j + 9) * 14}%)`; g.fillRect(X + (j * .5 + (i % 2) * .25 + .03) * S, Y + (i / 3 + .03) * S, S * .45, S * .28); } }
  if (t === 'woodwall') { for (let i = 0; i < 3; i++) { g.fillStyle = `hsl(28 38% ${25 + r(i + 3) * 9}%)`; g.fillRect(X, Y + (i / 3 + .03) * S, S, S * .28); } }
  if (t === 'rock') { for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(${i ? '255,255,255,.035' : '0,0,0,.22'})`; g.beginPath(); for (let k = 0; k < 5; k++) g.lineTo(X + r(i * 9 + k) * S * 1.2, Y + r(i * 7 + k + 40) * S * 1.2); g.fill(); } }
  // Walls and rock cast a shadow onto the open floor below them; water gets a bank.
  const solid = v => v === 'wall' || v === 'woodwall' || v === 'rock';
  if (!solid(t)) { for (const [dx, dy, a] of [[0, -1, .5], [-1, 0, .38], [1, 0, .18], [0, 1, .14]]) if (solid(near(dx, dy))) { const q = g.createLinearGradient(X + (dx > 0 ? S : 0), Y + (dy > 0 ? S : 0), X + (dx > 0 ? S * .6 : dx < 0 ? S * .4 : 0), Y + (dy > 0 ? S * .6 : dy < 0 ? S * .4 : 0)); q.addColorStop(0, `rgba(10,15,15,${a})`); q.addColorStop(1, 'rgba(10,15,15,0)'); g.fillStyle = q; g.fillRect(X, Y, S, S); } }
  if (t === 'water' || t === 'lava') for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) { const n = near(dx, dy); if (n && n !== t && !solid(n)) { g.fillStyle = t === 'water' ? 'rgba(220,240,235,.55)' : 'rgba(60,20,10,.6)'; dx ? g.fillRect(dx < 0 ? X : X + S * .92, Y, S * .08, S) : g.fillRect(X, dy < 0 ? Y : Y + S * .92, S, S * .08); } }
  g.restore();
}

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 2}" height="${h * 2}">${body}</svg>`;
const blob = (cx, cy, r, n, fill, wob = .12) => { let d = ''; for (let i = 0; i < n; i++) { const a = i / n * 6.283, q = r * (1 + (rnd(i, n, r | 0) - .5) * wob * 2), b = (i + .5) / n * 6.283; d += `${i ? 'Q' : 'M'}${i ? `${(cx + Math.cos(a - 3.1416 / n) * r * 1.18).toFixed(1)} ${(cy + Math.sin(a - 3.1416 / n) * r * 1.18).toFixed(1)} ` : ''}${(cx + Math.cos(a) * q).toFixed(1)} ${(cy + Math.sin(a) * q).toFixed(1)}`; } return `<path d="${d}Z" fill="${fill}"/>`; };
const shadow = (x, y, rx, ry = rx) => `<ellipse cx="${x + 3}" cy="${y + 4}" rx="${rx}" ry="${ry}" fill="#0b1414" opacity=".28"/>`;
const box = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const circ = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const stroke = (d, col, w, extra = '') => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
const planks = (x, y, w, h, n, col) => box(x, y, w, h, col, 'rx="2"') + Array.from({ length: n - 1 }, (_, i) => stroke(`M${x} ${y + (i + 1) * h / n}h${w}`, '#3b2413', 1, 'opacity=".55"')).join('');
const sh = (x, y, w, h) => box(x + 3, y + 4, w, h, '#0b1414', 'rx="3" opacity=".28"');

// id: [label, group, squares wide, squares high, drawing on a 50-per-square canvas]
export const PROPS = {
  tree: ['Tree', 'Nature', 3, 3, shadow(75, 75, 62) + blob(75, 75, 58, 11, '#46662f') + blob(68, 66, 43, 9, '#587b3a') + blob(60, 57, 26, 8, '#71944a') + blob(92, 88, 14, 7, '#6a8d45')],
  pine: ['Pine', 'Nature', 3, 3, shadow(75, 75, 54) + [56, 42, 28, 14].map((r, i) => { let d = ''; for (let k = 0; k < 22; k++) { const a = k / 22 * 6.283 + i * .2, q = k % 2 ? r * .72 : r; d += `${k ? 'L' : 'M'}${(75 + Math.cos(a) * q).toFixed(1)} ${(75 + Math.sin(a) * q).toFixed(1)}`; } return path(d + 'Z', ['#1f4438', '#2a5744', '#386a51', '#4b8062'][i]); }).join('')],
  bush: ['Bush', 'Nature', 1, 1, shadow(25, 26, 20) + blob(25, 25, 19, 8, '#56773a') + blob(22, 21, 11, 7, '#7b9d50') + circ(32, 29, 2, '#c9473a') + circ(27, 34, 2, '#c9473a') + circ(35, 21, 2, '#c9473a')],
  rock: ['Boulder', 'Nature', 1, 1, shadow(25, 27, 20, 17) + path('M7 28L12 13L26 6L41 14L45 30L34 42L15 41Z', '#7c807b') + path('M12 13L26 6L41 14L28 22Z', '#a5a9a2') + path('M28 22L41 14L45 30L34 42Z', '#666a66')],
  log: ['Fallen log', 'Nature', 2, 1, sh(6, 15, 88, 20) + box(6, 15, 88, 20, '#79573a', 'rx="9"') + stroke('M20 21h50M30 28h48', '#573c26', 2) + `<ellipse cx="12" cy="25" rx="6" ry="10" fill="#c7a374"/><ellipse cx="12" cy="25" rx="3" ry="5" fill="none" stroke="#8a6640"/>`],
  mushrooms: ['Mushrooms', 'Nature', 1, 1, shadow(24, 26, 15) + circ(19, 21, 10, '#a5483c') + circ(33, 30, 8, '#b95c49') + circ(17, 36, 6, '#a5483c') + [[16, 18], [22, 24], [33, 28], [36, 32], [16, 35]].map(([x, y]) => circ(x, y, 1.8, '#f1e4cf')).join('')],
  crystal: ['Crystals', 'Nature', 1, 1, shadow(25, 30, 17) + path('M18 42L10 24L18 8L26 24Z', '#6ba7b8') + path('M18 8L26 24L18 42Z', '#93c9d3') + path('M31 44L25 31L33 17L41 32Z', '#558fa3') + path('M33 17L41 32L31 44Z', '#b9e0e4')],
  campfire: ['Campfire', 'Nature', 1, 1, Array.from({ length: 9 }, (_, i) => circ(25 + 17 * Math.cos(i * .698), 25 + 17 * Math.sin(i * .698), 5, i % 2 ? '#7c807b' : '#94988f')).join('') + stroke('M15 32L35 18M15 18L35 32', '#573c26', 5) + path('M25 10Q36 22 31 31Q25 38 19 31Q15 23 25 10', '#e0752c') + path('M25 19Q30 26 27 31Q24 34 22 30Q20 26 25 19', '#f6cf5d')],
  table: ['Table', 'Furniture', 2, 2, shadow(50, 50, 42) + circ(50, 50, 40, '#8b603a') + circ(50, 50, 36, '#a4754a') + stroke('M22 36h56M16 50h68M22 64h56', '#7c532f', 1.5) + circ(38, 42, 6, '#d9cfb8') + circ(38, 42, 3.5, '#a5672c') + circ(63, 58, 9, '#d6d8d1') + circ(63, 58, 6, '#c08a4a')],
  longtable: ['Long table', 'Furniture', 3, 1, sh(5, 6, 140, 38) + planks(5, 6, 140, 38, 3, '#9a6c43')],
  stool: ['Stool', 'Furniture', 1, 1, shadow(25, 25, 12) + circ(25, 25, 12, '#7c532f') + circ(25, 25, 9, '#a4754a')],
  chair: ['Chair', 'Furniture', 1, 1, sh(13, 12, 24, 26) + box(13, 12, 24, 26, '#a4754a', 'rx="3"') + box(11, 9, 28, 7, '#6b4526', 'rx="3"')],
  bed: ['Bed', 'Furniture', 1, 2, sh(5, 5, 40, 90) + box(5, 5, 40, 90, '#6b4526', 'rx="3"') + box(8, 9, 34, 82, '#e6dfcd', 'rx="3"') + box(8, 36, 34, 55, '#3f6f7d', 'rx="3"') + box(8, 36, 34, 8, '#5b8d9a') + box(12, 13, 26, 16, '#fbf7ec', 'rx="5"')],
  bookshelf: ['Bookshelf', 'Furniture', 2, 1, sh(3, 12, 94, 26) + box(3, 12, 94, 26, '#573c26', 'rx="2"') + Array.from({ length: 13 }, (_, i) => box(7 + i * 6.7, 16 + rnd(i, 1, 1) * 4, 5.4, 18 - rnd(i, 1, 1) * 4, ['#a5483c', '#3f6f7d', '#c98a12', '#5b7f2b', '#7b5a86'][Math.floor(rnd(i, 2, 5) * 5)])).join('')],
  rug: ['Rug', 'Furniture', 3, 2, box(4, 6, 142, 88, '#9d3d36', 'rx="2"') + box(12, 14, 126, 72, 'none', 'stroke="#e3bd6b" stroke-width="3"') + path('M75 24L112 50L75 76L38 50Z', '#e3bd6b') + path('M75 34L97 50L75 66L53 50Z', '#2f5b66')],
  hearth: ['Hearth', 'Furniture', 2, 1, box(2, 2, 96, 44, '#5b6160', 'rx="3"') + box(16, 10, 68, 36, '#231c19') + path('M50 12Q68 28 60 40H40Q32 27 50 12', '#e0752c') + path('M50 24Q58 32 54 40H46Q42 32 50 24', '#f6cf5d')],
  barrel: ['Barrel', 'Storage', 1, 1, shadow(25, 25, 17) + circ(25, 25, 17, '#6b4526') + circ(25, 25, 13.5, '#a4754a') + stroke('M18 14v22M25 12v26M32 14v22', '#7c532f', 1.5) + circ(25, 25, 17, 'none', 'stroke="#747b7a" stroke-width="2.5"')],
  crate: ['Crate', 'Storage', 1, 1, sh(7, 7, 36, 36) + planks(7, 7, 36, 36, 4, '#a4754a') + stroke('M10 10L40 40M40 10L10 40', '#7c532f', 4) + box(7, 7, 36, 36, 'none', 'stroke="#6b4526" stroke-width="4"')],
  chest: ['Chest', 'Storage', 1, 1, sh(7, 12, 36, 27) + box(7, 12, 36, 27, '#84552d', 'rx="4"') + stroke('M7 24h36', '#4a2d17', 2) + box(12, 12, 4, 27, '#c79a3a') + box(34, 12, 4, 27, '#c79a3a') + box(21, 20, 8, 9, '#e3bd6b', 'rx="1.5"')],
  sack: ['Sacks', 'Storage', 1, 1, shadow(25, 28, 17) + blob(19, 27, 12, 7, '#b39a6c') + blob(33, 31, 10, 7, '#c4ab7c') + stroke('M15 20l8-3M31 24l6 1', '#6d5a37', 2)],
  door: ['Door', 'Dungeon', 1, 1, sh(0, 18, 50, 14) + box(0, 18, 50, 14, '#8b5a30') + stroke('M12 18v14M25 18v14M38 18v14', '#4a2d17', 1.5) + circ(43, 25, 2.5, '#e3bd6b')],
  gate: ['Iron gate', 'Dungeon', 2, 1, stroke('M2 25h96', '#3b4140', 5) + Array.from({ length: 8 }, (_, i) => circ(9 + i * 11.7, 25, 4.5, '#6c7473')).join('')],
  stairs: ['Stairs', 'Ways', 2, 2, Array.from({ length: 7 }, (_, i) => box(6, 4 + i * 13, 88, 12, `hsl(180 3% ${70 - i * 8}%)`)).join('')],
  pillar: ['Pillar', 'Dungeon', 1, 1, shadow(25, 25, 20) + box(6, 6, 38, 38, '#7c817b', 'rx="2"') + circ(25, 25, 17, '#b4b7ae') + circ(23, 23, 12, '#cdcfc6')],
  statue: ['Statue', 'Dungeon', 1, 1, shadow(25, 25, 20) + box(6, 6, 38, 38, '#6c716d', 'rx="2"') + `<ellipse cx="25" cy="27" rx="15" ry="9" fill="#adb1a9"/>` + circ(25, 24, 7, '#cdcfc6') + stroke('M38 12L32 36', '#d9dbd2', 3)],
  altar: ['Altar', 'Dungeon', 1, 2, sh(6, 6, 38, 88) + box(6, 6, 38, 88, '#8b8f89', 'rx="2"') + box(12, 6, 26, 88, '#8f2f38') + circ(25, 50, 9, 'none', 'stroke="#e3bd6b" stroke-width="2.5"') + circ(25, 18, 4, '#f6cf5d') + circ(25, 82, 4, '#f6cf5d')],
  sarcophagus: ['Sarcophagus', 'Dungeon', 1, 2, sh(6, 4, 38, 92) + path('M12 4H38L44 24L38 96H12L6 24Z', '#7f847e') + path('M15 9H35L39 25L34 91H16L11 25Z', '#a7aba3') + circ(25, 26, 7, '#c8cbc2') + path('M18 38H32L30 80H20Z', '#bcbfb6')],
  brazier: ['Brazier', 'Dungeon', 1, 1, shadow(25, 25, 14) + circ(25, 25, 14, '#3b4140') + circ(25, 25, 11, '#8a2f1b') + path('M25 12Q34 23 29 31Q25 35 20 31Q16 23 25 12', '#ee8d33') + circ(25, 27, 4, '#f6cf5d')],
  trap: ['Spike pit', 'Dungeon', 1, 1, box(3, 3, 44, 44, '#1b1f1f', 'rx="2"') + [0, 1, 2].flatMap(i => [0, 1, 2].map(j => path(`M${10 + i * 13} ${18 + j * 12}l3-10l3 10z`, '#a3a9a6'))).join('')],
  bones: ['Bones', 'Dungeon', 1, 1, stroke('M12 36L36 22M14 24L34 38', '#e3dcc6', 4) + circ(26, 16, 8, '#efe9d6') + box(22, 20, 8, 6, '#efe9d6', 'rx="1"') + circ(23, 16, 2, '#33302a') + circ(29, 16, 2, '#33302a')],
  ladder: ['Ladder', 'Ways', 1, 1, stroke('M16 2V48M34 2V48', '#4a2d17', 5) + stroke('M16 8H34M16 18H34M16 28H34M16 38H34', '#a4754a', 4)],
  trapdoor: ['Trapdoor', 'Ways', 1, 1, sh(5, 5, 40, 40) + planks(5, 5, 40, 40, 4, '#7c532f') + box(5, 5, 40, 40, 'none', 'stroke="#3b2413" stroke-width="3"') + circ(36, 25, 4, 'none', 'stroke="#aeb6b4" stroke-width="2.5"')],
  hole: ['Hole', 'Ways', 1, 1, blob(25, 25, 21, 9, '#6d6152') + blob(25, 26, 17, 9, '#15191a') + blob(26, 29, 10, 7, '#07090a')],
  cavemouth: ['Cave mouth', 'Ways', 2, 1, path('M2 50Q0 14 24 6Q52 -4 78 8Q100 16 98 50Z', '#6d6152') + path('M14 50Q14 22 36 16Q56 10 72 20Q88 28 86 50Z', '#101415') + stroke('M20 14L30 22M64 8L60 18M88 26L80 30', '#50473b', 2.5)],
  web: ['Cobweb', 'Dungeon', 1, 1, stroke('M0 0L48 12M0 0L38 38M0 0L12 48M24 6Q20 20 6 24M36 9Q28 28 9 36M46 11Q36 36 11 46', '#eef2f0', 1.3, 'opacity=".8"')],
  portal: ['Portal', 'Dungeon', 2, 2, circ(50, 50, 44, '#39404a') + circ(50, 50, 37, '#2c5f83') + stroke('M50 22a28 28 0 1 1-26 18M50 34a16 16 0 1 0 14 10', '#9bd3e6', 5) + circ(50, 50, 6, '#e9f7fa')],
  well: ['Well', 'Outdoors', 2, 2, shadow(50, 50, 38) + circ(50, 50, 38, '#8b8f89') + circ(50, 50, 32, 'none', 'stroke="#62685f" stroke-width="3" stroke-dasharray="12 4"') + circ(50, 50, 25, '#21465a') + box(8, 45, 84, 9, '#6b4526', 'rx="3"')],
  fountain: ['Fountain', 'Outdoors', 2, 2, shadow(50, 50, 45) + circ(50, 50, 45, '#a7aba3') + circ(50, 50, 38, '#4d8ba3') + circ(50, 50, 24, 'none', 'stroke="#b9dfe6" stroke-width="2"') + circ(50, 50, 12, '#c8cbc2') + circ(50, 50, 6, '#d9f0f3')],
  tent: ['Tent', 'Outdoors', 2, 2, sh(8, 10, 84, 80) + path('M8 10H50V90H8Z', '#c4a96f') + path('M50 10H92V90H50Z', '#a78b54') + stroke('M50 6V94', '#5a4526', 3) + path('M40 90L50 62L60 90Z', '#3d2f1b')],
  wagon: ['Wagon', 'Outdoors', 3, 2, sh(20, 20, 104, 60) + box(26, 9, 26, 10, '#3b2413', 'rx="4"') + box(92, 9, 26, 10, '#3b2413', 'rx="4"') + box(26, 81, 26, 10, '#3b2413', 'rx="4"') + box(92, 81, 26, 10, '#3b2413', 'rx="4"') + planks(20, 19, 104, 62, 5, '#a4754a') + stroke('M20 38H2M20 62H2', '#6b4526', 5)],
  bridge: ['Bridge', 'Outdoors', 4, 2, Array.from({ length: 16 }, (_, i) => box(i * 12.5, 8, 11.5, 84, `hsl(29 36% ${39 + rnd(i, 3, 3) * 12}%)`)).join('') + box(0, 4, 200, 7, '#573c26') + box(0, 89, 200, 7, '#573c26')],
  boat: ['Rowboat', 'Outdoors', 3, 1, path('M4 25Q30 2 90 6L144 14V36L90 44Q30 48 4 25Z', '#6b4526') + path('M14 25Q34 9 90 12L137 18V32L90 38Q34 41 14 25Z', '#a4754a') + box(50, 10, 8, 30, '#6b4526') + box(96, 11, 8, 28, '#6b4526')],
  fence: ['Fence', 'Outdoors', 2, 1, box(0, 22, 100, 6, '#8b603a') + [4, 34, 64, 90].map(x => box(x, 18, 7, 14, '#573c26', 'rx="1"')).join('')],
  signpost: ['Signpost', 'Outdoors', 1, 1, shadow(25, 27, 12) + path('M6 14H36L46 22L36 30H6Z', '#a4754a') + stroke('M12 20h18M12 25h12', '#573c26', 2) + circ(12, 22, 3, '#573c26')],
};

// Portraits on a 100x100 disc. Head-and-shoulders shapes that stay readable when small.
const face = (bg, body) => circ(50, 50, 50, bg) + body, eyes = (x, y, d, c = '#1c2526', r = 3.6) => circ(x - d, y, r, c) + circ(x + d, y, r, c);
const person = (bg, cloth, skin, extra, under = '') => face(bg, under + path('M12 100Q14 66 50 66Q86 66 88 100Z', cloth) + box(42, 56, 16, 16, skin) + `<ellipse cx="50" cy="44" rx="18" ry="21" fill="${skin}"/>` + eyes(50, 45, 7, '#1c2526', 2.6) + stroke('M44 55q6 4 12 0', '#1c2526', 2) + extra);
export const TOKENS = {
  knight: ['Knight', person('#8fa9ad', '#59696d', '#d9a27c', path('M29 46Q27 16 50 16Q73 16 71 46L64 40H36Z', '#aebabb') + box(47, 16, 6, 28, '#7f8d8f') + path('M50 16Q54 2 68 6Q60 10 56 18Z', '#c9473a'))],
  archer: ['Archer', person('#a9b98b', '#54703c', '#b9805a', path('M26 62Q22 14 50 14Q78 14 74 62Q70 28 50 28Q30 28 26 62Z', '#3f5a2e') + stroke('M82 26Q98 56 82 92M82 26V92', '#573c26', 3))],
  mage: ['Mage', person('#a7a3c4', '#49467a', '#e2b592', path('M20 34Q50 20 80 34L58 26L54 2L36 26Z', '#39366a') + path('M36 54Q50 88 64 54Q58 62 50 60Q42 62 36 54Z', '#e6e6e0') + circ(50, 24, 3, '#e3bd6b'))],
  priest: ['Priest', person('#e4d9b4', '#f3efe2', '#8c5a3c', path('M31 42Q30 20 50 20Q70 20 69 42Q62 28 50 28Q38 28 31 42Z', '#2b201a') + stroke('M50 72V94M42 80H58', '#c79a3a', 4))],
  rogue: ['Rogue', person('#77807f', '#2c3538', '#cf9872', path('M24 66Q18 12 50 12Q82 12 76 66Q72 30 50 30Q28 30 24 66Z', '#2c3538') + path('M32 50H68V62Q50 74 32 62Z', '#8a2f38'))],
  bard: ['Bard', person('#dcaa86', '#8a3d5c', '#7a4c33', path('M22 32Q40 12 78 24L72 34Q50 26 28 38Z', '#8a3d5c') + stroke('M74 24Q92 14 90 2', '#e3bd6b', 4))],
  barbarian: ['Barbarian', person('#c79b80', '#8b603a', '#c88862', path('M30 40Q26 14 50 16Q74 14 70 40Q60 26 50 28Q40 26 30 40Z', '#a5482a') + path('M34 52Q50 84 66 52Q58 60 50 58Q42 60 34 52Z', '#a5482a') + stroke('M36 36L44 48', '#2f5b8b', 3))],
  druid: ['Druid', person('#9db39a', '#6b5a34', '#a8714c', path('M30 44Q26 18 50 18Q74 18 70 44Q62 30 50 30Q38 30 30 44Z', '#6d7a49') + stroke('M34 22L22 4M28 12L16 12M66 22L78 4M72 12L84 12', '#6b4526', 4))],
  bandit: ['Bandit', person('#b8a58a', '#6b4c33', '#d3a27e', path('M30 36Q34 14 50 14Q66 14 70 36Z', '#8a2f2a') + path('M31 50Q50 60 69 50L64 66Q50 74 36 66Z', '#5d4b3c'))],
  guard: ['Guard', person('#98a7b5', '#33526b', '#b67f5b', path('M22 38Q26 14 50 14Q74 14 78 38Q50 30 22 38Z', '#8b9698') + stroke('M88 10V96', '#6b4526', 4) + path('M82 14L88 0L94 14Z', '#cfd6d5'))],
  goblin: ['Goblin', face('#c3b77f', path('M4 34L34 40L34 60Z', '#7d9142') + path('M96 34L66 40L66 60Z', '#7d9142') + `<ellipse cx="50" cy="52" rx="28" ry="26" fill="#93a94e"/>` + eyes(50, 47, 11, '#f0d24d', 6.5) + eyes(50, 47, 11, '#1c2526', 3) + path('M34 63Q50 76 66 63Q50 70 34 63Z', '#3d2a22') + path('M40 65l3 6l3-5zM56 66l3 5l3-6z', '#f5efdc') + path('M22 100Q26 80 50 80Q74 80 78 100Z', '#6b4526'))],
  ogre: ['Ogre', face('#b0a08e', path('M4 100Q8 58 50 58Q92 58 96 100Z', '#7e6a4c') + `<ellipse cx="50" cy="44" rx="29" ry="30" fill="#c0a27a"/>` + stroke('M32 34L46 40M68 34L54 40', '#59422a', 5) + eyes(50, 44, 11) + path('M32 58H68L62 68H38Z', '#4c2c22') + path('M37 60l4-12l4 12zM55 60l4-12l4 12z', '#f0e8d2'))],
  skeleton: ['Skeleton', face('#5d6b6c', path('M24 40Q24 12 50 12Q76 12 76 40Q76 54 66 58V72H34V58Q24 54 24 40Z', '#ebe5d2') + eyes(50, 42, 12, '#22292a', 8) + circ(38, 42, 2.4, '#7fd0d8') + circ(62, 42, 2.4, '#7fd0d8') + path('M50 50l-4 9h8z', '#22292a') + stroke('M42 64v8M50 64v8M58 64v8', '#22292a', 2) + stroke('M20 92H80M28 82H72', '#ebe5d2', 5))],
  ghost: ['Ghost', face('#3d4d5c', path('M24 92V46Q24 14 50 14Q76 14 76 46V92L66 82L58 94L50 82L42 94L34 82Z', '#d6e8ec', 'opacity=".9"') + `<ellipse cx="40" cy="44" rx="5" ry="8" fill="#22313c"/><ellipse cx="60" cy="44" rx="5" ry="8" fill="#22313c"/><ellipse cx="50" cy="63" rx="6" ry="9" fill="#22313c"/>`)],
  wolf: ['Wolf', face('#a9b7b2', path('M20 8L42 28H58L80 8L82 46L62 80Q50 92 38 80L18 46Z', '#687377') + path('M34 50L50 40L66 50L58 78Q50 86 42 78Z', '#d3d8d3') + eyes(50, 44, 15, '#e8b43c', 4.5) + eyes(50, 44, 15, '#1c2526', 2) + path('M43 68h14l-7 9z', '#1c2526'))],
  rat: ['Rat', face('#b8ad9c', circ(24, 28, 15, '#7b6d63') + circ(76, 28, 15, '#7b6d63') + circ(24, 28, 9, '#cf9a94') + circ(76, 28, 9, '#cf9a94') + path('M22 40Q50 12 78 40Q72 72 50 90Q28 72 22 40Z', '#8c7e73') + eyes(50, 47, 13, '#1c2526', 4.5) + circ(50, 86, 5, '#cf8f8a') + stroke('M40 76L14 70M40 80L16 84M60 76L86 70M60 80L84 84', '#e5dccd', 1.6))],
  bat: ['Bat', face('#56506b', path('M50 40Q30 14 2 34Q16 40 16 58Q28 52 34 64Q42 58 50 72Q58 58 66 64Q72 52 84 58Q84 40 98 34Q70 14 50 40Z', '#2b2838') + circ(50, 50, 17, '#4a4358') + path('M38 40L34 20L48 34ZM62 40L66 20L52 34Z', '#4a4358') + eyes(50, 48, 7, '#f0b43a', 4) + path('M45 58l2 6l2-6zM51 58l2 6l2-6z', '#fff'))],
  spider: ['Spider', face('#a89a86', stroke('M40 46L16 26L6 44M38 54L12 52L4 70M40 62L18 74L16 92M60 46L84 26L94 44M62 54L88 52L96 70M60 62L82 74L84 92', '#2c2624', 5) + circ(50, 64, 21, '#3a3230') + path('M50 52L58 66L50 78L42 66Z', '#c9473a') + circ(50, 40, 13, '#4a403c') + eyes(50, 37, 5, '#e85e4a', 3) + eyes(50, 43, 8, '#e85e4a', 2))],
  slime: ['Slime', face('#c5cdb6', path('M12 80Q10 30 50 22Q90 30 88 80Q82 92 70 84Q60 96 50 86Q38 96 30 84Q18 92 12 80Z', '#5fa06a') + path('M26 50Q32 32 48 30Q34 40 32 54Z', '#b6e0b5') + eyes(50, 56, 12, '#173420', 5) + stroke('M42 70q8 6 16 0', '#173420', 3))],
  dragon: ['Dragon', face('#d9b28c', path('M22 34L8 4L38 22ZM78 34L92 4L62 22Z', '#e8dcc0') + path('M22 34Q50 8 78 34L72 58L62 84Q50 96 38 84L28 58Z', '#a63a2a') + path('M50 18L56 50L50 74L44 50Z', '#c9583b') + path('M28 44L44 50L32 54ZM72 44L56 50L68 54Z', '#f3cf4e') + circ(38, 50, 2, '#1c1614') + circ(62, 50, 2, '#1c1614') + circ(44, 79, 2.6, '#421510') + circ(56, 79, 2.6, '#421510'))],
};

const uri = s => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`, cache = new Map();
export function builtinUrl(ref) {
  const [k, id] = [ref.slice(0, 1), ref.slice(2)], p = k === 'p' && Object.hasOwn(PROPS, id) ? PROPS[id] : null, t = k === 't' && Object.hasOwn(TOKENS, id) ? TOKENS[id] : null;
  if (!p && !t) return null;
  if (!cache.has(ref)) cache.set(ref, uri(p ? svg(p[2] * 50, p[3] * 50, p[4]) : svg(100, 100, t[1])));
  return cache.get(ref);
}

// Turns an art reference into something drawable, fetching uploads when they are first needed.
export class Images {
  constructor(want, changed) { Object.assign(this, { want, changed, map: new Map(), raw: new Map() }); }
  get(ref) {
    let e = this.map.get(ref);
    if (!e) { e = { img: new Image(), url: null, ok: false, wait: [] }; this.map.set(ref, e); e.img.onload = () => { e.ok = true; this.changed(); }; const u = ref && builtinUrl(ref); if (u) this.set(e, u); else if (ref?.startsWith('a:')) this.want(ref.slice(2)); }
    return e.ok ? e.img : null;
  }
  set(e, url) { e.url = url; e.img.src = url; e.wait.splice(0).forEach(f => f(url)); }
  arrived(id, data, mime) { this.raw.set(id, data); const ref = `a:${id}`; this.get(ref); const e = this.map.get(ref); if (!e.url) this.set(e, URL.createObjectURL(new Blob([data], { type: mime }))); }
  el(ref, alt = '') { const i = document.createElement('img'); i.alt = alt; i.draggable = false; this.get(ref); const e = this.map.get(ref); if (e.url) i.src = e.url; else e.wait.push(u => i.src = u); return i; }
}

// The rock face below the edge of a raised layer, painted onto the square south of it, plus shadows on the other sides.
export function paintDrop(g, x, y, S, near, rocky) {
  const X = x * S, Y = y * S, r = n => rnd(x, y, n), grad = (x0, y0, x1, y1, a) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, `rgba(8,16,18,${a})`); q.addColorStop(1, 'rgba(8,16,18,0)'); g.fillStyle = q; };
  const up = near(0, -1), left = near(-1, 0), right = near(1, 0);
  if (left) { grad(X, 0, X + S * .5, 0, .5); g.fillRect(X, Y, S * .5, S); } if (right) { grad(X + S, 0, X + S * .75, 0, .35); g.fillRect(X + S * .75, Y, S * .25, S); }
  if (up) {
    const H = rocky ? S * .62 : 0; grad(0, Y + H, 0, Y + S, .5); g.fillRect(X, Y + H, S, S - H);
    if (rocky) { for (let i = 0; i < 5; i++) { g.fillStyle = `hsl(32 ${12 + r(i) * 8}% ${27 + r(i + 9) * 16}%)`; g.fillRect(Math.floor(X + i * S / 5), Y, Math.ceil(S / 5) + 1, H * (.88 + r(i + 20) * .12)); } g.strokeStyle = 'rgba(15,12,8,.4)'; g.lineWidth = Math.max(1, S * .03); g.beginPath(); for (const k of [.35, .7]) { g.moveTo(X, Y + H * (k + r(3) * .08)); g.lineTo(X + S, Y + H * (k + r(4) * .08)); } g.stroke(); }
  }
}
export function paintRim(g, x, y, S, near) { const X = x * S, Y = y * S, b = Math.max(1, S * .07); g.fillStyle = 'rgba(255,250,225,.5)'; if (!near(0, 1)) g.fillRect(X, Y + S - b, S, b); g.fillStyle = 'rgba(255,250,225,.28)'; if (!near(-1, 0)) g.fillRect(X, Y, b, S); if (!near(1, 0)) g.fillRect(X + S - b, Y, b, S); if (!near(0, -1)) g.fillRect(X, Y, S, b); }
