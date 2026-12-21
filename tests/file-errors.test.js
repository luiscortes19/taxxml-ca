// Step 1 file errors: a bad file is the user's problem, not a crash. Files that aren't spreadsheets are caught
// before SheetJS reads them, and every error offers a way forward.
const assert = require('assert');
const { createApp, XLSX } = require('./harness');

const READ_ERROR = "We couldn't read this file. Check that it is a valid Excel (.xlsx, .xls) or CSV file, then try again.";

// A fresh app that records GA4 events and every reportCrash call
function setup(returnType = 'T4', opts = {}) {
  const events = [], crashes = [];
  const app = createApp({ returnType, gtag: (c, name, p) => events.push([name, JSON.parse(JSON.stringify(p))]), ...opts });
  app.ctx.taxxmlReport = { crash: kind => crashes.push(kind) };
  const named = n => events.filter(e => e[0] === n).map(e => e[1]);
  return { app, events, crashes, named, msg: () => app.el('file-error').textContent,
           categories: () => named('file_parse_error').map(p => p.error_category) };
}

// A password-protected .xlsx is an OLE/CFB container holding EncryptionInfo + EncryptedPackage
function encryptedWorkbook() {
  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptionInfo', Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]));
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptedPackage', Buffer.alloc(64, 7));
  return XLSX.CFB.write(cfb, { type: 'buffer' });
}
const corruptZip = () => Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(50, 1)]);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
const CRA_XML = '<Submission xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><T619><sbmt_ref_id>A1</sbmt_ref_id></T619><Return><T4/></Return></Submission>';

// ---- expected read failures: friendly message, file_parse_error read_error, never reportCrash ----
for (const [what, name, bytes] of [
  ['password-protected workbook', 'payroll.xlsx', encryptedWorkbook()],
  ['password-protected workbook saved as .xls', 'payroll.xls', encryptedWorkbook()],
  ['corrupt ZIP', 'payroll.xlsx', corruptZip()],
]) {
  const { app, crashes, named, categories, msg } = setup();
  app.loadFile(name, bytes);
  assert.deepStrictEqual(categories(), ['read_error'], what);
  assert.deepStrictEqual(crashes, [], `${what}: an unreadable file is not a crash`);
  assert.deepStrictEqual(named('app_error'), [], what);
  assert(msg() && !msg().includes(name), `${what}: ${msg()}`);
  assert.strictEqual(app.run('currentStep'), 1, what);
  assert.strictEqual(app.run('headers.length'), 0, `${what}: nothing loaded`);
}
{ // any throw from SheetJS's reader (a TypeError deep in its XML/HTML parser included) is a bad file, not a crash
  for (const err of [new TypeError("Cannot read properties of undefined (reading '0')"), new Error('Unsupported ZIP encryption'),
                     new Error('Invalid HTML: could not find <table>')]) {
    const { app, crashes, categories, msg } = setup();
    app.ctx.XLSX = { ...XLSX, read: () => { throw err; } };
    app.loadFile('export.xls', Buffer.from('<html><body>not a table</body></html>'));
    assert.deepStrictEqual(categories(), ['read_error'], err.message);
    assert.deepStrictEqual(crashes, [], err.message);
    assert.strictEqual(msg(), READ_ERROR);
  }
}
{ // a throw from our own code after the file was read is unexpected: still reported as parse_crash
  const { app, crashes, categories, msg } = setup();
  app.ctx.XLSX = { ...XLSX, utils: { ...XLSX.utils, sheet_to_json: () => { throw new Error('bug at Jane Doe 046454286'); } } };
  app.loadFile('t4.csv', Buffer.from('Last Name,SIN\r\nDoe,046454286\r\n'));
  assert.deepStrictEqual(categories(), ['read_error']);
  assert.deepStrictEqual(crashes, ['parse_crash']);
  assert.strictEqual(msg(), READ_ERROR);
}

// ---- files that aren't spreadsheets, under a spreadsheet extension: rejected before SheetJS sees them ----
for (const [what, name, bytes, word] of [
  ['PDF as .csv', 'slips.csv', PDF, 'PDF'],
  ['PDF as .xlsx', 'slips.xlsx', PDF, 'PDF'],
  ['PDF as .xls', 'slips.xls', PDF, 'PDF'],
  ['CRA XML as .xls', 'T4_submission_2026.xls', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${CRA_XML}`), 'XML'],
  ['CRA XML as .csv', 'T4_submission_2026.csv', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${CRA_XML}`), 'XML'],
  ['XML with no declaration as .csv', 'out.csv', Buffer.from(CRA_XML), 'XML'],
  ['XML after a UTF-8 BOM and blank lines', 'out.xls', Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(`\r\n  \n${CRA_XML}`)]), 'XML'],
  ['T619 root', 'out.csv', Buffer.from('<T619>\n<sbmt_ref_id>A1</sbmt_ref_id></T619>'), 'XML'],
  ['Return root', 'out.xlsx', Buffer.from('  <Return><T4/></Return>'), 'XML'],
  ['any other XML root', 'out.csv', Buffer.from('<payroll-export version="2"><row/></payroll-export>'), 'XML'],
  ['UTF-16 XML', 'out.xls', Buffer.from('﻿<?xml version="1.0" encoding="UTF-16"?><Submission/>', 'utf16le'), 'XML'],
]) {
  const { app, crashes, categories, msg } = setup();
  let read = 0;
  app.ctx.XLSX = { ...XLSX, read: (...a) => { read++; return XLSX.read(...a); } };
  app.loadFile(name, bytes);
  assert.deepStrictEqual(categories(), ['unsupported_type'], what);
  assert.strictEqual(read, 0, `${what}: SheetJS never reads it`);
  assert.deepStrictEqual(crashes, [], what);
  assert(new RegExp(`\\b${word} file, not a spreadsheet`).test(msg()), `${what}: ${msg()}`);
  assert(!msg().includes(name), `${what}: the file name is not needed`);
  assert.strictEqual(app.run('currentStep'), 1, what);
  assert.strictEqual(app.run('parsedData.length'), 0, `${what}: no junk rows loaded`);
}
{ // spreadsheets that happen to be XML or HTML text still open: Excel 2003 XML, and the HTML tables many systems export as .xls
  const html = '<html><head><meta charset="utf-8"></head><body><table><tr><td>Last Name</td><td>SIN</td><td>Employment Income</td></tr>' +
               '<tr><td>Doe</td><td>046454286</td><td>100</td></tr></table></body></html>';
  const xml2003 = '<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    '<Worksheet ss:Name="Sheet1"><Table><Row><Cell><Data ss:Type="String">Last Name</Data></Cell><Cell><Data ss:Type="String">SIN</Data></Cell></Row>' +
    '<Row><Cell><Data ss:Type="String">Doe</Data></Cell><Cell><Data ss:Type="String">046454286</Data></Cell></Row></Table></Worksheet></Workbook>';
  for (const [what, text] of [['HTML table', html], ['HTML table with a doctype', `<!DOCTYPE html>\n${html}`], ['bare <table>', html.replace(/^.*<body>|<\/body>.*$/g, '')],
                              ['Excel 2003 XML', xml2003]]) {
    const { app, categories, msg } = setup();
    app.loadFile('export.xls', Buffer.from(text));
    assert.deepStrictEqual(categories(), [], `${what}: ${msg()}`);
    assert.strictEqual(app.run('currentStep'), 2, what);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(app.run('headers'))).slice(0, 2), ['Last Name', 'SIN'], what);
  }
  // a CSV is never mistaken for XML because a cell holds "<"
  const { app, categories } = setup();
  app.loadFile('t4.csv', Buffer.from('Last Name,SIN,Employment Income\r\n<Doe>,046454286,100\r\n'));
  assert.deepStrictEqual(categories(), []);
  assert.strictEqual(app.run('currentStep'), 2);
}

// ---- the browser can't read the file at all (deleted, moved, no permission): reader.onerror ----
{
  const { app, crashes, categories, msg, named } = setup('NR4');
  app.ctx.FileReader = class { readAsArrayBuffer() { this.error = new Error('NotReadableError: secret-payroll.xlsx'); this.onerror({ target: this }); } };
  app.loadFile('secret-payroll.xlsx', Buffer.from('x'));
  assert.deepStrictEqual(named('file_parse_error'), [{ return_type: 'NR4', error_category: 'read_error' }]);
  assert.deepStrictEqual(crashes, [], 'a file the browser cannot read is not a crash');
  assert(/couldn't (read|open) this file/i.test(msg()) && !msg().includes('secret-payroll'), msg());
  assert(!app.el('file-error').classList.contains('hidden'));
  assert.strictEqual(app.run('currentStep'), 1);
}
{ // a reader that fails without ever calling onload leaves no unhandled path: handleFile sets onerror before reading
  const { app } = setup();
  let hadHandler = null;
  app.ctx.FileReader = class { readAsArrayBuffer() { hadHandler = typeof this.onerror === 'function' && typeof this.onload === 'function'; } };
  app.loadFile('t4.csv', Buffer.from('x'));
  assert.strictEqual(hadHandler, true);
}

// ============================================================
// RECOVERY PANEL: every upload error offers a way forward, right under #file-error
// ============================================================
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./harness');
const HINTS = {
  numbers: 'In Apple Numbers, go to File > Export To > Excel or CSV.',
  ods: 'In LibreOffice Calc, use Save As and choose .xlsx or .csv.',
  password: 'Remove the password in Excel and save the file again.',
  pdfXml: 'Export your payroll or contractor data as .xlsx or .csv instead of uploading a PDF or XML file.',
};
const shown = (app, id) => !app.el(id).classList.contains('hidden');
const hint = app => (shown(app, 'file-hint') ? app.el('file-hint').textContent : '');
const NO_ROWS = Buffer.from('Last Name,SIN,Employment Income\r\n');
const GOOD = Buffer.from('Last Name,SIN,Employment Income\r\nDoe,046454286,100\r\n');

{ // the panel is hidden until an error shows
  const { app } = setup();
  assert(!shown(app, 'file-recovery'));
}
// ---- rendering per error type, with the hint for the cause when we know it ----
for (const [what, name, bytes, category, wantHint] of [
  ['unknown extension', 'notes.txt', Buffer.from('hello'), 'unsupported_type', ''],
  ['Apple Numbers', 'Payroll.numbers', Buffer.from('x'), 'unsupported_type', HINTS.numbers],
  ['Apple Numbers, upper case', 'PAYROLL.NUMBERS', Buffer.from('x'), 'unsupported_type', HINTS.numbers],
  ['OpenDocument', 'payroll.ods', Buffer.from('x'), 'unsupported_type', HINTS.ods],
  ['.pdf', 'slips.pdf', PDF, 'unsupported_type', HINTS.pdfXml],
  ['.xml', 'T4_submission.xml', Buffer.from(CRA_XML), 'unsupported_type', HINTS.pdfXml],
  ['PDF under .xlsx', 'slips.xlsx', PDF, 'unsupported_type', HINTS.pdfXml],
  ['XML under .csv', 'out.csv', Buffer.from(CRA_XML), 'unsupported_type', HINTS.pdfXml],
  ['password-protected .xlsx', 'payroll.xlsx', encryptedWorkbook(), 'read_error', HINTS.password],
  ['password-protected .xls', 'payroll.xls', encryptedWorkbook(), 'read_error', HINTS.password],
  ['corrupt ZIP', 'payroll.xlsx', corruptZip(), 'read_error', ''],
  ['headers only', 'empty.csv', NO_ROWS, 'no_data_rows', ''],
]) {
  const { app, categories, msg } = setup();
  app.loadFile(name, bytes);
  assert.deepStrictEqual(categories(), [category], what);
  assert(msg(), what);
  assert(shown(app, 'file-recovery'), `${what}: recovery panel shown`);
  assert.strictEqual(hint(app), wantHint, `${what}: hint`);
  assert.strictEqual(shown(app, 'recovery-empty'), category === 'no_data_rows', `${what}: empty table only for no_data_rows`);
}
{ // a file the browser can't read still gets the panel
  const { app } = setup();
  app.ctx.FileReader = class { readAsArrayBuffer() { this.onerror({ target: this }); } };
  app.loadFile('t4.csv', GOOD);
  assert(shown(app, 'file-recovery') && !shown(app, 'recovery-empty') && hint(app) === '');
}
{ // a stale hint or empty-table button never carries over to the next error
  const { app } = setup();
  app.loadFile('Payroll.numbers', Buffer.from('x'));
  app.loadFile('empty.csv', NO_ROWS);
  assert.strictEqual(hint(app), '');
  assert(shown(app, 'recovery-empty'));
  app.loadFile('payroll.xlsx', corruptZip());
  assert(!shown(app, 'recovery-empty'));
}

// ---- the download link follows the selected return ----
for (const rt of ['T4', 'T5018', 'NR4', 'T1204']) {
  const { app } = setup(rt);
  app.loadFile('notes.txt', Buffer.from('x'));
  assert.strictEqual(app.el('recovery-download').href, `templates/${rt}_Sample.csv`);
  assert.strictEqual(app.el('recovery-download').textContent, `Download the ${rt} sample spreadsheet`);
}

// ---- the panel goes away once the problem is gone ----
{ // a valid file
  const { app } = setup();
  app.loadFile('notes.txt', Buffer.from('x'));
  app.loadFile('t4.csv', GOOD);
  assert(!shown(app, 'file-recovery') && !shown(app, 'file-error'));
  assert.strictEqual(app.run('currentStep'), 2);
}
{ // the return type changes
  const { app } = setup();
  app.loadFile('empty.csv', NO_ROWS);
  app.el('return-type').value = 'T5018';
  app.run("onReturnTypeChange('dropdown')");
  assert(!shown(app, 'file-recovery') && !shown(app, 'file-error'));
  assert.strictEqual(app.el('recovery-download').href, 'templates/T5018_Sample.csv');
}
{ // start over, and Start fresh in Step 3
  for (const fresh of ['resetAll()', 'clearFilingDetails()']) {
    const { app } = setup();
    app.loadFile('t4.csv', GOOD);
    app.loadFile('notes.txt', Buffer.from('x'));
    assert(shown(app, 'file-recovery'));
    app.run(fresh);
    assert(!shown(app, 'file-recovery') && !shown(app, 'file-error'), fresh);
  }
}

// ---- "Start with an empty table": Step 2 with one blank row, every CRA column ready to type in ----
for (const rt of ['T4', 'T5018', 'NR4', 'T1204']) {
  const { app, crashes, named } = setup(rt);
  app.loadFile('empty.csv', NO_ROWS);
  app.run('startEmptyTable()');
  assert.strictEqual(app.run('currentStep'), 2, rt);
  assert(!shown(app, 'file-recovery') && !shown(app, 'file-error'), rt);
  assert.strictEqual(app.run('parsedData.length'), 1, rt);
  assert(app.run("parsedData[0].length === headers.length && parsedData[0].every(c => c === '')"), `${rt}: one blank row`);
  assert(app.run('getReturnConfig().fields.every((f, i) => columnMap[f.key] === i && headers[i] === f.label)'), `${rt}: each CRA column has its own column`);
  assert.strictEqual(app.run('unmappedRequired().length'), 0, rt);
  assert(!shown(app, 'demo-banner'), `${rt}: not sample data`);
  assert.strictEqual(named('table_shown').length, 1, rt);
  assert.strictEqual(named('table_shown')[0].is_sample, false, rt);
  // the row is editable: a typed value lands in the data, and a second row can be added
  app.run("parsedData[0][columnMap[getReturnConfig().fields[0].key]] = 'Doe'; addRow()");
  assert.strictEqual(app.run('parsedData.length'), 2, rt);
  assert.strictEqual(app.run('parsedData[0][0]'), 'Doe', rt);
  assert.deepStrictEqual(crashes, [], rt);
}

// ---- the markup: real, keyboard-focusable controls right under #file-error ----
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = /<p id="file-error"[^>]*><\/p>\s*<div id="file-recovery" class="file-recovery hidden">([\s\S]*?)<\/div>\s*<\/div>/.exec(html);
  assert(m, '#file-recovery sits right under #file-error');
  assert(/<p id="file-hint"[^>]*><\/p>/.test(m[1]));
  assert(/<button type="button"[^>]*id="recovery-sample"[^>]*onclick="loadSample\(getSelectedReturnType\(\), 'home'\)"[^>]*>Try with sample data<\/button>/.test(m[1]), m[1]);
  assert(/<a [^>]*href="templates\/T4_Sample\.csv"[^>]*download[^>]*id="recovery-download"[^>]*>Download the T4 sample spreadsheet<\/a>/.test(m[1]), m[1]);
  assert(/<button type="button"[^>]*id="recovery-empty"[^>]*onclick="startEmptyTable\(\)"[^>]*>Start with an empty table<\/button>/.test(m[1]), m[1]);
  assert(!/tabindex="-1"|\bdisabled\b/.test(m[1]));
}

// ---- "Try with sample data" loads the selected return's sample into Step 2 and clears the panel ----
(async () => {
  for (const rt of ['T4', 'T5018']) {
    const fetched = [];
    const fetch = url => { fetched.push(url); return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(fs.readFileSync(path.join(ROOT, url))) }); };
    const { app, named } = setup(rt, { fetch });
    app.loadFile('notes.txt', Buffer.from('x'));
    await app.run("loadSample(getSelectedReturnType(), 'home')");
    assert.deepStrictEqual(fetched, [`templates/${rt}_Sample.csv`]);
    assert.strictEqual(app.run('currentStep'), 2, rt);
    assert(!shown(app, 'file-recovery') && !shown(app, 'file-error'), rt);
    assert.strictEqual(named('sample_loaded').length, 1);
  }
  { // the sample can't be fetched: the error and the panel stay, with the download link as the way out
    const { app } = setup('T4', { fetch: () => Promise.reject(new Error('offline')) });
    await app.run("loadSample('T4', 'home')");
    assert(shown(app, 'file-error') && shown(app, 'file-recovery') && !shown(app, 'recovery-empty'));
  }
  console.log('file-errors.test.js: all passed');
})();
