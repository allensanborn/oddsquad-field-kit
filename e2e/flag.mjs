/* Proves the feature flag is honest: a guest who never turns PODs on must
   not download the POD bundle. The whole justification for shipping this
   in the same site as the party app is that it costs nothing when unused.

   Serve the kit on 8899 first.
*/
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:'new', args:['--no-sandbox']});

async function run(label, url) {
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage();
  const fetched = [];
  p.on('request', r => fetched.push(r.url()));
  await p.goto(url, {waitUntil:'networkidle2'});
  await p.type('#recruit-name','Ruby'); await p.click('#btn-swearin');
  await p.waitForSelector('#overlay-close',{visible:true}); await p.click('#overlay-close');
  // Walk every screen, which is everything a guest can do without going live.
  for (const t of ['hq','gadgets','tube','squad','badge']) {
    await p.evaluate(tab => document.querySelector(`.tab[data-goto="${tab}"]`).click(), t);
  }
  await p.evaluate(()=>document.querySelectorAll('.case-row')[0].click());
  await new Promise(r=>setTimeout(r,500));
  const pod = fetched.filter(u=>/pod-pkg|badges\.js/.test(u));
  const bundle = fetched.filter(u=>/pod-pkg/.test(u));
  const credVisible = await p.evaluate(()=>!document.getElementById('badge-cred').hidden);
  console.log(`${label}`);
  console.log(`   requests mentioning pod: ${pod.map(u=>u.split('/').pop()).join(', ') || 'none'}`);
  console.log(`   POD bundle downloaded:   ${bundle.length ? 'YES  ← unexpected' : 'no'}`);
  console.log(`   credential row visible:  ${credVisible}`);
  await ctx.close();
  return bundle.length;
}

const off = await run('flag OFF (default)', 'http://localhost:8899/');
const on  = await run('flag ON  (?pod=1)',  'http://localhost:8899/?pod=1');
await b.close();
console.log(off === 0 ? '\nPASS: guests who never opt in pay nothing' : '\nFAIL: bundle fetched with flag off');
process.exit(off === 0 ? 0 : 1);
