// Run from frontend/: node tests/workspace-smoke.mjs (CHROME_PATH is optional on Windows).
// This is an isolated component test; no user data, account or game processes are accessed.
import { build } from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const entry = path.join(root, 'tests', 'workspace-smoke-entry.js');
const browsers = [process.env.CHROME_PATH, 
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean);
let chrome;
for (const exe of browsers) { try { await fs.access(exe); chrome = exe; break; } catch {} }
if (!chrome) throw Error('Set CHROME_PATH to an installed Chrome, Chromium or Edge executable.');
const bundle = await build({root, logLevel:'error', define:{'process.env.NODE_ENV':JSON.stringify('production')},
  build:{write:false, lib:{entry,formats:['es'],fileName:'smoke'}}});
const files = [].concat(bundle).flatMap(r => r.output);
const js = files.find(f => f.type === 'chunk').code;
const css = files.filter(f => f.fileName.endsWith('.css')).map(f => f.source).join('\n');
const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/test.css">
<div id="test"></div><pre id="summary"></pre><script>
window.onerror=m=>document.getElementById('summary').textContent=m;
window.onunhandledrejection=e=>document.getElementById('summary').textContent=String(e.reason);
</script><script type="module" src="/test.js"></script>`;
const server = createServer((req,res) => {
  const [type,body] = req.url === '/test.js' ? ['text/javascript',js] : req.url === '/test.css' ? ['text/css',css] : ['text/html',html];
  res.writeHead(200, {'Content-Type':type+'; charset=utf-8'}); res.end(body);
});
await new Promise(r => server.listen(0,'127.0.0.1',r));
const dir = await fs.mkdtemp(path.join(os.tmpdir(),'planet-workspace-smoke-'));
try {
  const { stdout } = await promisify(execFile)(chrome, ['--headless=new','--disable-gpu','--disable-background-networking',
    '--no-default-browser-check','--no-first-run','--disable-extensions','--user-data-dir='+dir,'--dump-dom',
    '--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port], {timeout:40000,maxBuffer:1600000,windowsHide:true});
  const summary=stdout.match(/<pre id="summary">([\s\S]*?)<\/pre>/)?.[1];
  if (!stdout.includes('data-result="pass"')) throw Error(summary || 'Browser did not finish the smoke test.');
  console.log(summary);
} finally {
  server.close();
  if (path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('planet-workspace-smoke-')) {
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
}
