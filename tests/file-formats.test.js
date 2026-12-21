// Step 1 spreadsheet formats: .xlsx, .xls, .xlsm, .xlsb, .ods, .csv and .tsv open; .numbers does not
// (SheetJS 0.20.3 throws on some valid Numbers 13-15 files). Fixtures are made here from tests/fixtures/T4_input.csv.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApp, XLSX, ROOT } = require('./harness');

const ACCEPTED = ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv'];

function setup(returnType = 'T4') {
  const events = [], crashes = [];
  const app = createApp({ returnType, gtag: (c, name, p) => events.push([name, JSON.parse(JSON.stringify(p))]) });
  app.ctx.taxxmlReport = { crash: kind => crashes.push(kind) };
  const named = n => events.filter(e => e[0] === n).map(e => e[1]);
  return { app, crashes, named, msg: () => app.el('file-error').textContent,
           categories: () => named('file_parse_error').map(p => p.error_category) };
}
const loaded = app => JSON.parse(JSON.stringify({ headers: app.run('headers'), rows: app.run('parsedData') }));

// The CSV as the app loads it: the reference every other format must match
const CSV = fs.readFileSync(path.join(ROOT, 'tests/fixtures/T4_input.csv'));
const ref = setup();
ref.app.loadFile('T4_input.csv', CSV);
const REF = loaded(ref.app);
assert(REF.rows.length > 1 && REF.headers.includes('SIN'));

// ---- workbook formats, written by SheetJS from the same cells (all text, as the CSV holds them) ----
const aoa = [REF.headers, ...REF.rows];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'T4');
for (const bookType of ['ods', 'xlsm', 'xlsb']) {
  const { app, categories, crashes, msg } = setup();
  app.loadFile(`payroll.${bookType}`, XLSX.write(wb, { bookType, type: 'buffer' }));
  assert.deepStrictEqual(categories(), [], `${bookType}: ${msg()}`);
  assert.deepStrictEqual(crashes, [], bookType);
  assert.strictEqual(app.run('currentStep'), 2, bookType);
  assert.deepStrictEqual(loaded(app), REF, `${bookType}: same headers and rows as the CSV`);
}
{ // accents and SIN leading zeros in a workbook format
  const wb2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb2, XLSX.utils.aoa_to_sheet([['Last Name', 'First Name', 'SIN'], ['Côté', 'Josée', '046454286']]), 'T4');
  for (const bookType of ['ods', 'xlsm', 'xlsb']) {
    const { app } = setup();
    app.loadFile(`payroll.${bookType}`, XLSX.write(wb2, { bookType, type: 'buffer' }));
    assert.deepStrictEqual(loaded(app).rows, [['Côté', 'Josée', '046454286']], bookType);
  }
}

// ---- TSV: decoded like a CSV (UTF-8 with or without BOM, UTF-16LE), every cell kept as typed ----
const tsvText = [REF.headers, ...REF.rows, ['Côté', 'Josée', '046454286']].map(r => r.join('\t')).join('\r\n') + '\r\n';
const TSV_REF = { headers: REF.headers, rows: [...REF.rows, ['Côté', 'Josée', '046454286', ...REF.headers.slice(3).map(() => '')]] };
for (const [what, bytes] of [
  ['UTF-8, no BOM', Buffer.from(tsvText, 'utf8')],
  ['UTF-8 with BOM', Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(tsvText, 'utf8')])],
  ['UTF-16LE with BOM', Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(tsvText, 'utf16le')])],
]) {
  const { app, categories, msg } = setup();
  app.loadFile('payroll.TSV', bytes);
  assert.deepStrictEqual(categories(), [], `${what}: ${msg()}`);
  assert.deepStrictEqual(loaded(app), TSV_REF, `${what}: same as the CSV, accents and leading zeros kept`);
}

// ---- the file picker offers the accepted formats ----
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const accept = /<input type="file" id="file-input" accept="([^"]*)"/.exec(html)[1].split(',');
  for (const ext of ACCEPTED) assert(accept.includes(`.${ext}`), `accept lists .${ext}`);
  assert(!accept.includes('.numbers'));
}

// ---- Apple Numbers: still refused, with the export hint ----
{
  const { app, categories, msg } = setup();
  app.loadFile('Payroll.numbers', Buffer.from('PK\x03\x04'));
  assert.deepStrictEqual(categories(), ['unsupported_type']);
  assert.strictEqual(app.el('file-hint').textContent, 'In Apple Numbers, go to File > Export To > Excel or CSV.');
  assert(/\bODS\b/.test(msg()) && /\bTSV\b/.test(msg()), msg());
}

// ---- a PDF or XML file under any accepted extension: rejected before SheetJS reads it, never a crash ----
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
const XML = Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<Submission><T619/></Submission>');
for (const ext of ACCEPTED) {
  for (const [word, bytes] of [['PDF', PDF], ['XML', XML]]) {
    const { app, crashes, named, categories, msg } = setup();
    let read = 0;
    app.ctx.XLSX = { ...XLSX, read: (...a) => { read++; return XLSX.read(...a); } };
    app.loadFile(`slips.${ext}`, bytes);
    assert.deepStrictEqual(categories(), ['unsupported_type'], `${word} as .${ext}`);
    assert.strictEqual(read, 0, `${word} as .${ext}: SheetJS never reads it`);
    assert(msg().includes(`${word} file, not a spreadsheet`), `${word} as .${ext}: ${msg()}`);
    assert.deepStrictEqual(crashes, [], `${word} as .${ext}`);
    assert.deepStrictEqual(named('app_error'), [], `${word} as .${ext}`);
    assert.strictEqual(app.run('currentStep'), 1);
  }
}

console.log('file-formats.test.js: all passed');
