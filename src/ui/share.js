/*
 * Statika — simpan soal di tautan (#beam=… / #frame=…).
 * Tautan lama "#m=…" tetap dibaca; modenya ditebak dari isinya.
 */
const enc = (m) => btoa(encodeURIComponent(JSON.stringify(m)));
const dec = (s) => JSON.parse(decodeURIComponent(atob(s)));

export const encodeHash = (mode, model) => `#${mode}=${enc(model)}`;

export function decodeHash(hash) {
  const h = String(hash || '').match(/^#(beam|frame|m)=([^&]+)/);
  if (!h) return null;
  try {
    const model = dec(h[2]);
    if (!model || typeof model !== 'object') return null;
    const mode = h[1] === 'm' ? (Array.isArray(model.nodes) ? 'frame' : 'beam') : h[1];
    return { mode, model };
  } catch (e) {
    return null;
  }
}
