import { formatMinor } from './money.js';

const FRACTIONS = { 1: '', 2: ' (חצי)', 3: ' (שליש)', 4: ' (רבע)' };
const frac = (n) => (n in FRACTIONS ? FRACTIONS[n] : ` (1/${n})`);

export function mealMessage({
  name, restaurant, date, items, foodMinor, tipMinor, owesTo,
  mealDebtMinor, prevDebtMinor, currency, ilsMinor, owesList, covers = [],
}) {
  const f = (m) => formatMinor(m, currency);
  const d = new Date(date);
  const dateText = `${d.getDate()}.${d.getMonth() + 1}`;
  const lines = [
    `הי ${name},`,
    restaurant ? `ארוחה ב-${restaurant}, ${dateText}` : `ארוחה, ${dateText}`,
    'מנות: ' + items.map((it) => `${it.name}${frac(it.sharedCount)} ${f(it.shareMinor)}`).join(', '),
    `אוכל: ${f(foodMinor)} | טיפ: ${f(tipMinor)}`,
    ...covers.map((c) => `עבור ${c.name}: ${f(c.minor)}`),
  ];
  const withIls = (line, minor) => (
    ilsMinor != null && currency !== 'ILS' && minor > 0 ? `${line} (כ-${formatMinor(ilsMinor, 'ILS')})` : line);
  if (owesList && owesList.length > 1) {
    // Per creditor: prevMinor is signed (> 0: she already owed them; < 0: they already owed her).
    const owed = [];
    const offsets = [];
    const after = [];
    for (const o of owesList) {
      const prev = o.prevMinor ?? 0;
      const net = o.minor + prev;
      if (prev < 0) offsets.push(`קיזוז חוב קודם (${o.toName}): −${f(-prev)}`);
      if (net > 0) {
        owed.push(prev > 0 ? `ל${o.toName}: ${f(net)} (כולל חוב קודם ${f(prev)})` : `ל${o.toName}: ${f(net)}`);
      } else if (net < 0) {
        after.push(`${o.toName} חייבת לך: ${f(-net)}`);
      } else {
        after.push(`אין חוב פתוח מול ${o.toName}`);
      }
    }
    lines.push(...offsets);
    if (owed.length) {
      const total = owesList.reduce((s, o) => s + Math.max(0, o.minor + (o.prevMinor ?? 0)), 0);
      lines.push(withIls('את חייבת ' + owed.join(' · '), total));
    }
    lines.push(...after);
  } else if (owesTo) {
    // prevDebtMinor is signed: > 0 she already owed them, < 0 they already owed her.
    if (prevDebtMinor > 0) {
      lines.push(withIls(
        `מהארוחה הזאת: ${f(mealDebtMinor)} · חוב קודם: ${f(prevDebtMinor)} · סך הכול ל${owesTo}: ${f(mealDebtMinor + prevDebtMinor)}`,
        mealDebtMinor + prevDebtMinor,
      ));
    } else if (prevDebtMinor < 0) {
      const net = mealDebtMinor + prevDebtMinor;
      lines.push(`מהארוחה הזאת: ${f(mealDebtMinor)}`, `קיזוז חוב קודם: −${f(-prevDebtMinor)}`);
      if (net > 0) lines.push(withIls(`סך הכול ל${owesTo}: ${f(net)}`, net));
      else if (net < 0) lines.push(`${owesTo} חייבת לך: ${f(-net)}`);
      else lines.push('אין חוב פתוח');
    } else {
      lines.push(withIls(`את חייבת ל${owesTo}: ${f(mealDebtMinor)}`, mealDebtMinor));
    }
  }
  return lines.join('\n');
}

export function repayMessage({ name, toName, paidMinor, leftMinor, currency }) {
  return `הי ${name}, התקבל החזר של ${formatMinor(paidMinor, currency)} ל${toName}. נשאר: ${formatMinor(leftMinor, currency)}`;
}

export function closedMessage({ name, toName }) {
  return `הי ${name}, החוב ל${toName} נסגר 🎉 תודה!`;
}

// Without a phone, WhatsApp opens with the text ready and asks whom to send it to.
export function waLinks(phone, text) {
  const q = encodeURIComponent(text);
  const p = encodeURIComponent(String(phone ?? ''));
  if (!p) return { app: `whatsapp://send?text=${q}`, web: `https://wa.me/?text=${q}` };
  return {
    app: `whatsapp://send?phone=${p}&text=${q}`,
    web: `https://wa.me/${p}?text=${q}`,
  };
}
