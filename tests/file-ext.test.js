// file_parse_error carries file_ext: the file's extension from a fixed list, else 'other' or 'none'. Never the file name.
const assert = require('assert');
const { createApp } = require('./harness');

const ALLOWED = ['pdf', 'xml', 'doc', 'docx', 'rtf', 'txt', 'pages', 'key', 'zip', 'json', 'html', 'png', 'jpg', 'jpeg',
                 'csv', 'tsv', 'xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'numbers'];
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');

function errorsFor(name, bytes = PDF, tweak) {
  const events = [];
  const app = createApp({ gtag: (c, n, p) => events.push([n, JSON.parse(JSON.stringify(p))]) });
  app.ctx.taxxmlReport = { crash: () => {} };
  if (tweak) tweak(app);
  app.loadFile(name, bytes);
  const errs = events.filter(e => e[0] === 'file_parse_error').map(e => e[1]);
  const all = JSON.stringify(events);
  assert(!all.includes('secret-payroll'), `${name}: the file name never reaches GA4: ${all}`);
  assert(!/"source"/.test(all), 'no parameter named source');
  return errs;
}
const extOf = (name, bytes, tweak) => {
  const errs = errorsFor(name, bytes, tweak);
  assert.strictEqual(errs.length, 1, `${name}: one file_parse_error`);
  return errs[0].file_ext;
};

// allowlisted extensions pass through, in lower case
for (const ext of ALLOWED) {
  assert.strictEqual(extOf(`secret-payroll.${ext}`), ext, ext);
  assert.strictEqual(extOf(`secret-payroll.${ext.toUpperCase()}`), ext, `${ext} upper case`);
}
assert.strictEqual(extOf('.PDF'), 'pdf');
assert.strictEqual(extOf('secret-payroll.2026.Pdf'), 'pdf');

// anything else is 'other', and the raw extension never leaves
for (const name of ['secret-payroll.exe', 'secret-payroll.backup2026', 'secret-payroll.jsmith', 'secret-payroll.csv.gz']) {
  const errs = errorsFor(name);
  assert.strictEqual(errs[0].file_ext, 'other', name);
  const raw = name.split('.').pop();
  assert(!JSON.stringify(errs).includes(raw), `${name}: raw extension not sent`);
}

// no extension at all
for (const name of ['secret-payroll', 'secret-payroll.', 'file']) assert.strictEqual(extOf(name), 'none', name);

// every error category carries it
assert.deepStrictEqual(errorsFor('secret-payroll.csv', Buffer.from('Last Name,SIN\r\n')),
  [{ return_type: 'T4', error_category: 'no_data_rows', file_ext: 'csv' }]);
assert.deepStrictEqual(errorsFor('secret-payroll.xlsx', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(50, 1)])),
  [{ return_type: 'T4', error_category: 'read_error', file_ext: 'xlsx' }]);
assert.deepStrictEqual(errorsFor('secret-payroll.ods', Buffer.from('x'), app => {
  app.ctx.FileReader = class { readAsArrayBuffer() { this.onerror({ target: this }); } };
}), [{ return_type: 'T4', error_category: 'read_error', file_ext: 'ods' }]);
assert.deepStrictEqual(errorsFor('secret-payroll.Numbers', Buffer.from('x')),
  [{ return_type: 'T4', error_category: 'unsupported_type', file_ext: 'numbers' }]);
assert.deepStrictEqual(errorsFor('secret-payroll.xls', PDF), [{ return_type: 'T4', error_category: 'unsupported_type', file_ext: 'xls' }]);

console.log('file-ext.test.js: all passed');
