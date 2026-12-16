/**
 * Live Google Sheets view of your Personal Life API (read-only, refreshes from the API).
 * Setup: Extensions > Apps Script > paste this file > save > reload the sheet > menu "Life API" > "Set up connection".
 * The API must be reachable from the internet (Apps Script cannot call localhost).
 * Two-way editing is done by the server-side Sheets sync instead (POST /integrations/sheets/sync).
 */
const MODULES = ['tasks', 'notes', 'expenses', 'habits', 'habit_checkins', 'balance', 'limits', 'usage', 'budgets'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Life API')
    .addItem('Set up connection', 'setup')
    .addItem('Refresh all tabs', 'refreshAll')
    .addItem('Add dashboard formulas', 'buildDashboard')
    .addItem('Refresh automatically every hour', 'addHourlyTrigger')
    .addToUi();
}

function setup() {
  const ui = SpreadsheetApp.getUi();
  const url = ui.prompt('API address (https://...)').getResponseText().trim().replace(/\/$/, '');
  const token = ui.prompt('API token (the "token" from POST /auth/login)').getResponseText().trim();
  if (!/^https:\/\//.test(url) || !token) { ui.alert('Need an https:// address and a token.'); return; }
  PropertiesService.getUserProperties().setProperties({ API_URL: url, API_TOKEN: token });
  refreshAll();
}

function refreshAll() {
  const p = PropertiesService.getUserProperties();
  const url = p.getProperty('API_URL'), token = p.getProperty('API_TOKEN');
  if (!url || !token) { SpreadsheetApp.getUi().alert('Run "Set up connection" first.'); return; }
  const ss = SpreadsheetApp.getActive();
  MODULES.forEach(function (m) {
    const res = UrlFetchApp.fetch(url + '/export/' + m + '.csv', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (res.getResponseCode() === 401) throw new Error('Token expired: run "Set up connection" again.');
    if (res.getResponseCode() !== 200) throw new Error(m + ': HTTP ' + res.getResponseCode());
    const rows = Utilities.parseCsv(res.getContentText().replace(/^\uFEFF/, ''));
    const sheet = ss.getSheetByName(m) || ss.insertSheet(m);
    const width = rows[0].length;
    // Only the data columns are cleared, so formulas you add to the right stay in place.
    sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), width).clearContent();
    sheet.getRange(1, 1, rows.length, width).setValues(rows);
    sheet.setFrozenRows(1);
  });
}

// Live formulas: they recalculate by themselves whenever refreshAll() updates the data tabs.
function buildDashboard() {
  const ss = SpreadsheetApp.getActive();
  const s = ss.getSheetByName('Dashboard') || ss.insertSheet('Dashboard');
  s.clear();
  const f = [
    ['Spent this month', '=SUMIFS(expenses!B:B, expenses!E:E, ">="&DATE(YEAR(TODAY()),MONTH(TODAY()),1))'],
    ['Open tasks', '=COUNTIF(tasks!F:F, 0)'],
    ['Overdue tasks', '=COUNTIFS(tasks!F:F, 0, tasks!D:D, "<"&TODAY(), tasks!D:D, "<>")'],
    ['Habit check-ins (last 7 days)', '=COUNTIFS(habit_checkins!B:B, ">="&TODAY()-6)'],
    ['Avg life-balance score (last 7 days)', '=IFERROR(AVERAGEIFS(balance!C:C, balance!A:A, ">="&TODAY()-7), "no check-ins yet")'],
    ['Screen minutes (last 7 days)', '=SUMIFS(usage!C:C, usage!D:D, ">="&TODAY()-6)'],
  ];
  s.getRange(1, 1, f.length, 2).setFormulas(f);
  s.setColumnWidth(1, 300);
}

function addHourlyTrigger() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'refreshAll'; }).forEach(ScriptApp.deleteTrigger);
  ScriptApp.newTrigger('refreshAll').timeBased().everyHours(1).create();
}
