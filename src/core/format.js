/*
 * Statika — utilitas format angka & teks (dipakai bersama).
 * Desimal memakai koma (kebiasaan penulisan Indonesia).
 */
function fmt(v, d = 3) {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) < 0.5 * Math.pow(10, -d)) v = 0;
  let s;
  const av = Math.abs(v);
  if (av !== 0 && (av >= 1e7 || av < 1e-3)) s = v.toExponential(3).replace('.', ',').replace('e', '×10^').replace(/\^\+?(-?\d+)/, '<sup>$1</sup>');
  else s = Number(v.toPrecision(12)).toFixed(d).replace(/\.?0+$/, '').replace('.', ',');
  return s.replace('-', '−');
}
const fmtText = (v, d) => fmt(v, d).replace(/<sup>(.*?)<\/sup>/g, '^$1');
// angka dalam ekspresi: negatif diberi kurung
const fp = (v, d) => (v < 0 && Math.abs(v) >= 0.5e-3 ? `(${fmt(v, d)})` : fmt(v, d));
// label ber-subscript: VA → V<sub>A</sub>, q1 → q<sub>1</sub>, VS1 → V<sub>S1</sub>
const sub = (label) => String(label).replace(/^([A-Za-z])(.+)$/, '$1<sub>$2</sub>');
const xm = (x0, v = 'x') => (Math.abs(x0) < 1e-9 ? v : `(${v} − ${fmt(x0)})`);

function fmtPoly(c, v = 'x', d = 4) {
  const parts = [];
  for (let i = c.length - 1; i >= 0; i--) {
    const a = c[i];
    if (Math.abs(a) < 1e-9) continue;
    const sign = a < 0 ? '−' : '+';
    const mag = Math.abs(a);
    let body;
    const ms = fmt(mag, d);
    if (i === 0) body = ms;
    else {
      const coef = Math.abs(mag - 1) < 1e-12 ? '' : ms;
      body = coef + v + (i > 1 ? `<sup>${i}</sup>` : '');
    }
    parts.push({ sign, body });
  }
  if (!parts.length) return '0';
  return parts.map((p, i) => (i === 0 ? (p.sign === '−' ? '−' : '') + p.body : ` ${p.sign} ${p.body}`)).join('');
}

function joinTerms(terms) {
  if (!terms.length) return '0';
  return terms
    .map((t, i) => {
      const s = t.trim();
      if (i === 0) return s.startsWith('+ ') ? s.slice(2) : s.replace(/^− /, '−');
      return s;
    })
    .join(' ');
}

// suku bertanda: "+ 3·2" atau "− 3·2"
const term = (val, body) => `${val < 0 ? '−' : '+'} ${body}`;

const eq = (html) => `<div class="eq">${html}</div>`;
const note = (html) => `<p class="note">${html}</p>`;

function units(u) {
  return u === 't' ? { F: 't', M: 'tm', q: 't/m' } : { F: 'kN', M: 'kN·m', q: 'kN/m' };
}

// pecahan sederhana untuk persamaan garis pengaruh: a + b·x → "(12 − x)/12"
function linearExpr(a, b, v = 'x') {
  if (Math.abs(b) < 1e-9) return fmt(a, 4);
  for (let d = 1; d <= 48; d++) {
    const A = a * d, B = b * d;
    if (Math.abs(A - Math.round(A)) < 1e-6 && Math.abs(B - Math.round(B)) < 1e-6) {
      const Ai = Math.round(A), Bi = Math.round(B);
      const bx = `${Math.abs(Bi) === 1 ? '' : Math.abs(Bi)}${v}`;
      let num;
      if (Ai === 0) num = `${Bi < 0 ? '−' : ''}${bx}`;
      else if (Bi > 0) num = `${Ai < 0 ? '−' : ''}${Math.abs(Ai)} + ${bx}`.replace(/^(\d+) \+ /, '$1 + ');
      else num = `${Ai < 0 ? '−' : ''}${Math.abs(Ai)} − ${bx}`;
      if (Ai !== 0 && Bi > 0 && Ai < 0) num = `${bx} − ${Math.abs(Ai)}`;
      return d === 1 ? num : (/[+−] /.test(num.slice(1)) ? `(${num}) / ${d}` : `${num} / ${d}`);
    }
  }
  return `${fmt(a, 4)} ${b < 0 ? '−' : '+'} ${fmt(Math.abs(b), 4)}${v}`;
}

export { fmt, fmtText, fp, sub, xm, fmtPoly, joinTerms, term, eq, note, units, linearExpr };
