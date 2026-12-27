// Dice notation: 2d6+3, 1d20-1, 2d20kh1. rng(n) returns an integer from 1 to n.
const TERM = /\s*([+-]?)\s*(?:(\d{0,3})d(\d{1,4})(?:k([hl])(\d{1,2}))?|(\d{1,5}))/iy;

export const cryptoRng = n => {
  const max = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= max); // reject the uneven tail so every face is equally likely
  return a[0] % n + 1;
};

export function roll(expr, rng = cryptoRng) {
  const s = String(expr).trim();
  if (!s || s.length > 100) throw new Error('Write a roll like 2d6+3.');
  const terms = []; let total = 0, count = 0, natural = null;
  TERM.lastIndex = 0;
  while (TERM.lastIndex < s.length) {
    const at = TERM.lastIndex, m = TERM.exec(s);
    if (!m || (at > 0 && !m[1])) throw new Error(`“${s}” is not a roll. Try 2d6+3.`);
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3]) {
      const n = Number(m[2] || 1), sides = Number(m[3]);
      if ((count += n) > 100 || n < 1 || sides < 2) throw new Error('Roll between 1 and 100 dice, each with 2 or more sides.');
      const dice = Array.from({ length: n }, () => rng(sides));
      let kept = dice;
      if (m[4]) kept = [...dice].sort((a, b) => m[4].toLowerCase() === 'h' ? b - a : a - b).slice(0, Number(m[5]));
      if (sides === 20 && kept.length === 1 && natural === null) natural = kept[0];
      total += sign * kept.reduce((a, b) => a + b, 0);
      terms.push({ sign, sides, dice, kept: m[4] ? kept : undefined });
    } else { total += sign * Number(m[6]); terms.push({ sign, flat: Number(m[6]) }); }
  }
  return { expr: s, total, terms, natural };
}

export const DEGREES = ['Critical failure', 'Failure', 'Success', 'Critical success'];
export function degree(total, dc, natural) {
  let d = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
  if (natural === 20) d++; if (natural === 1) d--;
  return Math.max(0, Math.min(3, d));
}
export const signed = n => (n < 0 ? '−' : '+') + Math.abs(n);
export const plus = n => (n < 0 ? '-' : '+') + Math.abs(n); // ASCII, for dice expressions
