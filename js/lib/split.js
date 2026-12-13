// Meal bill computation. All amounts are integer minor units.
import { allocate, ceilTo } from './money.js';

// Returns error keys: 'dish-no-eaters:<id>', 'dish-bad-price:<id>', 'no-diners'.
export function validateMeal(meal) {
  const errors = [];
  if (!meal.dinerIds || meal.dinerIds.length === 0) errors.push('no-diners');
  for (const d of meal.dishes) {
    if (!d.eaterIds || d.eaterIds.length === 0) errors.push(`dish-no-eaters:${d.id}`);
    if (!Number.isInteger(d.unitMinor) || d.unitMinor <= 0) errors.push(`dish-bad-price:${d.id}`);
  }
  return errors;
}

// Returns a copy of the meal without the diner (input is not mutated).
export function removeDiner(meal, friendId) {
  const methods = { ...meal.payment.methods };
  delete methods[friendId];
  return {
    ...meal,
    dinerIds: meal.dinerIds.filter((id) => id !== friendId),
    dishes: meal.dishes.map((d) => ({ ...d, eaterIds: d.eaterIds.filter((id) => id !== friendId) })),
    payment: {
      ...meal.payment,
      methods,
      payers: meal.payment.payers.filter((p) => p.friendId !== friendId),
    },
  };
}

// Allocates a possibly negative total: allocates the absolute value, then negates.
function allocateSigned(total, weights) {
  if (total >= 0) return allocate(total, weights);
  return allocate(-total, weights).map((x) => -x);
}

export function computeBill(meal, roundUnitMinor) {
  const ids = meal.dinerIds;
  const per = {};
  for (const id of ids) per[id] = { foodMinor: 0, extrasMinor: 0, tipMinor: 0, totalMinor: 0, items: [] };

  // 1-2. Split each dish line equally among its eaters; sum into food.
  let subtotal = 0;
  for (const dish of meal.dishes) {
    const line = dish.unitMinor * (dish.qty ?? 1);
    subtotal += line;
    const shares = allocate(line, dish.eaterIds.map(() => 1));
    dish.eaterIds.forEach((id, k) => {
      per[id].foodMinor += shares[k];
      per[id].items.push({
        dishId: dish.id,
        shareMinor: shares[k],
        sharedWith: dish.eaterIds.filter((o) => o !== id),
      });
    });
  }
  const food = ids.map((id) => per[id].foodMinor);

  // 3. Extras (tax + cover - discount) allocated by food.
  let extrasTotal = 0;
  for (const e of meal.extras) extrasTotal += e.kind === 'discount' ? -e.minor : e.minor;
  const extraShares = allocateSigned(extrasTotal, food);

  // 4. Tip or included service, allocated by food.
  const tipTotal = meal.serviceIncluded
    ? meal.serviceMinor
    : Math.round((subtotal * meal.tipPct) / 100);
  const tipShares = allocate(tipTotal, food);

  // 5-6. Totals, optionally rounded up with the difference added to tip.
  let total = 0;
  let tipSum = 0;
  ids.forEach((id, i) => {
    const p = per[id];
    p.extrasMinor = extraShares[i];
    p.tipMinor = tipShares[i];
    p.totalMinor = p.foodMinor + p.extrasMinor + p.tipMinor;
    if (meal.roundUp) {
      const r = ceilTo(p.totalMinor, roundUnitMinor);
      p.tipMinor += r - p.totalMinor;
      p.totalMinor = r;
    }
    total += p.totalMinor;
    tipSum += p.tipMinor;
  });

  return {
    subtotalMinor: subtotal,
    extrasMinor: extrasTotal,
    tipMinor: tipSum,
    totalMinor: total,
    per,
  };
}
