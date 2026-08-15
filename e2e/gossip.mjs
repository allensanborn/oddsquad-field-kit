/* Two real browsers, one gossip topic, over n0's public relays.
   Phone A closes a case; assert it shows up on phone B's roster. */

import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SITE = 'http://localhost:8899/';

const log = (...a) => console.log(...a);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--use-mock-keychain'],
});

async function newAgent(name) {
  // Each agent needs its own storage partition, or the second one loads the
  // first one's localStorage and is already sworn in.
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('console', (m) => {
    const t = m.text();
    if (/panic|error|warn|relay|gossip|websocket/i.test(t)) log(`  [${name}] ${t.slice(0, 240)}`);
  });
  page.on('pageerror', (e) => log(`  [${name} pageerror] ${String(e).slice(0, 300)}`));
  await page.goto(SITE, { waitUntil: 'networkidle2' });
  await page.type('#recruit-name', name);
  await page.click('#btn-swearin');
  await page.waitForSelector('#overlay-close', { visible: true });
  await page.click('#overlay-close');
  const badge = await page.evaluate(() => window.__oddsquad.state.badge);
  log(`  ${name} sworn in as badge ${badge}`);
  return { page, name, badge };
}

function fail(msg) { log('\nFAIL: ' + msg); process.exitCode = 1; }

try {
  log('\n1. swearing in two agents on two separate browser contexts');
  const a = await newAgent('Ruby');
  const b = await newAgent('Sam');

  log('\n2. agent A opens a tube channel (loads wasm, binds endpoint, joins gossip)');
  await a.page.click('.tab[data-goto="squad"]');
  await a.page.evaluate(() => document.getElementById('btn-live-host').click());

  await a.page.waitForFunction(
    () => document.getElementById('live-invite')?.value?.includes('#squad='),
    { timeout: 90000 });
  const invite = await a.page.$eval('#live-invite', (el) => el.value);
  const ticket = invite.split('#squad=')[1];
  log(`  ticket: ${ticket.slice(0, 44)}… (${ticket.length} chars)`);

  const statusA = await a.page.$eval('#live-status-text', (el) => el.textContent);
  log(`  A status: ${statusA}`);

  log('\n3. agent B joins the same channel from the ticket');
  await b.page.click('.tab[data-goto="squad"]');
  await b.page.evaluate((t) => {
    document.getElementById('live-ticket-in').value = t;
  }, ticket);
  const probe = await b.page.evaluate(() => ({
    squadVisible: !document.querySelector('[data-screen="squad"]').hidden,
    btn: !!document.getElementById('btn-live-join'),
    val: document.getElementById('live-ticket-in').value.length,
    idleHidden: document.getElementById('live-idle').hidden,
  }));
  log('  pre-click probe: ' + JSON.stringify(probe));
  await b.page.evaluate(() => document.getElementById('btn-live-join').click());
  await new Promise((r) => setTimeout(r, 1500));
  log('  post-click: ' + JSON.stringify(await b.page.evaluate(() => ({
    status: document.getElementById('live-status-text').textContent,
    statusHidden: document.getElementById('live-status').hidden,
    idleHidden: document.getElementById('live-idle').hidden,
  }))));

  log('  waiting for the two endpoints to find each other via the relay…');
  try {
    await b.page.waitForFunction(
      () => /agent(s)? on the channel/.test(
        document.getElementById('live-status-text')?.textContent || ''),
      { timeout: 60000 });
  } catch (e) {
    log(`  timed out. A status: ${await a.page.$eval('#live-status-text', (x) => x.textContent)}`);
    log(`  timed out. B status: ${await b.page.$eval('#live-status-text', (x) => x.textContent)}`);
    log(`  A endpoint: ${await a.page.evaluate(() => window.__liveDebug?.endpointId)}`);
    log(`  B endpoint: ${await b.page.evaluate(() => window.__liveDebug?.endpointId)}`);
    throw e;
  }
  log(`  B status: ${await b.page.$eval('#live-status-text', (e) => e.textContent)}`);
  log(`  A status: ${await a.page.$eval('#live-status-text', (e) => e.textContent)}`);

  log('\n4. agent A closes three cases');
  await a.page.evaluate(() => {
    const k = window.__oddsquad;
    k.state.closed = ['c1', 'c2', 'c3'];
    k.save();
  });
  // Trigger a publish the way the app does after a case closes.
  await a.page.click('.tab[data-goto="hq"]');
  await a.page.click('.tab[data-goto="squad"]');
  await a.page.evaluate(() => {
    // The heartbeat would do this within 20s; nudge it so the test is quick.
    document.getElementById('btn-roster-copy').click();
  });
  await a.page.evaluate(() => window.__oddsquad.exportRoster());

  log('\n5. waiting for B to see A on its roster, delivered over gossip');
  const seen = await b.page.waitForFunction((badge) => {
    const r = window.__oddsquad.roster;
    return r[badge] ? r[badge].mask : false;
  }, { timeout: 60000, polling: 500 }, a.badge).then((h) => h.jsonValue())
    .catch(() => null);

  if (!seen) {
    fail('B never received A\'s roster over gossip');
  } else {
    log(`  B received A's entry, mask=${seen} (${seen.toString(2)}) = ${
      seen.toString(2).split('').filter((c) => c === '1').length} cases`);
    if (seen !== 7) fail(`expected mask 7 (cases 1-3), got ${seen}`);
    else log('\nPASS: gossip delivered the roster between two browsers over n0 relays');
  }

  const rosterB = await b.page.evaluate(() => window.__oddsquad.exportRoster());
  log(`  B's merged roster: ${rosterB}`);
} catch (err) {
  fail(String(err).slice(0, 500));
} finally {
  await browser.close();
}
