// Dec 2026 audit: every page pins CDN scripts with SRI, sets the footer year in JS, and shows the T4 2027V2 label.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./harness');

const PAGES = ['index.html', 't4-xml-generator.html', 'nr4-xml-generator.html', 't5018-xml-generator.html', 't1204-xml-generator.html',
  'cra-xml-samples.html', 'guides/index.html', 'privacy.html', 'terms.html'];
const YEAR = '&copy; <span data-year>2026</span> TaxXML.ca.';
const YEAR_JS = "<script>document.querySelectorAll('[data-year]').forEach(e => e.textContent = new Date().getFullYear());</script>";

for (const page of PAGES) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  for (const tag of html.match(/<script\b[^>]*\bsrc="https?:[^"]*"[^>]*>/g) || []) {
    assert(!/@latest/.test(tag), `${page}: unpinned CDN script ${tag}`);
    assert(/\bintegrity="sha(256|384|512)-[A-Za-z0-9+/=]+"/.test(tag), `${page}: CDN script without integrity ${tag}`);
    assert(/\bcrossorigin="anonymous"/.test(tag), `${page}: CDN script without crossorigin ${tag}`);
  }
  const footer = (html.match(/<div class="footer-bottom">[\s\S]*?<\/div>/) || [])[0];
  assert(footer && footer.includes(YEAR), `${page}: footer year element`);
  assert(html.includes(YEAR_JS), `${page}: footer year script`);
  assert(!html.includes('T4 2027V1'), `${page}: says T4 2027V1 (CRA lists 2027V2)`);
}
console.log(`pages-audit: ${PAGES.length} pages ok`);
