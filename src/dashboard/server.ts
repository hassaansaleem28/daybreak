import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dashboard, demoEnv, options } from '../dashboard.ts';

// The web app around the read-only evidence API in ../dashboard.ts. It lives in this folder because the
// top-level src files are part of every repair receipt's implementation id: editing one retires the receipts.
const host = '127.0.0.1';
const help = `Read-only Daybreak on 127.0.0.1: / is the landing page, /dashboard is the app
  npm run dashboard -- (--shift shift-<uuid> | --snapshot verify-<uuid>) [--port 4173]
  npm run dashboard:demo                         offline fixture; requires Docker`;
const types:Record<string,string> = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/** Read the whole build once. Requests can then only name a file that was there at startup. */
export function bundle(root = 'dashboard/app') {
  if (realpathSync(root) !== resolve(root)) throw Error('Invalid build');
  const files = new Map<string,{data:Buffer;type:string}>();
  const add = (folder:string,url:string) => {
    for (const entry of readdirSync(folder,{withFileTypes:true})) {
      const type = types[extname(entry.name)];
      const path = resolve(folder,entry.name);
      if (!entry.isFile() || !type) continue;
      if (lstatSync(path).size > 4 * 1024 * 1024) throw Error('Invalid build');
      files.set(url + entry.name,{data:readFileSync(path),type});
    }
  };
  add(root,'/');
  add(resolve(root,'assets'),'/assets/');
  for (const [url,name] of [['/','/index.html'],['/dashboard','/dashboard.html']]) {
    const page = files.get(name);
    if (!page) throw Error('Invalid build');
    files.set(url,page);
    files.delete(name);
  }
  return files;
}

function local(req:IncomingMessage) {
  const authority = req.socket.localPort === 80 ? host : `${host}:${req.socket.localPort}`;
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  return req.headersDistinct.host?.length === 1 && req.headers.host === authority &&
    (!origin || origin === `http://${authority}`) && (!site || site === 'none' || site === 'same-origin');
}

export function app(api:Server,files = bundle()) {
  // The evidence routes keep their own checks, limits and headers.
  const evidence = api.listeners('request')[0] as RequestListener;
  const server = createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},(req,res)=>{
    const path = req.url ?? '';
    if (path.startsWith('/api/') || path.startsWith('/export/')) return evidence(req,res);
    const file = files.get(path);
    const status = !local(req) ? 403 : req.method !== 'GET' ? 405 : file ? 200 : 404;
    res.writeHead(status,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':policy,...(status === 405 && {Allow:'GET'}),
      'Content-Type':status === 200 && file ? file.type : 'text/plain; charset=utf-8'});
    res.end(status === 200 && file ? file.data : status === 403 ? 'Forbidden' : status === 405 ? 'Method not allowed' : 'Not found');
  });
  server.maxConnections = 32;
  return server;
}

function demo() {
  // Run exactly the verify:demo entrypoint once. Never guess the newest report.
  const output = execFileSync(process.execPath,['src/verify-cli.ts','demo'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],
    env:demoEnv(process.env)});
  const id = /^Synthetic PR · .* runs\/(verify-[a-f0-9-]+)\/report\.md$/m.exec(output)?.[1];
  if (!id) throw Error('Offline verification unavailable');
  return id;
}

async function main(args:string[]) {
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  const {selected,port} = options(args);
  const id = selected ?? demo();
  const source = await import('../shift-view.ts');
  if (source.loadView(id).id !== id) throw Error('Unavailable');
  const server = app(dashboard(id,source));
  server.on('error',()=>{
    console.error('Dashboard unavailable. Check the local port.');
    process.exitCode = 1;
  });
  server.listen(port,host,()=>console.log(`Daybreak · ${id}\n  Dashboard  http://${host}:${port}/dashboard\n  Landing    http://${host}:${port}/\nCtrl+C to stop`));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch(()=>{
    console.error('Dashboard unavailable. Check options, private evidence, the web build or offline demo prerequisites.\n' + help);
    process.exitCode = 1;
  });
}
