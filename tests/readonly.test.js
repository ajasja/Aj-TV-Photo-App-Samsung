/* The app must never change a photo. These tests fail when code is added that could. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..', 'app');
const service = fs.readFileSync(path.join(APP, 'service', 'service.js'), 'utf8');
const part = re => { const m = re.exec(service); assert.ok(m, 'not found: ' + re); return m[0]; };
const { onlyReads, SMB2 } = new Function(part(/var SMB2 = \{[^}]*\};/) + part(/var FSCTL_PIPE_TRANSCEIVE = \w+;/) + part(/function onlyReads[\s\S]*?\n\}/) + 'return { onlyReads, SMB2 };')();
const create = (access, disposition, options) => { const b = Buffer.alloc(57); b.writeUInt32LE(access, 24); b.writeUInt32LE(disposition, 36); b.writeUInt32LE(options, 40); return b; };
const ioctl = code => { const b = Buffer.alloc(57); b.writeUInt32LE(code, 4); return b; };
const READ = 0x00100081;

test('only reading requests reach a share', () => {
    const allowed = []; for (let c = 0; c < 0x20; c++) if (c !== SMB2.CREATE && c !== SMB2.IOCTL && onlyReads(c, Buffer.alloc(57), 'photos')) allowed.push(c);
    assert.deepEqual(allowed, [0, 1, 3, 6, 8, 14], 'sign in, connect, close, read, list; not write (9), flush (7), lock (10) or set info (17)');
    assert.ok(onlyReads(5, create(READ, 1, 0x40), 'photos')); assert.ok(onlyReads(5, create(READ, 1, 0x01), 'photos'));
    for (const d of [0, 2, 3, 4, 5]) assert.ok(!onlyReads(5, create(READ, d, 0x40), 'photos'), 'creating or overwriting ' + d);
    for (const a of [0x2, 0x4, 0x10, 0x40, 0x100, 0x10000, 0x40000, 0x80000, 0x2000000, 0x10000000, 0x40000000]) assert.ok(!onlyReads(5, create(READ + a, 1, 0x40), 'photos'), 'access ' + a.toString(16));
    assert.ok(!onlyReads(5, create(READ, 1, 0x1040), 'photos'), 'delete on close');
    assert.ok(!onlyReads(5, create(0x0012019F, 1, 0x40), 'photos')); assert.ok(onlyReads(5, create(0x0012019F, 1, 0x40), 'IPC$'), 'the pipe for the list of shares');
    assert.ok(!onlyReads(11, ioctl(0x0011C017), 'photos')); assert.ok(onlyReads(11, ioctl(0x0011C017), 'IPC$')); assert.ok(!onlyReads(11, ioctl(0x001440F2), 'IPC$'));
});
test('there is one way to the server, and it is guarded', () => {
    assert.equal(service.match(/socket\.write\(/g).length, 1);
    assert.match(part(/prototype\._send = function[\s\S]*?\n\};/), /if \(!onlyReads\(command, body, this\.share\)\)[^\n]*return[\s\S]*socket\.write\(/);
});
test('files on a USB drive are only read', () => {
    assert.deepEqual([...new Set(service.match(/\bfs\.\w+/g))].sort(), ['fs.createReadStream', 'fs.lstat', 'fs.readdir', 'fs.realpathSync', 'fs.stat']);
    assert.deepEqual([...new Set([...service.matchAll(/require\(([^)]*)\)/g)].map(m => m[1]))].sort(), ["'crypto'", "'fs'", "'http'", "'net'"]);
});
test('the page has no access to files, and the app does not ask for the right to write', () => {
    for (const f of fs.readdirSync(path.join(APP, 'js'))) assert.doesNotMatch(fs.readFileSync(path.join(APP, 'js', f), 'utf8'), /tizen\.(filesystem|content|download|archive)|webapis\.(?!appcommon)\w+\.\w*(write|delete)/i, f);
    const rights = [...fs.readFileSync(path.join(APP, 'config.xml'), 'utf8').matchAll(/privilege name="[^"]*\/([\w.]+)"/g)].map(m => m[1]);
    assert.ok(rights.includes('filesystem.read')); assert.ok(!rights.some(r => /write|content/.test(r)), rights.join());
});
