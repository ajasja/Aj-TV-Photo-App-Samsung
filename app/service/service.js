/* AJ's TV Photos: background service (Node.js on the TV, plain ES5, no packages).
 *
 * A web app cannot open SMB connections, so this small web server on 127.0.0.1
 * does it. It can only READ: there is no code here that writes, renames or
 * deletes anything on a share or drive.
 *
 *   GET  /ping                    version and state (the only request without a token)
 *   POST /claim   {token}         the first token after a start is the one that counts
 *   POST /connect {host, port, share, user, pass, domain, guest, path}
 *   POST /shares  {host, port, user, pass, domain, guest}
 *   GET  /drives                  USB drives
 *   GET  /list?src=smb|usb&path=  name, folder or file, size, modified time
 *   GET  /file?src=smb|usb&path=  file contents, with byte ranges
 *   GET  /logs                    recent log lines (never contains the password)
 *   POST /quit                    ends the service, used after an update
 *
 * The SMB client is based on Tessel 1.58.1 by Patrick (MIT licence, see
 * licenses/TESSEL-MIT.txt), commit 42bc2c1, changed in December 2026.
 * Based on Tessel by Patrick, https://github.com/PatrickSt1991/tessel-tizen-tv
 *
 * Everything is inside one function, because Tizen 10 needs that.
 */
(function (hostModule) {
'use strict';

var http   = require('http');
var net    = require('net');
var crypto = require('crypto');
var fs     = require('fs');

var VERSION = '__APP_VERSION__';
var ENV     = (typeof process !== 'undefined' && process.env) || {};
var PORT    = parseInt(ENV.AJTV_PORT, 10) || 8137;          // the variables are for tests on a PC
var MOUNTS  = ENV.AJTV_MOUNTS || '/opt/media';
var STALL_MS = parseInt(ENV.AJTV_STALL_MS, 10) || 15000;    // no answer for this long: connection is dead

/* The TV's Node runtime predates Buffer.alloc / Buffer.from (added in Node
 * 4.5/5.10) — it only has the legacy `new Buffer()` constructor. Without this
 * shim every SMB request throws "Buffer.alloc is not a function" the moment a
 * connection is built, so /smb/ping works but /smb/connect hangs and times out.
 * Polyfill onto the legacy constructor, matching alloc's zero-fill semantics. */
if (typeof Buffer.alloc !== 'function') {
    Buffer.alloc = function (size, fill) {
        var b = new Buffer(size);
        b.fill(fill === undefined ? 0 : fill);
        return b;
    };
}
if (typeof Buffer.from !== 'function') {
    Buffer.from = function (data, encoding) { return new Buffer(data, encoding); };
}

/* ── log, read with GET /logs ─────────────────────────────────────────────── */
var LOGS = [];
function log(msg, data) {
    var line = new Date().toISOString() + ' ' + msg;
    if (data !== undefined) { try { line += ' ' + (typeof data === 'object' ? JSON.stringify(data) : data); } catch (e) {} }
    LOGS.push(line);
    if (LOGS.length > 500) LOGS.shift();
}

/* ============================================================================
 * MD4  (RFC 1320) — needed for the NT hash; Node's crypto may lack md4 on the
 * TV's OpenSSL build, so we carry our own and never gamble on the provider.
 * ==========================================================================*/
function md4(buf) {
    function rol(x, n) { return (x << n) | (x >>> (32 - n)); }
    function add(a, b) { return (a + b) | 0; }
    var F = function (x, y, z) { return (x & y) | (~x & z); };
    var G = function (x, y, z) { return (x & y) | (x & z) | (y & z); };
    var H = function (x, y, z) { return x ^ y ^ z; };

    var len = buf.length;
    var bitLen = len * 8;
    var withPad = len + 1;
    while (withPad % 64 !== 56) withPad++;
    var m = Buffer.alloc(withPad + 8, 0);
    buf.copy(m, 0);
    m[len] = 0x80;
    m.writeUInt32LE(bitLen >>> 0, withPad);
    m.writeUInt32LE(Math.floor(bitLen / 4294967296) >>> 0, withPad + 4);

    var a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
    var X = new Array(16);
    for (var off = 0; off < m.length; off += 64) {
        for (var i = 0; i < 16; i++) X[i] = m.readUInt32LE(off + i * 4);
        var aa = a, bb = b, cc = c, dd = d;
        var r1 = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15];
        var s1 = [3,7,11,19];
        for (i = 0; i < 16; i++) {
            var k = r1[i];
            var sh = s1[i % 4];
            if      ((i & 3) === 0) a = rol(add(a, F(b, c, d) + X[k] | 0), sh);
            else if ((i & 3) === 1) d = rol(add(d, F(a, b, c) + X[k] | 0), sh);
            else if ((i & 3) === 2) c = rol(add(c, F(d, a, b) + X[k] | 0), sh);
            else                    b = rol(add(b, F(c, d, a) + X[k] | 0), sh);
        }
        var r2 = [0,4,8,12,1,5,9,13,2,6,10,14,3,7,11,15];
        var s2 = [3,5,9,13];
        for (i = 0; i < 16; i++) {
            k = r2[i]; sh = s2[i % 4];
            var g = (0x5a827999) | 0;
            if      ((i & 3) === 0) a = rol(add(a, (G(b, c, d) + X[k] | 0) + g | 0), sh);
            else if ((i & 3) === 1) d = rol(add(d, (G(a, b, c) + X[k] | 0) + g | 0), sh);
            else if ((i & 3) === 2) c = rol(add(c, (G(d, a, b) + X[k] | 0) + g | 0), sh);
            else                    b = rol(add(b, (G(c, d, a) + X[k] | 0) + g | 0), sh);
        }
        var r3 = [0,8,4,12,2,10,6,14,1,9,5,13,3,11,7,15];
        var s3 = [3,9,11,15];
        for (i = 0; i < 16; i++) {
            k = r3[i]; sh = s3[i % 4];
            var h = (0x6ed9eba1) | 0;
            if      ((i & 3) === 0) a = rol(add(a, (H(b, c, d) + X[k] | 0) + h | 0), sh);
            else if ((i & 3) === 1) d = rol(add(d, (H(a, b, c) + X[k] | 0) + h | 0), sh);
            else if ((i & 3) === 2) c = rol(add(c, (H(d, a, b) + X[k] | 0) + h | 0), sh);
            else                    b = rol(add(b, (H(c, d, a) + X[k] | 0) + h | 0), sh);
        }
        a = add(a, aa); b = add(b, bb); c = add(c, cc); d = add(d, dd);
    }
    var out = Buffer.alloc(16);
    out.writeUInt32LE(a >>> 0, 0); out.writeUInt32LE(b >>> 0, 4);
    out.writeUInt32LE(c >>> 0, 8); out.writeUInt32LE(d >>> 0, 12);
    return out;
}
function hmacMd5(key, data)    { return crypto.createHmac('md5',    key).update(data).digest(); }
function hmacSha256(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }

/* The TV's native Buffer.from accepts typed arrays/strings but throws "this is
 * not a typed array" on a plain number array — and the polyfill above never
 * runs because Buffer.from already exists. Build small constant byte buffers
 * via Buffer.alloc + index assignment, which the runtime does support. */
function bytes(arr) {
    var b = Buffer.alloc(arr.length);
    for (var i = 0; i < arr.length; i++) b[i] = arr[i] & 0xFF;
    return b;
}
/* The TV's partial Buffer can't do string encodings ('ucs2'/'binary' throw
 * "<enc> is not a function"), so build/decode UTF-16LE and ASCII by hand. */
function utf16le(str) {
    str = (str == null) ? '' : String(str);
    var b = Buffer.alloc(str.length * 2);
    for (var i = 0; i < str.length; i++) b.writeUInt16LE(str.charCodeAt(i) & 0xFFFF, i * 2);
    return b;
}
function fromUtf16le(buf, start, end) {
    var s = '';
    for (var i = start; i + 1 < end; i += 2) s += String.fromCharCode(buf.readUInt16LE(i));
    return s;
}
function asciiBytes(str) {
    var b = Buffer.alloc(str.length);
    for (var i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 0xFF;
    return b;
}
/* Same reason for UTF-8 and base64: on Tizen 5.5 Buffer.from(str, 'utf8')
 * throws "utf8 is not a function" (issue #170), so encode both by hand. */
function utf8Bytes(str) {
    str = (str == null) ? '' : String(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c >= 0xD800 && c < 0xDC00 && i + 1 < str.length) {
            var d = str.charCodeAt(i + 1);
            if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
        }
        if (c >= 0xD800 && c < 0xE000) c = 0xFFFD;   // lone surrogate
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return bytes(out);
}
/* ── 64-bit LE helpers (JS-number-safe up to 2^53 ≈ 9 PB, plenty for files) ─ */
function writeU64LE(b, off, n) { b.writeUInt32LE(n % 4294967296 >>> 0, off); b.writeUInt32LE(Math.floor(n / 4294967296) >>> 0, off + 4); }
function readU64LE(b, off)     { return b.readUInt32LE(off) + b.readUInt32LE(off + 4) * 4294967296; }

/* ============================================================================
 * SMB2 protocol constants
 * ==========================================================================*/
var SMB2 = {
    NEGOTIATE: 0x0000, SESSION_SETUP: 0x0001, LOGOFF: 0x0002,
    TREE_CONNECT: 0x0003, TREE_DISCONNECT: 0x0004, CREATE: 0x0005,
    CLOSE: 0x0006, READ: 0x0008, IOCTL: 0x000B, QUERY_DIRECTORY: 0x000E
};
var SMB2_NAME = {
    0x0000: 'NEGOTIATE', 0x0001: 'SESSION_SETUP', 0x0002: 'LOGOFF',
    0x0003: 'TREE_CONNECT', 0x0004: 'TREE_DISCONNECT', 0x0005: 'CREATE',
    0x0006: 'CLOSE', 0x0008: 'READ', 0x000B: 'IOCTL', 0x000E: 'QUERY_DIRECTORY'
};
var ST = {
    SUCCESS:               0x00000000,
    MORE_PROCESSING:       0xC0000016,
    NO_MORE_FILES:         0x80000006,
    NO_SUCH_FILE:          0xC000000F,
    END_OF_FILE:           0xC0000011,
    BUFFER_OVERFLOW:       0x80000005,
    PENDING:               0x00000103
};
var FLAGS_SIGNED = 0x00000008;

/* The NT statuses a user can actually do something about.  A bare
 * "TREE_CONNECT failed 0xc00000cc" on the TV screen (and in the issue tracker)
 * tells nobody anything; "no share with that name on the server" points
 * straight at the Share field.  Keyed by the hex string so the table reads
 * like the wire values it mirrors.  Anything not listed keeps the raw hex. */
var NT_STATUS = {
    '0xc000000d': ['STATUS_INVALID_PARAMETER',      'the server rejected the request itself, not the password'],
    '0xc0000022': ['STATUS_ACCESS_DENIED',          'this account is not allowed in here'],
    '0xc0000034': ['STATUS_OBJECT_NAME_NOT_FOUND',  'no such file or folder'],
    '0xc000003a': ['STATUS_OBJECT_PATH_NOT_FOUND',  'no such folder'],
    '0xc0000043': ['STATUS_SHARING_VIOLATION',      'the file is locked by another program'],
    '0xc0000064': ['STATUS_NO_SUCH_USER',           'no such user on the server'],
    '0xc000006a': ['STATUS_WRONG_PASSWORD',         'wrong password'],
    '0xc000006d': ['STATUS_LOGON_FAILURE',          'wrong username or password'],
    '0xc000006f': ['STATUS_INVALID_LOGON_HOURS',    'this account may not log on at this hour'],
    '0xc0000070': ['STATUS_INVALID_WORKSTATION',    'the server refuses logons from this device'],
    '0xc0000071': ['STATUS_PASSWORD_EXPIRED',       'that password has expired'],
    '0xc0000072': ['STATUS_ACCOUNT_DISABLED',       'that account is disabled'],
    '0xc00000bb': ['STATUS_NOT_SUPPORTED',          'the server refused the request (NTLM may be switched off)'],
    '0xc00000cc': ['STATUS_BAD_NETWORK_NAME',       'no share with that name on the server'],
    '0xc000015b': ['STATUS_LOGON_TYPE_NOT_GRANTED', 'this account may not log on over the network'],
    '0xc0000203': ['STATUS_USER_SESSION_DELETED',   'the server dropped the session'],
    '0xc0000234': ['STATUS_ACCOUNT_LOCKED_OUT',     'that account is locked out']
};
function ntHex(status)  { return '0x' + (status >>> 0).toString(16); }
function ntName(status) { var e = NT_STATUS[ntHex(status)]; return e ? e[0] : ''; }
/* "wrong password (STATUS_WRONG_PASSWORD 0xc000006a)" — plain words first for
 * the person reading the TV screen, the codes kept for the bug report. */
function ntText(status) {
    var e = NT_STATUS[ntHex(status)];
    return e ? e[1] + ' (' + e[0] + ' ' + ntHex(status) + ')' : ntHex(status);
}

/* -1 is what a lost connection gives to its open requests. */
function ntFail(status, what) {
    return status === -1 ? fail('server', 'the connection to the server was lost') : new Error(what + ntText(status));
}

/* NTLMSSP negotiate flags: Unicode, NTLM with extended session security
 * (NTLMv2), plus SIGN / 128 / 56 — the set every Windows client sends
 * (github issue #83).
 * `>>> 0` because 0x80000000 turns the OR negative, which writeUInt32LE rejects. */
var NTLM_F = (0x00000001 |    // NEGOTIATE_UNICODE
              0x00000004 |    // REQUEST_TARGET
              0x00000010 |    // NEGOTIATE_SIGN
              0x00000200 |    // NEGOTIATE_NTLM
              0x00008000 |    // NEGOTIATE_ALWAYS_SIGN
              0x00080000 |    // NEGOTIATE_EXTENDED_SESSIONSECURITY
              0x20000000 |    // NEGOTIATE_128
              0x80000000) >>> 0;  // NEGOTIATE_56
var NTLM_ANON = 0x00000800;   // NTLMSSP_NEGOTIATE_ANONYMOUS

/* ============================================================================
 * SmbConnection — one TCP socket to one share, request/response correlated by
 * MessageId so multiple in-flight reads (AVPlay loves to parallelise) are fine.
 * ==========================================================================*/
function SmbConnection(opts) {
    this.host    = opts.host;
    this.port    = opts.port || 445;
    this.share   = opts.share;
    this.user    = opts.user || '';
    this.pass    = opts.pass || '';
    this.domain  = opts.domain || '';
    this.anonymous = !!opts.anonymous;   // guest / no-login session
    this.socket  = null;
    this.rx      = [];            // received chunks not yet framed
    this.rxLen   = 0;             // their total length
    this.msgId   = 0;
    this.sessionId = Buffer.alloc(8);
    this.treeId  = 0;
    this.signKey = null;          // set only if server requires signing
    this.signing = false;
    this.pending = {};            // messageId -> cb(status, header, body)
    this.dead    = false;
    this.dialect = 0;
    this.maxRead = 65536;         // server's MaxReadSize; 64 KiB until NEGOTIATE
    this.waitSince = 0;           // last sign of life while a request is open
}

/* Received bytes are kept as the chunks the socket gave and joined once a
 * whole message is in.  Joining on every chunk copied a 256 KiB READ reply
 * up to twenty times over while it came in, gigabytes of garbage in an
 * evening of playback on a TV with little memory to spare (issue #233). */
SmbConnection.prototype._take = function (chunk) {
    this.waitSince = Date.now();
    this.rx.push(chunk);
    this.rxLen += chunk.length;
    this._frame();
};
SmbConnection.prototype._frame = function () {
    /* Direct-TCP transport: 4-byte length prefix (00 + 24-bit BE) per message. */
    while (this.rxLen >= 4) {
        if (this.rx[0].length < 4) this.rx = [Buffer.concat(this.rx, this.rxLen)];
        var head = this.rx[0];
        var msgLen = (head[1] << 16) | (head[2] << 8) | head[3];
        if (this.rxLen < 4 + msgLen) break;
        var all = this.rx.length === 1 ? head : Buffer.concat(this.rx, this.rxLen);
        var msg = all.slice(4, 4 + msgLen);
        this.rxLen -= 4 + msgLen;
        this.rx = this.rxLen ? [all.slice(4 + msgLen)] : [];
        this._dispatch(msg);
    }
};
SmbConnection.prototype._dispatch = function (msg) {
    if (msg.length < 64) return;
    var status = msg.readUInt32LE(8);
    var cmd    = msg.readUInt16LE(12);
    var mid    = readU64LE(msg, 24);
    /* Async interim STATUS_PENDING: ignore, the real response follows. */
    if (status === ST.PENDING) return;
    var cb = this.pending[mid];
    if (!cb) return;
    delete this.pending[mid];
    var body = msg.slice(64);
    cb(status, msg.slice(0, 64), body);
};
SmbConnection.prototype._die = function (why) {
    if (this.dead) return;
    this.dead = true;
    clearInterval(this.watchdog);
    var pendingCmds = Object.keys(this.pending).length;
    log('SMB_DEAD', { why: why,
                      lastSent: SMB2_NAME[this.lastSentCmd] || ('0x' + (this.lastSentCmd || 0).toString(16)),
                      pendingCount: pendingCmds });
    var p = this.pending; this.pending = {};
    for (var k in p) try { p[k](-1, null, null); } catch (e) {}
    try { if (this.socket) this.socket.destroy(); } catch (e) {}
};

/* Build a 64-byte SMB2 sync header. */
SmbConnection.prototype._header = function (command, creditCharge) {
    var charge = creditCharge || 1;
    var h = Buffer.alloc(64);
    h.writeUInt32BE(0xFE534D42, 0);         // 0xFE 'S' 'M' 'B'
    h.writeUInt16LE(64, 4);                  // StructureSize
    h.writeUInt16LE(charge, 6);              // CreditCharge
    h.writeUInt32LE(0, 8);                    // Status (req: 0)
    h.writeUInt16LE(command, 12);
    h.writeUInt16LE(64, 14);                  // CreditRequest (ask generously)
    h.writeUInt32LE(0, 16);                   // Flags
    h.writeUInt32LE(0, 20);                   // NextCommand
    /* MS-SMB2 §3.2.4.1.5: a multi-credit request (CreditCharge > 1) consumes
     * `charge` consecutive MessageIds.  The next request must skip past the
     * reserved range; the server treats reuse of any reserved MessageId as a
     * protocol violation and silently FINs the TCP connection (which is
     * exactly the AVI failure mode reported by the tester -- first READ at
     * mid=5 with charge=4 reserved [5..8], so mid=6 for the next READ
     * collided and Samba closed us).  Always advance by charge, not by 1. */
    var id = this.msgId;
    this.msgId += charge;
    writeU64LE(h, 24, id);
    h.writeUInt32LE(0, 32);                   // Reserved
    h.writeUInt32LE(this.treeId >>> 0, 36);
    this.sessionId.copy(h, 40);
    // Signature (48..63) left zero
    return { buf: h, id: id };
};

/* The last gate before the network: only requests that cannot change anything on a share get through.
 * Opening: an existing file or folder (disposition FILE_OPEN), read access only, no delete-on-close.
 * The list of shares needs a two-way named pipe, which only exists on IPC$, where there are no files. */
function onlyReads(command, body, share) {
    var pipe = share === 'IPC$', access, options;
    if (command === SMB2.CREATE) {
        access = body.readUInt32LE(24); options = body.readUInt32LE(40);
        return body.readUInt32LE(36) === 1 && (options === 0x01 || options === 0x40) &&
               (access === 0x00100081 || (pipe && access === 0x0012019F));
    }
    if (command === SMB2.IOCTL) return pipe && body.readUInt32LE(4) === FSCTL_PIPE_TRANSCEIVE;
    return [SMB2.NEGOTIATE, SMB2.SESSION_SETUP, SMB2.TREE_CONNECT, SMB2.CLOSE, SMB2.READ, SMB2.QUERY_DIRECTORY].indexOf(command) >= 0;
}

/* Send header+body, optionally signed, register the callback. */
SmbConnection.prototype._send = function (command, body, creditCharge, cb) {
    if (this.dead) return cb(-1, null, null);
    if (!onlyReads(command, body, this.share)) { log('SMB_REFUSED', 'not a read request: ' + command); return cb(-1, null, null); }
    var hdr = this._header(command, creditCharge);
    /* SESSION_SETUP requests are never signed: the server derives the session
     * key from the very NTLM message the request carries, so it has nothing to
     * check a signature against yet. Windows answers a signed one with
     * STATUS_INVALID_PARAMETER (github issue #83) and Samba with
     * `server signing = mandatory` drops the connection. Signing starts with
     * the first request after the session is up. */
    if (this.signing && this.signKey && command !== SMB2.SESSION_SETUP) {
        hdr.buf.writeUInt32LE(FLAGS_SIGNED, 16);
        var full = Buffer.concat([hdr.buf, body]);
        var sig = hmacSha256(this.signKey, full).slice(0, 16);
        sig.copy(hdr.buf, 48);
        var packet = Buffer.concat([hdr.buf, body]);
    } else {
        packet = Buffer.concat([hdr.buf, body]);
    }
    if (!Object.keys(this.pending).length) this.waitSince = Date.now();
    this.pending[hdr.id] = cb;
    this.lastSentCmd = command;
    var pfx = Buffer.alloc(4);
    pfx[0] = 0;
    pfx[1] = (packet.length >> 16) & 0xFF;
    pfx[2] = (packet.length >> 8) & 0xFF;
    pfx[3] = packet.length & 0xFF;
    try { this.socket.write(Buffer.concat([pfx, packet])); }
    catch (e) { this._die('write:' + e.message); }
};

/* ── connect: open socket, then NEGOTIATE → SESSION_SETUP → TREE_CONNECT ──── */
SmbConnection.prototype.connect = function (done) {
    var self = this;

    // Single-shot completion: a connect can only succeed or fail once, so guard
    // against the timer / 'error' / 'close' all racing to call back.
    var settled = false;
    function finish(err) {
        if (settled) return; settled = true;
        clearTimeout(timer);
        if (err && !err.kind) err.kind = 'server';
        done && done(err);
    }
    // net.connect to a dead/filtered host:445 otherwise hangs for the OS TCP
    // timeout (minutes), so the HTTP POST just times out with no explanation.
    var timer = setTimeout(function () {
        log('SMB_CONNECT_TIMEOUT', self.host + ':' + self.port);
        self._die('connect timeout');
        finish(new Error('connect timed out to ' + self.host + ':' + self.port + ' (host/port/firewall?)'));
    }, 8000);

    this.socket = net.connect(this.port, this.host, function () {
        self.tcpOpen = true;
        log('SMB_TCP_OPEN', self.host + ':' + self.port);
        self._negotiate(function (err) {
            if (err) return finish(err);
            self._sessionSetup(function (err2) {
                if (err2) return finish(err2);
                self._treeConnect(finish);
            });
        });
    });
    this.socket.setNoDelay(true);
    /* A server that is switched off sends nothing at all, so its open requests would wait forever. */
    this.watchdog = setInterval(function () {
        if (Object.keys(self.pending).length && Date.now() - self.waitSince > STALL_MS) self._die('no answer');
    }, 1000);
    this.socket.on('data', function (chunk) {
        self._take(chunk);
    });
    this.socket.on('error', function (e) { log('SMB_SOCK_ERR', e.message); self._die('sock:' + e.message); finish(e); });
    this.socket.on('close', function () { self._die('closed'); finish(new Error('connection closed before ready')); });
};

SmbConnection.prototype._negotiate = function (cb) {
    var self = this;
    var dialects = [0x0202, 0x0210];
    var body = Buffer.alloc(36 + dialects.length * 2);
    body.writeUInt16LE(36, 0);                       // StructureSize
    body.writeUInt16LE(dialects.length, 2);          // DialectCount
    body.writeUInt16LE(0x0001, 4);                   // SecurityMode = signing enabled
    body.writeUInt16LE(0, 6);                        // Reserved
    body.writeUInt32LE(0x00000004, 8);               // Capabilities = LARGE_MTU (multi-credit reads on 2.1)
    crypto.randomBytes(16).copy(body, 12);           // ClientGuid
    writeU64LE(body, 28, 0);                         // ClientStartTime
    for (var i = 0; i < dialects.length; i++) body.writeUInt16LE(dialects[i], 36 + i * 2);

    this._send(SMB2.NEGOTIATE, body, 1, function (status, hdr, resp) {
        if (status !== ST.SUCCESS) return cb(new Error('NEGOTIATE failed: ' + ntText(status)));
        self.dialect = resp.readUInt16LE(4);
        var securityMode = resp.readUInt16LE(2);
        self.signing = !!(securityMode & 0x0002); // server marks signing REQUIRED
        // MaxReadSize@32. Clamp our per-READ size to it so we never exceed the
        // server's limit (64 KiB on 2.0.2 → single-credit; larger on 2.1).
        self.maxRead = resp.readUInt32LE(32) || 65536;
        log('SMB_NEGOTIATE', { dialect: '0x' + self.dialect.toString(16), signingRequired: self.signing,
                               maxRead: self.maxRead });
        cb(null);
    });
};

/* NTLMSSP type 1 (negotiate). */
function ntlmType1() {
    var b = Buffer.alloc(32);
    asciiBytes('NTLMSSP\0').copy(b, 0);
    b.writeUInt32LE(1, 8);          // MessageType
    b.writeUInt32LE(NTLM_F, 12);    // NegotiateFlags
    // Domain + Workstation fields left zero
    return b;
}

/* Parse NTLMSSP type 2 (challenge): server challenge + target info blob. */
function parseNtlmType2(buf) {
    var serverChallenge = buf.slice(24, 32);
    var tiLen = buf.readUInt16LE(40);
    var tiOff = buf.readUInt32LE(44);
    var targetInfo = buf.slice(tiOff, tiOff + tiLen);
    return { challenge: serverChallenge, targetInfo: targetInfo };
}

/* Pull MsvAvTimestamp (AvId 0x07) out of target info if present. */
function findAvTimestamp(ti) {
    var p = 0;
    while (p + 4 <= ti.length) {
        var id = ti.readUInt16LE(p), len = ti.readUInt16LE(p + 2);
        if (id === 0x0000) break;          // MsvAvEOL
        if (id === 0x0007 && len === 8) return ti.slice(p + 4, p + 12);
        p += 4 + len;
    }
    return null;
}

/* OR `flag` into MsvAvFlags (AvId 0x06) inside target info, adding the pair
 * before MsvAvEOL if it isn't already there. Used to set the "MIC present"
 * bit (0x2) so servers that pin the authenticate message don't reject us. */
function setMsvAvFlag(ti, flag) {
    var p = 0, eol = ti.length;
    while (p + 4 <= ti.length) {
        var id = ti.readUInt16LE(p), len = ti.readUInt16LE(p + 2);
        if (id === 0x0000) { eol = p; break; }       // MsvAvEOL
        if (id === 0x0006 && len === 4) {            // MsvAvFlags already present
            var out = Buffer.alloc(ti.length); ti.copy(out);
            out.writeUInt32LE((out.readUInt32LE(p + 4) | flag) >>> 0, p + 4);
            return out;
        }
        p += 4 + len;
    }
    var pair = Buffer.alloc(8);
    pair.writeUInt16LE(0x0006, 0); pair.writeUInt16LE(4, 2); pair.writeUInt32LE(flag >>> 0, 4);
    return Buffer.concat([ti.slice(0, eol), pair, ti.slice(eol)]);
}

/* NTLMSSP type 3 (authenticate) + the derived session key. */
SmbConnection.prototype._buildNtlmType3 = function (challengeBuf) {
    var t2 = parseNtlmType2(challengeBuf);

    // NTLMv2 key material
    var ntHash    = md4(utf16le(this.pass));                                   // NT hash
    var idBytes   = utf16le((this.user || '').toUpperCase() + (this.domain || ''));
    var ntlmv2Key = hmacMd5(ntHash, idBytes);

    // "temp" / NTLMv2 client blob
    var clientChallenge = crypto.randomBytes(8);
    var ts = findAvTimestamp(t2.targetInfo);
    var haveTs = !!ts;                       // server sent a timestamp → emit a MIC
    if (!ts) { ts = Buffer.alloc(8, 0); }    // fall back to zero timestamp

    // When emitting a MIC we must flag it in the echoed AV pairs (bit 0x2).
    var targetInfo = haveTs ? setMsvAvFlag(t2.targetInfo, 0x00000002) : t2.targetInfo;

    var blob = Buffer.concat([
        bytes([0x01, 0x01, 0, 0, 0, 0, 0, 0]),  // RespType=1, HiRespType=1, Reserved
        ts,                                           // timestamp (FILETIME)
        clientChallenge,                              // 8 bytes
        bytes([0, 0, 0, 0]),                    // Reserved
        targetInfo,                                   // server's AV pairs, echoed (+MIC flag)
        bytes([0, 0, 0, 0])                     // Reserved
    ]);

    var ntProof = hmacMd5(ntlmv2Key, Buffer.concat([t2.challenge, blob]));
    var ntResp  = Buffer.concat([ntProof, blob]);
    // Spec: with a timestamp present, LM response is Z(24); otherwise LMv2.
    var lmResp  = haveTs
        ? Buffer.alloc(24, 0)
        : Buffer.concat([hmacMd5(ntlmv2Key, Buffer.concat([t2.challenge, clientChallenge])), clientChallenge]);
    var sessionKey = hmacMd5(ntlmv2Key, ntProof);   // ExportedSessionKey (no key exch)

    var domB = utf16le(this.domain);
    var userB = utf16le(this.user);
    var wsB   = utf16le('AJTVPHOTOS');

    // Fixed part: 8 sig + 4 type + 6×8 fields + 4 flags + 8 version + 16 MIC = 88.
    var fixed = 88;
    function field(len, off) { var f = Buffer.alloc(8); f.writeUInt16LE(len, 0); f.writeUInt16LE(len, 2); f.writeUInt32LE(off, 4); return f; }

    var cur = fixed;
    var lmOff = cur; cur += lmResp.length;
    var ntOff = cur; cur += ntResp.length;
    var domOff = cur; cur += domB.length;
    var userOff = cur; cur += userB.length;
    var wsOff = cur; cur += wsB.length;
    // EncryptedRandomSessionKey: empty

    var hdr = Buffer.alloc(fixed);
    asciiBytes('NTLMSSP\0').copy(hdr, 0);
    hdr.writeUInt32LE(3, 8);                       // MessageType
    field(lmResp.length, lmOff).copy(hdr, 12);     // LmChallengeResponse
    field(ntResp.length, ntOff).copy(hdr, 20);     // NtChallengeResponse
    field(domB.length,  domOff).copy(hdr, 28);     // DomainName
    field(userB.length, userOff).copy(hdr, 36);    // UserName
    field(wsB.length,   wsOff).copy(hdr, 44);      // Workstation
    field(0,            cur).copy(hdr, 52);        // EncryptedRandomSessionKey (empty)
    hdr.writeUInt32LE(NTLM_F, 60);                 // NegotiateFlags
    // 64..71 Version = zeros, 72..87 MIC = zeros (filled below)

    var token = Buffer.concat([hdr, lmResp, ntResp, domB, userB, wsB]);

    // MIC = HMAC_MD5(ExportedSessionKey, type1 || type2 || type3-with-zero-MIC).
    if (haveTs) {
        var mic = hmacMd5(sessionKey, Buffer.concat([ntlmType1(), challengeBuf, token]));
        mic.copy(token, 72);
    }
    return { token: token, sessionKey: sessionKey };
};

/* NTLMSSP type 3 for an anonymous (guest) logon: empty NT response, a single
 * zero LM byte, and the ANONYMOUS flag. No session key, so no signing. */
SmbConnection.prototype._buildAnonymousType3 = function () {
    var lmResp = bytes([0x00]);   // Z(1) per MS-NLMP anonymous rule
    var ntResp = Buffer.alloc(0);
    var domB = Buffer.alloc(0), userB = Buffer.alloc(0), wsB = utf16le('AJTVPHOTOS');
    var fixed = 72;
    function field(len, off) { var f = Buffer.alloc(8); f.writeUInt16LE(len, 0); f.writeUInt16LE(len, 2); f.writeUInt32LE(off, 4); return f; }
    var cur = fixed;
    var lmOff = cur; cur += lmResp.length;
    var ntOff = cur; cur += ntResp.length;
    var domOff = cur; cur += domB.length;
    var userOff = cur; cur += userB.length;
    var wsOff = cur; cur += wsB.length;

    var hdr = Buffer.alloc(fixed);
    asciiBytes('NTLMSSP\0').copy(hdr, 0);
    hdr.writeUInt32LE(3, 8);
    field(lmResp.length, lmOff).copy(hdr, 12);
    field(ntResp.length, ntOff).copy(hdr, 20);
    field(domB.length,  domOff).copy(hdr, 28);
    field(userB.length, userOff).copy(hdr, 36);
    field(wsB.length,   wsOff).copy(hdr, 44);
    field(0,            cur).copy(hdr, 52);
    hdr.writeUInt32LE((NTLM_F | NTLM_ANON) >>> 0, 60);
    return { token: Buffer.concat([hdr, lmResp, ntResp, domB, userB, wsB]) };
};

SmbConnection.prototype._sessionSetupRequest = function (token, cb) {
    var body = Buffer.alloc(24 + token.length);
    body.writeUInt16LE(25, 0);                 // StructureSize
    body.writeUInt8(0, 2);                     // Flags
    body.writeUInt8(this.signing ? 0x02 : 0x01, 3); // SecurityMode
    body.writeUInt32LE(0, 4);                  // Capabilities
    body.writeUInt32LE(0, 8);                  // Channel
    body.writeUInt16LE(64 + 24, 12);           // SecurityBufferOffset (from header start)
    body.writeUInt16LE(token.length, 14);      // SecurityBufferLength
    writeU64LE(body, 16, 0);                   // PreviousSessionId
    token.copy(body, 24);
    this._send(SMB2.SESSION_SETUP, body, 1, cb);
};

SmbConnection.prototype._sessionSetup = function (done) {
    var self = this;
    // Round 1: type1
    this._sessionSetupRequest(ntlmType1(), function (status, hdr, resp) {
        if (status !== ST.MORE_PROCESSING)
            return done(new Error('SESSION_SETUP r1 unexpected: ' + ntText(status)));
        // Server assigns SessionId here; use it for every subsequent request.
        hdr.copy(self.sessionId, 0, 40, 48);
        // SESSION_SETUP response: StructureSize(2), SessionFlags(2),
        // SecurityBufferOffset(2)@4, SecurityBufferLength(2)@6.
        var secOff = resp.readUInt16LE(4), secLen = resp.readUInt16LE(6);
        var challenge = resp.slice(secOff - 64, secOff - 64 + secLen);
        var t3;
        if (self.anonymous) {
            // Anonymous sessions have no key, so signing is off regardless of
            // what the server asked for (it'll simply reject if it insists).
            self.signing = false; self.signKey = null;
            t3 = self._buildAnonymousType3();
        } else {
            t3 = self._buildNtlmType3(challenge);
            // Signing key becomes available now; sign from the type3 request onward.
            self.signKey = t3.sessionKey;
        }
        self._sessionSetupRequest(t3.token, function (status2, hdr2, resp2) {
            if (status2 !== ST.SUCCESS)
                return done(fail('login', 'Sign-in failed: ' + ntText(status2)));
            /* MS-SMB2 §3.2.5.1.3: for SMB 2.1+ on a non-anonymous, non-guest
             * session, the client SHOULD sign subsequent messages even when
             * the server's NEGOTIATE response only set SIGNING_ENABLED (not
             * SIGNING_REQUIRED).  Samba allows the first post-auth message
             * unsigned and then closes the TCP socket on the second, which
             * is exactly what we were seeing on AVI playback (first READ
             * succeeds, second READ kills the connection with no response).
             *
             * Read SMB2_SESSION_FLAGS from the response: bit 0x01 = IS_GUEST,
             * 0x02 = IS_NULL.  If neither is set and we have a session key,
             * sign from here on. */
            var sessionFlags = (resp2 && resp2.length >= 4) ? resp2.readUInt16LE(2) : 0;
            var isGuestOrNull = !!(sessionFlags & 0x0003);
            if (!self.anonymous && !isGuestOrNull && self.signKey) {
                self.signing = true;
            }
            log('SMB_AUTH_OK', { anonymous: self.anonymous,
                                  sessionFlags: '0x' + sessionFlags.toString(16),
                                  signing: self.signing });
            done(null);
        });
    });
};

SmbConnection.prototype._treeConnect = function (done) {
    var self = this;
    var unc = utf16le('\\\\' + this.host + '\\' + this.share);
    var body = Buffer.alloc(8 + unc.length);
    body.writeUInt16LE(9, 0);            // StructureSize
    body.writeUInt16LE(0, 2);            // Flags/Reserved
    body.writeUInt16LE(64 + 8, 4);       // PathOffset
    body.writeUInt16LE(unc.length, 6);   // PathLength
    unc.copy(body, 8);
    this._send(SMB2.TREE_CONNECT, body, 1, function (status, hdr) {
        if (status !== ST.SUCCESS) return done(fail('share', 'Share "' + self.share + '" refused: ' + ntText(status)));
        self.treeId = hdr.readUInt32LE(36);
        log('SMB_TREE_OK', { share: self.share, treeId: self.treeId });
        done(null);
    });
};

/* Normalise an incoming /path into an SMB relative name (backslashes, no
 * leading slash). Empty → share root. */
function smbName(path) {
    var p = (path || '').replace(/^[\\/]+/, '').replace(/\//g, '\\');
    return p;
}

/* CREATE (open) returns { fileId(Buffer16), size }. isDir picks the option.
 * The disposition is always FILE_OPEN, so nothing can be created or overwritten.
 * access replaces read-only access only for the share list, which is a named pipe. */
SmbConnection.prototype.open = function (path, isDir, cb, access) {
    var name = utf16le(smbName(path));
    var body = Buffer.alloc(56 + Math.max(name.length, 1));
    body.writeUInt16LE(57, 0);            // StructureSize (fixed 56 + 1 var)
    body.writeUInt8(0, 2);                // SecurityFlags
    body.writeUInt8(0, 3);                // RequestedOplockLevel
    body.writeUInt32LE(2, 4);             // ImpersonationLevel = Impersonation
    writeU64LE(body, 8, 0);               // SmbCreateFlags
    writeU64LE(body, 16, 0);              // Reserved
    body.writeUInt32LE(access || 0x00100081, 24); // DesiredAccess: READ_DATA|READ_ATTR|SYNCHRONIZE
    body.writeUInt32LE(0, 28);            // FileAttributes
    body.writeUInt32LE(0x00000007, 32);   // ShareAccess: READ|WRITE|DELETE
    body.writeUInt32LE(1, 36);            // CreateDisposition = FILE_OPEN
    body.writeUInt32LE(isDir ? 0x00000001 : 0x00000040, 40); // DIRECTORY_FILE / NON_DIRECTORY_FILE
    body.writeUInt16LE(64 + 56, 44);      // NameOffset
    body.writeUInt16LE(name.length, 46);  // NameLength
    body.writeUInt32LE(0, 48);            // CreateContextsOffset
    body.writeUInt32LE(0, 52);            // CreateContextsLength
    if (name.length) name.copy(body, 56);

    this._send(SMB2.CREATE, body, 1, function (status, hdr, resp) {
        if (status !== ST.SUCCESS) return cb(ntFail(status, 'open "' + path + '": '));
        var size   = readU64LE(resp, 48);        // EndOfFile
        var fileId = resp.slice(64, 80);         // 16-byte FileId
        cb(null, { fileId: fileId, size: size });
    });
};

SmbConnection.prototype.close = function (fileId, cb) {
    var body = Buffer.alloc(24);
    body.writeUInt16LE(24, 0);
    body.writeUInt16LE(0, 2);
    body.writeUInt32LE(0, 4);
    fileId.copy(body, 8);
    this._send(SMB2.CLOSE, body, 1, function () { cb && cb(); });
};

/* QUERY_DIRECTORY loop → array of { name, isDir, hidden, size, mtime }. */
SmbConnection.prototype.list = function (path, done) {
    var self = this;
    this.open(path, true, function (err, dir) {
        if (err) return done(err);
        var out = [];
        var pattern = utf16le('*');

        function round(restart) {
            var body = Buffer.alloc(32 + pattern.length);
            body.writeUInt16LE(33, 0);                  // StructureSize
            body.writeUInt8(0x01, 2);                   // FileInformationClass = FileDirectoryInformation
            body.writeUInt8(restart ? 0x01 : 0x00, 3);  // Flags: RESTART_SCANS on first call
            body.writeUInt32LE(0, 4);                   // FileIndex
            dir.fileId.copy(body, 8);                   // FileId
            body.writeUInt16LE(64 + 32, 24);            // FileNameOffset
            body.writeUInt16LE(pattern.length, 26);     // FileNameLength
            body.writeUInt32LE(0x10000, 28);            // OutputBufferLength (64 KiB)
            pattern.copy(body, 32);

            self._send(SMB2.QUERY_DIRECTORY, body, 1, function (status, hdr, resp) {
                if (status === ST.NO_MORE_FILES || status === ST.NO_SUCH_FILE) { self.close(dir.fileId); return done(null, out); }
                if (status !== ST.SUCCESS) { self.close(dir.fileId); return done(ntFail(status, 'list: ')); }
                var bufOff = resp.readUInt16LE(2) - 64;
                var bufLen = resp.readUInt32LE(4);
                parseDirInfo(resp.slice(bufOff, bufOff + bufLen), out);
                round(false);
            });
        }
        round(true);
    });
};

/* Parse FileDirectoryInformation entries (info class 1). */
function parseDirInfo(buf, out) {
    var p = 0;
    while (p < buf.length) {
        var next   = buf.readUInt32LE(p);
        var mtime  = Math.round(readU64LE(buf, p + 24) / 10000 - 11644473600000);   // Windows file time to ms
        var endOf  = readU64LE(buf, p + 40);          // EndOfFile (size)
        var attrs  = buf.readUInt32LE(p + 56);        // FileAttributes
        var nameLn = buf.readUInt32LE(p + 60);
        var name   = fromUtf16le(buf, p + 64, p + 64 + nameLn);
        if (name !== '.' && name !== '..') {
            out.push({ name: name, isDir: !!(attrs & 0x10), hidden: !!(attrs & 0x06),
                       size: (attrs & 0x10) ? 0 : endOf, mtime: mtime });
        }
        if (next === 0) break;
        p += next;
    }
}

/* Single SMB2 READ at offset/length → Buffer (may be short, may be empty). */
SmbConnection.prototype.read = function (fileId, offset, length, cb) {
    var charge = Math.max(1, Math.ceil(length / 65536));
    var body = Buffer.alloc(49);
    body.writeUInt16LE(49, 0);            // StructureSize
    body.writeUInt8(0, 2);                // Padding
    body.writeUInt8(0, 3);                // Flags
    body.writeUInt32LE(length, 4);        // Length
    writeU64LE(body, 8, offset);          // Offset
    fileId.copy(body, 16);                // FileId
    body.writeUInt32LE(0, 32);            // MinimumCount
    body.writeUInt32LE(0, 36);            // Channel
    body.writeUInt32LE(0, 40);            // RemainingBytes
    body.writeUInt16LE(0, 44);            // ReadChannelInfoOffset
    body.writeUInt16LE(0, 46);            // ReadChannelInfoLength
    body.writeUInt8(0, 48);               // Buffer (1-byte pad)

    this._send(SMB2.READ, body, charge, function (status, hdr, resp) {
        if (status === ST.END_OF_FILE) return cb(null, Buffer.alloc(0));
        if (status !== ST.SUCCESS) return cb(ntFail(status, 'read: '));
        // READ response: StructureSize(2), DataOffset(1)@2, Reserved(1),
        // DataLength(4)@4. DataOffset is from the SMB2 header start.
        var dataOff = resp.readUInt8(2) - 64;
        var dataLen = resp.readUInt32LE(4);
        cb(null, resp.slice(dataOff, dataOff + dataLen));
    });
};

/* ── share list: NetrShareEnum over the srvsvc pipe ─────────────────────────
 *
 * SMB itself has no "list shares" command.  A client asks the server's
 * Server Service instead: tree-connect to IPC$, open the \srvsvc named pipe,
 * and speak DCE/RPC through it — a bind to the SRVSVC interface, then one
 * NetrShareEnum call (MS-SRVS 3.1.4.8).  Each RPC PDU goes out as an SMB2
 * IOCTL with FSCTL_PIPE_TRANSCEIVE, which writes the request and reads the
 * reply in one round trip; a reply that doesn't fit comes back with
 * STATUS_BUFFER_OVERFLOW or as several RPC fragments, and the rest is READ
 * off the pipe.  The request and reply are NDR-encoded by hand below. */
var FSCTL_PIPE_TRANSCEIVE = 0x0011C017;
var RPC_MAX_FRAG = 4280;              // what Windows and Samba both settle on

/* 16-byte DCE/RPC UUID + version: the first three fields are little-endian. */
function rpcSyntax(uuid, major, minor) {
    var h = uuid.replace(/-/g, '');
    var b = Buffer.alloc(20);
    b.writeUInt32LE(parseInt(h.slice(0, 8), 16), 0);
    b.writeUInt16LE(parseInt(h.slice(8, 12), 16), 4);
    b.writeUInt16LE(parseInt(h.slice(12, 16), 16), 6);
    for (var i = 0; i < 8; i++) b[8 + i] = parseInt(h.slice(16 + i * 2, 18 + i * 2), 16);
    b.writeUInt16LE(major, 16);
    b.writeUInt16LE(minor, 18);
    return b;
}
var SRVSVC_SYNTAX = rpcSyntax('4b324fc8-1670-01d3-1278-5a47bf6ee188', 3, 0);
var NDR_SYNTAX    = rpcSyntax('8a885d04-1ceb-11c9-9fe8-08002b104860', 2, 0);

/* Common 16-byte RPC header; frag_length is filled in from the body. */
function rpcPdu(ptype, callId, body) {
    var h = Buffer.alloc(16);
    h[0] = 5; h[1] = 0;                  // rpc_vers 5.0
    h[2] = ptype;
    h[3] = 0x03;                         // PFC_FIRST_FRAG | PFC_LAST_FRAG
    h[4] = 0x10;                         // data rep: little-endian, ASCII, IEEE
    h.writeUInt16LE(16 + body.length, 8);
    h.writeUInt16LE(0, 10);              // auth_length
    h.writeUInt32LE(callId, 12);
    return Buffer.concat([h, body]);
}

function rpcBind() {
    var b = Buffer.alloc(12 + 44);
    b.writeUInt16LE(RPC_MAX_FRAG, 0);    // max_xmit_frag
    b.writeUInt16LE(RPC_MAX_FRAG, 2);    // max_recv_frag
    b.writeUInt32LE(0, 4);               // assoc_group_id
    b[8] = 1;                            // one presentation context
    b.writeUInt16LE(0, 12);              // p_cont_id
    b[14] = 1;                           // one transfer syntax
    SRVSVC_SYNTAX.copy(b, 16);
    NDR_SYNTAX.copy(b, 36);
    return rpcPdu(11, 1, b);             // 11 = bind
}

/* NDR conformant varying string (wchar_t*), padded to 4 bytes. */
function ndrString(str) {
    var chars = utf16le(str + '\0');
    var n = chars.length / 2;
    var pad = (4 - (chars.length % 4)) % 4;
    var b = Buffer.alloc(12 + chars.length + pad);
    b.writeUInt32LE(n, 0);               // max_count
    b.writeUInt32LE(0, 4);               // offset
    b.writeUInt32LE(n, 8);               // actual_count
    chars.copy(b, 12);
    return b;
}

/* NetrShareEnum(ServerName, InfoStruct{ Level 1, empty container },
 * PreferedMaximumLength = MAX, ResumeHandle = 0). */
function rpcShareEnumRequest(host) {
    var stub = Buffer.concat([
        u32s(0x00020000),                // ServerName: unique pointer referent
        ndrString('\\\\' + host),
        u32s(1, 1,                       // Level, union switch
             0x00020004,                 // -> SHARE_INFO_1_CONTAINER
             0, 0,                       //    EntriesRead, Buffer = NULL
             0xFFFFFFFF,                 // PreferedMaximumLength
             0x00020008, 0)              // ResumeHandle -> 0
    ]);
    var hdr = Buffer.alloc(8);
    hdr.writeUInt32LE(stub.length, 0);   // alloc_hint
    hdr.writeUInt16LE(0, 4);             // p_cont_id
    hdr.writeUInt16LE(15, 6);            // opnum 15 = NetrShareEnum
    return rpcPdu(0, 2, Buffer.concat([hdr, stub]));   // 0 = request
}
function u32s() {
    var b = Buffer.alloc(arguments.length * 4);
    for (var i = 0; i < arguments.length; i++) b.writeUInt32LE(arguments[i] >>> 0, i * 4);
    return b;
}

/* Split a byte stream of RPC PDUs into them.  Returns { pdus, rest, last }:
 * last is true once a PDU carrying PFC_LAST_FRAG has arrived. */
function rpcSplit(buf) {
    var pdus = [], p = 0, last = false;
    while (buf.length - p >= 16) {
        var len = buf.readUInt16LE(p + 8);
        if (len < 16 || buf.length - p < len) break;
        var pdu = buf.slice(p, p + len);
        pdus.push(pdu);
        if (pdu[3] & 0x02) last = true;
        p += len;
    }
    return { pdus: pdus, rest: buf.slice(p), last: last };
}

/* Pull the SHARE_INFO_1 array out of a NetrShareEnum reply's stub data. */
function parseShareEnum(stub) {
    var p = 0;
    function u32() { var v = stub.readUInt32LE(p); p += 4; return v; }
    function str() {
        var max = u32(); u32(); var n = u32();
        if (n > max || p + n * 2 > stub.length) throw new Error('bad NDR string');
        var s = fromUtf16le(stub, p, p + n * 2).replace(/\0+$/, '');
        p += n * 2;
        p += (4 - (p % 4)) % 4;
        return s;
    }
    u32(); u32();                        // Level, union switch
    if (!u32()) return [];               // container pointer
    var count = u32();
    if (!u32() || !count) return [];     // Buffer pointer
    if (u32() !== count) throw new Error('bad share array');
    var rows = [];
    for (var i = 0; i < count; i++) rows.push({ namePtr: u32(), type: u32(), remarkPtr: u32() });
    for (var j = 0; j < count; j++) {
        rows[j].name   = rows[j].namePtr   ? str() : '';
        rows[j].remark = rows[j].remarkPtr ? str() : '';
    }
    return rows;
}

/* FSCTL_PIPE_TRANSCEIVE: write `input` to the pipe, read up to maxOut back.
 * cb(err, data, more) — more is true on STATUS_BUFFER_OVERFLOW, meaning the
 * pipe holds more of the reply than fitted. */
SmbConnection.prototype.transceive = function (fileId, input, maxOut, cb) {
    var body = Buffer.alloc(56 + input.length);
    body.writeUInt16LE(57, 0);            // StructureSize
    body.writeUInt32LE(FSCTL_PIPE_TRANSCEIVE, 4);
    fileId.copy(body, 8);
    body.writeUInt32LE(64 + 56, 24);      // InputOffset
    body.writeUInt32LE(input.length, 28); // InputCount
    body.writeUInt32LE(0, 32);            // MaxInputResponse
    body.writeUInt32LE(0, 36);            // OutputOffset
    body.writeUInt32LE(0, 40);            // OutputCount
    body.writeUInt32LE(maxOut, 44);       // MaxOutputResponse
    body.writeUInt32LE(0x00000001, 48);   // Flags: SMB2_0_IOCTL_IS_FSCTL
    input.copy(body, 56);
    this._send(SMB2.IOCTL, body, 1, function (status, hdr, resp) {
        if (status !== ST.SUCCESS && status !== ST.BUFFER_OVERFLOW)
            return cb(new Error('srvsvc: ' + ntText(status)));
        // IOCTL response: OutputOffset(4)@32, OutputCount(4)@36, from header start.
        var off = resp.readUInt32LE(32) - 64, len = resp.readUInt32LE(36);
        cb(null, resp.slice(off, off + len), status === ST.BUFFER_OVERFLOW);
    });
};

/* One RPC call on the open pipe → the reply's PDUs, however many fragments
 * and SMB round trips it took. */
SmbConnection.prototype.rpcCall = function (fileId, pdu, cb) {
    var self = this;
    this.transceive(fileId, pdu, RPC_MAX_FRAG * 2, function (err, data, more) {
        if (err) return cb(err);
        var got = [], buf = data;
        (function drain() {
            var sp = rpcSplit(buf);
            got = got.concat(sp.pdus);
            buf = sp.rest;
            if (sp.last && !more) return cb(null, got);
            self.read(fileId, 0, RPC_MAX_FRAG * 2, function (e2, chunk) {
                if (e2) return cb(e2);
                if (!chunk.length) return cb(new Error('srvsvc: reply cut short'));
                // A READ that filled the buffer may still leave bytes behind.
                more = chunk.length >= RPC_MAX_FRAG * 2;
                buf = Buffer.concat([buf, chunk]);
                drain();
            });
        })();
    });
};

/* The disk shares this server lists: [{ name, remark }], sorted by name.
 * Needs a connection whose tree is IPC$.  Hidden and administrative shares
 * (C$, ADMIN$, print$ …) are left out — they aren't where anyone keeps
 * films, and a TV remote shouldn't be offered them. */
SmbConnection.prototype.listShares = function (done) {
    var self = this;
    this.open('srvsvc', false, function (err, pipe) {
        if (err) return done(new Error('srvsvc: ' + err.message));
        function finish(e, v) { self.close(pipe.fileId); done(e, v); }
        self.rpcCall(pipe.fileId, rpcBind(), function (e1, ack) {
            if (e1) return finish(e1);
            if (!ack.length || ack[0][2] !== 12) return finish(new Error('srvsvc: bind refused'));
            self.rpcCall(pipe.fileId, rpcShareEnumRequest(self.host), function (e2, pdus) {
                if (e2) return finish(e2);
                var stubs = [];
                for (var i = 0; i < pdus.length; i++) {
                    var pdu = pdus[i];
                    if (pdu[2] === 3) return finish(new Error('srvsvc: call rejected (0x' +
                        pdu.readUInt32LE(24).toString(16) + ')'));          // fault
                    if (pdu[2] !== 2) return finish(new Error('srvsvc: unexpected reply'));
                    stubs.push(pdu.slice(24, pdu.readUInt16LE(8) - pdu.readUInt16LE(10)));
                }
                var stub = Buffer.concat(stubs);
                var werr = stub.length >= 4 ? stub.readUInt32LE(stub.length - 4) : 0;
                if (werr) return finish(new Error('srvsvc: server error 0x' + werr.toString(16)));
                var rows;
                try { rows = parseShareEnum(stub); }
                catch (e3) { return finish(new Error('srvsvc: ' + e3.message)); }
                var shares = rows.filter(function (r) {
                    // STYPE_DISKTREE only, and not STYPE_SPECIAL / a $ name.
                    return (r.type & 0x0FFFFFFF) === 0 && !(r.type & 0x80000000) &&
                           r.name && !/\$$/.test(r.name);
                }).map(function (r) { return { name: r.name, remark: r.remark }; });
                shares.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
                finish(null, shares);
            });
        });
    }, 0x0012019F);   // GENERIC read + write on the pipe
};

/* ── the SMB source: one server and share at a time ───────────────────────── */
function fail(kind, message) { var e = new Error(message); e.kind = kind; return e; }

/* "Guest" means a session without a name. Some servers refuse that but accept
 * the user "guest" with an empty password, so that is tried second. */
function openSmb(o, cb) {
    function attempt(anonymous, user, pass, done) {
        var c = new SmbConnection({ host: o.host, port: o.port, share: o.share, domain: o.domain,
                                    user: user, pass: pass, anonymous: anonymous });
        c.connect(function (err) {
            if (err) c._die('connect failed');
            done(err, c);
        });
    }
    if (!o.guest) return attempt(false, o.user, o.pass, cb);
    attempt(true, '', '', function (err, c) {
        if (!err || err.kind === 'server') return cb(err, c);
        attempt(false, 'guest', '', cb);
    });
}

var smbOpts = null, smbConn = null, smbWaiting = null;
function dropSmb(why) {
    var c = smbConn;
    smbConn = null;
    if (c) c._die(why);
}
/* The live connection, opened again when it was lost. */
function getSmb(cb) {
    if (!smbOpts) return cb(fail('setup', 'not connected'));
    if (smbConn && !smbConn.dead) return cb(null, smbConn);
    if (smbWaiting) return smbWaiting.push(cb);
    var waiting = smbWaiting = [cb], opts = smbOpts;
    openSmb(opts, function (err, c) {
        if (smbWaiting === waiting) smbWaiting = null;
        if (!err && opts !== smbOpts) { c._die('replaced'); err = fail('setup', 'the photo source changed'); }
        if (!err) smbConn = c;
        for (var i = 0; i < waiting.length; i++) waiting[i](err || null, c);
    });
}

/* ── USB drives: only paths under the mount folder, links may not leave the drive ── */
function realPath(p) { try { return String(fs.realpathSync(p)).replace(/\\/g, '/'); } catch (e) { return ''; } }
function usbPath(p) {
    var parts = String(p || '').split('/').filter(function (s) { return s !== ''; });
    if (!parts.length) return '';
    for (var i = 0; i < parts.length; i++)
        if (parts[i] === '.' || parts[i] === '..' || /[\0\\:]/.test(parts[i])) return '';
    var root = realPath(MOUNTS + '/' + parts[0]), real = realPath(MOUNTS + '/' + parts.join('/'));
    return root && (real === root || real.indexOf(root + '/') === 0) ? real : '';
}
function usbError(e) { return fail(e && e.code === 'ENOENT' ? 'folder' : 'read', (e && (e.code || e.message)) || 'error'); }
function listUsb(path, cb) {
    var real = usbPath(path);
    if (!real) return cb(fail('folder', 'no such folder on a USB drive'));
    fs.readdir(real, function (err, names) {
        if (err) return cb(usbError(err));
        var out = [], next = 0, running = 0;
        (function pump() {
            if (next >= names.length && !running) return cb(null, out);
            while (running < 16 && next < names.length) { running++; one(names[next++]); }
            function one(name) {
                fs.lstat(real + '/' + name, function (e, st) {
                    running--;
                    if (!e && (st.isDirectory() || st.isFile()))        // links are left out
                        out.push({ name: name, isDir: st.isDirectory(), hidden: false,
                                   size: st.isFile() ? st.size : 0, mtime: st.mtime.getTime() });
                    pump();
                });
            }
        })();
    });
}
function listDrives(cb) {
    fs.readdir(MOUNTS, function (err, names) {
        cb(null, (err ? [] : names).filter(function (n) { return /^USBDrive/i.test(n); }));
    });
}

/* ── web server ───────────────────────────────────────────────────────────── */
var TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif' };
function head(res, code, type, extra) {
    var h = { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store',
              'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
              'Access-Control-Allow-Headers': 'Content-Type, Range',
              'Access-Control-Allow-Private-Network': 'true',
              'Access-Control-Expose-Headers': 'Content-Range, Content-Length' };
    for (var k in extra || {}) h[k] = extra[k];
    res.writeHead(code, h);
}
function send(res, code, obj) { head(res, code, 'application/json'); res.end(JSON.stringify(obj)); }
function sendError(res, err) {
    log('ERROR', { kind: err.kind || 'other', error: err.message });
    send(res, err.kind === 'setup' ? 409 : 502, { ok: false, kind: err.kind || 'other', error: err.message });
}
function readJson(req, res, cb) {          // the page sends ASCII only, with \u escapes
    var raw = '';
    req.on('data', function (c) { if (raw.length < 65536) raw += c; });
    req.on('end', function () {
        var o;
        try { o = JSON.parse(raw || '{}'); } catch (e) { o = null; }
        if (!o || typeof o !== 'object') return send(res, 400, { ok: false, kind: 'other', error: 'bad request' });
        cb(o);
    });
}
function smbOptions(o) {
    var s = function (v) { return v === undefined || v === null ? '' : String(v); };
    return { host: s(o.host), port: parseInt(o.port, 10) || 445, share: s(o.share),
             user: s(o.user), pass: s(o.pass), domain: s(o.domain), guest: !!o.guest };
}

function handleConnect(req, res) {
    readJson(req, res, function (o) {
        var opts = smbOptions(o);
        if (!opts.host || !opts.share) return send(res, 400, { ok: false, kind: 'setup', error: 'server and share are required' });
        log('CONNECT', { host: opts.host, port: opts.port, share: opts.share, guest: opts.guest });
        dropSmb('new settings');
        smbWaiting = null;
        smbOpts = opts;
        getSmb(function (err, c) {
            if (err) return sendError(res, err);
            c.open(o.path || '', true, function (e2, dir) {          // is the start folder there?
                if (e2) { e2.kind = 'folder'; return sendError(res, e2); }
                c.close(dir.fileId);
                send(res, 200, { ok: true, dialect: '0x' + c.dialect.toString(16), signing: c.signing, maxRead: c.maxRead });
            });
        });
    });
}
/* For picking a folder: the shares of a server, or the folders in a share. It has its own connection,
 * so the one of the slideshow is left alone. */
function handleBrowse(req, res) {
    readJson(req, res, function (o) {
        var opts = smbOptions(o), inShare = !!opts.share;
        if (!opts.host) return send(res, 400, { ok: false, kind: 'setup', error: 'server is required' });
        if (!inShare) opts.share = 'IPC$';
        openSmb(opts, function (err, c) {
            if (err) return sendError(res, err);
            function done(e2, list) {
                c._die('done');
                if (e2) { if (inShare && !e2.kind) e2.kind = 'folder'; return sendError(res, e2); }
                var visible = list.filter(function (e) { return !e.hidden && !/^[.@]/.test(e.name); });
                send(res, 200, { ok: true,
                    folders: visible.filter(function (e) { return !inShare || e.isDir; }).map(function (e) { return e.name; }),
                    photos: visible.filter(function (e) { return inShare && !e.isDir && e.size && /\.(jpe?g|png|webp|bmp|gif)$/i.test(e.name); }).length });
            }
            if (inShare) c.list(String(o.path || ''), done); else c.listShares(done);
        });
    });
}
function handleList(res, q) {
    function done(err, entries) {
        if (err) return sendError(res, err);
        send(res, 200, { ok: true, entries: entries });
    }
    if (q.src === 'usb') return listUsb(q.path, done);
    getSmb(function (err, c) {
        if (err) return done(err);
        c.list(q.path || '', function (e2, entries) {
            if (e2 && !e2.kind) e2.kind = 'folder';
            done(e2, entries);
        });
    });
}

/* The byte range asked for as { start, end, partial }, or null when it is outside the file. */
function parseRange(header, size) {
    var start = 0, end = size - 1, m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
    if (!m || (m[1] === '' && m[2] === '')) return { start: 0, end: end, partial: false };
    if (m[1] === '') start = Math.max(0, size - parseInt(m[2], 10));
    else {
        start = parseInt(m[1], 10);
        if (m[2] !== '') end = Math.min(end, parseInt(m[2], 10));
    }
    return start > end ? null : { start: start, end: end, partial: true };
}
/* Sends the headers. Returns the range to send, or null when the reply is already complete. */
function startFile(req, res, path, size) {
    var type = TYPES[(path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
    var r = parseRange(req.headers.range, size);
    if (!r) { head(res, 416, 'text/plain', { 'Content-Range': 'bytes */' + size }); res.end(); return null; }
    var h = { 'Accept-Ranges': 'bytes', 'Content-Length': String(r.end - r.start + 1) };
    if (r.partial) h['Content-Range'] = 'bytes ' + r.start + '-' + r.end + '/' + size;
    head(res, r.partial ? 206 : 200, type, h);
    if (r.end < r.start) { res.end(); return null; }          // empty file
    return r;
}
/* After the headers, breaking the connection is the only way to report an error. */
function breakOff(res, why) {
    log('FILE_BROKEN', why);
    try { res.socket.destroy(); } catch (e) {}
}
function handleFile(req, res, q) {
    if (q.src === 'usb') return usbFile(req, res, q.path);
    getSmb(function (err, c) {
        if (err) return sendError(res, err);
        c.open(q.path || '', false, function (e2, file) {
            if (e2) { if (!e2.kind) e2.kind = 'file'; return sendError(res, e2); }
            var r = startFile(req, res, q.path, file.size), closed = false;
            function finish() { if (!closed) { closed = true; c.close(file.fileId); } }
            if (!r) return finish();
            var pos = r.start;
            res.on('close', finish);                          // the page went away, or all was sent
            (function pump() {
                if (closed) return;
                if (pos > r.end) { finish(); return res.end(); }
                c.read(file.fileId, pos, Math.min(262144, c.maxRead, r.end - pos + 1), function (e3, data) {
                    if (closed) return;
                    if (e3 || !data.length) { finish(); return breakOff(res, e3 ? e3.message : 'file ended early'); }
                    pos += data.length;
                    if (res.write(data)) pump(); else res.once('drain', pump);
                });
            })();
        });
    });
}
function usbFile(req, res, path) {
    var real = usbPath(path);
    if (!real) return sendError(res, fail('file', 'no such file on a USB drive'));
    fs.stat(real, function (err, st) {
        if (err || !st.isFile()) return sendError(res, err ? usbError(err) : fail('file', 'not a file'));
        var r = startFile(req, res, real, st.size);
        if (!r) return;
        var stream = fs.createReadStream(real, { start: r.start, end: r.end });
        stream.on('error', function (e) { breakOff(res, e.code || e.message); });
        res.on('close', function () { stream.destroy(); });
        stream.pipe(res);
    });
}

/* The app makes a random token and claims the service with it before it sends
 * any login. Another app cannot use the service after that. If another app
 * claimed it first, ours is refused and never sends the login, so nothing leaks. */
var token = '';
function sameToken(t) {
    t = String(t || '');
    if (!token || t.length !== token.length) return false;
    for (var i = 0, diff = 0; i < t.length; i++) diff |= t.charCodeAt(i) ^ token.charCodeAt(i);
    return diff === 0;
}
function handleClaim(req, res) {
    readJson(req, res, function (o) {
        if (!token && /^[0-9a-f]{32,}$/.test(String(o.token))) { token = o.token; log('CLAIMED'); }
        if (!sameToken(o.token)) return send(res, 403, { ok: false, kind: 'token', error: 'the service belongs to another app' });
        send(res, 200, { ok: true });
    });
}

function parseUrl(url) {
    var at = url.indexOf('?'), q = {};
    (at < 0 ? '' : url.slice(at + 1)).split('&').forEach(function (kv) {
        var eq = kv.indexOf('=');
        if (eq > 0) q[kv.slice(0, eq)] = decodeURIComponent(kv.slice(eq + 1));
    });
    return { path: at < 0 ? url : url.slice(0, at), q: q };
}
var server = http.createServer(function (req, res) {
    if (req.method === 'OPTIONS') { head(res, 204, 'text/plain'); return res.end(); }
    var u;
    try { u = parseUrl(req.url); } catch (e) { return send(res, 400, { ok: false, kind: 'other', error: 'bad address' }); }
    var route = req.method + ' ' + u.path;
    if (route === 'GET /ping') {
        var mem = 0;
        try { mem = Math.round(process.memoryUsage().rss / 1048576); } catch (e2) {}
        return send(res, 200, { ok: true, app: 'AjTvPhotoApp', version: VERSION, node: process.version,
                                claimed: !!token, connected: !!(smbConn && !smbConn.dead), memoryMB: mem });
    }
    if (route === 'POST /claim') return handleClaim(req, res);
    if (!sameToken(u.q.t)) return send(res, 403, { ok: false, kind: 'token', error: 'token required' });
    switch (route) {
        case 'POST /connect': return handleConnect(req, res);
        case 'POST /browse':  return handleBrowse(req, res);
        case 'GET /drives':   return listDrives(function (e, d) { send(res, 200, { ok: true, drives: d }); });
        case 'GET /list':     return handleList(res, u.q);
        case 'GET /file':     return handleFile(req, res, u.q);
        case 'GET /logs':     return send(res, 200, { ok: true, logs: LOGS });
        case 'POST /quit':    return handleQuit(res);
    }
    send(res, 404, { ok: false, kind: 'other', error: 'not found' });
});
server.on('error', function (e) { started = false; log('LISTEN_ERROR', e.message); });

var started = false;
function start() {
    if (started) return;
    started = true;
    try { server.listen(PORT, '127.0.0.1', function () { log('LISTENING', PORT + ', version ' + VERSION); }); }
    catch (e) { started = false; log('LISTEN_ERROR', e.message); }
}
function handleQuit(res) {
    send(res, 200, { ok: true });
    setTimeout(function () {
        dropSmb('quit');
        try { server.close(); } catch (e) {}
        started = false;
        try { return tizen.application.getCurrentApplication().exit(); } catch (e2) {}
        // On Tizen 10 the service shares its process with the web engine, so leave that running.
        if (!(process.versions && process.versions.electron)) process.exit(0);
    }, 100);
}
process.on('uncaughtException', function (e) {
    log('UNCAUGHT', String((e && e.stack) || e).split('\n').slice(0, 4).join(' <- '));
});

start();
if (hostModule && hostModule.exports) {
    hostModule.exports.onStart = start;
    hostModule.exports.onRequest = start;
    hostModule.exports.onStop = hostModule.exports.onExit = function () { dropSmb('service stopped'); };
}
})(typeof module === 'object' ? module : null);
