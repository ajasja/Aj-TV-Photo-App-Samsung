/* Finds the photos of a source and reads their dates. What was read is kept on the TV (IndexedDB),
 * so only new and changed files are read the next time. While the app runs, it looks for changes again and again.
 * Turns by hand are kept in a store of their own, which is never cleaned up with the rest. */
var Library = (function () {
    'use strict';
    var TYPES = /\.(jpe?g|png|webp|bmp|gif)$/i, JPEG = /\.jpe?g$/i;
    var HEAD = 131072, READERS = 2;
    var run = 0, state = empty(), scan = null, timer = 0, dbKey = '';
    var held = false;                           // true while a photo loads or fades: that goes first

    function empty() { return { photos: [], folders: 0, listed: false, toRead: 0, read: 0, fresh: [], checked: '' }; }
    function lost(err) { return err.kind === 'server' || err.kind === 'service'; }

    /* ── storage: without it everything still works, only slower ── */
    var db = null;
    function openDb(cb) {
        if (db) return cb();
        try {
            var r = indexedDB.open('photos', 2);
            r.onupgradeneeded = function () {
                ['photos', 'turns'].forEach(function (n) { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); });
            };
            r.onsuccess = function () { db = r.result; cb(); };
            r.onerror = function () { cb(); };
        } catch (e) { cb(); }
    }
    function readAll(store, key, cb) {
        openDb(function () {
            var known = {};
            if (!db) return cb(known);
            var r = db.transaction(store).objectStore(store).getAll(IDBKeyRange.bound(key, key + '\uffff'));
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

    /* Turns a photo by hand, in steps of 90 degrees clockwise. A file that is changed later starts anew. */
    function turn(p, step) {
        p.turn = (p.turn + step + 4) % 4;
        if (!db) return;
        try {
            var s = db.transaction('turns', 'readwrite').objectStore('turns'), id = dbKey + p.path;
            if (p.turn) s.put({ id: id, size: p.size, mtime: p.mtime, turn: p.turn }); else s.delete(id);
        } catch (e) {}
    }

    /* changed() is called when photos or dates were added; failed(error) when the start folder cannot be read. */
    function open(source, root, changed, failed) {
        close();
        var id = run, key = source + '|', prefix = key + (root ? root + '/' : ''), known = {}, turns = {}, unread = [], done = [], readers = 0, busy = false, lastDates = 0;
        var st = state = empty();
        dbKey = key;
        function stale() { return id !== run; }
        readAll('photos', key, function (k) { readAll('turns', key, function (t) { if (!stale()) { known = k; turns = t; look(true); } }); });
        scan = function (cb) { if (!st.listed || readers || busy) return false; look(false, cb); return true; };

        function later() {
            clearTimeout(timer);
            var minutes = Settings.values.checkEvery;
            if (minutes) timer = setTimeout(function () { if (!stale() && !scan()) later(); }, minutes * 60000);
        }
        st.plan = later;

        /* Lists all folders. The first time, photos count as soon as they are found. Later the running
         * slideshow keeps the old list until the new one is complete. */
        function look(first, cb) {
            var queue = [root], missed = [], list = first ? st.photos : [], had = {}, there = {}, fresh = [], changes = 0, folders = 0, lastChange = 0;
            busy = true;
            if (!first) st.photos.forEach(function (p) { had[p.path] = p; });
            var knowsSome = first && Object.keys(known).some(function (x) { return x.indexOf(prefix) === 0; });
            next();

            function end(err, result) {
                busy = false;
                if (!first) st.checked = Dates.fromTime(Date.now()).slice(11, 16) + ', ' + (err ? err.message : result.added + ' new, ' + result.changed + ' changed, ' + result.gone + ' gone');
                later();
                if (cb) cb(err, result);
            }
            function next() {
                if (stale()) return;
                if (!first && held) return setTimeout(next, 150);
                if (!queue.length) return complete();
                var path = queue[0];
                Api.get('/list', { src: 'smb', path: path }, function (err, r) {
                    if (stale()) return;
                    if (err && (!folders || lost(err))) {
                        if (!first) return end(err);                    // the next check tries again
                        if (!folders) { busy = false; return failed(err); }
                        return setTimeout(next, 5000);                  // try the same folder again
                    }
                    queue.shift(); folders++;
                    if (first) st.folders = folders;
                    if (err) missed.push(path + '/');
                    (r ? r.entries : []).forEach(function (e) {
                        if (e.hidden || /^[.@]/.test(e.name)) return;
                        var full = (path ? path + '/' : '') + e.name;
                        if (e.isDir) return queue.push(full);
                        if (TYPES.test(e.name) && e.size) add(full, e);
                    });
                    if (first) {
                        st.toRead = unread.length;
                        if (Date.now() - lastChange > 1000) { lastChange = Date.now(); changed(); }
                    }
                    next();
                });
            }
            function add(full, e) {
                there[full] = true;
                var p = had[full];
                if (p && p.size === e.size && p.mtime === e.mtime) return list.push(p);
                var was = known[key + full], hand = turns[key + full];
                function same(x) { return !!x && x.size === e.size && x.mtime === e.mtime; }
                if (p) changes++;                                       // the same object, because the slideshow knows it
                else { p = { src: 'smb', path: full }; if (!first || (knowsSome && !was)) fresh.push(p); }
                p.size = e.size; p.mtime = e.mtime; p.turn = same(hand) ? hand.turn : 0;
                setDate(p, first && same(was) ? was.taken : '');
                list.push(p);
                if (first && same(was)) return;
                if (JPEG.test(full)) unread.push(p);
                else done.push({ id: key + full, size: p.size, mtime: p.mtime, taken: '', orientation: 1 });
            }
            function complete() {
                /* An empty answer is more likely a disk that is not mounted than photos that were all deleted. */
                if (!first && !list.length && st.photos.length) return end(new Error('the folder is empty; keeping the old list'));
                function unsure(path) { return missed.some(function (m) { return path.indexOf(m) === 0; }); }
                if (!first) st.photos.forEach(function (p) { if (!there[p.path] && unsure(p.path)) { there[p.path] = true; list.push(p); } });
                var gone = (first ? Object.keys(known).filter(function (x) { return x.indexOf(prefix) === 0; }).map(function (x) { return x.slice(key.length); }) : Object.keys(had))
                    .filter(function (path) { return !there[path] && !unsure(path); });
                write([], gone.map(function (path) { return key + path; }));
                st.photos = list; st.folders = folders; st.listed = true; st.fresh = st.fresh.concat(fresh);
                if (first) known = {}; else { st.toRead = unread.length; st.read = 0; }
                if (first || fresh.length || changes || gone.length) changed();
                readers = READERS;
                for (var i = 0; i < READERS; i++) readDates();
                end(null, { added: fresh.length, changed: changes, gone: gone.length });
            }
        }
        function readDates() {
            if (stale()) return;
            if (held && unread.length) return setTimeout(readDates, 150);
            var p = unread.shift();
            if (!p) {
                if (!--readers) { write(done, []); done = []; if (st.toRead) changed(); }
                return;
            }
            read(p, HEAD);
        }
        function read(p, bytes) {
            var size = p.size, mtime = p.mtime;
            Api.file(p.src, p.path, function (err, data) {
                if (stale()) return;
                if (err && lost(err)) { unread.unshift(p); return setTimeout(readDates, 5000); }
                if (!err) {
                    var info = Exif.read(data);
                    if (!info.width && bytes < size && bytes === HEAD) return read(p, 2097152);   // the start was not enough
                    setDate(p, info.taken);
                    done.push({ id: key + p.path, size: size, mtime: mtime, taken: info.taken, orientation: info.orientation });
                }
                st.read++;
                if (done.length >= 50) { write(done, []); done = []; }
                if (Date.now() - lastDates > (st.photos.length > 5000 ? 15000 : 2000)) { lastDates = Date.now(); changed(); }
                readDates();
            }, bytes);
        }
    }
    function close() { run++; scan = null; clearTimeout(timer); }
    /* Looks for changes now. cb(error, { added, changed, gone }). False when it is not possible at the moment. */
    function check(cb) { return !!scan && scan(cb); }
    /* The photos found since the last time this was asked */
    function takeFresh() { var f = state.fresh; state.fresh = []; return f; }
    return { open: open, close: close, turn: turn, check: check, takeFresh: takeFresh, plan: function () { if (scan && state.listed) state.plan(); }, hold: function (on) { held = on; }, state: function () { return state; } };
})();
