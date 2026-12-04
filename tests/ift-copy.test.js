// Dec 4 2026 copy: footer IFT link goes to CRA's filing page, IFT closure banner on the home + generator pages
// (hidden from Jan 11 2027, local time), and the home FAQ "Only NR4 output differs" wording.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const count = (s, sub) => s.split(sub).length - 1;

const LOGIN = 'https://www.canada.ca/en/revenue-agency/services/e-services/cra-login-services.html';
const FILE = 'https://www.canada.ca/en/revenue-agency/services/e-services/filing-information-returns-electronically-t4-t5-other-types-returns-overview/filing-information-returns-electronically-t4-t5-other-types-returns-file.html';
const WHATS_NEW = 'https://www.canada.ca/en/revenue-agency/services/e-services/filing-information-returns-electronically-t4-t5-other-types-returns-overview/whats-new-2027.html';
const BANNER_TEXT = 'CRA Internet File Transfer (IFT) is closed from December 23, 2026 to January 10, 2027. It reopens January 11, 2027.';
const text = html => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

const BANNER_PAGES = ['index.html', 't4-xml-generator.html', 'nr4-xml-generator.html', 't5018-xml-generator.html', 't1204-xml-generator.html'];
const OTHER_PAGES = ['privacy.html', 'terms.html', 'guides/index.html', 'cra-xml-samples.html'];

// ---- footer IFT link: new filing URL, same text, every page ----
for (const page of [...BANNER_PAGES, ...OTHER_PAGES]) {
  const html = read(page);
  const links = html.match(/<a\b[^>]*class="footer-ift"[^>]*>[\s\S]*?<\/a>/g) || [];
  assert.strictEqual(links.length, 1, `${page}: one footer-ift link`);
  assert(links[0].includes(`href="${FILE}"`), `${page}: footer-ift href is the filing page`);
  assert(links[0].includes('Submit to CRA (IFT)'), `${page}: footer-ift text`);
}

// ---- banner: exactly once on the home + generator pages, with the source link; absent elsewhere ----
for (const page of BANNER_PAGES) {
  const html = read(page);
  assert.strictEqual(count(html, 'id="ift-closed-banner"'), 1, `${page}: one banner element`);
  const banner = html.match(/<p id="ift-closed-banner"[\s\S]*?<\/p>/)[0];
  assert.strictEqual(count(text(html), BANNER_TEXT), 1, `${page}: banner text exactly once`);
  assert(text(banner).includes(BANNER_TEXT), `${page}: banner text is in the banner`);
  assert(banner.includes(`href="${WHATS_NEW}"`), `${page}: banner links CRA's What's new for 2027`);
  assert(!/\bhidden\b/.test(banner.match(/<p[^>]*>/)[0]), `${page}: banner visible without JS`);
  assert.strictEqual(count(html, 'ift-banner.js"></script>'), 1, `${page}: banner script loaded once`);
}
for (const page of OTHER_PAGES) {
  const html = read(page);
  assert(!html.includes('ift-closed-banner'), `${page}: no banner`);
  assert(!text(html).includes(BANNER_TEXT), `${page}: no banner text`);
}

// ---- banner hide/show: local time, like targetSchema ----
const { iftBannerShown } = require('../js/ift-banner.js');
const d = s => new Date(s);
for (const [now, shown] of [
  ['2026-12-04T12:00', true], ['2026-12-22T12:00', true], ['2026-12-23T00:00', true],
  ['2027-01-10T23:59', true], ['2027-01-11T00:00', false], ['2027-02-15T12:00', false],
]) assert.strictEqual(iftBannerShown(d(now)), shown, now);

// ---- index.html: download hint and IFT FAQ keep the IFT login URL ----
{
  const html = read('index.html');
  assert(/<p class="download-hint">[^\n]*href="https:\/\/www\.canada\.ca\/en\/revenue-agency\/services\/e-services\/cra-login-services\.html"/.test(html), 'download hint keeps IFT login URL');
  const faq = html.match(/<summary>How do I submit the XML to CRA\?<\/summary>\s*<p>[\s\S]*?<\/p>/)[0];
  assert(faq.includes(`href="${LOGIN}"`), 'submit FAQ keeps IFT login URL');

  // ---- home FAQ wording ----
  assert(html.includes("Only NR4 output differs: 2027 NR4 slips carry the recipient's Canadian tax identification number (Box 13)."), 'new NR4 FAQ sentence');
  assert(!html.includes('Only NR4 differs between the two:'), 'old NR4 FAQ sentence gone');
}

console.log('ift-copy: all passed');
