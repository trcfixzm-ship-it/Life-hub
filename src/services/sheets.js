// Google Sheets sync using a service account. The user shares their spreadsheet with the service
// account's email (as Editor); the API then pushes/pulls one tab per module.
//
// Two-way modules (tasks, notes, expenses, habits) are merged with "last edit wins":
//   - We remember a hash of every row as of the last sync.
//   - Only the sheet changed  -> sheet wins.   Only the app changed -> app wins.
//   - Both changed            -> whichever was edited later wins (app: updated_at, sheet: the file's Drive modifiedTime).
// Other modules (balance, limits, usage, budgets, habit_checkins) are pushed one way.
// Rows deleted in the sheet are NOT deleted in the app (and come back on the next push); delete in the app.
const crypto = require('crypto');
const fs = require('fs');
const db = require('../db');
const { MODULES, TWO_WAY, selectRows, importRows } = require('../lib/modules');
const { sqliteToMs } = require('../lib/dates');
const { userToday } = require('../lib/settings');

const httpError = (status, message) => Object.assign(new Error(message), { status });

function colLetter(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function credentials() {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    return { options: { credentials }, email: credentials.client_email };
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    let email = null;
    try { email = JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8')).client_email; } catch { /* ignore */ }
    return { options: { keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS }, email };
  }
  return null;
}

function getClients() {
  let google;
  try { ({ google } = require('googleapis')); } catch { throw httpError(501, 'Google Sheets support needs the "googleapis" package (run npm install).'); }
  const creds = credentials();
  if (!creds) throw httpError(501, 'Google credentials are not configured on this server (see .env.example).');
  const auth = new google.auth.GoogleAuth({
    ...creds.options,
    scopes: ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive.metadata.readonly'],
  });
  return { sheets: google.sheets({ version: 'v4', auth }), drive: google.drive({ version: 'v3', auth }), email: creds.email };
}

function norm(mod, col, v) {
  if (v === null || v === undefined) return mod.bools?.includes(col) ? '0' : '';
  if (mod.bools?.includes(col)) return ['1', 'true', 'yes'].includes(String(v).trim().toLowerCase()) ? '1' : '0';
  const s = String(v).trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? String(Number(s)) : s;
}
const rowHash = (mod, rec) => crypto.createHash('sha1').update(JSON.stringify(mod.editable.map((c) => norm(mod, c, rec[c])))).digest('hex');

function getConnection(userId) {
  const c = db.prepare('SELECT * FROM sheet_connections WHERE user_id = ?').get(userId);
  if (!c) throw httpError(400, 'No spreadsheet connected. Call POST /integrations/sheets/connect first.');
  return c;
}

async function connect(userId, spreadsheetId) {
  const { sheets, email } = getClients();
  let title;
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'properties.title' });
    title = meta.data.properties.title;
  } catch (err) {
    throw httpError(400, `Cannot open that spreadsheet. Share it with ${email || 'the service account'} as Editor and check the ID.`);
  }
  db.prepare(
    'INSERT INTO sheet_connections (user_id, spreadsheet_id) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET spreadsheet_id = excluded.spreadsheet_id, last_sync_at = NULL'
  ).run(userId, spreadsheetId);
  db.prepare('DELETE FROM sheet_state WHERE user_id = ?').run(userId);
  return { spreadsheet_id: spreadsheetId, title, service_account_email: email };
}

async function existingTabs(sheets, spreadsheetId) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' });
  return new Set(meta.data.sheets.map((s) => s.properties.title));
}

async function push(userId, names, { sheets, spreadsheetId }) {
  const have = await existingTabs(sheets, spreadsheetId);
  const missing = names.filter((n) => !have.has(n));
  if (missing.length) {
    await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) } });
  }
  const payload = names.map((n) => {
    const mod = MODULES[n];
    const rows = selectRows(userId, n);
    return { n, mod, rows, values: [mod.cols, ...rows.map((r) => mod.cols.map((c) => r[c] ?? ''))] };
  });
  // Only the module's own columns are cleared, so user formulas placed to the right survive.
  await sheets.spreadsheets.values.batchClear({ spreadsheetId, requestBody: { ranges: names.map((n) => `${n}!A:${colLetter(MODULES[n].cols.length)}`) } });
  // One batched write (RAW, so text starting with "=" is never executed as a formula).
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: payload.map((p) => ({ range: `${p.n}!A1`, values: p.values })) },
  });
  db.transaction(() => {
    for (const p of payload) {
      if (!p.mod.twoWay) continue;
      db.prepare('DELETE FROM sheet_state WHERE user_id = ? AND module = ?').run(userId, p.n);
      const ins = db.prepare('INSERT INTO sheet_state (user_id, module, row_id, hash) VALUES (?, ?, ?, ?)');
      for (const r of p.rows) ins.run(userId, p.n, r.id, rowHash(p.mod, r));
    }
  })();
  return Object.fromEntries(payload.map((p) => [p.n, p.rows.length]));
}

async function pull(userId, names, { sheets, drive, spreadsheetId }) {
  const have = await existingTabs(sheets, spreadsheetId);
  const tabs = names.filter((n) => have.has(n));
  const report = {};
  if (!tabs.length) return report;

  const file = await drive.files.get({ fileId: spreadsheetId, fields: 'modifiedTime' });
  const sheetModified = Date.parse(file.data.modifiedTime);
  const resp = await sheets.spreadsheets.values.batchGet({
    spreadsheetId, ranges: tabs.map((n) => `${n}!A:${colLetter(MODULES[n].cols.length)}`), valueRenderOption: 'UNFORMATTED_VALUE',
  });
  const today = userToday(userId);

  tabs.forEach((n, i) => {
    const mod = MODULES[n];
    const values = resp.data.valueRanges[i].values || [];
    const stats = { from_sheet_updated: 0, from_sheet_created: 0, conflicts: 0, skipped_deleted_in_app: 0, errors: [] };
    report[n] = stats;
    if (!values.length || mod.cols.some((c, idx) => String(values[0][idx] ?? '').trim() !== c)) {
      stats.errors.push({ row: 1, message: `Header row must be: ${mod.cols.join(', ')}` });
      return;
    }
    const toApply = [];
    values.slice(1).forEach((cells) => {
      if (!cells.some((c) => c !== '' && c != null)) return;
      const rec = Object.fromEntries(mod.cols.map((c, idx) => [c, cells[idx] === undefined ? '' : cells[idx]]));
      const asText = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v === '' ? '' : String(v)]));
      if (rec.id === '') { toApply.push(asText); stats.from_sheet_created += 1; return; }
      const existing = db.prepare(`SELECT * FROM ${mod.table} WHERE id = ? AND user_id = ?`).get(Number(rec.id), userId);
      if (!existing) { stats.skipped_deleted_in_app += 1; return; }
      const sh = rowHash(mod, rec), dh = rowHash(mod, existing);
      if (sh === dh) return;
      const state = db.prepare('SELECT hash FROM sheet_state WHERE user_id = ? AND module = ? AND row_id = ?').get(userId, n, existing.id);
      const sheetChanged = !state || sh !== state.hash;
      const appChanged = !state || dh !== state.hash;
      let useSheet = sheetChanged && !appChanged;
      if (sheetChanged && appChanged) { stats.conflicts += 1; useSheet = sheetModified > sqliteToMs(existing.updated_at); }
      if (useSheet) { toApply.push(asText); stats.from_sheet_updated += 1; }
    });
    if (toApply.length) {
      const r = importRows(userId, n, toApply, { today });
      stats.errors.push(...r.errors);
    }
  });
  return report;
}

async function sync(userId, { direction = 'both', modules } = {}) {
  const conn = getConnection(userId);
  const { sheets, drive } = getClients();
  const ctx = { sheets, drive, spreadsheetId: conn.spreadsheet_id };
  const names = modules && modules.length ? modules : Object.keys(MODULES);
  const result = {};
  if (direction === 'both') result.pulled = await pull(userId, names.filter((n) => TWO_WAY.includes(n)), ctx);
  result.pushed = await push(userId, names, ctx);
  db.prepare("UPDATE sheet_connections SET last_sync_at = datetime('now') WHERE user_id = ?").run(userId);
  return result;
}

function status(userId) {
  const c = db.prepare('SELECT spreadsheet_id, last_sync_at FROM sheet_connections WHERE user_id = ?').get(userId);
  let email = null;
  try { email = credentials()?.email || null; } catch { /* ignore */ }
  return { connected: !!c, spreadsheet_id: c?.spreadsheet_id || null, last_sync_at: c?.last_sync_at || null, service_account_email: email, configured: !!email || !!process.env.GOOGLE_APPLICATION_CREDENTIALS };
}

function disconnect(userId) {
  db.prepare('DELETE FROM sheet_connections WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM sheet_state WHERE user_id = ?').run(userId);
}

module.exports = { connect, sync, status, disconnect, rowHash, colLetter };
