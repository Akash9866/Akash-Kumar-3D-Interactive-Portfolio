/**
 * Portfolio agent - Google Apps Script bridge (plain ASCII on purpose: safe to copy/paste) for the "profile updates" sheet.
 *
 * Paste this whole file into the sheet: Extensions -> Apps Script -> Code.gs.
 * It does three things:
 *   1. A private web endpoint the Mac runner calls to read new rows / decisions
 *      and to write back Status, Preview link and Agent message.
 *      Every call must carry the connection key (stored in Script Properties,
 *      never in the sheet or in code).
 *   2. Gives each row an ID (R-001, R-002 ...) when it is first picked up.
 *   3. When you edit a row that came back Needs info / Failed / Already exists /
 *      Rejected, it clears the agent columns so the row is picked up again.
 *
 * Columns are found by their header names on the "Updates" tab, so you can
 * resize or recolour them freely - just don't rename the headers.
 */

const SHEET_NAME = 'Updates';
const HEADERS = {
  action: 'What to do',
  section: 'Section',
  name: 'Name',
  details: 'Details',
  links: 'Links & documents',
  send: 'Send to agent',
  status: 'Status',
  preview: 'Preview link',
  message: 'Agent message',
  decision: 'Go live?',
  id: 'ID',
};
const RESETTABLE = /^(Needs info|Failed|Already exists|Rejected)/;

// ---------------------------------------------------------------- menu
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Portfolio agent')
    .addItem('Show connection key', 'showConnectionKey')
    .addItem('Reset connection key', 'resetConnectionKey')
    .addToUi();
}

function getKey_() {
  return PropertiesService.getScriptProperties().getProperty('PM_KEY');
}

function showConnectionKey() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('PM_KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('PM_KEY', key);
  }
  SpreadsheetApp.getUi().alert(
    'Connection key',
    'Copy this into the Mac setup command only.\nNever paste it into the sheet or share it.\n\n' + key,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function resetConnectionKey() {
  PropertiesService.getScriptProperties().deleteProperty('PM_KEY');
  showConnectionKey();
}

// ---------------------------------------------------------------- helpers
function sheet_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  if (!sh) throw new Error('Tab "' + SHEET_NAME + '" not found');
  return sh;
}

function cols_(sh) {
  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const c = {};
  Object.keys(HEADERS).forEach(function (k) {
    const i = header.indexOf(HEADERS[k]);
    if (i < 0) throw new Error('Header "' + HEADERS[k] + '" not found on ' + SHEET_NAME);
    c[k] = i + 1;
  });
  return c;
}

function nextId_() {
  const props = PropertiesService.getScriptProperties();
  const n = Number(props.getProperty('PM_NEXT_ID') || '1');
  props.setProperty('PM_NEXT_ID', String(n + 1));
  return 'R-' + ('00' + n).slice(-3);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function stamp_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd MMM yyyy HH:mm');
}

// ---------------------------------------------------------------- web endpoint
function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request' });
  }
  const key = getKey_();
  if (!key || body.key !== key) return json_({ ok: false, error: 'Unauthorized' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'pending') return json_({ ok: true, jobs: pending_() });
    if (body.action === 'update') return json_(update_(body));
    if (body.action === 'ping') return json_({ ok: true, sheet: SpreadsheetApp.getActive().getName() });
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({ ok: false, error: 'Use POST' });
}

/** Rows to process (ticked, no status yet) and decisions to act on. */
function pending_() {
  const sh = sheet_();
  const c = cols_(sh);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const data = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  const jobs = [];
  data.forEach(function (r, i) {
    const row = i + 2;
    const get = function (k) { return r[c[k] - 1]; };
    const status = String(get('status') || '').trim();
    const decision = String(get('decision') || '').trim();
    let id = String(get('id') || '').trim();

    if (get('send') === true && (status === '' || status.indexOf('Working') === 0)) {
      if (!id) {
        id = nextId_();
        sh.getRange(row, c.id).setValue(id);
      }
      jobs.push({
        type: 'process',
        id: id,
        row: row,
        retry: status !== '',
        action: String(get('action') || '').trim(),
        section: String(get('section') || '').trim(),
        name: String(get('name') || '').trim(),
        details: String(get('details') || '').trim(),
        links: String(get('links') || '').trim(),
      });
    } else if (status.indexOf('Check preview') === 0 && id && (decision === 'Approve' || decision === 'Reject')) {
      jobs.push({ type: decision === 'Approve' ? 'approve' : 'reject', id: id, row: row, name: String(get('name') || '') });
    }
  });
  return jobs;
}

/** Write Status / Preview link / Agent message for the row with this ID. */
function update_(b) {
  const sh = sheet_();
  const c = cols_(sh);
  const last = sh.getLastRow();
  if (last < 2) return { ok: false, error: 'No rows' };
  const ids = sh.getRange(2, c.id, last - 1, 1).getValues().map(function (x) { return String(x[0]).trim(); });
  const idx = ids.indexOf(String(b.id));
  if (idx < 0) return { ok: false, error: 'ID ' + b.id + ' not found' };
  const row = idx + 2;
  if (b.status !== undefined) sh.getRange(row, c.status).setValue(b.status);
  if (b.preview !== undefined) sh.getRange(row, c.preview).setValue(b.preview);
  if (b.message !== undefined) sh.getRange(row, c.message).setValue(b.message + ' | ' + stamp_());
  if (b.clearDecision) sh.getRange(row, c.decision).clearContent();
  return { ok: true, row: row };
}

// ---------------------------------------------------------------- re-send on edit
/** Editing a finished-with-problem row clears the agent columns so it is picked up again. */
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== SHEET_NAME) return;
  const c = cols_(sh);
  if (e.range.getColumn() > c.send || e.range.getLastRow() < 2) return;
  for (let row = Math.max(2, e.range.getRow()); row <= e.range.getLastRow(); row++) {
    const status = String(sh.getRange(row, c.status).getValue() || '');
    if (RESETTABLE.test(status)) {
      [c.status, c.preview, c.message, c.decision, c.id].forEach(function (col) {
        sh.getRange(row, col).clearContent();
      });
    }
  }
}
