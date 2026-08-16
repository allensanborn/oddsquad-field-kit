/* The offline story, end to end.
 *
 * iroh cannot help here: browsers cannot send UDP, so browser iroh is
 * relay-only, and the relays live on the internet. With no signal there is
 * no connection — verified below, where tapping the tube network has to
 * give up quickly rather than hang.
 *
 * What DOES work offline is a camera. One phone shows its roster as a QR
 * containing a link; the other phone's own camera app opens it and the
 * roster merges. Both phones offline throughout.
 *
 * Serve the kit on 8899 first.
 */
/* Two phones, both with the network cut, syncing rosters by camera.
   This is the offline story end to end: no relay, no internet, no signal. */
import puppeteer from 'puppeteer-core';

const b = await puppeteer.launch({
  executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless:'new', args:['--no-sandbox'],
});
let bad = 0;
const fail = m => { console.log('FAIL: ' + m); bad = 1; };

async function agent(name, closed) {
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log(`  [${name}] ${String(e).slice(0,160)}`));
  await p.goto('http://localhost:8899/', {waitUntil:'networkidle2'});
  await p.type('#recruit-name', name); await p.click('#btn-swearin');
  await p.waitForSelector('#overlay-close',{visible:true}); await p.click('#overlay-close');
  if (closed) await p.evaluate(c => { const k=window.__oddsquad; k.state.closed=c; k.save(); }, closed);
  return p;
}

async function goOffline(p) {
  const cdp = await p.target().createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',
    {offline:true, latency:0, downloadThroughput:-1, uploadThroughput:-1});
  await p.evaluate(()=>Object.defineProperty(navigator,'onLine',{get:()=>false}));
  return cdp;
}

try {
  console.log('\n1. Two agents with progress, both taken offline');
  const A = await agent('Ruby', ['c1','c2','c3','c4','c5']);
  const B = await agent('Sam',  ['c1','c2']);
  const badgeA = await A.evaluate(()=>window.__oddsquad.state.badge);
  const badgeB = await B.evaluate(()=>window.__oddsquad.state.badge);
  await goOffline(A); await goOffline(B);
  console.log(`   A=${badgeA} (5 cases), B=${badgeB} (2 cases), both offline`);

  console.log('\n2. Tapping the tube network should now fail FAST, not hang');
  const t0 = Date.now();
  await A.evaluate(()=>{
    document.querySelector('.tab[data-goto="squad"]').click();
    document.getElementById('btn-open-live').click();
    document.getElementById('btn-live-host').click();
  });
  await A.waitForFunction(
    ()=>/No signal|no signal/.test(document.getElementById('live-status-text')?.textContent||''),
    {timeout:30000}).catch(()=>fail('never reported being offline'));
  const took = Date.now()-t0;
  console.log(`   "${await A.$eval('#live-status-text',e=>e.textContent)}"`);
  console.log(`   took ${took}ms`);
  if (took > 5000) fail(`took ${took}ms to admit it is offline`);

  console.log('\n3. A shows the roster as a code');
  await A.evaluate(()=>{
    document.getElementById('btn-open-share').click();
    document.getElementById('btn-roster-qr').click();
  });
  await A.waitForFunction(()=>{
    const c=document.getElementById('roster-qr');
    if(!c||c.width===0) return false;
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    for(let i=3;i<d.length;i+=4) if(d[i]>0) return true;
    return false;
  },{timeout:15000}).catch(()=>fail('no roster QR rendered'));
  const png = await A.evaluate(()=>document.getElementById('roster-qr').toDataURL('image/png'));
  console.log('   roster code rendered');

  console.log('\n4. B reads it with a camera-grade decoder, still offline');
  const scanned = await B.evaluate(async dataUrl => {
    const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const found = await new window.BarcodeDetector({formats:['qr_code']}).detect(bmp);
    return found.length ? found[0].rawValue : null;
  }, png);
  if (!scanned) { fail('B could not read the roster code'); throw new Error('unreadable'); }
  console.log(`   decoded ${scanned.length} chars: ${scanned.slice(0,58)}…`);

  console.log('\n5. B follows it — offline — and merges');
  await B.goto(scanned, {waitUntil:'domcontentloaded'});
  const merged = await B.evaluate(bA => {
    const r = window.__oddsquad.roster;
    return r[bA] ? window.OS_SYNC.countBits(r[bA].mask) : -1;
  }, badgeA);
  if (merged !== 5) fail(`B sees ${merged} cases for A, expected 5`);
  else console.log(`   B now sees A with ${merged} cases closed`);

  const rows = await B.evaluate(()=>Array.from(document.querySelectorAll('.roster-row'))
    .map(r=>`${r.querySelector('.roster-name').textContent} ${r.querySelector('.roster-score').textContent}`));
  rows.forEach(r=>console.log(`   ${r}`));
  if (rows.length !== 2) fail(`roster shows ${rows.length} agents, expected 2`);

  if (!bad) console.log('\nPASS: rosters sync by camera with both phones offline');
} catch(e) { fail(String(e).slice(0,300)); } finally { await b.close(); }
process.exit(bad);
