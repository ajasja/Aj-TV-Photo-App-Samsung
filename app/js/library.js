/* Finds the photos of a source and reads their dates. What was read is kept on the TV (IndexedDB),
 * so only new and changed files are read the next time. */
var Library = (function () {
    'use strict';
    var TYPES = /\.(jpe?g|png|webp|bmp|gif)$/i, JPEG = /\.jpe?g$/i;
    var HEAD = 131072, READERS = 2;
    var run = 0, state = { photos: [], folders: 0, listed: false, toRead: 0, read: 0, error: '' };
    var held = false;                           // true while a photo loads or fades: that goes first

    function lost(err) { return err.kind === 'server' || err.kind === 'service'; }

    /* ── storage: without it everything still works, only slower ── */
    var db = null;
    function openDb(cb) {
        if (db) return cb();
        try {
            var r = indexedDB.open('photos', 1);
            r.onupgradeneeded = function () { r.result.createObjectStore('photos', { keyPath: 'id' }); };
            r.onsuccess = function () { db = r.result; cb(); };
            r.onerror = function () { cb(); };
        } catch (e) { cb(); }
    }
    function readAll(key, cb) {
        openDb(function () {
            var known = {};
            if (!db) return cb(known);
            var r = db.transaction('photos').objectStore('photos').getAll(IDBKeyRange.bound(key, key + '\uffff'));
            r.onsuccess = function () { r.result.forEach(function (x) { known[x.id] = x; }); cb(known); };
            r.onerror = function () { cb(known); };
        });
    }
    function write(records, gone) {
        if (!db || !(records.length + gone.length)) return;
        try {
            var s = db.transaction('photos', 'readwrite').objectStore('photos');
            records.forEach(function (r) { s.put(r); });
            gone.forEach(function (id) { s.delete(id); });
        } catch (e) {}
    }

    /* Date taken: from the photo, else from the file name, else the file's own date, which is uncertain. */
    function setDate(p, taken) {
        var d = taken || Dates.fromName(p.path.slice(p.path.lastIndexOf('/') + 1));
        p.sure = !!d;
        p.date = d || Dates.fromTime(p.mtime);
    }

    /* changed() is called when photos or dates were added; failed(error) when the start folder cannot be read. */
    function open(source, root, changed, failed) {
        var id = ++run, key = source + '|', known = {}, queue = [root], unread = [], done = [], complete = true, lastChange = 0;
        state = { photos: [], folders: 0, listed: false, toRead: 0, read: 0, error: '' };
        var st = state;
        function stale() { return id !== run; }
        readAll(key, function (k) { if (!stale()) { known = k; list(); } });

        function list() {
            if (stale()) return;
            if (!queue.length) {
                st.listed = true;
                if (complete) {                                    // forget files that are gone
                    var there = {}, prefix = key + (root ? root + '/' : '');
                    st.photos.forEach(function (p) { there[key + p.path] = true; });
                    write([], Object.keys(known).filter(function (x) { return x.indexOf(prefix) === 0 && !there[x]; }));
                }
                changed();
                for (var i = 0; i < READERS; i++) readDates();
                return;
            }
            var path = queue[0];
            Api.get('/list', { src: 'smb', path: path }, function (err, r) {
                if (stale()) return;
                if (err && (!st.folders || lost(err))) {
                    if (!st.folders) return failed(err);
                    return setTimeout(list, 5000);                  // try the same folder again
                }
                queue.shift(); st.folders++;
                if (err) complete = false;
                (r ? r.entries : []).forEach(function (e) {
                    if (e.hidden || /^[.@]/.test(e.name)) return;
                    var full = (path ? path + '/' : '') + e.name;
                    if (e.isDir) return queue.push(full);
                    if (!TYPES.test(e.name) || !e.size) return;
                    var p = { src: 'smb', path: full, size: e.size, mtime: e.mtime, date: '', sure: false }, was = known[key + full];
                    var same = was && was.size === e.size && was.mtime === e.mtime;
                    setDate(p, same ? was.taken : '');
                    st.photos.push(p);
                    if (!same && JPEG.test(e.name)) unread.push(p);
                });
                st.toRead = unread.length;
                if (Date.now() - lastChange > 1000) { lastChange = Date.now(); changed(); }
                list();
            });
        }
        var finished = 0;
        function readDates() {
            if (stale()) return;
            if (held) return setTimeout(readDates, 150);
            var p = unread.shift();
            if (!p) {
                if (++finished === READERS) { write(done, []); done = []; changed(); }
                return;
            }
            read(p, HEAD);
        }
        function read(p, bytes) {
            Api.file(p.src, p.path, function (err, data) {
                if (stale()) return;
                if (err && lost(err)) { unread.unshift(p); return setTimeout(readDates, 5000); }
                if (!err) {
                    var info = Exif.read(data);
                    if (!info.width && bytes < p.size && bytes === HEAD) return read(p, 2097152);   // the start was not enough
                    setDate(p, info.taken);
                    done.push({ id: key + p.path, size: p.size, mtime: p.mtime, taken: info.taken, orientation: info.orientation });
                }
                st.read++;
                if (done.length >= 50) { write(done, []); done = []; }
                if (st.read % 500 === 0) changed();
                readDates();
            }, bytes);
        }
    }
    function close() { run++; }
    return { open: open, close: close, hold: function (on) { held = on; }, state: function () { return state; } };
})();
