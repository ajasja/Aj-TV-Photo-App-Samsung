/* Which photo comes next. A photo is an object with a unique `path` and a `date`.
 *
 * Shuffle gives every photo a number made from its path and a seed, and sorts by it. So the seed and
 * the current photo are all that has to be remembered, whatever the number of photos. */
var Order = (function () {
    'use strict';
    var collator = typeof Intl === 'object' ? new Intl.Collator('sl', { numeric: true, sensitivity: 'base' }) : null;
    function text(a, b) { return collator ? collator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0; }

    function hash(seed, s) {
        var h = (seed ^ 0x811C9DC5) | 0;
        for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
        h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
        h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
        return (h ^ (h >>> 16)) >>> 0;
    }
    /* By folder, then file name; numbers sort by value, so IMG_2 comes before IMG_10. */
    function byName(a, b) {
        var i = a.path.lastIndexOf('/'), j = b.path.lastIndexOf('/');
        var fa = a.path.slice(0, i + 1), fb = b.path.slice(0, j + 1), r;
        if (fa !== fb) {
            var x = fa.split('/'), y = fb.split('/');
            for (var k = 0; k < Math.min(x.length, y.length); k++) if ((r = text(x[k], y[k]))) return r;
            return x.length - y.length || (fa < fb ? -1 : 1);
        }
        return text(a.path.slice(i + 1), b.path.slice(j + 1)) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    }
    function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : byName(a, b); }
    function newSeed() { return Math.floor(Math.random() * 0x7FFFFFFF); }

    /* saved is what position() gave earlier, or nothing */
    function create(saved) {
        var mode = 'shuffle', reverse = false, seed = (saved && saved.seed) || newSeed();
        var photos = [], line = [], place = {}, shown = {}, bad = {}, history = [], at = -1;
        /* Shuffle shows new photos soon: each waits for its turn in `soon`, outside the normal line.
         * `extra` are the ones shown that way, so that the line continues where it was. */
        var soon = [], extra = {}, steps = 0, resumed = '', listed = false, early = {};
        ((saved && saved.soon) || []).forEach(function (path) { early[path] = true; });
        ((saved && saved.extra) || []).forEach(function (path) { extra[path] = true; });

        function current() { return at >= 0 ? history[at] : null; }
        /* A file that was changed gets another chance: it may have been read while it was still being copied. */
        function stamp(p) { return p.size + '/' + p.mtime; }
        function compare(a, b) {
            if (mode === 'shuffle') return hash(seed, a.path) - hash(seed, b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
            return (mode === 'date' ? byDate : byName)(a, b) * (reverse ? -1 : 1);
        }
        function sort() {
            line = photos.filter(function (p) { return bad[p.path] !== stamp(p); });
            if (mode === 'shuffle') {
                line = line.map(function (p) { return { h: hash(seed, p.path), p: p }; })
                    .sort(function (a, b) { return a.h - b.h || (a.p.path < b.p.path ? -1 : 1); }).map(function (x) { return x.p; });
            } else line.sort(compare);
            place = {};
            line.forEach(function (p, i) { place[p.path] = i; });
            soon = soon.filter(function (x) { return x.p.path in place; });
        }
        /* Removes the others from the history; the position moves along. */
        function keep(wanted) {
            var now = -1, kept = [];
            history.forEach(function (h, i) { if (wanted(h)) { kept.push(h); if (i <= at) now++; } });
            history = kept; at = now;
        }
        /* The place after p, also when p itself is gone. */
        function after(p) {
            if (p.path in place) return place[p.path] + 1;
            for (var i = 0; i < line.length; i++) if (compare(line[i], p) > 0) return i;
            return line.length;
        }
        /* The last photo of the normal line, at or before the current one. */
        function base() {
            for (var i = at; i >= 0; i--) if (!extra[history[i].path]) return history[i];
            return current();
        }
        /* After a restart, everything before the remembered photo counts as shown, also when it is found later. */
        function markShown() {
            if (mode !== 'shuffle' || !(resumed in place)) return;
            for (var x in extra) shown[x] = true;
            for (var i = 0; i < place[resumed]; i++) if (!early[line[i].path]) shown[line[i].path] = true;
        }
        /* Going back never leads to a photo that is no longer in the list; the current one stays. */
        function setPhotos(list) {
            photos = list; sort();
            var c = current();
            keep(function (h) { return h === c || h.path in place; });
            if (!listed) markShown();
        }
        function setMode(m, r) {
            if (m === mode && !!r === reverse) return;
            mode = m; reverse = !!r;
            shown = {}; soon = []; extra = {}; early = {}; resumed = '';
            if (current()) shown[current().path] = true;
            sort();
        }
        function resume(path) {
            if (!(path in place)) return null;
            resumed = path;
            markShown();
            return line[place[path]];
        }
        /* Call this with the new photos whenever a listing is complete. They come among the next 20,
         * or every other photo when there are many. */
        function found(list) {
            if (!listed) {
                listed = true;
                list = saved ? list.concat(line.filter(function (p) { return early[p.path] && list.indexOf(p) < 0; })) : [];
                early = {};
            }
            if (mode !== 'shuffle') return;
            list = list.filter(function (p) { return p.path in place && history.indexOf(p) < 0; });
            var range = Math.max(19, 2 * list.length);
            list.forEach(function (p) {
                delete shown[p.path];
                soon.push({ p: p, due: steps + 1 + Math.floor(Math.random() * range) });
            });
            soon.sort(function (a, b) { return a.due - b.due; });
        }
        function next() {
            if (at + 1 < history.length) return history[at + 1];
            if (!line.length) return null;
            var c = current();
            if (mode !== 'shuffle') return line[(c ? after(c) : 0) % line.length];
            if (soon.length && soon[0].due <= steps) return soon[0].p;
            var b = base(), from = b ? after(b) : 0;
            for (var round = 0; round < 2; round++) {
                for (var i = 0; i < line.length; i++) {
                    var p = line[(from + i) % line.length];
                    if (!shown[p.path] && !(round && p === c && line.length > 1)) return p;
                }
                seed = newSeed(); shown = {}; extra = {}; resumed = ''; from = 0;      // all shown: a new round in a new order
                sort();
            }
            return line[0];
        }
        function previous() {
            if (at > 0) return history[at - 1];
            var c = current();
            if (mode === 'shuffle' || !c || !line.length) return null;
            var i = c.path in place ? place[c.path] : after(c);
            return line[(i + line.length - 1) % line.length];
        }
        /* Say which photo is on the screen now. */
        function moveTo(p) {
            shown[p.path] = true;
            if (history[at + 1] === p) at++;
            else if (at > 0 && history[at - 1] === p) at--;
            else if (at === 0 && previous() === p && next() !== p) history.unshift(p);
            else {
                var waiting = soon.length;
                soon = soon.filter(function (x) { return x.p !== p; });
                if (soon.length < waiting) extra[p.path] = true; else delete extra[p.path];
                steps++;
                history = history.slice(Math.max(0, at - 499), at + 1); history.push(p); at = history.length - 1;
            }
            /* The one that was on the screen may not belong to the list any more. */
            keep(function (h) { return h === p || h.path in place; });
        }
        function skip(p) {
            bad[p.path] = stamp(p);
            keep(function (h) { return h !== p; });
            sort();
        }
        function position() {
            var c = current();
            if (!c) return null;
            return { seed: seed, path: base().path, place: c.path in place ? place[c.path] + 1 : 0,
                     soon: soon.map(function (x) { return x.p.path; }).concat(Object.keys(early)), extra: Object.keys(extra) };
        }
        return { setPhotos: setPhotos, setMode: setMode, resume: resume, found: found, next: next, previous: previous, moveTo: moveTo,
                 skip: skip, has: function (p) { return p.path in place; }, current: current, position: position,
                 count: function () { return line.length; }, list: function () { return line; } };
    }
    return { create: create };
})();
if (typeof module === 'object') module.exports = Order;
