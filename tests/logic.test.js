'use strict';
const test = require('node:test'), assert = require('node:assert');
const Order = require('../app/js/order.js'), Dates = require('../app/js/dates.js'), Settings = require('../app/js/settings.js');
const photos = n => Array.from({ length: n }, (_, i) => ({ path: 'a/IMG_' + i + '.jpg', date: '2020' }));
const walk = (o, n) => Array.from({ length: n }, () => { const p = o.next(); o.moveTo(p); return p.path; });

test('shuffle shows all 50 once before a repeat, every round in a new order', () => {
    const o = Order.create(); o.setPhotos(photos(50));
    const rounds = [1, 2, 3].map(() => walk(o, 50));
    for (const r of rounds) assert.equal(new Set(r).size, 50);
    assert.notDeepEqual(rounds[0], rounds[1]);
    for (let i = 0; i < 300; i++) { const t = Order.create(); t.setPhotos(photos(3)); const w = walk(t, 9); for (let k = 1; k < 9; k++) assert.notEqual(w[k], w[k - 1], 'never twice in a row'); }
});
test('shuffle spreads similar names evenly', () => {
    let sum = 0;
    for (let i = 0; i < 400; i++) { const o = Order.create(); o.setPhotos(photos(100)); sum += +/\d+/.exec(o.next().path)[0]; }
    assert.ok(Math.abs(sum / 400 - 49.5) < 7, 'average first photo ' + sum / 400);
});
test('photos found later are still shown in the same round', () => {
    const o = Order.create(), all = photos(40); o.setPhotos(all.slice(0, 20));
    const first = walk(o, 10); o.setPhotos(all);
    assert.equal(new Set(first.concat(walk(o, 30))).size, 40);
});
test('shuffle continues after a restart', () => {
    const o = Order.create(); o.setPhotos(photos(50)); const before = walk(o, 20);
    const again = Order.create(JSON.parse(JSON.stringify(o.position()))); again.setPhotos(photos(50));
    const p = again.resume(before[19]); assert.equal(p.path, before[19]); again.moveTo(p);
    assert.equal(new Set(before.concat(walk(again, 30))).size, 50);
    assert.equal(again.resume('gone.jpg'), null);
});
test('previous goes back through what was shown, and next forward again', () => {
    const o = Order.create(); o.setPhotos(photos(50)); const seen = walk(o, 5);
    for (const want of [3, 2, 1, 0]) { const p = o.previous(); assert.equal(p.path, seen[want]); o.moveTo(p); }
    assert.equal(o.previous(), null);
    assert.deepEqual(walk(o, 4), seen.slice(1));
    assert.ok(!seen.includes(o.next().path));
});
test('by name: folders first, numbers by value, Slovenian letters', () => {
    const o = Order.create(); o.setMode('name');
    const sorted = ['1.jpg', 'a/IMG_2.jpg', 'a/IMG_10.jpg', 'a/b/1.jpg', 'c/cesta.jpg', 'c/čaj.jpg', 'c/dan.jpg', 'č/1.jpg'];
    o.setPhotos([5, 2, 7, 0, 4, 1, 6, 3].map(i => ({ path: sorted[i], date: '' })));
    assert.deepEqual(walk(o, 9), sorted.concat('1.jpg'));
    const r = Order.create(); r.setMode('name', true); r.setPhotos(o.list()); assert.equal(r.next().path, 'č/1.jpg');
    r.moveTo(r.next()); assert.equal(r.previous().path, '1.jpg'); r.moveTo(r.previous());
    assert.equal(r.next().path, 'č/1.jpg', 'back past the start, then forward');
});
test('by date, both directions, and changing the order keeps the place', () => {
    const o = Order.create(); o.setMode('date');
    o.setPhotos([{ path: 'c', date: '2019-05-01' }, { path: 'a', date: '2020-01-01T10:00:00' }, { path: 'b', date: '2018-12-31T23:59:59' }]);
    assert.deepEqual(walk(o, 2), ['b', 'c']);
    o.setMode('date', true);
    assert.deepEqual(walk(o, 1), ['b']);
});
test('damaged photos are left out', () => {
    const o = Order.create(); o.setPhotos(photos(3)); const p = o.next(); o.skip(p);
    assert.ok(!walk(o, 8).includes(p.path));
    o.skip(o.list()[0]); o.skip(o.list()[0]); assert.equal(o.next(), null);
});
const again = o => Order.create(JSON.parse(JSON.stringify(o.position())));
test('shuffle shows new photos among the next 20, and everything else still once', () => {
    for (let i = 0; i < 200; i++) {
        const all = photos(103), o = Order.create(); o.setPhotos(all.slice(0, 100)); o.found([]);
        const seen = walk(o, 30), ready = o.next(); o.setPhotos(all); o.found(all.slice(100));
        o.moveTo(ready); seen.push(ready.path);
        const soon = walk(o, 20); for (const p of all.slice(100)) assert.ok(soon.includes(p.path));
        assert.equal(new Set(seen.concat(soon, walk(o, 52))).size, 103);
    }
});
test('new photos also come soon when the app was closed in between', () => {
    for (let i = 0; i < 200; i++) {
        const all = photos(103), o = Order.create(); o.setPhotos(all.slice(0, 100)); o.found([]);
        const seen = walk(o, 30);
        const b = again(o); b.setPhotos(all.slice(0, 50)); b.setPhotos(all); b.moveTo(b.resume(seen[29])); b.found(all.slice(100));
        seen.push(...walk(b, 3));
        const c = again(b), path = JSON.parse(JSON.stringify(b.position())).path;       // closed again before all were shown
        c.setPhotos(all); c.found([]); c.moveTo(c.resume(path));
        const rest = walk(c, 70); assert.equal(new Set(seen.concat(rest)).size, 103);
    }
});
test('photos that disappear', () => {
    const all = photos(10), o = Order.create(); o.setMode('name'); o.setPhotos(all); walk(o, 5);
    o.setPhotos(all.filter((p, i) => i !== 4)); assert.equal(o.next().path, 'a/IMG_5.jpg', 'continues after the one that is gone');
    assert.equal(o.has(all[4]), false);
});
test('a damaged file gets another chance when it changes', () => {
    const p = { path: 'x.jpg', size: 5, mtime: 1 }, o = Order.create(); o.setPhotos([p]); o.skip(p); assert.equal(o.next(), null);
    p.size = 9; o.setPhotos([p]); assert.equal(o.next(), p);
});
test('sorting 50,000 photos is quick enough', () => {
    const many = photos(50000).map((p, i) => ({ path: p.path, date: '20' + i % 100 }));
    for (const m of ['shuffle', 'date', 'name']) { const o = Order.create(); o.setMode(m); const t = Date.now(); o.setPhotos(many); console.log(m, Date.now() - t, 'ms'); }
});
test('dates from file names', () => {
    const cases = {
        'IMG_20180108_184438.jpg': '2018-01-08T18:44:38', '2018-06_IMG_20180630_202434.jpg': '2018-06-30T20:24:34',
        '2026-10_20261031_114815_IMG_20261031_114815.jpg': '2026-10-31T11:48:15', '2026-2026-Gaja_IMG_5113.jpg': '',
        'IMG-20180108-WA0001.jpg': '2018-01-08', '2018-01-08 18.44.38.jpg': '2018-01-08T18:44:38', 'PXL_20210203_040506789.jpg': '2021-02-03T04:05:06',
        '20181345.jpg': '', '20190229.jpg': '', 'DSC_201801081.jpg': '', '20180108_256199.jpg': '2018-01-08', 'photo.jpg': ''
    };
    for (const k in cases) assert.equal(Dates.fromName(k), cases[k], k);
});
test('dates on the screen', () => {
    assert.equal(Dates.show('2018-01-08T18:44:38', true, 'sl'), '8. 1. 2018, 18:44');
    assert.equal(Dates.show('2018-01-08T18:44:38', false, 'en'), '8 January 2018');
    assert.equal(Dates.show('2018-01-08', true, 'sl'), '8. 1. 2018');
    assert.equal(Dates.show('', true, 'sl'), '');
    assert.equal(Dates.fromTime(new Date(2020, 1, 3, 4, 5, 6).getTime()), '2020-02-03T04:05:06');
});
test('share and folder in one field', () => {
    const want = { host: '', share: 'media', path: 'galerija/Slideshow' };
    for (const s of ['media/galerija/Slideshow', 'media\\galerija\\Slideshow', '\\media\\galerija/Slideshow/', ' /media//galerija\\Slideshow '])
        assert.deepEqual(Settings.parseLocation(s), want, s);
    assert.deepEqual(Settings.parseLocation('\\\\truenas\\media\\galerija\\Slideshow'), { ...want, host: 'truenas' });
    assert.deepEqual(Settings.parseLocation('media'), { host: '', share: 'media', path: '' });
    assert.deepEqual(Settings.parseLocation(''), { host: '', share: '', path: '' });
});
