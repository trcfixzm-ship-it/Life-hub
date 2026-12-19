// Tiny CSV reader/writer (RFC 4180 style) with spreadsheet formula-injection protection.
const NEEDS_PREFIX = /^[=+@\t\r]/;

function sanitizeCell(s) {
  if (NEEDS_PREFIX.test(s) || (s.startsWith('-') && !/^-\d+(\.\d+)?$/.test(s))) return `'${s}`;
  return s;
}
const unsanitizeCell = (s) => s.replace(/^'(?=[=+\-@\t\r])/, '');

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'string' ? sanitizeCell(v) : String(v);
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(cols, rows) {
  const lines = [cols.join(',')];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(','));
  return `\ufeff${lines.join('\r\n')}\r\n`; // BOM so Excel reads UTF-8 correctly
}

function parseRaw(input) {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

function parseCsv(text) {
  const raw = parseRaw(text);
  if (!raw.length) return { header: [], rows: [] };
  const header = raw[0].map((h) => h.trim());
  const rows = raw.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] ?? ''; });
    return o;
  });
  return { header, rows };
}

module.exports = { toCsv, parseCsv, unsanitizeCell };
