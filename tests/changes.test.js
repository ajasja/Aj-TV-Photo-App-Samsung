/* What happens while the slideshow runs: turning by hand, new and deleted photos, a server that goes away. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const openPage = require('./page.js');

test('turning by hand, new photos and a lost server', async t => {
    const { dir, smb, smbPort, errors, cdp, js, until, key, shot, message, set, pick, value, shown, steady, turn, texts, sleep } = await openPage(t, 18211);
    await set('host', '127.0.0.1'); await set('user', 'aj'); await set('pass', 'topsecret'); await set('location', 'photos/show');
    await pick('advanced'); await set('port', String(smbPort));
    await js(`Settings.values.order = 'name'; Settings.values.fadeTime = 500; Settings.save(); 1`);           // saved, because the page is reloaded below
    await pick('connect'); await until(`document.querySelector('.slide .photo')`, 'first photo');
    await until(`Library.state().listed && Library.state().read === Library.state().toRead`);
    const names = ['24 megapixels.jpg', 'first.gif', 'full.png', 'old.bmp', 'portrait & 100%.jpg', 'small.webp'];
    // turning by hand: at once, then sharp; the file stays as it is
    await steady();
    const size = () => js(`(c => c.width + 'x' + c.height)(document.querySelector('.slide:last-child .photo'))`);
    const red = () => js(`(c => { const g = c.getContext('2d'); return [[.1, .1], [.9, .1], [.9, .9], [.1, .9]].map(p => { const d = g.getImageData(c.width * p[0], c.height * p[1], 1, 1).data; return d[0] > 150 && d[1] < 90 && d[2] < 90 ? 1 : 0; }).join(''); })(document.querySelector('.slide:last-child .photo'))`);
    await js(`Settings.values.time = 300; 1`);
    while (!/portrait/.test(await shown())) await turn(39);
    assert.deepEqual([await size(), await red()], ['720x1080', '1000']);
    await key(38); assert.match(await js(`document.querySelector('.slide:last-child .photo').style.transform`), /^rotate\(90deg\)/);
    await until(`Show.info().slide.turn === 1`, 'drawn again'); await steady();
    assert.deepEqual([await size(), await red()], ['1620x1080', '0100'], 'up: clockwise');
    await key(40); await key(40); await until(`Show.info().slide.turn === 3`, 'two presses'); await steady();
    assert.deepEqual([await size(), await red()], ['1620x1080', '0001'], 'down: the other way');
    await key(38); await key(39); await sleep(100); await steady(); await key(37); await until(`/portrait/.test(Show.info().slide.entry.path)`); await steady();
    assert.deepEqual([await size(), await red()], ['720x1080', '1000'], 'turned, then moved on at once: right when coming back');
    await key(38); await until(`Show.info().slide.turn === 1`); await steady();
    while (await shown() !== names[0]) await turn(37);

    // turned photos stay turned, also after a restart
    await cdp('Page.reload'); await sleep(500);
    await until(`window.Show && Show.info().slide && Library.state().listed`);
    assert.equal(await js(`Library.state().photos.filter(p => p.turn).map(p => p.path.split('/').pop() + p.turn).join()`), 'portrait & 100%.jpg1');

    // new, changed and deleted files are noticed while the slideshow runs
    const album = path.join(dir, 'share', 'show', 'Počitnice š ž 🌞'), check = () => js(`new Promise(ok => { if (!Library.check((e, r) => ok(e ? e.message : JSON.stringify(r)))) ok('busy'); })`);
    assert.equal(await check(), '{"added":0,"changed":0,"gone":0}');
    const onScreen = await shown();
    fs.mkdirSync(path.join(dir, 'share', 'show', 'new'));
    fs.copyFileSync(path.join(dir, 'share', 'orient', '6.jpg'), path.join(dir, 'share', 'show', 'new', 'added.jpg'));
    fs.copyFileSync(path.join(album, 'portrait & 100%.jpg'), path.join(album, 'damaged.jpg'));
    fs.unlinkSync(path.join(album, 'small.webp'));
    await key(10009); await pick('updates'); await pick('check');
    await until(`/1 new, 1 changed, 1 gone/.test(document.getElementById('menu').textContent)`, 'result in the menu');
    await shot('updates');
    await key(10009); await key(10009);
    assert.equal(await shown(), onScreen, 'the photo on the screen stays');
    await until(`Library.state().read === Library.state().toRead`);
    assert.equal(await js(`Library.state().photos.filter(p => /added/.test(p.path))[0].date`), '2018-01-08T18:44:38');
    const later = []; for (let i = 0; i < 7; i++) { await steady(); await turn(39); later.push(await shown()); }
    assert.ok(later.includes('added.jpg') && later.includes('damaged.jpg') && !later.includes('small.webp'), later.join());
    assert.equal(await js(`Show.info().count`), 7, 'one new, one repaired, one gone; text.jpg was skipped on the way: ' + later.join() + ' | ' + await js(`JSON.stringify([Show.info().skipped, Library.state().photos.map(p => p.path.split('/').pop())])`));
    fs.renameSync(path.join(dir, 'share', 'show'), path.join(dir, 'share', 'away')); fs.mkdirSync(path.join(dir, 'share', 'show'));
    assert.match(await check(), /empty/); assert.equal(await js(`Show.info().count`), 7, 'an empty folder does not end the slideshow');
    fs.rmdirSync(path.join(dir, 'share', 'show')); fs.renameSync(path.join(dir, 'share', 'away'), path.join(dir, 'share', 'show'));

    // picking a folder: Back goes up, nothing changes until a folder is chosen, long lists scroll
    for (let i = 1; i <= 30; i++) fs.mkdirSync(path.join(dir, 'share', 'orient', 'Leto ' + i));
    await js(`(() => { const post = Api.post; Api.post = (p, o, cb) => p === '/browse' && !o.share ? setTimeout(() => cb(null, { folders: ['photos', 'music'], photos: 0 }), 20) : post(p, o, cb); })()`);   // the test server cannot list shares
    const title = () => js(`document.querySelector('#menu h1').textContent`), sel = () => js(`(document.querySelector('.row.sel') || {}).id || ''`), playing = await shown();
    const loaded = () => until(`!document.getElementById('row-loading')`);
    await key(10009); await pick('source'); await pick('browse'); await loaded();
    assert.deepEqual([await title(), await sel()], ['show', 'row-use'], 'starts at the folder in the settings');
    await key(37); await loaded(); assert.deepEqual([await title(), await sel()], ['photos', 'row-to show'], 'left goes up');
    await key(39); await loaded(); assert.equal(await title(), 'show', 'right opens a folder');
    await pick('up'); await loaded(); await pick('up'); await loaded(); assert.deepEqual([await title(), await sel()], ['Shares', 'row-to photos']);
    await key(37); assert.equal(await title(), 'Shares', 'nothing above the shares');
    await key(13); await loaded(); await pick('to show'); await loaded();
    await key(10009); assert.equal(await title(), 'Photo source', 'Back leaves from any level');
    assert.equal(await js(`JSON.parse(localStorage.settings).location`), 'photos/show', 'only looking changes nothing');
    assert.equal(await js(`[].map.call(document.querySelectorAll('.row'), r => r.id).slice(0, 3).join()`), 'row-host,row-browse,row-location');
    await set('location', 'photos/show/gone/deeper'); await pick('browse'); await until(`document.querySelector('#menu h1').textContent === 'show'`, 'a folder that is gone'); await loaded();
    await shot('browse-top');
    await key(37); await loaded(); await pick('to orient'); await loaded();
    await key(40);                                                       // past "Up to"
    for (let i = 0; i < 25; i++) await key(40);
    assert.equal(await sel(), 'row-to Leto 25', 'numbers in order');
    assert.ok(await js(`(() => { const r = document.querySelector('.row.sel').getBoundingClientRect(), l = document.querySelector('.rows').getBoundingClientRect(); return r.top >= l.top && r.bottom <= l.bottom && l.bottom < 1040; })()`), 'the selected row can be seen');
    await shot('browse');
    assert.equal(await shown(), playing, 'the slideshow is still there');
    await key(13); await loaded(); await key(13);
    assert.deepEqual([await title(), await sel(), await value('guest')], ['Photo source', 'row-connect', 'User and password']);
    assert.equal(await js(`JSON.parse(localStorage.settings).location`), 'photos/orient/Leto 25');
    await set('location', 'photos/show'); await key(10009); await key(10009);
    assert.equal(await js(`Menu.isOpen()`), false);

    // the server goes away for a moment
    smb.frozen = true; smb.cut();
    for (let i = 0; i < 6 && await js(`document.getElementById('offline').hidden`); i++) { await key(39); await sleep(3000); }
    assert.equal(await js(`document.getElementById('offline').hidden`), false, 'says that the source is gone');
    assert.ok(await shown(), 'the photo stays on the screen');
    smb.frozen = false;
    await until(`document.getElementById('offline').hidden`, 'continues by itself');
    assert.equal(smb.writes, 0);
    assert.deepEqual(errors, []);
});
