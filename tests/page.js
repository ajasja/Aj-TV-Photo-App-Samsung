/* Opens the real page in headless Edge or Chrome, with the real service and the test SMB server.
 * Set BROWSER to use another browser, PYTHON for the interpreter with Pillow, and SHOTS to keep screenshots. */
'use strict';
const assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const mockSmb = require('./mock-smb.js');
const APP = path.join(__dirname, '..', 'app');
const BROWSER = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async function (t, servicePort) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ajtv-app-'));
    execFileSync(process.env.PYTHON || 'python', [path.join(__dirname, 'make_photos.py'), path.join(dir, 'share')]);
    const smb = mockSmb(path.join(dir, 'share')), smbPort = await smb.listen();
    const service = spawn(process.execPath, [path.join(APP, 'service', 'service.js')], { env: { ...process.env, AJTV_PORT: servicePort, AJTV_STALL_MS: 1500 } });
    const browser = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--window-size=1920,1080',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion',
        '--user-data-dir=' + path.join(dir, 'profile'), 'about:blank']);
    t.after(async () => {
        try { await cdp('Browser.close'); } catch (e) {}
        service.kill(); browser.kill(); smb.stop(); await sleep(1000);
        try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { console.log('left behind: ' + dir); }
    });
    const portFile = path.join(dir, 'profile', 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    await sleep(200);
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
    const page = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(p => p.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl), open = new Map(), errors = [];
    await new Promise(r => { ws.onopen = r; });
    let n = 0;
    ws.onmessage = m => {
        const d = JSON.parse(m.data);
        if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
        if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); }
    };
    const cdp = (method, params) => new Promise((ok, no) => {
        open.set(++n, d => d.error ? no(new Error(d.error.message)) : ok(d.result));
        ws.send(JSON.stringify({ id: n, method, params }));
    });
    const js = async code => {
        const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    };
    /* The app waits for frames, so a browser that stops drawing looks like an app that hangs. */
    const drawing = () => js(`new Promise(ok => { let n = 0; const go = () => { n++; requestAnimationFrame(go); }; requestAnimationFrame(go); setTimeout(() => ok(n + ' frames in 1 s, page ' + document.visibilityState), 1000); })`);
    const until = async (code, what) => { for (let i = 0; i < 150; i++) { if (await js(code)) return; await sleep(100); } assert.fail('waited too long: ' + (what || code) + ' | ' + await drawing() + ' | ' + await js('document.body.innerText')); };
    const key = async (c, hold) => { await js(`document.dispatchEvent(Object.assign(new Event('keydown',{bubbles:true,cancelable:true}),{keyCode:${c}}))`); if (hold) await sleep(hold); await js(`document.dispatchEvent(Object.assign(new Event('keyup',{bubbles:true}),{keyCode:${c}}))`); };
    const shot = async name => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); };
    await cdp('Runtime.enable'); await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: pathToFileURL(path.join(APP, 'index.html')).href + '?port=' + servicePort });
    await until(`window.ajReady && ajReady()`, 'service');
    const message = `document.querySelector('#menu .message').textContent`;
    const set = (id, v) => js(`(() => { const i = document.querySelector('#row-${id} input'); i.value = ${JSON.stringify(v)}; i.oninput(); })()`);
    const pick = id => js(`document.getElementById('row-${id}').click()`);
    const value = id => js(`document.querySelector('#row-${id} .value').textContent`);
    const shown = () => js(`Show.info().slide && Show.info().slide.entry.path.split('/').pop()`);
    const steady = () => until(`document.querySelectorAll('.slide').length === 1 && Show.info().slide && !Show.info().fading`);
    const turn = async code => { const was = await shown(); await key(code); await until(`Show.info().slide.entry.path.split('/').pop() !== ${JSON.stringify(was)}`, 'another photo'); await steady(); };
    const texts = () => js(`[].map.call(document.querySelectorAll('#text div'), d => d.className + ':' + d.textContent)`);
    return { dir, smb, smbPort, errors, cdp, js, until, key, shot, message, set, pick, value, shown, steady, turn, texts, sleep };
};
