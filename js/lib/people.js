// People helpers: phone normalization, name splitting, display names, diner colors.

export const DINER_COLORS = [
  '#C8643B', '#E9A23B', '#5E8C6A', '#9C6B8E', '#D98C6A',
  '#4F7CAC', '#B5656B', '#8A9A3B', '#6B4E9C', '#3B8A8A',
];

export function normalizePhone(raw) {
  if (raw == null) return null;
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && (d.length === 9 || d.length === 10)) d = '972' + d.slice(1);
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

export function splitName(full) {
  const tokens = String(full ?? '').trim().split(/\s+/).filter(Boolean);
  return { firstName: tokens[0] ?? '', lastName: tokens.slice(1).join(' ') };
}

// nickname wins; otherwise firstName, disambiguated when two or more
// nickname-less friends in the list share a firstName.
export function displayNames(friends) {
  const counts = {};
  for (const f of friends) {
    if (!f.nickname) counts[f.firstName] = (counts[f.firstName] || 0) + 1;
  }
  const out = {};
  const seen = {};
  for (const f of friends) {
    if (f.nickname) out[f.id] = f.nickname;
    else if (counts[f.firstName] > 1) {
      seen[f.firstName] = (seen[f.firstName] || 0) + 1;
      if (f.lastName) out[f.id] = `${f.firstName} ${f.lastName[0]}.`;
      else if (f.phone) out[f.id] = `${f.firstName} (${String(f.phone).slice(-4)})`;
      else out[f.id] = `${f.firstName} ${seen[f.firstName]}`;
    } else out[f.id] = f.firstName;
  }
  return out;
}

export function nextColor(usedColors) {
  const used = usedColors || [];
  const free = DINER_COLORS.find((c) => !used.includes(c));
  return free ?? DINER_COLORS[used.length % DINER_COLORS.length];
}
