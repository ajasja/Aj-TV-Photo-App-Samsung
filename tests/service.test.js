'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const mockSmb = require('./mock-smb.js');
const SERVICE = path.join(__dirname, '..', 'app', 'service', 'service.js');
const TOKEN = 'ab'.repeat(16);

async function setup(t, port, extraArgs) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ajtv-'));
    const share = path.join(dir, 'share'), mounts = path.join(dir, 'media');
    fs.mkdirSync(path.join(share, 'Počitnice š ž 🌞', 'deep', 'deeper'), { recursive: true });
    fs.mkdirSync(path.join(share, 'empty'));
    fs.mkdirSync(path.join(share, 'many'));
    for (let i = 0; i < 1500; i++) fs.writeFileSync(path.join(share, 'many', 'IMG_' + i + '.jpg'), '');
    const big = Buffer.alloc(1500000); for (let i = 0; i < big.length; i++) big[i] = (i * 7 + (i >> 8)) & 255;
    const photo = path.join(share, 'Počitnice š ž 🌞', 'čaj & 100%.jpg');
    fs.writeFileSync(photo, big);
    fs.utimesSync(photo, new Date('2018-01-08T18:44:38Z'), new Date('2018-01-08T18:44:38Z'));
    fs.mkdirSync(path.join(mounts, 'USBDriveA1', 'Slike'), { recursive: true });
    fs.mkdirSync(path.join(mounts, 'other'));
    fs.writeFileSync(path.join(mounts, 'USBDriveA1', 'Slike', 'a.jpg'), big);
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
    const smb = mockSmb(share), smbPort = await smb.listen();
    const child = spawn(process.execPath, [...(extraArgs || []), SERVICE],
        { env: { ...process.env, AJTV_PORT: port, AJTV_MOUNTS: mounts, AJTV_STALL_MS: 1500 }, stdio: 'inherit' });
    t.after(() => { child.kill(); smb.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
    const base = 'http://127.0.0.1:' + port;
    for (let i = 0; i < 50; i++) { try { await fetch(base + '/ping'); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
    const url = (p, q) => base + p + '?' + Object.entries({ t: TOKEN, ...q }).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    const get = async (p, q) => (await fetch(url(p, q))).json();
    const post = async (p, o) => (await fetch(url(p), { method: 'POST', body: JSON.stringify(o) })).json();
    const login = { host: '127.0.0.1', port: smbPort, share: 'photos', user: 'aj', pass: 'topsecret' };
    return { base, url, get, post, login, smb, smbPort, big, child };
}

test('token', async t => {
    const s = await setup(t, 18201);
    assert.equal((await fetch(s.base + '/drives')).status, 403);
    assert.equal((await s.post('/claim', { token: 'short' })).ok, false);
    assert.equal((await s.post('/claim', { token: TOKEN })).ok, true);
    assert.equal((await s.post('/claim', { token: TOKEN })).ok, true, 'the same app may claim again');
    assert.equal((await s.post('/claim', { token: 'cd'.repeat(16) })).ok, false, 'another app may not');
    assert.equal((await fetch(s.base + '/list?src=usb&path=USBDriveA1&t=' + 'cd'.repeat(16))).status, 403);
});

for (const old of [false, true]) test('SMB: list, read, errors' + (old ? ' (without Buffer.alloc and Buffer.from)' : ''), async t => {
    const s = await setup(t, old ? 18203 : 18202, old ? ['--no-deprecation', '-r', path.join(__dirname, 'old-node.js')] : []);
    await s.post('/claim', { token: TOKEN });
    assert.equal((await s.get('/list', { src: 'smb', path: '' })).kind, 'setup');
    assert.equal((await s.post('/connect', { ...s.login, user: 'bad' })).kind, 'login');
    assert.equal((await s.post('/connect', { ...s.login, share: 'nope' })).kind, 'share');
    assert.equal((await s.post('/connect', { ...s.login, port: 1 })).kind, 'server');
    assert.equal((await s.post('/connect', { ...s.login, path: '/nope' })).kind, 'folder');
    assert.equal((await s.post('/connect', { ...s.login, guest: true })).ok, true);
    assert.equal((await s.post('/connect', s.login)).ok, true);

    // picking a folder uses its own connection, so the slideshow's stays
    assert.deepEqual((await s.post('/browse', s.login)).folders.sort(), ['Počitnice š ž 🌞', 'empty', 'many'].sort());
    const inside = await s.post('/browse', { ...s.login, path: 'Počitnice š ž 🌞' });
    assert.deepEqual([inside.folders, inside.photos], [['deep'], 1]);
    assert.equal((await s.post('/browse', { ...s.login, path: 'nope' })).kind, 'folder');
    assert.equal((await s.post('/browse', { ...s.login, share: 'nope' })).kind, 'share');
    assert.equal((await s.post('/browse', { ...s.login, user: 'bad' })).kind, 'login');

    const top = await s.get('/list', { src: 'smb', path: '' });
    assert.deepEqual(top.entries.map(e => e.name).sort(), ['Počitnice š ž 🌞', 'empty', 'many'].sort());
    assert.ok(top.entries.every(e => e.isDir));
    assert.deepEqual((await s.get('/list', { src: 'smb', path: '/empty' })).entries, []);
    assert.equal((await s.get('/list', { src: 'smb', path: '/many' })).entries.length, 1500);
    const inner = await s.get('/list', { src: 'smb', path: '/Počitnice š ž 🌞' });
    const p = inner.entries.find(e => !e.isDir);
    assert.deepEqual([p.name, p.size, p.mtime], ['čaj & 100%.jpg', s.big.length, Date.parse('2018-01-08T18:44:38Z')]);

    const file = { src: 'smb', path: '/Počitnice š ž 🌞/čaj & 100%.jpg' };
    const whole = await fetch(s.url('/file', file));
    assert.equal(whole.headers.get('content-type'), 'image/jpeg');
    assert.ok(Buffer.from(await whole.arrayBuffer()).equals(s.big));
    for (const [range, from, to] of [['bytes=0-131071', 0, 131072], ['bytes=262000-262200', 262000, 262201], ['bytes=-100', s.big.length - 100, s.big.length], ['bytes=1499990-9999999', 1499990, s.big.length]]) {
        const r = await fetch(s.url('/file', file), { headers: { Range: range } });
        assert.equal(r.status, 206);
        assert.ok(Buffer.from(await r.arrayBuffer()).equals(s.big.subarray(from, to)), range);
    }
    assert.equal((await fetch(s.url('/file', file), { headers: { Range: 'bytes=9999999-' } })).status, 416);
    assert.equal((await (await fetch(s.url('/file', { src: 'smb', path: '/many/IMG_1.jpg' }))).arrayBuffer()).byteLength, 0);
    assert.equal((await fetch(s.url('/file', { src: 'smb', path: '/gone.jpg' }))).status, 502);
    await new Promise(r => setTimeout(r, 100));
    assert.equal(s.smb.open, 0, 'every file and folder was closed again');
    assert.equal(s.smb.writes, 0, 'nothing that could change the share was sent');
    assert.ok(!JSON.stringify(await s.get('/logs')).includes('topsecret'), 'no password in the log');
});

test('SMB: reconnects after a lost connection, and a silent server is noticed', async t => {
    const s = await setup(t, 18204);
    await s.post('/claim', { token: TOKEN });
    await s.post('/connect', s.login);
    s.smb.cut();
    await new Promise(r => setTimeout(r, 100));
    const lists = await Promise.all([1, 2, 3].map(() => s.get('/list', { src: 'smb', path: '' })));
    assert.ok(lists.every(l => l.ok), 'three requests at once share the new connection');
    s.smb.frozen = true;
    const lost = await s.get('/list', { src: 'smb', path: '' });
    assert.deepEqual([lost.ok, lost.kind], [false, 'server']);
    s.smb.frozen = false;
    assert.equal((await s.get('/list', { src: 'smb', path: '' })).ok, true);
});

test('USB: list, read and no way out of the drive', async t => {
    const s = await setup(t, 18205);
    await s.post('/claim', { token: TOKEN });
    assert.deepEqual((await s.get('/drives')).drives, ['USBDriveA1']);
    assert.deepEqual((await s.get('/list', { src: 'usb', path: 'USBDriveA1/Slike' })).entries.map(e => [e.name, e.isDir, e.size]), [['a.jpg', false, s.big.length]]);
    const r = await fetch(s.url('/file', { src: 'usb', path: 'USBDriveA1/Slike/a.jpg' }), { headers: { Range: 'bytes=5-9' } });
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(s.big.subarray(5, 10)));
    for (const p of ['', '..', '../secret.txt', 'USBDriveA1/../../secret.txt', 'USBDriveA1\\..\\..\\secret.txt', '/etc/passwd'])
        for (const route of ['/list', '/file'])
            assert.equal((await fetch(s.url(route, { src: 'usb', path: p }))).status, 502, route + ' ' + p);
});

test('quit ends the service', async t => {
    const s = await setup(t, 18206);
    await s.post('/claim', { token: TOKEN });
    const ended = new Promise(r => s.child.on('exit', r));
    assert.equal((await s.post('/quit', {})).ok, true);
    assert.equal(await ended, 0);
});
