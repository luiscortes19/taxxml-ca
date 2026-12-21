// Step 2 source of the table: which sheet and which row hold the column names. Leading blank rows and a title row
// above the headers are skipped, an empty first sheet is passed over, and the Sheet / Header row pickers let the
// user change either without a new upload. A blocked Continue or Generate points at the first missing CRA column.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApp, ROOT, XLSX } = require('./harness');

const T4H = ['Last Name', 'First Name', 'SIN', 'Box 14 - Employment Income'];
const DOE = ['Doe', 'John', '046454286', '100'];
const ROE = ['Roe', 'Jane', '130692544', '200'];
const csv = rows => Buffer.from(rows.map(r => r.join(',')).join('\r\n') + '\r\n');
// sheets: { name: rows } -> .xlsx bytes
function xlsx(sheets, origin) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, origin ? { origin } : undefined), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
function setup(returnType = 'T4') {
  const events = [];
  const app = createApp({ returnType, gtag: (c, name, p) => events.push([name, JSON.parse(JSON.stringify(p))]) });
  const plain = code => JSON.parse(JSON.stringify(app.run(code)));
  return { app, events, plain, named: n => events.filter(e => e[0] === n).map(e => e[1]),
           note: () => (shown(app, 'editor-source-note') ? app.el('editor-source-note').textContent : '') };
}
const shown = (app, id) => !app.el(id).classList.contains('hidden');
const options = html => [...String(html).matchAll(/<option value="(\d+)"( selected)?>(.*?)<\/option>/g)].map(m => ({ value: +m[1], selected: !!m[2], text: m[3] }));

// ---- a plain file: headers on row 1, nothing to say ----
{
  const { app, plain, note } = setup();
  app.loadFile('t4.csv', csv([T4H, DOE, ROE]));
  assert.deepStrictEqual(plain('headers'), T4H);
  assert.strictEqual(app.run('parsedData.length'), 2);
  assert.strictEqual(note(), '');
  assert(shown(app, 'editor-source'), 'the header row picker is there for any file');
  assert(!shown(app, 'sheet-picker-group'), 'one sheet: no Sheet picker');
  assert.deepStrictEqual(options(app.el('header-row-picker').innerHTML).map(o => [o.value, o.selected]), [[0, true], [1, false], [2, false]]);
}

// ---- leading blank rows are skipped ----
{
  const { app, plain, note } = setup();
  app.loadFile('t4.csv', Buffer.from(`\r\n,,,\r\n${T4H.join(',')}\r\n${DOE.join(',')}\r\n`));
  assert.deepStrictEqual(plain('headers'), T4H);
  assert.deepStrictEqual(plain('parsedData'), [DOE]);
  assert.strictEqual(app.run('unmappedRequired().length'), 0);
  assert.strictEqual(note(), 'Detected headers on row 3.');
}
{ // an .xlsx whose used range starts lower down: the notice gives the row number the user sees in Excel
  const { app, plain, note } = setup();
  app.loadFile('t4.xlsx', xlsx({ Sheet1: [T4H, DOE] }, 'B4'));
  assert.deepStrictEqual(plain('headers').filter(Boolean), T4H);
  assert.strictEqual(app.run('parsedData.length'), 1);
  assert.strictEqual(note(), 'Detected headers on row 4.');
  assert(/Row 4: Last Name, First Name/.test(app.el('header-row-picker').innerHTML), app.el('header-row-picker').innerHTML);
}

// ---- a title / banner row above the real headers ----
for (const [what, banner] of [
  ['one filled cell', [['ACME Payroll 2026'], [], T4H, DOE, ROE]],
  ['one filled cell that happens to hold a keyword', [['Employee SIN list'], [], T4H, DOE, ROE]],
  ['several cells, none a column name', [['Report', 'Generated', '2026-12-01'], [], T4H, DOE, ROE]],
]) {
  for (const [kind, bytes] of [['csv', csv(banner.map(r => [...r, '', '', '', ''].slice(0, 4)))], ['xlsx', xlsx({ Sheet1: banner })]]) {
    const { app, plain, note, named } = setup();
    app.loadFile(`t4.${kind}`, bytes);
    assert.deepStrictEqual(plain('headers'), T4H, `${what} (${kind})`);
    assert.deepStrictEqual(plain('parsedData'), [DOE, ROE], `${what} (${kind})`);
    assert.strictEqual(app.run('unmappedRequired().length'), 0, `${what} (${kind})`);
    assert.strictEqual(note(), 'Detected headers on row 3.', `${what} (${kind})`);
    assert(/2 rows, 4 columns/.test(app.el('file-info').innerHTML), app.el('file-info').innerHTML);
    assert.strictEqual(named('file_opened')[0].required_unmapped, 0);
    assert(options(app.el('header-row-picker').innerHTML).find(o => o.selected).text.startsWith('Row 3: Last Name, First Name, SIN'), what);
  }
}
{ // row 1 already holds column names: kept, even when a later row would match too
  const { app, plain, note } = setup();
  app.loadFile('t4.csv', csv([['Last Name', 'Notes', 'X', 'Y'], T4H, DOE]));
  assert.deepStrictEqual(plain('headers'), ['Last Name', 'Notes', 'X', 'Y']);
  assert.strictEqual(note(), '');
}
{ // no row matches anything (wrong return, or headers in another language): row 1 stays the header row
  const { app, plain, note } = setup();
  app.loadFile('t4.csv', csv([['Alpha', 'Beta'], ['1', '2'], ['3', '4']]));
  assert.deepStrictEqual(plain('headers'), ['Alpha', 'Beta']);
  assert.strictEqual(app.run('parsedData.length'), 2);
  assert.strictEqual(note(), '');
}
{ // only the first 10 non-empty rows are looked at, and offered
  const { app, plain } = setup();
  const filler = Array.from({ length: 12 }, (_, i) => [`x${i}`, '', '', '']);
  app.loadFile('t4.csv', csv([...filler, T4H, DOE]));
  assert.deepStrictEqual(plain('headers'), ['x0', '', '', '']);
  assert.strictEqual(options(app.el('header-row-picker').innerHTML).length, 10);
}
{ // a title and headers with no rows under them is still a file with no data rows
  const { app } = setup();
  app.loadFile('t4.csv', csv([['ACME Payroll 2026', '', '', ''], T4H]));
  assert(/no data rows/i.test(app.el('file-error').textContent));
  assert.strictEqual(app.run('currentStep'), 1);
}

// ---- the Header row picker ----
{
  const { app, plain, note } = setup();
  app.loadFile('t4.xlsx', xlsx({ Sheet1: [['ACME <Payroll> & Co 2026'], [], T4H, DOE, ROE] }));
  const opts = options(app.el('header-row-picker').innerHTML);
  assert.deepStrictEqual(opts.map(o => o.value), [0, 2, 3, 4], 'blank rows are not offered');
  assert.strictEqual(opts[0].text, 'Row 1: ACME &lt;Payroll&gt; &amp; Co 2026', 'previews are escaped');
  assert.strictEqual(opts[2].text, 'Row 4: Doe, John, 046454286, 100');
  assert.strictEqual(app.el('header-row-picker').value, '2');

  app.run('setHeaderRow(0)'); // the user says row 1 is the header row after all
  assert.strictEqual(plain('headers')[0], 'ACME <Payroll> & Co 2026');
  assert.deepStrictEqual(plain('parsedData'), [T4H, DOE, ROE]);
  assert(app.run('unmappedRequired().length') > 0, 'auto-mapping ran again');
  assert.strictEqual(note(), '', 'a row the user chose is not "detected"');
  assert(options(app.el('header-row-picker').innerHTML)[0].selected);
  assert(/3 rows/.test(app.el('file-info').innerHTML));

  app.run('setHeaderRow(2)'); // and back
  assert.deepStrictEqual(plain('headers'), T4H);
  assert.deepStrictEqual(plain('parsedData'), [DOE, ROE]);
  assert.strictEqual(app.run('unmappedRequired().length'), 0);
  assert(/class="ed-slot is-filled/.test(app.el('editor-thead').innerHTML), 'Step 2 is drawn again');
  assert.strictEqual(app.run('currentStep'), 2);

  for (const bad of [1, 99, -1, 'NaN']) { // not one of the offered rows: nothing changes
    app.run(`setHeaderRow(${bad})`);
    assert.deepStrictEqual(plain('headers'), T4H, String(bad));
  }
}
{ // a long header row is cut short in the picker
  const { app } = setup();
  const wide = Array.from({ length: 30 }, (_, i) => `Column number ${i}`);
  app.loadFile('wide.csv', csv([wide, wide.map(() => '1')]));
  const text = options(app.el('header-row-picker').innerHTML)[0].text;
  assert(text.length < 80 && text.endsWith('…'), text);
}

// ---- several sheets: the Sheet picker ----
{ // sheet 1 empty, data on sheet 2: loaded, and the user is told
  const { app, plain, note } = setup();
  app.loadFile('book.xlsx', xlsx({ Sheet1: [], Employees: [T4H, DOE, ROE] }));
  assert.strictEqual(app.run('currentStep'), 2);
  assert.deepStrictEqual(plain('headers'), T4H);
  assert.deepStrictEqual(plain('parsedData'), [DOE, ROE]);
  assert.strictEqual(note(), 'Sheet "Sheet1" was empty; loaded "Employees".');
  assert(shown(app, 'sheet-picker-group'));
  assert.deepStrictEqual(options(app.el('sheet-picker').innerHTML), [{ value: 0, selected: false, text: 'Sheet1' }, { value: 1, selected: true, text: 'Employees' }]);
  assert.strictEqual(app.el('sheet-picker').value, '1');
}
{ // a header-only first sheet counts as empty too, and both notices can show
  const { app, plain, note } = setup();
  app.loadFile('book.xlsx', xlsx({ Cover: [['Instructions']], 'R&D <2026>': [['ACME Payroll'], T4H, DOE] }));
  assert.deepStrictEqual(plain('parsedData'), [DOE]);
  assert.strictEqual(note(), 'Sheet "Cover" was empty; loaded "R&D <2026>". Detected headers on row 2.');
  assert(app.el('sheet-picker').innerHTML.includes('R&amp;D &lt;2026&gt;'), 'sheet names are escaped');
}
{ // no sheet has data
  const { app } = setup();
  app.loadFile('book.xlsx', xlsx({ Sheet1: [], Sheet2: [T4H] }));
  assert(/no data rows/i.test(app.el('file-error').textContent));
  assert.strictEqual(app.run('currentStep'), 1);
  assert.strictEqual(app.run('headers.length'), 0);
}
{ // switching sheets re-reads, re-maps and redraws, with no new upload
  const { app, plain, note, named } = setup();
  app.loadFile('book.xlsx', xlsx({ Employees: [T4H, DOE, ROE], Notes: [['Alpha', 'Beta'], ['1', '2']], Blank: [],
                                   Archive: [['Archive 2025'], [], T4H, ROE] }));
  assert.strictEqual(note(), '');
  assert.deepStrictEqual(options(app.el('sheet-picker').innerHTML).map(o => o.text), ['Employees', 'Notes', 'Blank', 'Archive']);

  app.run('setSheet(1)');
  assert.deepStrictEqual(plain('headers'), ['Alpha', 'Beta']);
  assert.deepStrictEqual(plain('parsedData'), [['1', '2']]);
  assert(app.run('unmappedRequired().length') > 0);
  assert(options(app.el('sheet-picker').innerHTML)[1].selected);
  assert(/1 rows, 2 columns/.test(app.el('file-info').innerHTML));

  app.run('setSheet(3)'); // header detection runs on the new sheet
  assert.deepStrictEqual(plain('headers'), T4H);
  assert.deepStrictEqual(plain('parsedData'), [ROE]);
  assert.strictEqual(note(), 'Detected headers on row 3.');
  assert.strictEqual(app.run('unmappedRequired().length'), 0);

  app.run('setSheet(2)'); // an empty sheet: the table stays, and the picker goes back
  assert.deepStrictEqual(plain('parsedData'), [ROE]);
  assert.strictEqual(note(), 'Sheet "Blank" is empty.');
  assert(options(app.el('sheet-picker').innerHTML)[3].selected);
  assert.strictEqual(app.el('sheet-picker').value, '3');

  app.run('setSheet(0)');
  assert.deepStrictEqual(plain('parsedData'), [DOE, ROE]);
  assert.strictEqual(note(), '');
  assert.strictEqual(app.run('currentStep'), 2);
  assert.strictEqual(named('file_opened').length, 1, 'a sheet switch is not a new file');
  for (const bad of [7, -1, 'NaN']) { app.run(`setSheet(${bad})`); assert.deepStrictEqual(plain('parsedData'), [DOE, ROE]); }
}
{ // SIN leading zeros survive on every sheet, not only the first
  const { app, plain } = setup();
  app.loadFile('book.xlsx', xlsx({ A: [T4H, DOE], B: [T4H, ['Roe', 'Jane', '046454286', '5']] }));
  app.run('setSheet(1)');
  assert.strictEqual(plain('parsedData')[0][2], '046454286');
}
{ // the pickers go away with the file
  const { app } = setup();
  app.loadFile('book.xlsx', xlsx({ Sheet1: [], Employees: [T4H, DOE] }));
  app.run('startEmptyTable()');
  assert(!shown(app, 'editor-source'), 'an empty table has no sheet or header row to pick');
  app.loadFile('book.xlsx', xlsx({ Sheet1: [], Employees: [T4H, DOE] }));
  assert(shown(app, 'editor-source'));
  app.run('resetAll()');
  app.run('setSheet(0); setHeaderRow(0)'); // a stale picker event after reset does nothing
  assert.strictEqual(app.run('headers.length'), 0);
}
{ // a file that fails to open leaves the open one, and its pickers, alone
  const { app, plain } = setup();
  app.loadFile('book.xlsx', xlsx({ Sheet1: [], Employees: [T4H, DOE] }));
  app.loadFile('empty.csv', csv([T4H]));
  app.run('setSheet(1)');
  assert.deepStrictEqual(plain('parsedData'), [DOE]);
}

// ---- table_error_state: the first missing required CRA column is scrolled to and marked ----
function watch(app) { // records document.querySelector calls and what happens to the element each returns
  const seen = [];
  app.ctx.document.querySelector = sel => {
    const classes = [], hit = { sel, classes, scrolled: 0, classList: { add: c => classes.push(c), remove: () => {}, toggle: () => {}, contains: () => false },
                                scrollIntoView: () => { hit.scrolled++; }, focus: () => {}, addEventListener: () => {}, closest: () => null };
    seen.push(hit);
    return hit;
  };
  return () => seen.filter(h => h.classes.includes('is-flagged'));
}
{ // Continue, several required columns missing, other rows to choose from: marked, with the header row hint
  const { app, named } = setup();
  app.loadFile('t4.csv', csv([['Alpha', 'Beta'], ['1', '2'], ['3', '4']]));
  const first = app.run('unmappedRequired()[0].key');
  const flagged = watch(app);
  app.run('continueFromEditor()');
  assert.strictEqual(named('table_error_state').length, 1);
  assert.strictEqual(named('table_error_state')[0].trigger, 'continue');
  assert.strictEqual(app.run('currentStep'), 2);
  assert.strictEqual(flagged().length, 1);
  assert.strictEqual(flagged()[0].sel, `#editor-thead th.ed-slot[data-slot="${first}"]`);
  assert.strictEqual(flagged()[0].scrolled, 1, 'scrolled into view');
  const box = app.el('editor-errors').innerHTML;
  assert(shown(app, 'editor-errors') && /Header row/.test(box), box);
  assert(!/Sheet/.test(box), 'one sheet: no word about sheets');
}
{ // several sheets: the hint names the Sheet picker too
  const { app } = setup();
  app.loadFile('book.xlsx', xlsx({ Notes: [['Alpha', 'Beta'], ['1', '2']], Employees: [T4H, DOE] }));
  watch(app);
  app.run('continueFromEditor()');
  const box = app.el('editor-errors').innerHTML;
  assert(/Header row/.test(box) && /Sheet/.test(box), box);
}
{ // one required column missing: marked, but the header row is plainly right, so no hint
  const { app } = setup();
  app.loadFile('t4.csv', csv([T4H.slice(0, 3), DOE.slice(0, 3)]));
  assert.strictEqual(app.run('unmappedRequired().length'), 1);
  const flagged = watch(app);
  app.run('continueFromEditor()');
  assert.strictEqual(flagged().length, 1);
  assert(!/Header row/.test(app.el('editor-errors').innerHTML));
}
{ // an empty table has no other header row to offer
  const { app } = setup();
  app.run('startEmptyTable(); getReturnConfig().fields.forEach(f => { columnMap[f.key] = -1; })');
  watch(app);
  app.run('continueFromEditor()');
  assert(shown(app, 'editor-errors') && !/Header row/.test(app.el('editor-errors').innerHTML));
}
{ // nothing missing: nothing marked, on to Step 3
  const { app, named } = setup();
  app.loadFile('t4.csv', csv([T4H, DOE]));
  const flagged = watch(app);
  app.run('continueFromEditor()');
  assert.strictEqual(flagged().length, 0);
  assert.strictEqual(app.run('currentStep'), 3);
  assert.deepStrictEqual(named('table_error_state'), []);
}
{ // Generate blocked the same way: back to the table, same marking and hint
  const { app, named } = setup();
  app.loadFile('t4.csv', csv([['Alpha', 'Beta'], ['1', '2'], ['3', '4']]));
  app.run('goToStep(3)');
  app.setDetails();
  const flagged = watch(app);
  assert.strictEqual(app.generate(), '');
  assert.strictEqual(named('table_error_state').length, 1);
  assert.strictEqual(named('table_error_state')[0].trigger, 'generate');
  assert.strictEqual(app.run('currentStep'), 2);
  assert.strictEqual(flagged().length, 1);
  assert.strictEqual(flagged()[0].scrolled, 1);
  assert(shown(app, 'editor-errors') && /Header row/.test(app.el('editor-errors').innerHTML));
}

// ---- the markup: real selects with labels ----
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(/<label for="sheet-picker">Sheet<\/label>\s*<select id="sheet-picker"[^>]*onchange="setSheet\(\+this\.value\)"/.test(html));
  assert(/<label for="header-row-picker">Header row<\/label>\s*<select id="header-row-picker"[^>]*onchange="setHeaderRow\(\+this\.value\)"/.test(html));
  assert(/<p id="editor-source-note"[^>]*role="status"/.test(html));
  const css = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
  assert(/\.ed-slot\.is-flagged/.test(css), 'the marked column has a style');
}

console.log('header-detect.test.js: all passed');
