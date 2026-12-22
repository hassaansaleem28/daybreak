import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { dashboard, demoEnv, options } from '../src/dashboard.ts';

const selected = `shift-${randomUUID()}`;
const snapshot = `verify-${randomUUID()}`;

test('offline dashboard subprocess receives only the path, home and cache',()=>{
  const safe = {PATH:'/bin',HOME:'/tmp',npm_config_cache:'/cache'};
  assert.deepEqual(demoEnv({...safe,DAYBREAK_CEREBRAS_KEY:'dummy',DAYBREAK_SONAR_TOKEN:'dummy',NODE_OPTIONS:'--inspect'}),safe);
});

test('dashboard CLI requires one typed source and a valid port',()=>{
  assert.deepEqual(options(['--demo']),{selected:undefined,port:4173});
  assert.deepEqual(options(['--shift',selected,'--port','8888']),{selected,port:8888});
  assert.equal(options(['--snapshot',snapshot]).selected,snapshot);
  for (const args of [[],['--port','8080'],['--shift',snapshot],['--snapshot',selected],['--shift','../runs'],
    ['--demo','--shift',selected],['--demo','--demo'],['--demo','--host','0.0.0.0'],['--demo','--port','0'],
    ['--demo','--port','65536'],['--demo','--port','1e3'],['--demo','--port','1','--port','2']])
    assert.throws(()=>options(args));
});

test('dashboard only serves same-origin GETs, validated summaries, views and attachments',async t=>{
  const root = mkdtempSync(join(tmpdir(),'daybreak-dashboard-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const corrupt = `verify-${randomUUID()}`;
  const alias = `shift-${randomUUID()}`;
  for (const name of [selected,snapshot,corrupt,'not-a-run']) mkdirSync(join(root,name));
  symlinkSync(join(root,selected),join(root,alias));
  const calls:string[] = [];
  const server = dashboard(selected,{
    loadView(id) {
      calls.push(id);
      if (id === corrupt) throw Error('private /home/path');
      return {id,updated:'2026-01-01T00:00:00Z',mode:'fixture',status:'complete',detail:'<script>'};
    },
    markdown:view=>`Fixture ${view.id}`,
  },root);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const {port} = address;
  function get(path:string,headers:import('node:http').OutgoingHttpHeaders = {},method = 'GET') {
    return new Promise<{status?:number;body:string;headers:import('node:http').IncomingHttpHeaders}>((resolve,reject)=>{
      const req = request({host:'127.0.0.1',port,path,method,headers},res=>{
        let body = '';
        res.setEncoding('utf8').on('data',chunk=>{body += chunk;});
        res.on('end',()=>resolve({status:res.statusCode,body,headers:res.headers}));
      });
      req.on('error',reject).end();
    });
  }
  for (const path of ['/.env','/.daybreak','/runs/'+selected+'/report.json','/../package.json','/%2e%2e/.env',
    '/api/view/../'+selected,'/api/view/'+selected+'%2f..','/export/'+selected+'?x','/api/view/repair-'+randomUUID(),
    '/api/demo','/api/view/'+selected+'/','//api/index','/src/dashboard.ts']) assert.equal((await get(path)).status,404);
  for (const headers of [{host:`evil.test:${port}`},{host:'127.0.0.1:1'},{origin:'https://example.com'},
    {'sec-fetch-site':'cross-site'}]) assert.equal((await get('/api/index',headers)).status,403);
  for (const method of ['POST','PUT','HEAD','OPTIONS']) assert.equal((await get('/api/index',{},method)).status,405);
  assert.equal(calls.length,0);
  const index = await get('/api/index');
  assert.equal(index.status,200);
  assert.equal(index.headers['access-control-allow-origin'],undefined);
  assert.equal(index.headers['cache-control'],'no-store');
  assert.equal(index.headers['x-content-type-options'],'nosniff');
  assert.match(String(index.headers['content-security-policy']),/default-src 'none'/);
  assert.ok(!index.body.includes('detail') && !calls.includes(alias));
  const data = JSON.parse(index.body);
  assert.equal(data.selected,selected);
  assert.deepEqual(data.entries.map((entry:{id:string})=>entry.id),[selected,snapshot]);
  const view = await get('/api/view/'+snapshot);
  assert.match(view.headers['content-type'] ?? '',/^application\/json/);
  assert.equal(JSON.parse(view.body).markdown,'Fixture '+snapshot);
  const file = await get('/export/'+snapshot);
  assert.equal(file.headers['content-disposition'],`attachment; filename="${snapshot}.md"`);
  assert.equal(file.body,'Fixture '+snapshot);
  assert.equal((await get('/api/view/'+corrupt)).body,'Not found');
  for (let i=0;i<30;i++) mkdirSync(join(root,`verify-${randomUUID()}`));
  calls.length = 0;
  const capped = JSON.parse((await get('/api/index')).body);
  assert.equal(capped.entries.length,12);
  assert.equal(capped.entries[0].id,selected);
  assert.ok(calls.length <= 25);
});

test('refresh keeps PR and comparison kind across report IDs and never substitutes another PR',async()=>{
  const modulePath = '../dashboard/selection.js';
  const {select,key} = await import(modulePath);
  const old = {number:3,ref:'verify-old'};
  const other = {number:2,ref:'gh-new',regression:true};
  const review = {number:3,ref:'gh-new'};
  const fresh = {number:3,ref:'verify-new'};
  assert.equal(select([other,review,fresh],key(old)),fresh);
  assert.equal(select([other,review],key(old)),undefined);
  assert.equal(select([review,other]),other);
});
