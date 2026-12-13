// Animated round table. createTable(el, {onDinerTap, onDishTap}) ->
//   setDiners(friends), addDish(dish, {animate, fromEl}), update(meal), highlight(friendId|null)
// update() rebuilds the diner and dish layers; call it only after a completed action, never on input events.
import { el } from './dom.js';
import { iconSrc } from './dishForm.js';
import { placeDishes } from '../lib/placement.js';
import { displayNames } from '../lib/people.js';
import { groupDishes, conicGradient, toPixels, tableRadius, dishMetrics, seatLayout, PLATE_SIZE } from '../lib/tableModel.js';

// Layout is measured from the wrapper's rendered width at update time (no fixed reference size).
const FLY_MS = 650;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const canAnimate = (node) => !reduced() && typeof node.animate === 'function';

export function createTable(root, { onDinerTap, onDishTap } = {}) {
  let friends = [];
  let meal = null;
  let hl = null;
  let pending = null; // {dishId, rect, animate}
  const dinerEls = new Map(); // friendId -> circle element (the part that pulses)

  const disc = el('div', { class: 't-disc', 'aria-hidden': 'true' });
  const seatLayer = el('div', { class: 't-layer t-seats', 'aria-hidden': 'true' }); // decorative place plates, below the dishes
  const dinerLayer = el('div', { class: 't-layer' });
  const dishLayer = el('div', { class: 't-layer' });
  const wrap = el('div', { class: 't-wrap' }, [disc, seatLayer, dishLayer, dinerLayer]);
  root.replaceChildren(wrap);

  // Wrapper width as rendered now; the disc is sized to match.
  function measure() {
    const W = wrap.clientWidth || 340;
    lastW = wrap.clientWidth;
    const R = tableRadius(W);
    disc.style.width = `${2 * R}px`;
    return { W, R };
  }

  function drawDiners() {
    dinerLayer.replaceChildren();
    seatLayer.replaceChildren();
    dinerEls.clear();
    if (!meal) return;
    const names = displayNames(friends);
    const { W, R } = measure();
    const n = meal.dinerIds.length;
    const seats = seatLayout(n, W, R);
    meal.dinerIds.forEach((id, i) => {
      const f = friends.find((x) => x.id === id);
      if (!f) return;
      const seat = seats[i];
      const p = seat;
      const name = names[id] ?? '';
      seatLayer.append(el('span', {
        class: 't-plate', 'aria-hidden': 'true',
        style: `left:${W / 2 + seat.plate.x}px;top:${W / 2 + seat.plate.y}px;--c:${f.color};--plate:${PLATE_SIZE}px`,
      }));
      const circle = el('span', { class: 't-diner-dot', style: `color:${f.color};border-color:${f.color}`, text: [...name][0] ?? '' });
      const btn = el('button', {
        type: 'button', class: `t-diner lbl-${seat.place}`, 'aria-label': name, title: name,
        style: `left:${W / 2 + p.x}px;top:${W / 2 + p.y}px;--c:${f.color};--lbl-max:${seat.labelMax}px`,
      }, [circle, el('span', { class: 't-diner-name', text: name })]);
      btn.dataset.id = id;
      btn.addEventListener('click', () => { if (onDinerTap) onDinerTap(id); });
      dinerEls.set(id, circle);
      dinerLayer.append(btn);
    });
  }

  function drawDishes() {
    dishLayer.replaceChildren();
    if (!meal) return;
    const { W, R } = measure();
    const { size, scale } = dishMetrics(R);
    const groups = groupDishes(meal.dishes);
    const pos = placeDishes(meal.dinerIds, groups.map((g) => ({ id: g.id, eaterIds: g.eaterIds })));
    for (const g of groups) {
      const colors = g.eaterIds.map((id) => friends.find((f) => f.id === id)?.color).filter(Boolean);
      const px = toPixels(pos[g.id] ?? { x: 0, y: 0 }, scale);
      const noEaters = colors.length === 0;
      const ring = noEaters ? 'background:transparent' : `background:${conicGradient(colors)}`;
      const node = el('button', {
        type: 'button',
        class: `t-dish${noEaters ? ' none' : ''}`,
        'aria-label': g.qty > 1 ? `${g.name} ×${g.qty}` : g.name,
        style: `left:${W / 2 + px.x}px;top:${W / 2 + px.y}px;--dish:${size}px;${ring}`,
      }, [
        el('span', { class: 't-dish-in' }, [el('img', { src: iconSrc(g.icon), alt: '', width: String(Math.round(size * 0.75)), height: String(Math.round(size * 0.75)) })]),
        g.qty > 1 ? el('span', { class: 't-badge', text: `×${g.qty}` }) : null,
      ]);
      node.dataset.eaters = g.eaterIds.join(' ');
      node.dataset.dishes = g.dishIds.join(' ');
      node.addEventListener('click', () => { if (onDishTap) onDishTap(g.dishIds[0]); });
      dishLayer.append(node);
    }
  }

  function applyHighlight() {
    for (const node of dishLayer.children) {
      const mine = hl && node.dataset.eaters.split(' ').includes(hl);
      node.classList.toggle('dim', !!hl && !mine);
    }
    for (const btn of dinerLayer.children) btn.classList.toggle('sel', !!hl && btn.dataset.id === hl);
  }

  function dishNode(dishId) {
    for (const node of dishLayer.children) if (node.dataset.dishes.split(' ').includes(dishId)) return node;
    return null;
  }

  function fly(node, eaterIds, fromRect) {
    node.classList.add('landing');
    const to = node.getBoundingClientRect();
    if (!fromRect || !to.width || !canAnimate(node)) { node.classList.remove('landing'); return; }
    const size = 40;
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;
    const dx = fromRect.left + fromRect.width / 2 - tx;
    const dy = fromRect.top + fromRect.height / 2 - ty;
    const img = node.querySelector('img');
    const clone = el('img', { src: img ? img.src : '', alt: '', class: 't-flyer', 'aria-hidden': 'true', width: String(size), height: String(size) });
    clone.style.cssText = `position:fixed;left:${tx - size / 2}px;top:${ty - size / 2}px;width:${size}px;height:${size}px;pointer-events:none;z-index:60;`;
    document.body.append(clone);
    const lift = Math.max(60, Math.abs(dy) * 0.35);
    const anim = clone.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(1)`, offset: 0 },
      { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(1.2)`, offset: 0.45 },
      { transform: 'translate(0, 0) scale(1)', offset: 0.75 },
      { transform: 'translate(0, -8px) scale(1.06)', offset: 0.87 },
      { transform: 'translate(0, 0) scale(1)', offset: 1 },
    ], { duration: FLY_MS, easing: 'ease-in-out' });
    const done = () => { clone.remove(); node.classList.remove('landing'); };
    anim.onfinish = done;
    anim.oncancel = done;
    for (const id of eaterIds) {
      const c = dinerEls.get(id);
      if (c && typeof c.animate === 'function') {
        c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 200, delay: FLY_MS - 100 });
      }
    }
  }

  function runPending() {
    if (!pending) return;
    const node = dishNode(pending.dishId);
    if (!node) return; // dish not in the table yet: wait for the next update
    const p = pending;
    pending = null;
    if (!p.animate) return;
    fly(node, node.dataset.eaters.split(' ').filter(Boolean), p.rect);
  }

  // The table is first drawn before it is attached to the page (width 0). Redraw once the real
  // width is known, and whenever it changes (rotation); this never runs on input events.
  let lastW = 0;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      const w = wrap.clientWidth;
      if (!meal || !w || w === lastW) return;
      drawDiners(); drawDishes(); applyHighlight();
    }).observe(wrap);
  }

  return {
    setDiners(list) {
      friends = list ?? [];
      if (meal) { drawDiners(); drawDishes(); applyHighlight(); }
    },
    // Register a dish that was just saved. The animation runs once the dish is on the table
    // (right away if update(meal) already drew it, otherwise on the next update).
    addDish(dish, { animate = false, fromEl = null } = {}) {
      pending = { dishId: dish.id, animate, rect: fromEl ? fromEl.getBoundingClientRect() : null };
      runPending();
    },
    update(next) {
      meal = next;
      drawDiners();
      drawDishes();
      applyHighlight();
      runPending();
    },
    highlight(friendId) {
      hl = friendId ?? null;
      applyHighlight();
    },
  };
}
