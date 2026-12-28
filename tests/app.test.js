/* Runs the real page in headless Edge or Chrome, with the real service and the test SMB server.
 * Set BROWSER to use another browser, PYTHON for the interpreter with Pillow, and SHOTS to keep screenshots. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const mockSmb = require('./mock-smb.js');
const APP = path.join(__dirname, '..', 'app');
const BROWSER = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('the page shows photos over SMB', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ajtv-app-'));
    execFileSync(process.env.PYTHON || 'python', [path.join(__dirname, 'make_photos.py'), path.join(dir, 'share')]);
    const smb = mockSmb(path.join(dir, 'share')), smbPort = await smb.listen();
    const service = spawn(process.execPath, [path.join(APP, 'service', 'service.js')], { env: { ...process.env, AJTV_PORT: 18210 } });
    const browser = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--window-size=1920,1080',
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
    const until = async (code, what) => { for (let i = 0; i < 150; i++) { if (await js(code)) return; await sleep(100); } assert.fail('waited too long: ' + (what || code) + ' | ' + await js('document.body.innerText')); };
    const key = async (c, hold) => { await js(`document.dispatchEvent(Object.assign(new Event('keydown',{bubbles:true,cancelable:true}),{keyCode:${c}}))`); if (hold) await sleep(hold); await js(`document.dispatchEvent(Object.assign(new Event('keyup',{bubbles:true}),{keyCode:${c}}))`); };
    const shot = async name => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); };
    await cdp('Runtime.enable'); await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: pathToFileURL(path.join(APP, 'index.html')).href + '?port=18210' });
    await until(`document.getElementById('message') && document.getElementById('message').textContent === 'Ready.'`, 'service');

    // the form, with the remote only
    await js(`(${function (port) {
        const set = (id, v) => { const i = document.querySelector('#row-' + id + ' input'); i.value = v; i.oninput(); };
        set('host', '127.0.0.1'); set('port', String(port)); set('share', 'photos'); set('user', 'aj'); set('pass', 'topsecret'); set('path', 'nope');
    }})(${smbPort})`);
    await shot('form');
    await key(38);                                                      // up from the first row is the last one: Connect
    await key(13);
    await until(`/^Folder not found/.test(document.getElementById('message').textContent)`);

    // orientation: what the browser rotates itself, and what the app has to do on older TVs
    const upright = `function (c) { const g = c.getContext('2d'), p = (x, y) => { const d = g.getImageData(c.width * x, c.height * y, 1, 1).data; return d[0] > 150 ? 'r' : d[1] > 150 ? 'g' : d[2] > 150 ? 'b' : '?'; };
        return (c.width > c.height ? '' : 'wrong shape ') + p(.2, .2) + p(.8, .2) + p(.2, .8) + p(.8, .8); }`;
    for (let o = 1; o <= 8; o++) {
        const seen = await js(`new Promise((ok, no) => Photo.load({ src: 'smb', path: 'orient/${o}.jpg' }, { zoom: 'off', blur: true }, (e, s) => e ? no(e) : ok([(${upright})(s.photo), s.info.orientation, s.info.taken])))`);
        assert.deepEqual(seen, ['rgbb', o, '2018-01-08T18:44:38'], 'orientation ' + o);
        const raw = fs.readFileSync(path.join(dir, 'share', 'raw', o + '.jpg')).toString('base64');
        const byHand = await js(`new Promise(ok => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'), t = ${o} > 4; c.width = 600; c.height = 400;
            const g = c.getContext('2d'); g.setTransform(...Photo.matrix(${o}, 600, 400)); g.drawImage(i, 0, 0, t ? 400 : 600, t ? 600 : 400); ok((${upright})(c)); }; i.src = 'data:image/jpeg;base64,${raw}'; })`);
        assert.equal(byHand, 'rgbb', 'matrix for orientation ' + o);
    }

    // the slideshow
    await js(`(() => { const i = document.querySelector('#row-path input'); i.value = 'show'; i.oninput(); })()`);
    await key(13);
    await until(`document.querySelector('.slide .photo')`, 'first photo');
    const order = [];
    for (let i = 0; i < 6; i++) {
        await until(`document.querySelectorAll('.slide').length === 1`);
        await key(457); await sleep(300);
        order.push((await js('ajReport()')).split('\n')[9]);
        if (i === 0) await shot('report');
        await key(457);
        if (/portrait/.test(order[i])) await shot('portrait');
        await key(39);
        await sleep(300);
    }
    const names = order.map(l => l.split('/').pop().replace(/ {2}\(.*/, ''));
    assert.deepEqual([...new Set(names)].sort(), ['24 megapixels.jpg', 'first.gif', 'full.png', 'old.bmp', 'portrait & 100%.jpg', 'small.webp'].sort());
    const report = await js('ajReport()');
    console.log(report);
    assert.match(report, /of 8\)/, '8 files: the empty one and the @eaDir thumbnail are left out');
    assert.match(report, /Skipped [1-9]/, 'the damaged files are counted');
    await key(13); assert.equal(await js(`document.getElementById('notice').textContent`), 'Paused');
    await key(13); assert.equal(await js(`document.getElementById('notice').textContent`), 'Playing');
    await key(13, 900); assert.equal(await js(`document.getElementById('report').hidden`), false, 'holding OK opens the details');
    await key(10009); await sleep(300);
    assert.equal(await js(`document.getElementById('setup').hidden || document.querySelectorAll('.slide').length`), 0, 'Back returns to the form');
    await key(13);
    await until(`document.querySelector('.slide .photo')`, 'the slideshow starts a second time');
    assert.equal(smb.writes, 0);
    assert.deepEqual(errors, []);
});
