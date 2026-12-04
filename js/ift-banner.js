// IFT closure banner (Dec 23 2026 - Jan 10 2027): shown until IFT reopens Jan 11 2027 00:00, visitor's local time
// (same convention as targetSchema). Without JS the banner stays visible.
function iftBannerShown(now = new Date()) {
  return now < new Date(2027, 0, 11);
}
if (typeof document !== 'undefined' && !iftBannerShown()) {
  const b = document.getElementById('ift-closed-banner');
  if (b) b.hidden = true;
}
if (typeof module !== 'undefined') module.exports = { iftBannerShown };
