/*
 * Statika — analisis struktur 2D (portal, batang miring, rangka batang)
 * dengan metode kekakuan langsung. Hasil (reaksi, gaya ujung, fungsi
 * N/D/M sepanjang batang) dipakai untuk menyusun langkah perhitungan
 * cara statika (ΣH, ΣV, ΣM, titik buhul, Ritter).
 *
 * Konvensi:
 *   - Koordinat global x → kanan, y → atas (m).
 *   - Beban titik: besar P dan sudut α searah jarum jam dari +x (90° = ke bawah).
 *   - Momen beban/reaksi: positif searah jarum jam.
 *   - Reaksi: H (→ +), V (↑ +).
 *   - Sumbu lokal batang i→j: e = arah batang, n = e diputar 90° berlawanan jarum jam.
 *     Nx tarik +, Dx = jumlah gaya arah n di "kiri" (sisi titik i), Mx searah jarum jam +
 *     (Mx positif → serat sisi −n tertarik; untuk batang horizontal kiri→kanan = serat bawah).
 */
import * as S_mod from './solver.js';
  const S = S_mod;
const P = S.poly;
const EPS = 1e-9;
const clean0 = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

const EI = 1, EA = 1e4;

function gauss5(f, a, b) {
  const xs = [0, -0.5384693101056831, 0.5384693101056831, -0.9061798459386640, 0.9061798459386640];
  const ws = [0.5688888888888889, 0.4786286704993665, 0.4786286704993665, 0.2369268850561891, 0.2369268850561891];
  const h = (b - a) / 2, m = (a + b) / 2;
  let s = 0;
  for (let i = 0; i < 5; i++) s += ws[i] * f(m + h * xs[i]);
  return s * h;
}

function solveDense(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  const scale = Math.max(1e-30, ...A.map((r, i) => Math.abs(r[i])));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10 * scale) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

function loadDir(ml, e, n) {
  // vektor arah global g (satuan) dan faktor panjang (per proyeksi)
  let g, f = 1;
  switch (ml.dir) {
    case 'perp': g = [-n[0], -n[1]]; break;
    case 'horizontal': g = [1, 0]; break;
    case 'gravityProj': g = [0, -1]; f = Math.abs(e[0]); break;
    default: g = [0, -1];
  }
  return { g, f, ce: (g[0] * e[0] + g[1] * e[1]) * f, cn: (g[0] * n[0] + g[1] * n[1]) * f };
}

function validate(m) {
  const errs = [];
  const ids = new Set();
  m.nodes.forEach((nd, i) => {
    if (!nd.id) errs.push(`Titik ke-${i + 1} belum diberi nama.`);
    else if (ids.has(nd.id)) errs.push(`Nama titik "${nd.id}" dipakai lebih dari sekali.`);
    ids.add(nd.id);
    if (!Number.isFinite(nd.x) || !Number.isFinite(nd.y)) errs.push(`Koordinat titik ${nd.id || i + 1} belum lengkap.`);
  });
  m.members.forEach((mb, i) => {
    if (!ids.has(mb.i) || !ids.has(mb.j)) errs.push(`Batang ke-${i + 1}: titik ujung tidak dikenal.`);
    else if (mb.i === mb.j) errs.push(`Batang ke-${i + 1}: kedua ujung sama.`);
  });
  m.supports.forEach((s, i) => { if (!ids.has(s.node)) errs.push(`Tumpuan ke-${i + 1}: titik "${s.node}" tidak dikenal.`); });
  m.nodeLoads.forEach((l, i) => {
    if (!ids.has(l.node)) errs.push(`Beban titik ke-${i + 1}: titik "${l.node}" tidak dikenal.`);
    if (!Number.isFinite(l.P || 0) || !Number.isFinite(l.M || 0) || !Number.isFinite(l.angle ?? 90)) errs.push(`Beban titik ke-${i + 1}: nilai belum lengkap.`);
  });
  m.memberLoads.forEach((l, i) => {
    if (!(l.member >= 0 && l.member < m.members.length)) errs.push(`Beban merata ke-${i + 1}: batang tidak dikenal.`);
    if (![l.q1, l.q2].every(Number.isFinite)) errs.push(`Beban merata ke-${i + 1}: intensitas belum diisi.`);
  });
  if (!m.supports.length) errs.push('Belum ada tumpuan.');
  return errs;
}

function solve(modelIn) {
  const m = JSON.parse(JSON.stringify(modelIn));
  m.nodeLoads = m.nodeLoads || []; m.memberLoads = m.memberLoads || [];
  const errors = validate(m);
  if (errors.length) return { ok: false, errors };
  const nodes = m.nodes.map((nd, k) => ({ ...nd, k }));
  const idx = Object.fromEntries(nodes.map((nd) => [nd.id, nd.k]));
  // arah batang dibakukan: kiri → kanan, batang tegak dari bawah → atas
  m.members.forEach((mb, mi) => {
    const a = nodes[idx[mb.i]], b = nodes[idx[mb.j]];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (!(dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0))) return;
    const L = Math.hypot(dx, dy);
    [mb.i, mb.j] = [mb.j, mb.i];
    [mb.hingeI, mb.hingeJ] = [mb.hingeJ, mb.hingeI];
    mb.flipped = true;
    m.memberLoads.forEach((l) => {
      if (l.member !== mi) return;
      const a0 = Number.isFinite(l.a) ? l.a : 0, b0 = Number.isFinite(l.b) ? l.b : L;
      l.a = L - b0; l.b = L - a0;
      [l.q1, l.q2] = [l.q2, l.q1];
    });
  });
  let ndof = 3 * nodes.length;

  const members = m.members.map((mb, mi) => {
    const a = nodes[idx[mb.i]], b = nodes[idx[mb.j]];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = Math.hypot(dx, dy);
    const e = [dx / L, dy / L], n = [-dy / L, dx / L];
    const truss = mb.type === 'truss';
    const relI = truss || !!mb.hingeI || !!a.hinge;
    const relJ = truss || !!mb.hingeJ || !!b.hinge;
    return { ...mb, mi, a, b, L, e, n, c: e[0], s: e[1], truss, relI, relJ, label: `${mb.i}–${mb.j}`, name: mb.name || `S${mi + 1}` };
  });
  if (members.some((mb) => !(mb.L > 1e-9))) return { ok: false, errors: ['Ada batang dengan panjang nol.'] };
  members.forEach((mb) => {
    mb.rI = mb.relI ? ndof++ : 3 * mb.a.k + 2;
    mb.rJ = mb.relJ ? ndof++ : 3 * mb.b.k + 2;
    mb.dofs = [3 * mb.a.k, 3 * mb.a.k + 1, mb.rI, 3 * mb.b.k, 3 * mb.b.k + 1, mb.rJ];
  });

  const K = Array.from({ length: ndof }, () => new Array(ndof).fill(0));
  const F = new Array(ndof).fill(0);

  members.forEach((mb) => {
    const L = mb.L, c = mb.c, s = mb.s;
    const a1 = EA / L, b1 = (12 * EI) / L ** 3, b2 = (6 * EI) / L ** 2, b3 = (4 * EI) / L, b4 = (2 * EI) / L;
    const kl = [
      [a1, 0, 0, -a1, 0, 0],
      [0, b1, b2, 0, -b1, b2],
      [0, b2, b3, 0, -b2, b4],
      [-a1, 0, 0, a1, 0, 0],
      [0, -b1, -b2, 0, b1, -b2],
      [0, b2, b4, 0, -b2, b3],
    ];
    const T = [
      [c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0],
      [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1],
    ];
    const kg = mul(transpose(T), mul(kl, T));
    mb.kl = kl; mb.T = T;
    for (let p = 0; p < 6; p++) for (let q = 0; q < 6; q++) K[mb.dofs[p]][mb.dofs[q]] += kg[p][q];
    // beban merata batang → beban ekuivalen
    mb.loads = [];
    const feq = [0, 0, 0, 0, 0, 0];
    m.memberLoads.filter((l) => l.member === mb.mi).forEach((l) => {
      const a = Number.isFinite(l.a) ? Math.max(0, l.a) : 0;
      const b = Number.isFinite(l.b) ? Math.min(L, l.b) : L;
      if (b - a < 1e-9) return;
      const d = loadDir(l, mb.e, mb.n);
      const k = (l.q2 - l.q1) / (b - a);
      const w = (t) => l.q1 + k * (t - a);
      const qn = (t) => d.cn * w(t), qe = (t) => d.ce * w(t);
      const N1 = (t) => { const x = t / L; return 1 - 3 * x * x + 2 * x ** 3; };
      const N2 = (t) => { const x = t / L; return L * (x - 2 * x * x + x ** 3); };
      const N3 = (t) => { const x = t / L; return 3 * x * x - 2 * x ** 3; };
      const N4 = (t) => { const x = t / L; return L * (-x * x + x ** 3); };
      feq[0] += gauss5((t) => qe(t) * (1 - t / L), a, b);
      feq[3] += gauss5((t) => qe(t) * (t / L), a, b);
      feq[1] += gauss5((t) => qn(t) * N1(t), a, b);
      feq[2] += gauss5((t) => qn(t) * N2(t), a, b);
      feq[4] += gauss5((t) => qn(t) * N3(t), a, b);
      feq[5] += gauss5((t) => qn(t) * N4(t), a, b);
      const res = S.udlResultant({ x1: a, x2: b, w1: l.q1, w2: l.q2 });
      const Wlen = res.W * d.f; // gaya total (per panjang batang)
      const pc = [mb.a.x + mb.e[0] * res.xc, mb.a.y + mb.e[1] * res.xc];
      mb.loads.push({ ...l, a, b, k, cn: d.cn, ce: d.ce, g: d.g, f: d.f, W: res.W, Wtot: Wlen, tc: res.xc, point: pc, Fx: Wlen * d.g[0], Fy: Wlen * d.g[1] });
    });
    mb.feq = feq;
    const fg = mul(transpose(T), feq.map((v) => [v])).map((r) => r[0]);
    for (let p = 0; p < 6; p++) F[mb.dofs[p]] += fg[p];
  });

  // beban titik
  const nodeForces = nodes.map(() => ({ Fx: 0, Fy: 0, M: 0 }));
  m.nodeLoads.forEach((l) => {
    const k = idx[l.node];
    const ang = ((Number.isFinite(l.angle) ? l.angle : 90) * Math.PI) / 180;
    const Fx = clean0((l.P || 0) * Math.cos(ang)), Fy = clean0(-(l.P || 0) * Math.sin(ang));
    F[3 * k] += Fx; F[3 * k + 1] += Fy; F[3 * k + 2] += -(l.M || 0);
    nodeForces[k].Fx += Fx; nodeForces[k].Fy += Fy; nodeForces[k].M += l.M || 0;
    l.Fx = Fx; l.Fy = Fy;
  });

  // tumpuan
  const fixed = new Set();
  const supports = m.supports.map((s) => {
    const k = idx[s.node];
    const dofs = s.type === 'fixed' ? [0, 1, 2] : s.type === 'pin' ? [0, 1] : s.type === 'rollerH' ? [0] : [1];
    dofs.forEach((d) => fixed.add(3 * k + d));
    return { ...s, k, nodeObj: nodes[k], dofs };
  });
  // derajat rotasi titik yang tidak terhubung secara kaku
  for (let k = 0; k < nodes.length; k++) {
    const d = 3 * k + 2;
    if (Math.abs(K[d][d]) < 1e-14 && !fixed.has(d)) { fixed.add(d); nodes[k].freeRot = true; }
  }
  const free = [];
  for (let d = 0; d < ndof; d++) if (!fixed.has(d)) free.push(d);
  const Kff = free.map((p) => free.map((q) => K[p][q]));
  const Ff = free.map((p) => F[p]);
  const df = free.length ? solveDense(Kff, Ff) : [];
  if (!df || df.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e12)) return { ok: false, errors: ['Struktur labil (mekanisme). Periksa tumpuan, sendi, dan susunan batang.'] };
  const D = new Array(ndof).fill(0);
  free.forEach((p, i) => { D[p] = df[i]; });

  // reaksi
  supports.forEach((s) => {
    const r = [0, 1, 2].map((d) => {
      const g = 3 * s.k + d;
      if (!s.dofs.includes(d)) return 0;
      let v = -F[g];
      for (let q = 0; q < ndof; q++) v += K[g][q] * D[q];
      return clean0(v);
    });
    s.H = r[0]; s.V = r[1]; s.M = clean0(-r[2]); // M searah jarum jam +
  });

  // gaya ujung batang & fungsi gaya dalam
  members.forEach((mb) => {
    const dg = mb.dofs.map((q) => D[q]);
    const dl = mul(mb.T, dg.map((v) => [v])).map((r) => r[0]);
    const f = mul(mb.kl, dl.map((v) => [v])).map((r, i) => clean0(r[0] - mb.feq[i]));
    mb.end = { Ni: f[0], Vi: f[1], Mi: f[2], Nj: f[3], Vj: f[4], Mj: f[5] };
    buildFunctions(mb);
  });

  // derajat ketidaktentuan
  const r = supports.reduce((s, q) => s + q.dofs.length, 0);
  let c = 0;
  nodes.forEach((nd) => {
    const ends = [];
    members.forEach((mb) => { if (mb.a === nd) ends.push(mb.relI); if (mb.b === nd) ends.push(mb.relJ); });
    const k = ends.length, rel = ends.filter(Boolean).length;
    if (!k) return;
    const fixedRot = supports.some((s) => s.k === nd.k && s.type === 'fixed');
    if (rel === k && !fixedRot) c += k - 1; else c += rel;
  });
  const isTruss = members.every((mb) => mb.truss);
  const degree = 3 * members.length + r - 3 * nodes.length - c;

  const res = { ok: true, model: m, nodes, members, supports, nodeForces, degree, determinate: degree === 0, isTruss, unit: m.unit || 'kN', r, c };
  res.nodeById = (id) => nodes[idx[id]];
  return res;
}

function buildFunctions(mb) {
  const L = mb.L;
  const cuts = [0, L];
  mb.loads.forEach((l) => cuts.push(l.a, l.b));
  const bp = S.uniqSorted(cuts.filter((t) => t >= -EPS && t <= L + EPS));
  mb.segs = [];
  for (let i = 0; i < bp.length - 1; i++) {
    const s0 = bp[i], s1 = bp[i + 1];
    let N = [-mb.end.Ni], V = [mb.end.Vi], M = [-mb.end.Mi, mb.end.Vi];
    mb.loads.forEach((l) => {
      if (l.b <= s0 + EPS) {
        N = P.add(N, [-l.ce * l.W]);
        V = P.add(V, [l.cn * l.W]);
        M = P.add(M, P.scale(P.shiftPow(l.tc, 1), l.cn * l.W));
      } else if (l.a <= s0 + EPS) {
        const lin = P.add(P.scale(P.shiftPow(l.a, 1), l.q1), P.scale(P.shiftPow(l.a, 2), l.k / 2));
        const quad = P.add(P.scale(P.shiftPow(l.a, 2), l.q1 / 2), P.scale(P.shiftPow(l.a, 3), l.k / 6));
        N = P.add(N, P.scale(lin, -l.ce));
        V = P.add(V, P.scale(lin, l.cn));
        M = P.add(M, P.scale(quad, l.cn));
      }
    });
    mb.segs.push({ a: s0, b: s1, N: P.clean(N), V: P.clean(V), M: P.clean(M) });
  }
  mb.at = (t) => {
    const sg = mb.segs.find((q) => t >= q.a - EPS && t <= q.b + EPS) || mb.segs[mb.segs.length - 1];
    return { N: P.eval(sg.N, t), V: P.eval(sg.V, t), M: P.eval(sg.M, t) };
  };
  mb.S = clean0(-mb.end.Ni); // gaya batang (tarik +) untuk rangka batang
}

function mul(A, B) {
  const r = A.length, c = B[0].length, n = B.length;
  const out = Array.from({ length: r }, () => new Array(c).fill(0));
  for (let i = 0; i < r; i++) for (let k = 0; k < n; k++) { const a = A[i][k]; if (!a) continue; for (let j = 0; j < c; j++) out[i][j] += a * B[k][j]; }
  return out;
}
function transpose(A) { return A[0].map((_, j) => A.map((r) => r[j])); }

export { solve };
