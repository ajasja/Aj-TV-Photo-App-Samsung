/* Talks to the app on a TV in Developer Mode. Needs sdb and apps2samsung-cli in tools/ (see TV-Photo-app.md, 10.2).
 *
 *   node scripts/tv.js <TV IP> install         signs build/AjTvPhotoApp.wgt with the Tizen certificate and installs it
 *   node scripts/tv.js <TV IP> debug           restarts the app in debug mode; needed before eval
 *   node scripts/tv.js <TV IP> eval "<code>"   runs JavaScript in the app and prints the result
 * Screenshots do not work: the 2020 test TV never answers Page.captureScreenshot.
 */
'use strict';
const { spawn, spawnSync } = require('child_process'), path = require('path');
const ROOT = path.join(__dirname, '..'), APP = 'AjTvPhotos.AjTvPhotoApp', PORT = 9222;
const SDB = path.join(ROOT, 'tools/sdb/data/tools/sdb.exe'), CLI = path.join(ROOT, 'tools/apps2samsung-cli/apps2samsung-cli.exe');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function sdb(ip, ...args) { return spawnSync(SDB, ['-s', ip + ':26101', ...args], { encoding: 'utf8', timeout: 15000 }).stdout || ''; }

function install(ip) {
    const r = spawnSync(CLI, ['install', path.join(ROOT, 'build/AjTvPhotoApp.wgt'), '--tv', ip, '--tizen-cert', '--plain', '--quiet'], { stdio: 'inherit', timeout: 110000 });
    if (r.status !== 0) throw new Error('install failed, exit code ' + r.status);
}
/* Debug mode only answers when the app is not running yet, so it is stopped first.
 * Right after sdb has started, the port sometimes does not answer; a second try then works. */
async function debug(ip) {
    for (let i = 0; i < 2; i++) { await start(ip); if (await answers()) return; }
    throw new Error('the debug port does not answer');
}
async function answers() {
    for (let i = 0; i < 8; i++) {
        try { if ((await (await fetch('http://127.0.0.1:' + PORT + '/json', { signal: AbortSignal.timeout(2000) })).json()).length) return true; } catch (e) {}
        await sleep(500);
    }
    return false;
}
async function start(ip) {
    spawnSync(SDB, ['connect', ip], { timeout: 15000 });
    sdb(ip, 'shell', '0', 'was_kill', APP);
    await sleep(1500);
    const p = spawn(SDB, ['-s', ip + ':26101', 'shell', '0', 'debug', APP], { stdio: ['ignore', 'pipe', 'ignore'] });
    const port = await new Promise((ok, no) => {
        let out = '';
        const timer = setTimeout(() => { p.kill(); no(new Error('no debug port: ' + (out || 'the TV printed nothing'))); }, 20000);
        p.stdout.on('data', d => { out += d; const m = /port: *(\d+)/.exec(out); if (m) { clearTimeout(timer); ok(m[1]); } });
    });
    p.unref(); p.stdout.unref();
    sdb(ip, 'forward', 'tcp:' + PORT, 'tcp:' + port);
    await sleep(1000);
}
async function connect() {
    const pages = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
    const ws = new WebSocket(pages[0].webSocketDebuggerUrl), open = new Map();
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no debug connection; run "debug" first')); });
    let n = 0;
    ws.onmessage = m => { const d = JSON.parse(m.data); if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } };
    const send = (method, params) => new Promise((ok, no) => {
        open.set(++n, d => d.error ? no(new Error(d.error.message)) : ok(d.result));
        ws.send(JSON.stringify({ id: n, method, params }));
    });
    const js = async code => {
        const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
        return r.result.value;
    };
    return { send, js, close: () => ws.close() };
}
module.exports = { install, debug, connect };

if (require.main === module) (async () => {
    const [ip, command, arg] = process.argv.slice(2);
    if (command === 'install') return install(ip);
    if (command === 'debug') { await debug(ip); console.log('debug mode is on'); process.exit(0); }
    const tv = await connect();
    if (command === 'eval') console.log(await tv.js(arg));
    else throw new Error('unknown command: ' + command);
    tv.close();
})().catch(e => { console.error(e.message); process.exit(1); });
