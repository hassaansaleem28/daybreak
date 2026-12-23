import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request, type OutgoingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { dashboard } from '../src/dashboard.ts';
import { app, bundle } from '../src/dashboard/server.ts';

const selected = `shift-${randomUUID()}`;

async function serve(t:TestContext,files?:ReturnType<typeof bundle>) {
  const root = mkdtempSync(join(tmpdir(),'daybreak-app-'));
  mkdirSync(join(root,selected));
  const server = app(dashboard(selected,{
    loadView:id=>({id,updated:'2026-01-01T00:00:00Z',mode:'fixture',status:'complete'}),
    markdown:view=>`Fixture ${view.id}`,
  },root),files);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{ server.close(); rmSync(root,{recursive:true,force:true}); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const {port} = address;
  return (path:string,headers:OutgoingHttpHeaders = {},method = 'GET')=>
    new Promise<{status?:number;body:string;headers:import('node:http').IncomingHttpHeaders}>((resolve,reject)=>{
      request({host:'127.0.0.1',port,path,method,headers},res=>{
        let body = '';
        res.setEncoding('utf8').on('data',chunk=>{body += chunk;});
        res.on('end',()=>resolve({status:res.statusCode,body,headers:res.headers}));
      }).on('error',reject).end();
    });
}

test('the committed build serves both pages and every file they reference under a strict policy',async t=>{
  const get = await serve(t);
  for (const [path,title] of [['/','Daybreak: wake up knowing what an update breaks'],['/dashboard','Daybreak morning brief']]) {
    const page = await get(path);
    assert.equal(page.status,200);
    assert.ok(page.body.includes(`<title>${title}</title>`));
    // Inline code would be blocked by the policy, so it must never reach the build.
    assert.ok(!/<style|<script(?![^>]*\ssrc=)|\sstyle=|\son\w+=/i.test(page.body));
    const csp = String(page.headers['content-security-policy']);
    assert.ok(csp.includes("default-src 'none'") && !csp.includes('unsafe') && !csp.includes('http'));
    assert.equal(page.headers['cache-control'],'no-store');
    const files = [...page.body.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1]);
    assert.ok(files.length > 1);
    for (const file of files) assert.equal((await get(file)).status,200,file);
  }
});

test('the app server adds no way around the evidence checks',async t=>{
  const get = await serve(t);
  for (const headers of [{host:'evil.test'},{origin:'https://example.com'},{'sec-fetch-site':'cross-site'}])
    for (const path of ['/','/dashboard','/api/index']) assert.equal((await get(path,headers)).status,403);
  for (const method of ['POST','PUT','HEAD']) for (const path of ['/','/api/index']) assert.equal((await get(path,{},method)).status,405);
  for (const path of ['/.env','/../package.json','/assets/../../package.json','/%2e%2e/.env','/assets/','/assets','/index.html','/api/','/runs',
    '/api/view/../'+selected,'/src/dashboard.ts','/constructor','//']) assert.equal((await get(path)).status,404,path);
  assert.equal(JSON.parse((await get('/api/index')).body).selected,selected);
  assert.equal((await get('/export/'+selected)).body,'Fixture '+selected);
});

test('the build is read once, ignores links and unknown types, and needs both pages',t=>{
  const root = mkdtempSync(join(tmpdir(),'daybreak-build-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'assets'));
  writeFileSync(join(root,'index.html'),'landing');
  assert.throws(()=>bundle(root));
  writeFileSync(join(root,'dashboard.html'),'app');
  writeFileSync(join(root,'assets','a.js'),'1');
  writeFileSync(join(root,'assets','notes.txt'),'private');
  symlinkSync('/etc/hostname',join(root,'assets','link.js'));
  assert.deepEqual([...bundle(root).keys()].sort(),['/','/assets/a.js','/dashboard']);
});
