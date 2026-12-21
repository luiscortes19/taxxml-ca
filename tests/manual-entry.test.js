// Step 1 manual entry: "Enter slips directly (no spreadsheet)" opens Step 2 with a blank table of the return's CRA
// columns. Rows typed there make the same XML as the same rows in a spreadsheet.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createApp, ROOT } = require('./harness');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
const onclickOf = id => new RegExp(`<button[^>]*id="${id}"[^>]*onclick="([^"]*)"`).exec(html)[1];

function setup(returnType = 'T4', opts = {}) {
  const events = [], crashes = [];
  const app = createApp({ returnType, gtag: (c, name, p) => events.push([name, JSON.parse(JSON.stringify(p))]), ...opts });
  app.ctx.taxxmlReport = { crash: kind => crashes.push(kind) };
  const named = n => events.filter(e => e[0] === n).map(e => e[1]);
  return { app, events, crashes, named };
}
const shown = (app, id) => !app.el(id).classList.contains('hidden');

// ---- the Step 1 button: always there, next to the sample-data line ----
{
  const m = /<p class="sample-line"><button type="button"[^>]*id="manual-entry"[^>]*>([^<]*)<\/button><\/p>/.exec(html);
  assert(m, 'Step 1 has the manual entry button on its own sample line');
  assert.strictEqual(m[1], 'Enter slips directly (no spreadsheet)');
  assert(html.indexOf('id="try-sample"') < html.indexOf('id="manual-entry"') && html.indexOf('id="manual-entry"') < html.indexOf('id="file-error"'));
  assert.strictEqual(onclickOf('manual-entry'), "startManualEntry('step1')");
  assert.strictEqual(onclickOf('recovery-empty'), "startManualEntry('error_recovery')");
}

// ---- manual_entry_started: once per click, with where it was started; then Step 2 with one blank row ----
for (const rt of ['T4', 'T5018', 'NR4', 'T1204']) {
  for (const [id, entry] of [['manual-entry', 'step1'], ['recovery-empty', 'error_recovery']]) {
    const { app, named, events, crashes } = setup(rt);
    if (entry === 'error_recovery') app.loadFile('empty.csv', Buffer.from('Last Name,SIN\r\n'));
    app.run(onclickOf(id));
    assert.deepStrictEqual(named('manual_entry_started'), [{ return_type: rt, entry_point: entry }], `${rt} ${id}`);
    assert(!JSON.stringify(events).includes('"source"'), 'no parameter named source');
    assert.strictEqual(app.run('currentStep'), 2);
    assert.strictEqual(app.run('book'), null);
    assert(!shown(app, 'editor-source'), 'no Sheet or Header row picker without a file');
    assert(!shown(app, 'demo-banner'));
    assert(app.run('getReturnConfig().fields.every((f, i) => columnMap[f.key] === i && headers[i] === f.label)'), `${rt}: every CRA column, by position`);
    assert(app.run("parsedData.length === 1 && parsedData[0].every(c => c === '')"), `${rt}: one blank row`);
    assert.strictEqual(app.run('unmappedRequired().length'), 0);
    assert.strictEqual(named('table_shown').length, 1);
    assert.deepStrictEqual(crashes, []);
  }
}

// ---- after a file or the sample: the open file's pickers and the demo banner go ----
{
  const { app } = setup();
  app.loadFile('t4.csv', Buffer.from('Last Name,SIN,Employment Income\r\nDoe,046454286,100\r\n'));
  app.run('setDemoMode(true)');
  assert(shown(app, 'editor-source') && shown(app, 'demo-banner'));
  app.run("startManualEntry('step1')");
  assert(!shown(app, 'editor-source') && !shown(app, 'demo-banner'));
  assert.strictEqual(app.run('parsedData.length'), 1);
}

// ---- add, delete and undo rows ----
{
  const { app } = setup();
  app.run("startManualEntry('step1')");
  app.run("editCell(0, 0, 'Doe'); addRow(); editCell(1, 0, 'Roe'); addRow()");
  assert.strictEqual(app.run('parsedData.length'), 3);
  app.run('deleteRow(1)');
  assert.deepStrictEqual(JSON.parse(app.run('JSON.stringify(parsedData.map(r => r[0]))')), ['Doe', '']);
  assert(shown(app, 'editor-toast'));
  app.run('undoDelete()');
  assert.deepStrictEqual(JSON.parse(app.run('JSON.stringify(parsedData.map(r => r[0]))')), ['Doe', 'Roe', '']);
}

// ---- the row delete button: hidden until hover or focus only with a mouse; always shown on touch ----
{
  const fine = /@media \(pointer: fine\) \{([\s\S]*?)\n\}/.exec(css)[1];
  assert(/\.ed-del \{[^}]*opacity: 0/.test(fine));
  assert(/\.ed-table tbody tr:hover \.ed-del, \.ed-table tbody tr:focus-within \.ed-del \{ opacity: 1; \}/.test(fine));
  const outside = css.replace(/@media \(pointer: fine\) \{[\s\S]*?\n\}/, '');
  assert(!/\.ed-del[^{]*\{[^}]*opacity: 0/.test(outside), 'touch and phone: no opacity rule hides it');
  assert(/@media \(pointer: coarse\) \{[^]*?\.ed-del[^{]*\{ min-height: 44px; min-width: 44px; \}/.test(css), '44px touch target');
  assert(/\.ed-tools \{ display: flex; flex-wrap: wrap;/.test(css), '+ Add row wraps onto the screen at 390px');
}

// ---- typed rows make the same XML as the spreadsheet with the same rows (the goldens), and pass CRA's XSD ----
const NOW = '2026-11-15T10:00';
const typedXml = [];
for (const [rt, input] of [['T4', 'T4_input.csv'], ['T1204', 'T1204_input.csv'], ['T5018', 'T5018_input.csv'], ['NR4', 'NR4_input.csv']]) {
  const golden = fs.readFileSync(path.join(__dirname, 'fixtures', input.replace('.csv', '.golden.xml')), 'utf8');
  const src = setup(rt, { now: NOW }).app;
  src.loadFile(input, fs.readFileSync(path.join(__dirname, 'fixtures', input)));
  const rows = src.run(`parsedData.map(row => Object.fromEntries(getReturnConfig().fields
    .filter(f => columnMap[f.key] >= 0).map(f => [f.key, String(row[columnMap[f.key]] ?? '')])))`);

  const { app, crashes } = setup(rt, { now: NOW });
  app.run("startManualEntry('step1')");
  rows.forEach((row, r) => {
    if (r > 0) app.run('addRow()');
    for (const [key, v] of Object.entries(row)) if (v !== '') app.run(`editCell(${r}, columnMap[${JSON.stringify(key)}], ${JSON.stringify(v)})`);
  });
  app.run('continueFromEditor()');
  assert.strictEqual(app.run('currentStep'), 3, `${rt}: Continue goes to Step 3`);
  app.setDetails();
  const xml = app.generate();
  assert.strictEqual(xml, golden, `${rt}: typed rows differ from the golden: ${app.errors()}`);
  assert.deepStrictEqual(crashes, []);
  typedXml.push({ schema: '1-26-3', rt, xml });
}
if (spawnSync('python3', ['-I', '-c', 'import lxml.etree']).status === 0) {
  const run = spawnSync('python3', ['-I', path.join(__dirname, 'xsd_validate.py')], { input: JSON.stringify(typedXml), encoding: 'utf8' });
  assert.strictEqual(run.status, 0, run.stderr);
  JSON.parse(run.stdout).forEach((r, i) => assert(r.ok, `${typedXml[i].rt}: ${r.errors.join(' | ')}`));
} else console.warn('manual-entry.test.js: python3 with lxml not available, XSD check SKIPPED');

// ---- typed rows, then a different return in Step 1: the new return's columns, nothing typed is lost ----
{
  const { app, crashes } = setup('T4');
  app.run("startManualEntry('step1')");
  app.run(`editCell(0, columnMap.empe_snm, 'Doe'); editCell(0, columnMap.empe_gvn_nm, 'Jane');
           editCell(0, columnMap.sin, '046454286'); editCell(0, columnMap.address, '1 Main St')`);
  const value = key => app.run(`parsedData[0][columnMap[${JSON.stringify(key)}]]`);
  for (const rt of ['T5018', 'NR4', 'T1204']) {
    app.el('return-type').value = rt;
    app.run("onReturnTypeChange('dropdown')");
    assert.strictEqual(app.run('currentStep'), 2, rt);
    assert(app.run('getReturnConfig().fields.every((f, i) => columnMap[f.key] === i && headers[i] === f.label)'), `${rt}: its own CRA columns, in order`);
    assert.strictEqual(app.run('unmappedRequired().length'), 0, rt);
    assert.strictEqual(app.run('parsedData.length'), 1, rt);
    // the typed T4 values wait as Ignored columns, under their T4 names
    const extra = app.run('headers.slice(getReturnConfig().fields.length)').slice();
    for (const h of ['Last Name (Box 12)', 'First Name', 'SIN (Box 12)']) assert(extra.includes(h), `${rt}: ${h} kept: ${extra}`);
    assert(app.run('headers.slice(getReturnConfig().fields.length).every((h, i) => columnField(getReturnConfig().fields.length + i) === "ignore")'), rt);
  }
  assert.strictEqual(value('address'), '1 Main St', 'the address column carries over');
  // back to T4: every value lands in its T4 column again, and nothing is left over
  app.el('return-type').value = 'T4';
  app.run("onReturnTypeChange('dropdown')");
  assert.deepStrictEqual(['empe_snm', 'empe_gvn_nm', 'sin', 'address'].map(value), ['Doe', 'Jane', '046454286', '1 Main St']);
  assert.strictEqual(app.run('headers.length'), app.run('getReturnConfig().fields.length'), 'no leftover columns');
  assert.deepStrictEqual(crashes, []);
}
{ // a blank manual table just takes the new return's columns
  const { app } = setup('T4');
  app.run("startManualEntry('step1')");
  app.el('return-type').value = 'NR4';
  app.run("onReturnTypeChange('dropdown')");
  assert(app.run('headers.length === getReturnConfig().fields.length && parsedData.length === 1 && parsedData[0].every(c => c === "")'));
}

// ---- privacy page lists the event and its entry_point ----
{
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert(privacy.includes('<code>manual_entry_started</code>'));
  assert(/<code>entry_point<\/code>[^<]*<code>step1<\/code>[^<]*<code>error_recovery<\/code>/.test(privacy));
}

console.log('manual-entry.test.js: all passed');
