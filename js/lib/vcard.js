// Reads contacts shared from the phone's Contacts app (vCard 2.1 / 3.0 / 4.0, or plain text)
// into the same shape the Contact Picker returns: { name: [string], tel: [string] }.

function decodeQuotedPrintable(value) {
  const bytes = [];
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      for (const b of new TextEncoder().encode(ch)) bytes.push(b);
    }
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
}

function unescapeValue(v) {
  return v.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c));
}

// Splits on ';' that is not escaped with a backslash.
function splitFields(v) {
  const out = [];
  let cur = '';
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++; continue; }
    if (v[i] === ';') { out.push(cur); cur = ''; continue; }
    cur += v[i];
  }
  out.push(cur);
  return out;
}

function isQP(params) {
  return params.some((p) => /^(ENCODING=)?QUOTED-PRINTABLE$/i.test(p));
}

function unfold(text) {
  const lines = [];
  for (const line of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const last = lines.length - 1;
    if (last >= 0 && /^[ \t]/.test(line)) { lines[last] += line.slice(1); continue; }
    if (last >= 0 && lines[last].endsWith('=') && isQP(lines[last].split(':')[0].split(';').slice(1))) {
      lines[last] = lines[last].slice(0, -1) + line;
      continue;
    }
    lines.push(line);
  }
  return lines;
}

function telRank(params) {
  const p = params.join(';').toUpperCase();
  if (/PREF/.test(p)) return 0;
  if (/CELL|MOBILE/.test(p)) return 1;
  return 2;
}

export function parseVCards(text) {
  const contacts = [];
  let cur = null;
  for (const line of unfold(text)) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon).split(';');
    const prop = head[0].replace(/^.*\./, '').toUpperCase();
    const params = head.slice(1);
    let value = line.slice(colon + 1);
    if (prop === 'BEGIN' && /^VCARD$/i.test(value.trim())) { cur = { fn: '', n: '', tels: [] }; continue; }
    if (!cur) continue;
    if (prop === 'END') {
      const name = (cur.fn || cur.n).trim();
      const tel = cur.tels.sort((a, b) => a.rank - b.rank).map((t) => t.value).filter(Boolean);
      if (name || tel.length) contacts.push({ name: name ? [name] : [], tel });
      cur = null;
      continue;
    }
    if (isQP(params)) value = decodeQuotedPrintable(value);
    if (prop === 'FN') cur.fn = unescapeValue(value).replace(/\s+/g, ' ');
    else if (prop === 'N') {
      const [family = '', given = '', middle = ''] = splitFields(value).map(unescapeValue);
      cur.n = [given, middle, family].filter((s) => s.trim()).join(' ');
    } else if (prop === 'TEL') {
      cur.tels.push({ value: unescapeValue(value).replace(/^tel:/i, '').trim(), rank: telRank(params) });
    }
  }
  return contacts;
}

const PHONE_RE = /\+?\d[\d\s\-().]{6,}\d/g;

// Plain-text share ("דנה כהן\nנייד: 052-123-4567"): name from the title or the first line without digits.
export function contactFromText(title, text) {
  const body = String(text ?? '');
  const tel = body.match(PHONE_RE) ?? [];
  if (!tel.length) return [];
  const firstWordsLine = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !/\d/.test(l));
  const name = String(title ?? '').trim() || (firstWordsLine ?? '').replace(/[:：]\s*$/, '');
  return [{ name: name ? [name] : [], tel }];
}

// Everything that arrived in one share -> picker-shaped contacts.
export function contactsFromShare({ files = [], title = '', text = '' } = {}) {
  const fromFiles = files.flatMap((f) => parseVCards(f));
  if (fromFiles.length) return fromFiles;
  if (/BEGIN:VCARD/i.test(text)) return parseVCards(text);
  return contactFromText(title, text);
}
