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

        function current() { return at >= 0 ? history[at] : null; }
        function sort() {
            line = photos.filter(function (p) { return !bad[p.path]; });
            if (mode === 'shuffle') {
                line = line.map(function (p) { return { h: hash(seed, p.path), p: p }; })
                    .sort(function (a, b) { return a.h - b.h || (a.p.path < b.p.path ? -1 : 1); }).map(function (x) { return x.p; });
            } else {
                line.sort(mode === 'date' ? byDate : byName);
                if (reverse) line.reverse();
            }
            place = {};
            line.forEach(function (p, i) { place[p.path] = i; });
        }
        function setPhotos(list) { photos = list; sort(); }
        function setMode(m, r) {
            if (m === mode && !!r === reverse) return;
            mode = m; reverse = !!r;
            shown = {};
            if (current()) shown[current().path] = true;
            sort();
        }
        /* Continue at a remembered photo: in shuffle, everything before it counts as shown. */
        function resume(path) {
            if (!(path in place)) return null;
            if (mode === 'shuffle') for (var i = 0; i < place[path]; i++) shown[line[i].path] = true;
            return line[place[path]];
        }
        function next() {
            if (at + 1 < history.length) return history[at + 1];
            if (!line.length) return null;
            var c = current(), from = c && c.path in place ? place[c.path] + 1 : 0;
            if (mode !== 'shuffle') return line[from % line.length];
            for (var round = 0; round < 2; round++) {
                for (var i = 0; i < line.length; i++) {
                    var p = line[(from + i) % line.length];
                    if (!shown[p.path] && !(round && p === c && line.length > 1)) return p;
                }
                seed = newSeed(); shown = {}; from = 0;          // all shown: a new round in a new order
                sort();
            }
            return line[0];
        }
        function previous() {
            if (at > 0) return history[at - 1];
            var c = current();
            if (mode === 'shuffle' || !c || !(c.path in place)) return null;
            return line[(place[c.path] + line.length - 1) % line.length];
        }
        /* Say which photo is on the screen now. */
        function moveTo(p) {
            shown[p.path] = true;
            if (history[at + 1] === p) at++;
            else if (at > 0 && history[at - 1] === p) at--;
            else if (at === 0 && previous() === p && next() !== p) history.unshift(p);
            else { history = history.slice(Math.max(0, at - 499), at + 1); history.push(p); at = history.length - 1; }
        }
        function skip(p) {
            bad[p.path] = true;
            history = history.filter(function (h, i) { if (h !== p) return true; if (i <= at) at--; return false; });
            sort();
        }
        function position() { var c = current(); return c ? { seed: seed, path: c.path, place: place[c.path] + 1 } : null; }
        return { setPhotos: setPhotos, setMode: setMode, resume: resume, next: next, previous: previous, moveTo: moveTo,
                 skip: skip, current: current, position: position, count: function () { return line.length; },
                 list: function () { return line; } };
    }
    return { create: create };
})();
if (typeof module === 'object') module.exports = Order;
