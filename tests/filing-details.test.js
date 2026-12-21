// Step 3 filing details: the payer account placeholder follows the return, the T5018 fiscal period end has a
// one-click calendar-year button and is remembered, required messages name their field, and a failed Generate
// lists every bad field at the top of the step with a link to it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApp, ROOT } = require('./harness');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
const sample = rt => fs.readFileSync(path.join(ROOT, 'templates', `${rt}_Sample.csv`));
const shown = (app, id) => !app.el(id).classList.contains('hidden');
const fieldErrors = app => app.created.filter(e => e.className === 'field-error').map(e => e.textContent);
const links = app => [...app.el('details-errors').innerHTML.matchAll(/<li><a href="#([\w-]+)" onclick="return jumpToField\('([\w-]+)'\)">(.*?)<\/a><\/li>/g)]
  .map(m => ({ href: m[1], jump: m[2], text: m[3] }));
// an app with rt's sample rows open (as the user's own file) and Step 3 empty apart from the page-load defaults
function open(rt, opts = {}) {
  const app = createApp({ returnType: rt, ...opts });
  app.loadFile(`${rt}.csv`, sample(rt));
  assert.strictEqual(app.run('currentStep'), 2, rt);
  return app;
}

// ---- #py-bn placeholder: RZ for T5018, RP for the others ----
{
  assert(/id="py-bn"[^>]*placeholder="123456789RP0001"/.test(html), 'the page starts on T4: RP');
  for (const [rt, want] of [['T4', '123456789RP0001'], ['T5018', '123456789RZ0001'], ['T1204', '123456789RP0001'], ['NR4', '123456789RP0001']])
    assert.strictEqual(createApp({ returnType: rt }).el('py-bn').placeholder, want, rt);
  assert(!shown(createApp({ returnType: 'NR4' }), 'py-bn-group'), 'NR4 has no payer BN field; it uses the NR account');
  const app = createApp({ returnType: 'T4' });
  const pick = rt => { app.el('return-type').value = rt; app.run("onReturnTypeChange('dropdown')"); return app.el('py-bn').placeholder; };
  assert.strictEqual(pick('T5018'), '123456789RZ0001');
  assert.strictEqual(pick('T4'), '123456789RP0001');
  assert.strictEqual(pick('T5018'), '123456789RZ0001');
  assert.strictEqual(pick('T1204'), '123456789RP0001');
}

// ---- "Calendar year (Dec 31)" ----
{
  const block = html.slice(html.indexOf('id="t5018-specific-fields"'), html.indexOf('id="nr4-specific-fields"'));
  assert(/<button type="button"[^>]*id="t5018-calendar-year"[^>]*onclick="setCalendarYearEnd\(\)"[^>]*>Calendar year \(Dec 31\)<\/button>/.test(block), 'a real button beside the fiscal period fields');

  const store = {};
  const app = open('T5018', { withStorage: store, now: '2027-01-15T10:00' });
  app.el('tax-year').value = '2025';
  for (const [p, v] of [['day', '30'], ['month', '6'], ['year', '2024']]) app.el(`t5018-fiscal-${p}`).value = v;
  app.run('setCalendarYearEnd()');
  assert.deepStrictEqual(['day', 'month', 'year'].map(p => app.el(`t5018-fiscal-${p}`).value), ['31', '12', '2025'], 'Dec 31 of the selected tax year');
  const saved = JSON.parse(store.taxxml_filing_details);
  assert.deepStrictEqual([saved['t5018-fiscal-day'], saved['t5018-fiscal-month'], saved['t5018-fiscal-year']], ['31', '12', '2025'], 'saved at once');
}
{ // it clears the errors on those three fields, and only those
  const app = open('T5018');
  for (const p of ['day', 'month', 'year']) app.el(`t5018-fiscal-${p}`).value = '';
  assert.strictEqual(app.generate(), '');
  const fiscal = ['t5018-fiscal-day', 't5018-fiscal-month', 't5018-fiscal-year'];
  for (const id of fiscal) assert(app.el(id).classList.contains('has-error'), id);
  assert(fiscal.every(id => links(app).some(l => l.href === id)));
  const before = links(app).length;
  app.run('setCalendarYearEnd()');
  for (const id of fiscal) assert(!app.el(id).classList.contains('has-error'), id);
  assert(app.el('tx-name').classList.contains('has-error'), 'other errors stay');
  assert.strictEqual(links(app).length, before - 3);
  assert(!links(app).some(l => fiscal.includes(l.href)));
  assert(/Fix 9 fields/.test(app.el('details-errors').innerHTML), app.el('details-errors').innerHTML);
}
{ // with the fiscal fields the only errors, the summary goes away
  const app = open('T5018');
  app.setDetails({ 't5018-fiscal-day': '', 't5018-fiscal-month': '13' });
  assert.strictEqual(app.generate(), '');
  assert(shown(app, 'details-errors'));
  app.run('setCalendarYearEnd()');
  assert(!shown(app, 'details-errors'));
  assert(app.generate(), 'and the return generates');
}

// ---- the T5018 fiscal period end is remembered ----
{
  const fields = app => JSON.parse(JSON.stringify(app.run('SAVED_FIELDS')));
  const app0 = createApp({ returnType: 'T5018' });
  for (const id of ['t5018-fiscal-day', 't5018-fiscal-month', 't5018-fiscal-year']) assert(fields(app0).includes(id), id);
  assert.strictEqual(new Set(fields(app0)).size, fields(app0).length);

  // a June 30 year end, typed this season
  const store = {};
  const app = createApp({ returnType: 'T5018', withStorage: store, now: '2027-01-15T10:00' });
  assert.strictEqual(app.el('t5018-fiscal-year').value, '2026', 'page default');
  for (const [p, v] of [['day', '30'], ['month', '6'], ['year', '2027']]) app.el(`t5018-fiscal-${p}`).value = v;
  app.run('saveFilingDetails()');
  const saved = JSON.parse(store.taxxml_filing_details);
  assert.deepStrictEqual([saved['t5018-fiscal-day'], saved['t5018-fiscal-month'], saved['t5018-fiscal-year']], ['30', '6', '2027']);

  // next visit: page load sets the default year first, then the saved date comes back over it
  const back = createApp({ returnType: 'T5018', withStorage: store, now: '2027-02-01T10:00' });
  assert.strictEqual(back.el('t5018-fiscal-year').value, '2026');
  back.run('restoreFilingDetails()');
  assert.deepStrictEqual(['day', 'month', 'year'].map(p => back.el(`t5018-fiscal-${p}`).value), ['30', '6', '2027']);
  assert(back.created.some(e => e.id === 'restore-notice'));

  // Start fresh: day and month empty, the year back to this season's default, nothing left in storage
  back.run('clearFilingDetails()');
  assert.deepStrictEqual(['day', 'month', 'year'].map(p => back.el(`t5018-fiscal-${p}`).value), ['', '', '2026']);
  assert.strictEqual(store.taxxml_filing_details, undefined);
}
{ // a year the user never changed is the season's default, not theirs: it is not saved, so next season starts on the new year
  const store = {};
  const app = createApp({ returnType: 'T5018', withStorage: store, now: '2027-01-15T10:00' });
  app.el('t5018-fiscal-day').value = '31';
  app.el('t5018-fiscal-month').value = '12';
  app.run('saveFilingDetails()');
  const saved = JSON.parse(store.taxxml_filing_details);
  assert.deepStrictEqual([saved['t5018-fiscal-day'], saved['t5018-fiscal-month']], ['31', '12']);
  assert(!('t5018-fiscal-year' in saved), 'the untouched default year is not saved');
  const next = createApp({ returnType: 'T5018', withStorage: store, now: '2028-01-15T10:00' });
  next.run('restoreFilingDetails()');
  assert.deepStrictEqual(['day', 'month', 'year'].map(p => next.el(`t5018-fiscal-${p}`).value), ['31', '12', '2027']);
}
{ // the fiscal fields save on change and on blur, like the other saved fields
  const store = {};
  const app = createApp({ returnType: 'T5018', withStorage: store });
  app.winEvent({ type: 'DOMContentLoaded' });
  app.el('t5018-fiscal-month').value = '6';
  app.el('t5018-fiscal-month').dispatchEvent({ type: 'change' });
  assert.strictEqual(JSON.parse(store.taxxml_filing_details)['t5018-fiscal-month'], '6');
}

// ---- required messages name their field; the summary at the top of Step 3 links to each one ----
const REQUIRED = { // every required Step 3 field of each return, in form order
  T4: ['tx-bn', 'tx-name', 'tx-ref', 'tx-contact', 'tx-phone', 'tx-email', 'py-bn', 'py-name', 'py-contact', 'py-phone'],
  T5018: ['tx-bn', 'tx-name', 'tx-ref', 'tx-contact', 'tx-phone', 'tx-email', 'py-bn', 'py-name', 'py-contact', 'py-phone',
          't5018-fiscal-day', 't5018-fiscal-month', 't5018-fiscal-year'],
  NR4: ['tx-bn', 'tx-name', 'tx-ref', 'tx-contact', 'tx-phone', 'tx-email', 'py-name', 'py-contact', 'py-phone', 'nr4-acct'],
  T1204: ['tx-bn', 'tx-name', 'tx-ref', 'tx-contact', 'tx-phone', 'tx-email', 'py-bn', 'py-name', 'py-addr', 'py-city', 'py-prov', 'py-postal', 'py-contact', 'py-phone'],
};
const NAMED = {
  'tx-name': 'Transmitter name is required.', 'tx-ref': 'Submission reference ID is required.', 'tx-contact': 'Transmitter contact name is required.',
  'tx-phone': 'Transmitter phone is required.', 'tx-email': 'Transmitter email is required.',
  'py-bn': 'Payer account number is required.', 'py-name': 'Payer organization name is required.', 'py-addr': 'Payer address is required.',
  'py-city': 'Payer city is required.', 'py-prov': 'Payer province is required.', 'py-postal': 'Payer postal code is required.',
  'py-contact': 'Payer contact name is required.', 'py-phone': 'Payer phone is required.',
  'nr4-acct': 'Non-resident account number is required.',
  't5018-fiscal-day': 'Fiscal period end day is required.', 't5018-fiscal-month': 'Fiscal period end month is required.',
  't5018-fiscal-year': 'Fiscal period end year is required.',
  'tx-bn': 'Enter the transmitter CRA account number, a RepID, or both.',
};
assert(!/'Required\.'|"Required\."/.test(js), 'no bare "Required." left in app.js');
for (const rt of Object.keys(REQUIRED)) {
  const app = open(rt);
  for (const id of REQUIRED[rt]) app.el(id).value = '';
  app.el('tx-ref').value = ''; // the suggested reference too
  assert(!shown(app, 'details-errors'), `${rt}: no summary before Generate`);
  assert.strictEqual(app.generate(), '', rt);

  const errs = fieldErrors(app);
  assert(!errs.includes('Required.'), rt);
  assert.deepStrictEqual([...errs].sort(), REQUIRED[rt].map(id => NAMED[id]).sort(), `${rt}: one named message per empty field`);

  assert(shown(app, 'details-errors'), `${rt}: summary shown`);
  assert(new RegExp(`<h4>Fix ${REQUIRED[rt].length} fields before generating</h4>`).test(app.el('details-errors').innerHTML), app.el('details-errors').innerHTML);
  assert.deepStrictEqual(links(app), REQUIRED[rt].map(id => ({ href: id, jump: id, text: NAMED[id] })), `${rt}: every bad field, in form order, each with its link`);
  assert(REQUIRED[rt].every(id => new RegExp(`id="${id}"`).test(html)), `${rt}: every link targets a field on the page`);

  // a link scrolls to its field and focuses it
  for (const id of REQUIRED[rt]) {
    let focused = 0, scrolled = 0;
    app.el(id).focus = () => { focused++; };
    app.el(id).scrollIntoView = () => { scrolled++; };
    assert.strictEqual(app.run(`jumpToField('${id}')`), false, 'the click is handled: no second jump by the browser');
    assert.deepStrictEqual([focused, scrolled], [1, 1], `${rt} ${id}`);
  }

  // fixed: the summary goes
  app.setDetails();
  assert(app.generate(), `${rt}: generates once the details are in`);
  assert(!shown(app, 'details-errors') && app.el('details-errors').innerHTML === '', `${rt}: summary cleared on success`);
}
{ // one bad field: singular heading; format errors are listed with the same words as under the field, escaped
  const app = open('T5018');
  app.setDetails({ 'py-bn': '987654321RP0001', 'tx-email': 'not-an-email' });
  assert.strictEqual(app.generate(), '');
  assert.deepStrictEqual(links(app).map(l => l.href), ['tx-email', 'py-bn']);
  assert.deepStrictEqual(links(app).map(l => l.text), fieldErrors(app));
  assert(/<h4>Fix 2 fields before generating<\/h4>/.test(app.el('details-errors').innerHTML));
  app.setDetails({ 'tx-email': 'not-an-email' });
  app.generate();
  assert(/<h4>Fix 1 field before generating<\/h4>/.test(app.el('details-errors').innerHTML));
  app.run("fieldError('tx-name', 'a <b> & c'); renderDetailErrors()");
  assert(app.el('details-errors').innerHTML.includes('a &lt;b&gt; &amp; c'));
}
{ // the summary also clears when the return type changes, and on Start fresh
  for (const clear of ["document.getElementById('return-type').value = 'T4'; onReturnTypeChange('dropdown')", 'clearFilingDetails()']) {
    const app = open('T5018');
    assert.strictEqual(app.generate(), '');
    assert(shown(app, 'details-errors'));
    app.run(clear);
    assert(!shown(app, 'details-errors') && app.el('details-errors').innerHTML === '', clear);
  }
}
{ // row errors (not Step 3 fields) stay in the box above Generate; no field summary for them
  const app = createApp({ returnType: 'T4' });
  app.loadFile('t4.csv', Buffer.from('Last Name,First Name,SIN,Box 14 - Employment Income\r\nDoe,John,123,100\r\n'));
  app.setDetails();
  assert.strictEqual(app.generate(), '');
  assert(!shown(app, 'details-errors'));
  assert(shown(app, 'generate-errors'));
}
{ // the markup: an alert at the top of Step 3
  const step3 = html.slice(html.indexOf('id="step-3"'), html.indexOf('id="step-4"'));
  assert(/<h3>Filing Details<\/h3>\s*<div id="details-errors" class="errors-box details-errors hidden" role="alert"><\/div>/.test(step3), 'summary box right under the Step 3 heading');
}

// ---- privacy.html says what is saved ----
{
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  const savedList = privacy.slice(privacy.indexOf('What is saved:'), privacy.indexOf('When those details are restored'));
  assert(/T5018 fiscal-period end date/.test(savedList), 'the saved list names the T5018 fiscal-period end date');
  const notSaved = /<p>What is not saved in localStorage:.*?<\/p>/.exec(privacy)[0];
  assert(!/fiscal/i.test(notSaved), notSaved);
  assert(/the spreadsheet, the generated XML, the taxation year, and the report type/.test(notSaved), notSaved);
  assert(privacy.includes('Last updated: 18 November 2026'));
}

// ---- sample (demo) values are still never saved, the fiscal period end included ----
(async () => {
  const store = {};
  const fetch = url => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(fs.readFileSync(path.join(ROOT, url))) });
  const app = createApp({ returnType: 'T5018', withStorage: store, fetch });
  await app.run("loadSample('T5018', 'home')");
  assert.deepStrictEqual(['day', 'month'].map(p => app.el(`t5018-fiscal-${p}`).value), ['31', '12'], 'demo values are on screen');
  app.run('saveFilingDetails()');
  for (const k of ['t5018-fiscal-day', 't5018-fiscal-month', 't5018-fiscal-year', 'py-bn', 'tx-name'])
    assert(!(k in JSON.parse(store.taxxml_filing_details)), `${k} (demo or default) is not saved`);
  console.log('filing-details.test.js: all passed');
})();
