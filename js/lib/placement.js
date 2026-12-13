// Dish placement on the round table. Normalized: center (0,0), table radius 1,
// y grows downward (screen coords). Seat i = dinerIds[i] at -90deg + i*360/n,
// so seat 0 is at the top (y < 0).

const PULL = 0.65;
const MIN_DIST = 0.28;
const MAX_R = 0.95;
const STEPS = 80;

export function placeDishes(dinerIds, dishes) {
  const n = dinerIds.length;
  const seat = {};
  dinerIds.forEach((id, i) => {
    const a = (-90 + (i * 360) / n) * (Math.PI / 180);
    seat[id] = { x: Math.cos(a), y: Math.sin(a) };
  });

  const placed = [];
  const out = {};
  const minDistTo = (p) => {
    let m = Infinity;
    for (const q of placed) m = Math.min(m, Math.hypot(p.x - q.x, p.y - q.y));
    return m;
  };

  for (const dish of dishes) {
    const vs = (dish.eaterIds || []).map((id) => seat[id]).filter(Boolean);
    let tx = 0;
    let ty = 0;
    if (vs.length) {
      tx = (vs.reduce((s, v) => s + v.x, 0) / vs.length) * PULL;
      ty = (vs.reduce((s, v) => s + v.y, 0) / vs.length) * PULL;
    }
    // Avoid -0 for clean results.
    let pos = { x: tx + 0, y: ty + 0 };
    if (minDistTo(pos) < MIN_DIST) {
      let best = null;
      let bestScore = -1;
      let chosen = null;
      for (let k = 0; k < STEPS; k++) {
        const r = 0.08 + k * 0.018;
        const a = k * 0.9;
        const c = { x: tx + r * Math.cos(a), y: ty + r * Math.sin(a) };
        if (Math.hypot(c.x, c.y) > MAX_R) continue;
        const md = minDistTo(c);
        if (md >= MIN_DIST) { chosen = c; break; }
        if (md > bestScore) { bestScore = md; best = c; }
      }
      pos = chosen || best || pos;
    }
    placed.push(pos);
    out[dish.id] = pos;
  }
  return out;
}
