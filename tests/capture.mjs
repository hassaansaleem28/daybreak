// Optional local screenshot check. Private pipe to a disposable Linux Brave profile;
// no open debugging port, personal profile, remote navigation or JS from reports.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';

const [size,id,page='brief',port='4173',mode] = process.argv.slice(2);
assert.match(port,/^[1-9]\d{0,4}$/);
assert.ok(Number(port)<=65535 && (!mode || mode==='test'));
const origin=`http://127.0.0.1:${port}`;
assert.ok(['1440x900','1280x720','390x844','320x720'].includes(size));
assert.match(id,/^(shift|verify)-[a-f0-9-]{36}$/);
assert.ok(['brief','activity','evidence','queue'].includes(page));
const [width,height] = size.split('x').map(Number);
const profile = mkdtempSync(join(tmpdir(),'daybreak-render-'));
const browser = spawn('/opt/brave.com/brave/brave',['--headless=new','--remote-debugging-pipe',`--user-data-dir=${profile}`,
  '--disable-background-networking','--no-first-run','--disable-sync','--disable-extensions','about:blank'],{
  stdio:['ignore','ignore','ignore','pipe','pipe'],env:{HOME:profile,PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},timeout:25000});
let serial=0, buffer='', intercept;
const pending = new Map();
browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
  buffer+=chunk;
  const frames=buffer.split('\0');
  buffer=frames.pop();
  for(const frame of frames) {
    const message=JSON.parse(frame);
    if(message.method==='Fetch.requestPaused') void intercept(message.params);
    if(message.id) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  }
});
browser.once('close',()=>rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:150}));
async function command(method,params={},sessionId) {
  const id=++serial;
  const response=new Promise(resolve=>pending.set(id,resolve));
  browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  const {error,result}=await response;
  if(error) throw Error(method+' failed');
  return result;
}
try {
  const {targetId}=await command('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
  const run=(method,params)=>command(method,params,sessionId);
  await run('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await run('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  if(mode==='test') await exercise(run);
  else await capture(run);
} finally { browser.kill('SIGTERM'); }

async function capture(run) {
  const route=page==='queue'?'page=brief':`page=${page}&detail=1`;
  await run('Page.navigate',{url:`${origin}/#id=${id}&${route}`});
  let ready=false;
  for(let i=0;i<100 && !ready;i++) {
    await pause(100);
    const {result}=await run('Runtime.evaluate',{expression:`document.querySelector('#shift')?.value==='${id}' && document.querySelector('#summary')?.textContent.length>0 && document.documentElement.scrollWidth<=innerWidth`});
    ready=result.value;
  }
  assert.equal(ready,true,'Report unavailable or horizontal overflow');
  const shot=await run('Page.captureScreenshot',{format:'png'});
  process.stdout.write(Buffer.from(shot.data,'base64'));
}

// Generated IDs and reports only. Even an unexpected API request must not reach disk.
function fixtures() {
  const ref=(kind,n)=>`${kind}-${String(n).padStart(8,'0')}-0000-4000-8000-000000000000`;
  const at='2025-12-21T06:00:00.000Z', tip='a'.repeat(40), head='b'.repeat(40);
  const review={number:2,ref:ref('gh',2),base:tip,mergeBase:tip,tip,head,at,original:'BLOCKED',
    stale:false,regression:true,versions:['3.25.76','4.6.7'],replay:'completed',proposal:'NOT PROPOSED',
    published:null,ci:'unknown',gate:'unknown',build:'unknown',githubSonar:'unknown',diff:'',fixture:false,
    rows:['orders','importer'].map(service=>({id:'case-0',service,quantity:'missing',expected:service==='orders',
      baseline:service==='orders',candidate:true,proposal:null}))};
  const stale={...review,number:3,ref:ref('gh',3),head:'c'.repeat(40),original:'INCOMPLETE',
    stale:true,regression:false,rows:[],versions:[],replay:'stale'};
  const prior={at,cycle:1,pr:97,stage:'review',outcome:'BLOCKED',input:tip,ref:ref('gh',97)};
  const workerSummary='Cerebras · payment required (HTTP 402) · check Cerebras trial credits · attempt 1. Do not retry automatically.';
  const events=[prior,{...prior,stage:'handoff',outcome:'linked'},
    ...Array.from({length:2500},(_,i)=>({at,cycle:2+i,stage:'checks',outcome:'refreshed',pr:2,input:head})),
    {at,cycle:2501,stage:'cerebras',pr:2,input:head,outcome:'payment required',attempt:1,workerSummary}];
  // Deliberately adversarial string in a display field; must remain literal text.
  const running={version:1,id:ref('shift',1),repo:'sample/<b id="probe">repo</b>',mode:'live',status:'running',
    started:'2025-12-21T05:55:00.000Z',updated:at,elapsedMs:300000,longestMs:240000,gaps:1,tip,
    main:'unknown',items:[review,stale],earlier:[prior],partial:true,workerSummary,events,markdown:'# Synthetic running report\n'};
  const empty={...running,id:ref('shift',2),repo:'sample/project',status:'complete',items:[],earlier:[],partial:false,
    events:[{at,cycle:1,stage:'discovery',outcome:'empty'}],workerSummary:'No Cerebras attempt recorded in this shift.',markdown:'# Empty poll\n'};
  const paired={...review,ref:ref('verify',4),proposal:'LOCAL ONLY',fixture:true,
    workerSummary:'Deterministic fixture · not AI',diff:'- old\n+ new\n context',
    rows:review.rows.map(r=>({...r,proposal:r.expected}))};
  const fixture={...running,id:ref('shift',3),mode:'fixture',status:'stopped',events:[{at,cycle:1,stage:'clock',outcome:'gap'}],
    items:[review,paired],earlier:[],workerSummary:'Interrupted fixture · no live AI'};
  return [running,empty,fixture];
}

async function exercise(run) {
  const views=fixtures(), [running,empty]=views;
  const index={selected:running.id,entries:views.map(({id,updated,mode,status})=>({id,updated,mode,status}))};
  let hold=false, reads=0;
  const held=Promise.withResolvers();
  intercept=async ({requestId,request})=>{
    const path=new URL(request.url).pathname;
    const data=path==='/api/index'?index:views.find(v=>path==='/api/view/'+v.id);
    const send=body=>run('Fetch.fulfillRequest',{requestId,responseCode:body?200:404,
      responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],
      body:Buffer.from(JSON.stringify(body??{})).toString('base64')});
    if(data && data!==index) reads++;
    if(hold && data===running) {
      hold=false;
      held.resolve(()=>send({...running,updated:'2025-12-21T06:01:00.000Z'}));
    } else await send(data);
  };
  await run('Fetch.enable',{patterns:[{urlPattern:origin+'/api/*'}]});
  await run('Page.enable');
  await run('Page.addScriptToEvaluateOnNewDocument',{source:`{
    const original=window.setInterval;
    window.setInterval=(fn,ms,...args)=>ms===15000?(window.tick=()=>fn(...args),1):original(fn,ms,...args);
  }`});
  const evaluate=async expression=>{
    const {result,exceptionDetails}=await run('Runtime.evaluate',{expression:`(()=>{const $=s=>document.querySelector(s);return (${expression})})()`,returnByValue:true});
    assert.ok(!exceptionDetails,`Evaluation failed: ${expression}`);
    return result.value;
  };
  async function wait(expression) {
    for(let n=0;n<100;n++) {
      if(await evaluate(`Boolean(${expression})`)) return;
      await pause(30);
    }
    assert.fail(`Timed out: ${expression} · ${await evaluate('[location.hash,document.activeElement.tagName,document.documentElement.scrollWidth]')}`);
  }
  const click=selector=>evaluate(`$('${selector}').click()`);
  const key=async (key,windowsVirtualKeyCode)=>{
    for(const type of ['keyDown','keyUp']) await run('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,text:type==='keyDown' && key==='Enter'?'\r':''});
  };
  const search=text=>evaluate(`($('#search').value=${JSON.stringify(text)},$('#search').dispatchEvent(new Event('input',{bubbles:true})))`);
  const fits='document.documentElement.scrollWidth<=innerWidth';
  await run('Page.navigate',{url:`${origin}/#id=${running.id}&page=brief`});
  await wait(`$('#queue button[data-pr="2"]') && $('#queue button[data-pr="3"]') && ${fits}`);
  await wait(`!$('#probe') && document.body.textContent.includes('<b id="probe">repo</b>')`);
  await wait(`!$('#queue button[data-pr="97"]') && document.body.textContent.includes('97')`);
  await evaluate(`($('#filter').value='BLOCKED',$('#filter').dispatchEvent(new Event('change',{bubbles:true})))`);
  await wait(`$('#queue button[data-pr="2"]') && !$('#queue button[data-pr="3"]')`);
  await evaluate(`($('#filter').value='all',$('#filter').dispatchEvent(new Event('change',{bubbles:true})))`);
  await search('zzznomatch');
  await wait(`!$('#queue button[data-pr="2"]') && !$('#heading').textContent.includes('PR #2')`);
  await search('3');
  await wait(`$('#queue button[data-pr="3"]')`);
  await evaluate(`$('#queue button[data-pr="3"]').focus()`);
  await key('Enter',13);
  await wait(`location.hash.includes('3-review') && /stale|outdated|changed/i.test($('#story').textContent) && ${fits}`);
  if(width<=390) {
    await wait(`document.body.classList.contains('detail')`);
    await click('#back');
    await wait(`!document.body.classList.contains('detail') && $('#search').value==='3' && document.activeElement.dataset.pr==='3'`);
  }
  await search('');
  await click('#queue button[data-pr="2"]');
  await wait(`location.hash.includes('2-review') && ${fits}`);
  await click('nav button[data-page=evidence]');
  await wait(`location.hash.includes('page=evidence') && ${fits}`);
  await click('nav button[data-page=activity]');
  await wait(`$('.log button') && document.querySelectorAll('.log button').length<500 && document.body.innerText.includes('402') && ${fits}`);
  await evaluate(`$('.log button').focus()`);
  await key('Enter',13);
  await wait(`$('dialog[open]')`);
  await key('Escape',27);
  await wait(`!$('dialog[open]') && document.activeElement.matches('.log button')`);
  await click('#export summary');
  await wait(`$('#download').pathname==='/export/${running.id}' && $('#download').getClientRects().length>0`);
  await click('#export summary');
  hold=true;
  await evaluate('void window.tick()');
  const release=await Promise.race([held.promise,pause(1500)]);
  assert.ok(release,'Running refresh did not request the current view');
  await evaluate(`($('#shift').value='${empty.id}',$('#shift').dispatchEvent(new Event('change',{bubbles:true})))`);
  const switched=`$('#download').pathname==='/export/${empty.id}' && !$('#queue button[data-pr="2"]')`;
  await wait(switched);
  await release();
  await pause(200);
  await wait(`${switched} && /empty|no eligible|no pull requests|no updates/i.test(document.body.textContent) && ${fits}`);
  const before=reads;
  await evaluate('void window.tick()');
  await pause(100);
  assert.equal(reads,before,'Completed view polled the prior run');
  await evaluate(`($('#shift').value='${views[2].id}',$('#shift').dispatchEvent(new Event('change',{bubbles:true})))`);
  await wait(`$('#download').pathname==='/export/${views[2].id}' && $('#count').textContent==='1 PR' && $('#summary').textContent.includes('2 comparisons')`);
  await click('#queue button[data-pr="2"]');
  await click('.scopes button:last-child');
  await wait(`location.hash.includes('2-verify') && $('#context') && ${fits}`);
  await click('#context');
  await wait(`$('pre.full') && ${fits}`);
  await click('nav button[data-page=evidence]');
  await click('#cases');
  await wait(`document.querySelectorAll('.case').length===2 && ${fits}`);
  await click('.scopes button:first-child');
  await wait(`location.hash.includes('2-review') && !$('pre') && ${fits}`);
  console.error(`Dashboard fixture checks passed (${size})`);
}
