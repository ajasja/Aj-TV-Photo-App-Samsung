/* A tiny read-only SMB 2.1 server for tests. It serves a local folder as the share "photos".
 * It does not check passwords: the user "bad" is refused, everyone else is let in.
 * Commands that would change something are counted in `writes`, so a test can prove there are none. */
'use strict';
const net = require('net'), fs = require('fs'), path = require('path');

module.exports = function mockSmb(root) {
    const state = { writes: 0, frozen: false, sockets: new Set() };
    const FILETIME = ms => (BigInt(Math.round(ms)) + 11644473600000n) * 10000n;
    const server = net.createServer(sock => {
        state.sockets.add(sock);
        sock.on('close', () => state.sockets.delete(sock));
        sock.on('error', () => {});
        let rx = Buffer.alloc(0), round = 0;
        const files = new Map(); let nextId = 1;
        sock.on('data', d => {
            rx = Buffer.concat([rx, d]);
            while (rx.length >= 4) {
                const n = rx.readUInt32BE(0);
                if (rx.length < 4 + n) break;
                const msg = rx.subarray(4, 4 + n); rx = rx.subarray(4 + n);
                if (!state.frozen) handle(msg);
            }
        });
        function reply(req, status, body, tree) {
            const h = Buffer.alloc(64);
            req.copy(h, 0, 0, 64);
            h.writeUInt32LE(status >>> 0, 8); h.writeUInt16LE(64, 14); h.writeUInt32LE(1, 16);
            if (tree) h.writeUInt32LE(tree, 36);
            h.writeUInt32LE(7, 40); h.fill(0, 48);
            const len = Buffer.alloc(4); len.writeUInt32BE(64 + body.length);
            sock.write(Buffer.concat([len, h, body]));
        }
        const err = (req, status) => reply(req, status, Buffer.alloc(9));
        function handle(m) {
            const cmd = m.readUInt16LE(12), b = m.subarray(64);
            if (cmd === 0) {
                const r = Buffer.alloc(65);
                r.writeUInt16LE(65, 0); r.writeUInt16LE(1, 2); r.writeUInt16LE(0x0210, 4);
                r.writeUInt32LE(1048576, 28); r.writeUInt32LE(1048576, 32); r.writeUInt32LE(1048576, 36);
                return reply(m, 0, r);
            }
            if (cmd === 1) {
                if (round++ === 0) {
                    const t2 = Buffer.alloc(60);
                    t2.write('NTLMSSP\0', 0, 'latin1'); t2.writeUInt32LE(2, 8);
                    t2.fill(0x11, 24, 32); t2.writeUInt16LE(4, 40); t2.writeUInt16LE(4, 42); t2.writeUInt32LE(56, 44);
                    const r = Buffer.alloc(8); r.writeUInt16LE(9, 0); r.writeUInt16LE(72, 4); r.writeUInt16LE(60, 6);
                    return reply(m, 0xC0000016, Buffer.concat([r, t2]));
                }
                const t3 = b.subarray(24), ul = t3.readUInt16LE(36), uo = t3.readUInt32LE(40);
                if (t3.toString('utf16le', uo, uo + ul) === 'bad') return err(m, 0xC000006D);
                const r = Buffer.alloc(9); r.writeUInt16LE(9, 0);
                return reply(m, 0, r);
            }
            if (cmd === 3) {
                const unc = b.toString('utf16le', 8, 8 + b.readUInt16LE(6));
                if (!/\\photos$/i.test(unc)) return err(m, 0xC00000CC);
                const r = Buffer.alloc(16); r.writeUInt16LE(16, 0);
                return reply(m, 0, r, 5);
            }
            if (cmd === 5) {
                if (b.readUInt32LE(36) !== 1 || (b.readUInt32LE(24) & 0x000D0156)) state.writes++;
                const name = b.toString('utf16le', 56, 56 + b.readUInt16LE(46)).replace(/\\/g, '/');
                const full = path.join(root, name);
                let st;
                try { st = fs.statSync(full); } catch (e) { return err(m, 0xC0000034); }
                if (st.isDirectory() !== !!(b.readUInt32LE(40) & 1)) return err(m, 0xC0000103);
                const id = nextId++;
                files.set(id, { full, st, left: null });
                const r = Buffer.alloc(89); r.writeUInt16LE(89, 0);
                r.writeBigUInt64LE(BigInt(st.isFile() ? st.size : 0), 48); r.writeUInt32LE(id, 64);
                return reply(m, 0, r);
            }
            if (cmd === 6) { files.delete(b.readUInt32LE(8)); state.open = files.size; return reply(m, 0, Buffer.alloc(60)); }
            if (cmd === 14) {
                const f = files.get(b.readUInt32LE(8));
                if (!f.left) f.left = ['.', '..'].concat(fs.readdirSync(f.full));
                if (!f.left.length) return err(m, 0x80000006);
                const out = []; let size = 0;
                while (f.left.length && size < 60000) {              // long folders take several rounds
                    const name = f.left.shift(), st = fs.statSync(path.join(f.full, name)), nb = Buffer.from(name, 'utf16le');
                    const e = Buffer.alloc((64 + nb.length + 7) & ~7);
                    e.writeUInt32LE(e.length, 0); e.writeBigUInt64LE(FILETIME(st.mtimeMs), 24);
                    e.writeBigUInt64LE(BigInt(st.size), 40); e.writeUInt32LE(st.isDirectory() ? 0x10 : 0x20, 56);
                    e.writeUInt32LE(nb.length, 60); nb.copy(e, 64);
                    out.push(e); size += e.length;
                }
                out[out.length - 1].writeUInt32LE(0, 0);
                const r = Buffer.alloc(8); r.writeUInt16LE(9, 0); r.writeUInt16LE(72, 2); r.writeUInt32LE(size, 4);
                return reply(m, 0, Buffer.concat([r].concat(out)));
            }
            if (cmd === 8) {
                const f = files.get(b.readUInt32LE(16)), len = b.readUInt32LE(4), off = Number(b.readBigUInt64LE(8));
                if (off >= f.st.size) return err(m, 0xC0000011);
                const data = Buffer.alloc(Math.min(len, f.st.size - off)), fd = fs.openSync(f.full, 'r');
                fs.readSync(fd, data, 0, data.length, off); fs.closeSync(fd);
                const r = Buffer.alloc(16); r.writeUInt16LE(17, 0); r[2] = 80; r.writeUInt32LE(data.length, 4);
                return reply(m, 0, Buffer.concat([r, data]));
            }
            state.writes++;
            err(m, 0xC00000BB);
        }
    });
    state.server = server;
    state.cut = () => state.sockets.forEach(s => s.destroy());
    state.listen = port => new Promise(ok => server.listen(port || 0, '127.0.0.1', () => ok(server.address().port)));
    state.stop = () => { state.cut(); server.close(); };
    return state;
};
