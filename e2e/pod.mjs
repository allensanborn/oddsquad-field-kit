/* Signed badges, end to end, over the real gossip channel.
 *
 * Agent A hosts (and so becomes Ms. O), agent B scans in. A issues badges;
 * B must end up holding one that verifies. Then B is handed a forgery
 * signed by a key that is not Ms. O's, and must reject it.
 *
 * Serve the kit on 8899 first. SITE=… to run against the deployed site.
 */
import puppeteer from 'puppeteer-core';

const SITE = process.env.SITE || 'http://localhost:8899/';
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new', args: ['--no-sandbox'],
});

let bad = 0;
const fail = (m) => { console.log('FAIL: ' + m); bad = 1; };
const pass = (m) => console.log('   ' + m);

async function agent(name, url) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`  [${name}] ${String(e).slice(0, 200)}`));
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.type('#recruit-name', name);
  await page.click('#btn-swearin');
  await page.waitForSelector('#overlay-close', { visible: true });
  await page.click('#overlay-close');
  return page;
}

try {
  console.log('\n1. Two agents, both with the POD flag on');
  const A = await agent('Ruby', SITE + '?pod=1');
  const B = await agent('Sam', SITE + '?pod=1');
  const badgeA = await A.evaluate(() => window.__oddsquad.state.badge);
  const badgeB = await B.evaluate(() => window.__oddsquad.state.badge);

  for (const [who, page] of [['A', A], ['B', B]]) {
    const on = await page.evaluate(() => window.__oddsquad.badges.enabled());
    if (!on) fail(`${who} did not pick up the flag`);
  }
  pass(`A=${badgeA}  B=${badgeB}, flag on for both`);

  console.log('\n2. A opens a channel and becomes Ms. O');
  await A.evaluate(() => document.querySelector('.tab[data-goto="squad"]').click());
  await A.evaluate(() => document.getElementById('btn-open-live').click());
  await A.evaluate(() => document.getElementById('btn-live-host').click());
  await A.waitForFunction(
    () => document.getElementById('live-invite')?.value?.includes('#squad='),
    { timeout: 90000 });

  const invite = await A.$eval('#live-invite', (el) => el.value);
  if (!invite.includes('&iss=')) fail('the invite does not carry an issuer key');
  const issuerPub = decodeURIComponent(invite.split('&iss=')[1]);
  pass(`invite carries issuer key ${issuerPub.slice(0, 20)}…`);

  console.log('\n3. B joins through that invite');
  await B.goto(invite, { waitUntil: 'networkidle2' });
  const pinned = await B.evaluate(() => window.__oddsquad.badges.expectedIssuer());
  if (pinned !== issuerPub) fail(`B pinned ${pinned}, expected ${issuerPub}`);
  pass('B pinned Ms. O as the expected issuer');

  await B.evaluate(() => document.querySelector('.tab[data-goto="squad"]').click());
  await B.evaluate(() => document.getElementById('btn-open-live').click());
  await B.evaluate(() => document.getElementById('btn-live-join').click());
  await B.waitForFunction(() => /agent(s)? on the channel/.test(
    document.getElementById('live-status-text')?.textContent || ''), { timeout: 90000 });
  pass('B is on the channel');

  console.log('\n4. Ms. O issues badges; B should end up holding a verified one');
  // Nudge a roster broadcast so A learns B exists and issues for them.
  await B.evaluate(() => document.getElementById('btn-roster-copy').click());

  const held = await B.waitForFunction((badge) => {
    const b = window.__oddsquad.badges.badgeFor(badge);
    return b ? b : false;
  }, { timeout: 60000, polling: 500 }, badgeB).then((h) => h.jsonValue()).catch(() => null);

  if (!held) fail('B never received a verified badge for itself');
  else pass(`B holds: badge ${held.badge}, ${held.rank}, ${held.cases} cases, ` +
            `precinct ${held.precinct}`);

  const verifiedA = await B.evaluate((b) => window.__oddsquad.badges.isVerified(b), badgeA);
  if (!verifiedA) fail("B did not verify A's badge");
  else pass("B also verified A's badge");

  console.log('\n5. B is handed a forgery signed by someone who is not Ms. O');
  const forgeryRejected = await B.evaluate(async (fields) => {
    const pod = await import('./pod-pkg/oddsquad_pod.js');
    const cheater = pod.newIssuerKey();
    const forged = pod.issueBadge(cheater, { ...fields, rank: 'Director of Precinct 13579' });

    // Internally valid, so this is a real test of issuer pinning.
    const unpinned = pod.verifyBadge(forged);
    const accepted = window.__oddsquad.badges.accept(forged);
    return {
      internallyValid: unpinned.ok,
      accepted: !!(accepted && accepted.ok),
      reason: accepted && accepted.reason,
    };
  }, { precinct: '13579', badge: badgeB, codename: 'Olympia', cases: 11, portrait: -1 });

  if (!forgeryRejected.internallyValid) {
    fail('the forgery was not even internally valid, so this proves nothing');
  } else if (forgeryRejected.accepted) {
    fail('a self-signed Director badge was ACCEPTED');
  } else {
    pass(`forgery rejected: ${forgeryRejected.reason}`);
  }

  const stillHeld = await B.evaluate((b) => window.__oddsquad.badges.badgeFor(b), badgeB);
  if (stillHeld && stillHeld.rank === 'Director of Precinct 13579') {
    fail('the forgery overwrote the real badge anyway');
  } else {
    pass(`B still holds the genuine badge (${stillHeld ? stillHeld.rank : 'none'})`);
  }

  console.log('\n6. The roster shows who is verified');
  const rows = await B.evaluate(() => Array.from(document.querySelectorAll('.roster-row'))
    .map((r) => ({
      who: r.querySelector('.roster-name').textContent,
      verified: !!r.querySelector('.roster-verified'),
    })));
  rows.forEach((r) => console.log(`   ${r.verified ? '✓' : ' '} ${r.who}`));
  if (!rows.length || !rows.every((r) => r.verified)) fail('not every agent shows as verified');

  if (!bad) console.log('\nPASS: Ms. O issues, everyone verifies, forgeries bounce');
} catch (e) {
  fail(String(e).slice(0, 400));
} finally {
  await browser.close();
}
process.exit(bad);
