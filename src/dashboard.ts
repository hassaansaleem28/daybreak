import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const host = '127.0.0.1';
const validId = /^(shift|verify)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const help = `Read-only Daybreak dashboard on 127.0.0.1
  npm run dashboard -- (--shift shift-<uuid> | --snapshot verify-<uuid>) [--port 4173]
  npm run dashboard:demo                         offline fixture; requires Docker`;

export function options(args:string[]) {
  const {values,tokens} = parseArgs({args,tokens:true,options:{shift:{type:'string'},snapshot:{type:'string'},
    port:{type:'string',default:'4173'},demo:{type:'boolean'}}});
  const names = tokens.map(t=>t.kind === 'option' ? t.name : '');
  const port = Number(values.port);
  if (names.includes('') || new Set(names).size !== names.length || names.filter(n=>n !== 'port').length !== 1 ||
      !/^[1-9]\d{0,4}$/.test(values.port) || port > 65535) throw Error('Invalid options');
  const selected = values.shift ?? values.snapshot;
  if (!values.demo && (!selected || !validId.test(selected) || selected.startsWith('shift-') !== names.includes('shift')))
    throw Error('Invalid selection');
  return {port,selected};
}

export function demoEnv({PATH,HOME,npm_config_cache}:NodeJS.ProcessEnv) {
  return {PATH,HOME,npm_config_cache};
}
function demo() {
  // Run exactly the verify:demo entrypoint once. Never guess the newest report.
  const output = execFileSync(process.execPath,['src/verify-cli.ts','demo'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],
    env:demoEnv(process.env)});
  const id = /^Synthetic PR · .* runs\/(verify-[a-f0-9-]+)\/report\.md$/m.exec(output)?.[1];
  if (!id || !validId.test(id)) throw Error('Offline verification unavailable');
  return id;
}

const assets = new Map([
  ['/', ['index.html','text/html; charset=utf-8']], ['/app.js',['app.js','text/javascript; charset=utf-8']],
  ['/style.css',['style.css','text/css; charset=utf-8']], ['/horizon.svg',['horizon.svg','image/svg+xml']],
  ['/selection.js',['selection.js','text/javascript; charset=utf-8']],
  ['/mark.svg',['mark.svg','image/svg+xml']],
]);
function asset(name:string) {
  const root = resolve('dashboard');
  if (realpathSync(root) !== root) throw Error('Invalid assets');
  const fd = openSync(resolve(root,name),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.nlink !== 1 || file.size > 512 * 1024) throw Error('Invalid asset');
    const data = Buffer.alloc(file.size + 1);
    if (readSync(fd,data) !== file.size) throw Error('Asset changed');
    return data.subarray(0,file.size);
  } finally { closeSync(fd); }
}

type Summary = {id:string;updated:string;mode:string;status:string};
type Source<T extends Summary> = {loadView:(id:string)=>T;markdown:(view:T)=>string};

function recent(root:string) {
  if (realpathSync(root) !== resolve(root)) throw Error('Invalid runs directory');
  const dir = opendirSync(root);
  const candidates:{id:string;mtime:number}[] = [];
  try {
    for (let i = 0; i < 4096; i++) {
      const entry = dir.readSync();
      if (!entry) break;
      if (!entry.isDirectory() || !validId.test(entry.name)) continue;
      try {
        const stat = lstatSync(resolve(root,entry.name));
        if (stat.isDirectory()) candidates.push({id:entry.name,mtime:stat.mtimeMs});
      } catch { /* A concurrent cleanup can remove an entry. */ }
    }
  } finally { dir.closeSync(); }
  return candidates.sort((a,b)=>b.mtime-a.mtime).slice(0,24).map(c=>c.id);
}

function index(selected:string,load:(id:string)=>Summary,root:string) {
  const entries:Summary[] = [];
  for (const key of new Set([selected,...recent(root)])) {
    try {
      const {id,updated,mode,status} = load(key);
      if (id === key) entries.push({id,updated,mode,status});
    } catch { /* Skip incomplete or corrupt history, never substitute another selection. */ }
    if (entries.length === 12) break;
  }
  if (entries[0]?.id !== selected) throw Error('Selection unavailable');
  return {selected,entries:entries.sort((a,b)=>b.updated.localeCompare(a.updated))};
}

function local(req:IncomingMessage) {
  const authority = req.socket.localPort === 80 ? host : `${host}:${req.socket.localPort}`;
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  return req.headersDistinct.host?.length === 1 && req.headers.host === authority &&
    (!origin || origin === `http://${authority}`) && (!site || site === 'none' || site === 'same-origin');
}

function send(res:ServerResponse,status:number,data:string|Buffer,type = 'text/plain; charset=utf-8') {
  if (Buffer.byteLength(data) > 8 * 1024 * 1024) {
    res.removeHeader('Content-Disposition');
    res.writeHead(413,{'Content-Type':'text/plain'}).end('Too large');
    return;
  }
  res.writeHead(status,{'Content-Type':type}).end(data);
}

export function dashboard<T extends Summary>(selected:string,source:Source<T>,root = 'runs') {
  if (!validId.test(selected)) throw Error('Invalid selection');
  const server = createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (!local(req)) return send(res,403,'Forbidden');
    if (req.method !== 'GET') {
      res.setHeader('Allow','GET');
      return send(res,405,'Method not allowed');
    }
    const path = req.url ?? '';
    const json = 'application/json; charset=utf-8';
    try {
      const file = assets.get(path);
      if (file) return send(res,200,asset(file[0]),file[1]);
      if (path === '/api/index') return send(res,200,JSON.stringify(index(selected,source.loadView,root)),json);
      const match = /^\/(api\/view|export)\/([^/]+)$/.exec(path);
      if (!match || !validId.test(match[2])) return send(res,404,'Not found');
      const view = source.loadView(match[2]);
      if (view.id !== match[2]) return send(res,404,'Not found');
      const markdown = source.markdown(view);
      if (match[1] === 'api/view') return send(res,200,JSON.stringify({...view,markdown}),json);
      res.setHeader('Content-Disposition',`attachment; filename="${view.id}.md"`);
      return send(res,200,markdown,'text/markdown; charset=utf-8');
    } catch { return send(res,404,'Not found'); }
  });
  server.maxConnections = 32;
  return server;
}

async function main(args:string[]) {
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  const {selected,port} = options(args);
  const id = selected ?? demo();
  const source = await import('./shift-view.ts');
  if (source.loadView(id).id !== id) throw Error('Unavailable');
  const server = dashboard(id,source);
  server.on('error',()=>{
    console.error('Dashboard unavailable. Check the local port.');
    process.exitCode = 1;
  });
  server.listen(port,host,()=>console.log(`Daybreak · ${id} · http://${host}:${port}/ · Ctrl+C to stop`));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch(()=>{
    console.error('Dashboard unavailable. Check options, private evidence or offline demo prerequisites.\n' + help);
    process.exitCode = 1;
  });
}
