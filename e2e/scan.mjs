/* End to end, the way the party actually works:
   A opens a channel and renders a QR. B *decodes that QR image* with a real
   barcode reader, navigates to whatever it says, joins, and receives A's
   roster over gossip. No copy-paste anywhere. */
import puppeteer from 'puppeteer-core';

const SITE = process.env.SITE || 'http://localhost:8899/';
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new', args: ['--no-sandbox'],
});

async function agent(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${name}] ${String(e).slice(0, 200)}`));
  await page.goto(SITE, { waitUntil: 'networkidle2' });
  await page.type('#recruit-name', name);
  await page.click('#btn-swearin');
  await page.waitForSelector('#overlay-close', { visible: true });
  await page.click('#overlay-close');
  return page;
}

let bad = 0;
const fail = (m) => { console.log('FAIL: ' + m); bad = 1; };

try {
  const A = await agent('Ruby');
  const B = await agent('Sam');
  const badgeA = await A.evaluate(() => window.__oddsquad.state.badge);
  console.log(`\n1. Agent A (badge ${badgeA}) opens a tube channel`);

  await A.evaluate(() => document.querySelector('.tab[data-goto="squad"]').click());
  await A.evaluate(() => document.getElementById('btn-open-live').click());
  await A.evaluate(() => document.getElementById('btn-live-host').click());
  // Wait on the invite actually existing. A canvas that has never been
  // drawn to still reports width 300, so "width > 0" races.
  await A.waitForFunction(
    () => document.getElementById('live-invite')?.value?.includes('#squad='),
    { timeout: 90000 });
  await A.waitForFunction(() => {
    const c = document.getElementById('live-qr');
    if (!c || c.hidden) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
    return false;
  }, { timeout: 30000 });
  console.log('   QR rendered on A’s screen');

  console.log('\n2. Agent B reads that QR off A’s screen with a camera-grade decoder');
  const png = await A.evaluate(() =>
    document.getElementById('live-qr').toDataURL('image/png'));

  const scanned = await B.evaluate(async (dataUrl) => {
    const res = await fetch(dataUrl);
    const bitmap = await createImageBitmap(await res.blob());
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    const found = await det.detect(bitmap);
    return found.length ? found[0].rawValue : null;
  }, png);

  if (!scanned) { fail('B could not read the QR at all'); throw new Error('unreadable'); }
  console.log(`   decoded: ${scanned.slice(0, 62)}… (${scanned.length} chars)`);

  console.log('\n3. B follows the scanned link and joins');
  await B.goto(scanned, { waitUntil: 'networkidle2' });
  const prefilled = await B.$eval('#live-ticket-in', (el) => el.value.length);
  if (!prefilled) fail('the scanned link did not prefill the ticket');
  await B.evaluate(() => document.querySelector('.tab[data-goto="squad"]').click());
  await B.evaluate(() => document.getElementById('btn-open-live').click());
  await B.evaluate(() => document.getElementById('btn-live-join').click());

  await B.waitForFunction(() => /agent(s)? on the channel/.test(
    document.getElementById('live-status-text')?.textContent || ''), { timeout: 90000 });
  console.log(`   B: ${await B.$eval('#live-status-text', (e) => e.textContent)}`);
  console.log(`   A: ${await A.$eval('#live-status-text', (e) => e.textContent)}`);

  console.log('\n4. A closes three cases; B should see them appear');
  await A.evaluate(() => {
    const k = window.__oddsquad;
    k.state.closed = ['c1', 'c2', 'c3'];
    k.save();
  });
  await A.evaluate(() => document.getElementById('btn-roster-copy').click());

  const seen = await B.waitForFunction((badge) => {
    const r = window.__oddsquad.roster;
    return r[badge] ? r[badge].mask : false;
  }, { timeout: 60000, polling: 500 }, badgeA).then((h) => h.jsonValue()).catch(() => null);

  if (seen !== 7) fail(`B saw mask ${seen}, expected 7`);
  else console.log('   B received A’s progress: 3 cases');

  console.log('\n5. Does B’s roster actually name who is present?');
  const roster = await B.evaluate(() => {
    return Array.from(document.querySelectorAll('.roster-row')).map((row) => ({
      who: row.querySelector('.roster-name').textContent,
      badge: row.querySelector('.roster-badge').textContent,
      score: row.querySelector('.roster-score').textContent,
      hasPortrait: (() => {
        const c = row.querySelector('.roster-avatar');
        const ctx = c.getContext('2d');
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
        return false;
      })(),
    }));
  });
  roster.forEach((r) => console.log(
    `   ${r.hasPortrait ? '[portrait]' : '[BLANK!]  '} ${r.who}  ${r.badge}  ${r.score}`));

  if (roster.length !== 2) fail(`roster shows ${roster.length} agents, expected 2`);
  if (!roster.every((r) => r.hasPortrait)) fail('an agent has a blank portrait');
  if (!roster.every((r) => /Agent \w/.test(r.who))) fail('an agent has no codename');

  if (!bad) console.log('\nPASS: scan a QR, join the squad, see who is there');
} catch (e) {
  fail(String(e).slice(0, 300));
} finally {
  await browser.close();
}
process.exit(bad);
