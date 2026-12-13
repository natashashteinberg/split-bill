// Pure helpers for the table view and the diner card (no DOM here, so node:test can cover them).

const normName = (s) => String(s ?? '').trim().toLowerCase();

// Groups identical dishes (same trimmed, case-insensitive name and the same eater set).
// Returns [{id, key, dishIds, name, icon, qty, eaterIds}] in first-appearance order.
// `id` is the first dish's id, so it can be fed to placeDishes as the group's dish id.
export function groupDishes(dishes) {
  const groups = new Map();
  for (const d of dishes) {
    const eaters = [...(d.eaterIds ?? [])];
    const key = `${normName(d.name)}|${d.unitMinor}|${[...eaters].sort().join(',')}`;
    let g = groups.get(key);
    if (!g) {
      g = { id: d.id, key, dishIds: [], name: d.name, icon: d.icon, qty: 0, eaterIds: eaters };
      groups.set(key, g);
    }
    g.dishIds.push(d.id);
    g.qty += d.qty ?? 1;
  }
  return [...groups.values()];
}

// Ring around a dish: equal conic segments in the eaters' colors. Nobody (no eaters): a plain gray ring.
export function conicGradient(colors) {
  if (!colors.length) return 'conic-gradient(#C9B8A8 0% 100%)';
  const step = 100 / colors.length;
  const parts = colors.map((c, i) => {
    const from = i === 0 ? '0%' : `${+(step * i).toFixed(4)}%`;
    const to = i === colors.length - 1 ? '100%' : `${+(step * (i + 1)).toFixed(4)}%`;
    return `${c} ${from} ${to}`;
  });
  return `conic-gradient(${parts.join(', ')})`;
}

// Normalized table coordinates (center 0,0; radius 1; y down) to pixel offsets from the table center.
export function toPixels(pos, radiusPx) {
  return { x: pos.x * radiusPx, y: pos.y * radiusPx };
}

// Rows and totals for one diner's card. `bill` comes from computeBill.
// fullMinor is the dish's full price, only when she shares it; sharedText is 'לבד' or 'חולקת עם: ...'.
export function cardRows(meal, bill, friendId, names) {
  const per = bill.per[friendId];
  if (!per) return { rows: [], totals: { foodMinor: 0, extrasMinor: 0, tipMinor: 0, totalMinor: 0 } };
  const rows = per.items.map((it) => {
    const dish = meal.dishes.find((d) => d.id === it.dishId);
    const shared = it.sharedWith.length > 0;
    return {
      dishId: it.dishId,
      icon: dish?.icon,
      name: dish?.name ?? '',
      fullMinor: shared && dish ? dish.unitMinor * (dish.qty ?? 1) : null,
      sharedText: shared ? `חולקת עם: ${it.sharedWith.map((id) => names[id] ?? '').join(', ')}` : 'לבד',
      shareMinor: it.shareMinor,
    };
  });
  const totals = {
    foodMinor: per.foodMinor,
    extrasMinor: per.extrasMinor,
    tipMinor: per.tipMinor,
    totalMinor: per.totalMinor,
    ownMinor: per.ownMinor ?? per.totalMinor,
    // "paid for her": whom she pays for, and who pays for her
    covers: (per.covers ?? []).map((c) => ({ guestId: c.guestId, name: names[c.guestId] ?? '', minor: c.minor })),
    coveredBy: per.coveredBy ?? null,
  };
  return { rows, totals };
}

// ---- sizes (all derived from the rendered wrapper width) ----
export const TABLE_FRAC = 0.39;   // table radius as a fraction of the wrapper width
export const MAX_DISH = 44;
const PLACE_MIN = 0.28;           // placeDishes' minimum normalized distance
const PLACE_MAX_R = 0.95;         // placeDishes' maximum normalized radius

export const tableRadius = (wrapWidth) => wrapWidth * TABLE_FRAC;

// Dish size and the scale that maps normalized positions to px so that
// (a) centers are at least `size` apart and (b) every dish's outer edge stays inside the table.
export function dishMetrics(Rpx) {
  let size = MAX_DISH;
  const scaleFor = (s) => (Rpx - s / 2) / PLACE_MAX_R;
  while (size > 8 && PLACE_MIN * scaleFor(size) < size) size--;
  return { size, scale: scaleFor(size) };
}

// ---- diner seats: avatar position, outward label side, place plate ----
const SEAT_GAP = 12;      // avatar center sits this far outside the table edge
const DOT_EDGE = 21;      // avatar radius (18) + 3px white ring
const LABEL_OFFSET = 22;  // distance from avatar center to the label's near edge
const LABEL_H = 17;       // approximate label pill height
const LABEL_MAX = 56;     // widest label pill (longer names are ellipsized)
const PLATE_INSET = 26;   // plate center sits this far inside the table edge
export const PLATE_SIZE = 24;

// Which side of the avatar the name goes on. Seats in the upper half (sin < -0.2, i.e. above the
// centre line) get the name above; every other seat, including the left and right sides, gets it
// below (a side avatar already sits outside the disc, so a name under it never touches the table).
export function labelPlacement(angleRad) {
  return Math.sin(angleRad) < -0.2 ? 'above' : 'below';
}

// Extra vertical room the top/bottom labels may use outside the wrapper box (matches .t-wrap margin).
export const LABEL_MARGIN = 36;

// Seats for n diners around a table of radius R in a square wrapper of width W.
// Seat i is at -90deg + i*360/n (seat 0 on top). Offsets are px from the table center.
// labelMax: widest label that still fits horizontally inside the wrapper (side seats get less).
export function seatLayout(n, W, R) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const angle = (-90 + (i * 360) / n) * (Math.PI / 180);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const seatR = R + SEAT_GAP;
    const x = c * seatR;
    const y = s * seatR;
    const place = labelPlacement(angle);
    const room = 2 * (W / 2 - Math.abs(x) - 2);
    const labelMax = Math.max(0, Math.min(LABEL_MAX, Math.floor(room)));
    out.push({ angle, x, y, place, labelMax, plate: { x: c * (R - PLATE_INSET), y: s * (R - PLATE_INSET) } });
  }
  return out;
}

// Rectangle (px offsets from the table center) taken by a seat's avatar and label, for overflow checks.
export function seatExtent(seat, labelWidth = seat.labelMax) {
  const w = Math.min(labelWidth, seat.labelMax);
  const dot = { l: seat.x - DOT_EDGE, r: seat.x + DOT_EDGE, t: seat.y - DOT_EDGE, b: seat.y + DOT_EDGE };
  const lab = seat.place === 'above'
    ? { l: seat.x - w / 2, r: seat.x + w / 2, t: seat.y - LABEL_OFFSET - LABEL_H, b: seat.y - LABEL_OFFSET }
    : { l: seat.x - w / 2, r: seat.x + w / 2, t: seat.y + LABEL_OFFSET, b: seat.y + LABEL_OFFSET + LABEL_H };
  return { l: Math.min(dot.l, lab.l), r: Math.max(dot.r, lab.r), t: Math.min(dot.t, lab.t), b: Math.max(dot.b, lab.b) };
}
