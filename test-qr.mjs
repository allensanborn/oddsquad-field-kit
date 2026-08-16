/* Verifies the QR encoder by DECODING what it draws, using the browser's
   own BarcodeDetector. A QR encoder that only agrees with itself is
   worthless — the thing that matters is whether a phone camera can read it.

   Run: node test-qr.mjs   (needs Chrome and `npm install` in e2e/)
*/

import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const qrSource = readFileSync(new URL('./qr.js', import.meta.url), 'utf8');

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new', args: ['--no-sandbox'],
});
const page = await browser.newPage();
await page.goto('https://example.com');          // any real origin will do
await page.evaluate(qrSource);

const supported = await page.evaluate(async () =>
  'BarcodeDetector' in window &&
  (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code'));

if (!supported) {
  console.error('This Chrome cannot decode QR codes, so the encoder is unverified.');
  process.exit(1);
}

let checks = 0, failed = 0;

async function roundTrip(label, text, opts) {
  const result = await page.evaluate(async (text, opts) => {
    const canvas = document.createElement('canvas');
    let info;
    try { info = window.OS_QR.draw(canvas, text, opts); }
    catch (e) { return { error: String(e) }; }

    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const bitmap = await createImageBitmap(blob);
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const found = await detector.detect(bitmap);
    return {
      version: info.version,
      mask: info.mask,
      size: info.size,
      px: canvas.width,
      decoded: found.length ? found[0].rawValue : null,
      count: found.length,
    };
  }, text, opts || {});

  checks++;
  if (result.error) {
    failed++;
    console.log(`  FAIL  ${label}\n        threw: ${result.error}`);
    return;
  }
  if (result.decoded !== text) {
    failed++;
    console.log(`  FAIL  ${label}` +
      `\n        v${result.version} mask ${result.mask}, ${result.count} codes found` +
      `\n        wanted: ${JSON.stringify(text.slice(0, 70))}` +
      `\n        got:    ${JSON.stringify((result.decoded || '').slice(0, 70))}`);
    return;
  }
  console.log(`  ok    ${label} (v${result.version}, mask ${result.mask}, ${result.px}px)`);
}

console.log('\nQR round-trips through the browser decoder');

await roundTrip('short text', 'ODD SQUAD');
await roundTrip('a plain URL', 'https://allensanborn.github.io/oddsquad-field-kit/');
await roundTrip('digits only', '13579135791357913579');
await roundTrip('non-ascii', 'Agent Zoë — Précinct 13579 ✓');

// The real payload: an invite link carrying an iroh ticket.
const ticket = 'squad' + 'abcdefghijklmnopqrstuvwxyz234567'.repeat(4) + 'aeiou';
const invite = 'https://allensanborn.github.io/oddsquad-field-kit/#squad=' + ticket;
await roundTrip(`a real invite link (${invite.length} chars)`, invite);

// Every version boundary this encoder claims to support.
for (const v of [1, 5, 9, 10, 11, 15]) {
  const cap = await page.evaluate((v) => window.OS_QR.byteCapacity(v), v);
  await roundTrip(`exactly fills v${v} (${cap} bytes)`, 'A'.repeat(cap));
}

// Sizes around the 8/16-bit length-field boundary between v9 and v10.
for (const n of [150, 200, 213, 214, 250, 251, 252, 300]) {
  await roundTrip(`${n} bytes`, 'x'.repeat(n));
}

console.log('\nlimits');
const tooBig = await page.evaluate(() => {
  try {
    window.OS_QR.draw(document.createElement('canvas'), 'z'.repeat(window.OS_QR.MAX_BYTES + 1));
    return 'accepted';
  } catch (e) { return String(e.message || e); }
});
checks++;
if (/exceeds/.test(tooBig)) console.log('  ok    oversized input is refused, not silently truncated');
else { failed++; console.log(`  FAIL  oversized input: ${tooBig}`); }

await browser.close();

console.log(`\n${checks - failed}/${checks} QR checks passed\n`);
process.exit(failed ? 1 : 0);
