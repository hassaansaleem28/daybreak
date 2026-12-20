// Optional local screenshot check. Private pipe to a disposable Linux Brave profile;
// no open debugging port, personal profile, remote navigation or JS from reports.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';

const [size,id,page='brief'] = process.argv.slice(2);
assert.ok(['1440x900','1280x720','390x844'].includes(size));
assert.match(id,/^(shift|verify)-[a-f0-9-]{36}$/);
assert.ok(['brief','activity','evidence'].includes(page));
const [width,height] = size.split('x').map(Number);
const profile = mkdtempSync(join(tmpdir(),'daybreak-render-'));
const browser = spawn('/opt/brave.com/brave/brave',['--headless=new','--remote-debugging-pipe',`--user-data-dir=${profile}`,
  '--disable-background-networking','--no-first-run','--disable-sync','--disable-extensions','about:blank'],{
  stdio:['ignore','ignore','ignore','pipe','pipe'],env:{HOME:profile,PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},timeout:25000});
let serial=0, buffer='';
const pending = new Map();
browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
  buffer+=chunk;
  const frames=buffer.split('\0');
  buffer=frames.pop();
  for(const frame of frames) {
    const message=JSON.parse(frame);
    if(message.id) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  }
});
browser.once('exit',()=>rmSync(profile,{recursive:true,force:true,maxRetries:3}));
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
  await run('Page.navigate',{url:`http://127.0.0.1:4173/#id=${id}&page=${page}`});
  let ready=false;
  for(let i=0;i<100 && !ready;i++) {
    await pause(100);
    const {result}=await run('Runtime.evaluate',{expression:`document.querySelector('#shift')?.value==='${id}' && document.querySelector('#summary')?.textContent.length>0 && document.documentElement.scrollWidth<=innerWidth`});
    ready=result.value;
  }
  assert.equal(ready,true,'Report unavailable or horizontal overflow');
  const shot=await run('Page.captureScreenshot',{format:'png'});
  process.stdout.write(Buffer.from(shot.data,'base64'));
} finally { browser.kill('SIGTERM'); }
