/* Reads orientation, date taken and pixel size from the start of a JPEG file. */
var Exif = (function () {
    'use strict';

    function text(v, at, n) {
        var s = '';
        for (var i = 0; i < n; i++) { var c = v.getUint8(at + i); if (!c) break; s += String.fromCharCode(c); }
        return s;
    }
    /* "2018:01:08 18:44:38" to "2018-01-08T18:44:38"; cameras without a clock write zeros or spaces */
    function date(s) {
        var m = /^(\d{4})[:\-](\d\d)[:\-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s);
        if (!m || m[1] < '1800' || m[2] < '01' || m[2] > '12' || m[3] < '01' || m[3] > '31' || m[4] > '23' || m[5] > '59') return '';
        return m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6];
    }
    function tiff(v, base, end, out) {
        var le = v.getUint16(base) === 0x4949;
        if (!le && v.getUint16(base) !== 0x4D4D) return;
        function u16(p) { return v.getUint16(p, le); }
        function u32(p) { return v.getUint32(p, le); }
        function dir(at, seen) {
            if (at < base + 8 || at + 2 > end) return;
            for (var i = 0, n = u16(at); i < n; i++) {
                var p = at + 2 + i * 12;
                if (p + 12 > end) return;
                var tag = u16(p), type = u16(p + 2), count = u32(p + 4), where = base + u32(p + 8);
                if (tag === 0x0112 && type === 3 && !seen) { var o = u16(p + 8); if (o >= 1 && o <= 8) out.orientation = o; }
                else if (tag === 0x8769 && !seen) dir(where, true);
                else if ((tag === 0x9003 || tag === 0x9004) && type === 2 && count >= 19 && where + 19 <= end)
                    out[tag === 0x9003 ? 'original' : 'digitized'] = date(text(v, where, 19));
            }
        }
        dir(base + u32(base + 4), false);
    }
    /* { orientation, taken, width, height }. Damaged data gives the defaults, never an exception. */
    function read(buffer) {
        var out = { orientation: 1, taken: '', width: 0, height: 0 }, found = { orientation: 1 };
        try {
            var v = new DataView(buffer), p = 2;
            if (v.getUint16(0) !== 0xFFD8) return out;
            while (p + 4 <= v.byteLength) {
                if (v.getUint8(p) !== 0xFF) break;
                var marker = v.getUint8(p + 1);
                if (marker === 0xFF) { p++; continue; }
                var len = v.getUint16(p + 2);
                if (marker === 0xE1 && text(v, p + 4, 4) === 'Exif') {
                    try { tiff(v, p + 10, Math.min(p + 2 + len, v.byteLength), found); } catch (e) {}
                }
                if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
                    out.height = v.getUint16(p + 5); out.width = v.getUint16(p + 7);
                    break;
                }
                if (marker === 0xDA) break;
                p += 2 + len;
            }
        } catch (e2) {}
        out.orientation = found.orientation;
        out.taken = found.original || found.digitized || '';
        return out;
    }
    return { read: read };
})();
if (typeof module === 'object') module.exports = Exif;
