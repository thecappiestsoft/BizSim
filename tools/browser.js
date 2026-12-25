/* Chrome lub Edge bez okna, sterowany bezpośrednio (bez bibliotek), z lokalnym przekaźnikiem. Strony nie wychodzą do internetu.
   CHROME=ścieżka przeglądarki, SHOTS=katalog na zrzuty ekranu. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process'), { start } = require('./broker.js');
const wait = ms => new Promise(r => setTimeout(r, ms)), J = JSON.stringify;
const EXE = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(x => x && fs.existsSync(x));
const TYPES = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', html: 'text/html; charset=utf-8', json: 'application/json', png: 'image/png', woff: 'font/woff' };

async function browser(ROOT, { broker = true } = {}) {
  if (!EXE) throw new Error('Nie znaleziono Chrome ani Edge. Podaj ścieżkę w zmiennej CHROME.');
  const B = broker ? await start(0) : null, errors = [];
  const web = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(path.normalize(ROOT))) return r.end(); if (f.endsWith(path.sep)) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(d); }); });
  await new Promise(r => web.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-test-')), ch = spawn(EXE, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  const pf = path.join(dir, 'DevToolsActivePort'); for (let i = 0; !fs.existsSync(pf) && i < 150; i++) await wait(100); await wait(200);
  const [port, p2] = fs.readFileSync(pf, 'utf8').split('\n'), ws = new WebSocket(`ws://127.0.0.1:${port}${p2}`); await new Promise(r => { ws.onopen = r; }); let id = 0; const W = new Map();
  const cdp = (method, params = {}, sessionId) => new Promise((a, b) => { const n = ++id, t = setTimeout(() => { W.delete(n); b(new Error('przeglądarka nie odpowiada: ' + method)); }, 20000); W.set(n, [x => { clearTimeout(t); a(x); }, x => { clearTimeout(t); b(x); }]); ws.send(J({ id: n, method, params, sessionId })); });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const [a, b] = W.get(m.id) || [() => { }, () => { }]; W.delete(m.id); m.error ? b(new Error(m.error.message)) : a(m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(J(m.params.exceptionDetails).slice(0, 500)); else if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => { }); else if (m.method === 'Fetch.requestPaused') cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, body: '' }, m.sessionId).catch(() => { }); };
  const tab = async (url, ctx) => {
    const c = ctx || (await cdp('Target.createBrowserContext')).browserContextId, { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId: c }), { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    await cdp('Runtime.enable', {}, s); await cdp('Page.enable', {}, s); await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }, s);
    const ev = async x => { const r = await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true }, s); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails.exception || r.exceptionDetails).slice(0, 500)); return r.result.value; };
    const until = async (x, ms = 12000) => { const t = Date.now(); while (!(await ev(`!!(${x})`).catch(() => false))) { if (Date.now() - t > ms) throw new Error('nie doczekano: ' + x + ' | na stronie: ' + await ev('document.body.innerText.slice(0,300)').catch(() => '')); await wait(40); } };
    const size = (w, h, m) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!m }, s);
    const shot = async (name, w, h, m) => { if (!process.env.SHOTS) return; await cdp('Page.bringToFront', {}, s); await size(w, h, m); await wait(350); const r = await cdp('Page.captureScreenshot', { format: 'png' }, s); fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from(r.data, 'base64')); };
    /** pierwsza z szerokości, przy której strona przewija się w bok; 0, gdy mieści się wszędzie */
    const wide = async (L = [320, 375, 768]) => { for (const w of L) { await size(w, 700, true); await wait(80); { const x = await ev(`(w=>{const d=document.documentElement;if(d.scrollWidth<=w)return '';const e=[...document.body.querySelectorAll('*')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right+scrollX>w+1).sort((a,b)=>a.getBoundingClientRect().right-b.getBoundingClientRect().right).pop();return w+' px, strona ma '+d.scrollWidth+': '+(e?e.tagName+'.'+String(e.className&&e.className.baseVal||e.className||e.id).slice(0,40):'')})(${w})`); if (x) { console.log('za szeroko: ' + x); return x; } } } await cdp('Emulation.clearDeviceMetricsOverride', {}, s); return 0; };
    /** kliknięcie widocznego przycisku lub odnośnika, którego tekst zaczyna się od t */
    const click = t => ev(`(()=>{const b=[...document.querySelectorAll('button,a,summary,label')].find(b=>b.getClientRects().length&&!b.disabled&&b.textContent.trim().startsWith(${J(t)}));if(!b)throw new Error('brak przycisku: '+${J(t)}+' | '+document.body.innerText.slice(0,300));b.click();return true})()`);
    const go = async u => { await cdp('Page.navigate', { url: u }, s); await until(`location.href.split('#')[0]===${J(u.split('#')[0])}&&document.readyState==='complete'`); };
    const reload = async () => { await ev('window.__old=1'); await cdp('Page.reload', {}, s); await until('!window.__old&&document.readyState==="complete"'); };
    await go(url); return { ev, until, shot, wide, size, click, go, reload, ctx: c };
  };
  const base = `http://127.0.0.1:${web.address().port}/`;
  /** uczeń: osobna przeglądarka, wejście z linku, przycisk „Dołącz” w gotowym formularzu CappyRoom */
  const pupil = async (link, ctx) => { const t = await tab(link, ctx); await t.until(`[...document.querySelectorAll('div')].some(d=>d.shadowRoot&&d.shadowRoot.querySelector('button.go'))`); await t.ev(`[...document.querySelectorAll('div')].find(d=>d.shadowRoot&&d.shadowRoot.querySelector('button.go')).shadowRoot.querySelector('button.go').click()`); return t; };
  return { tab, pupil, errors, base, page: (f, x = '') => `${base}${f}?${B ? 'broker=' + B.port : ''}${x}`, file: f => require('url').pathToFileURL(path.join(ROOT, f)).href, close: async () => { ch.kill(); web.close(); web.closeAllConnections && web.closeAllConnections(); await wait(500); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { } } };
}
/** uruchamia nazwane części równolegle, każdą we własnej przeglądarce */
async function run(ROOT, parts) {
  const only = process.argv.slice(2), names = Object.keys(parts).filter(n => !only.length || only.includes(n)); let bad = 0;
  await Promise.all(names.map(async n => { const out = [], ok = (c, t) => { if (!c) bad++; out.push((c ? '  ok   ' : '  BŁĄD ') + t); }; let b; try { b = await browser(ROOT); await parts[n](b, ok); } catch (e) { bad++; out.push('  BŁĄD ' + (e.stack || e).toString().slice(0, 900)); } if (b) { for (const e of b.errors) ok(false, 'błąd w stronie: ' + e); await b.close(); } console.log(n + '\n' + out.join('\n')); }));
  console.log(bad ? `\nbłędów: ${bad}` : '\nwszystko ok'); process.exit(bad ? 1 : 0);
}
module.exports = { browser, run, wait };
