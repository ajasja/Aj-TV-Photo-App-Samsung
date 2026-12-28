/* The menus, orientation, order and text of the page. See page.js for the settings. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const openPage = require('./page.js');

test('the page shows photos over SMB', async t => {
    const { dir, smb, smbPort, errors, cdp, js, until, key, shot, message, set, pick, value, shown, steady, turn, texts, sleep } = await openPage(t, 18210);
    const files = () => fs.readdirSync(path.join(dir, 'share'), { recursive: true }).sort().map(f => {
        const full = path.join(dir, 'share', f), st = fs.statSync(full);
        return [f, st.size, st.mtimeMs, st.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex') : ''];
    });
    const before = files(); assert.ok(before.length > 10);
    // the source: one field for share and folder, port hidden until asked for
    assert.equal(await js(`!!document.getElementById('row-port')`), false, 'the port is hidden');
    await set('host', '127.0.0.1'); await set('user', 'aj'); await set('pass', 'topsecret'); await set('location', 'photos\\nope');
    await pick('advanced');
    await set('port', String(smbPort));
    await shot('source');
    await key(40); await key(40); await key(40);                        // advanced, port, domain, connect
    assert.equal(await js(`document.querySelector('.row.sel').id`), 'row-connect');
    await key(13);
    await until(`/^Folder not found/.test(${message})`);

    // orientation: what the browser rotates itself, and what the app has to do on older TVs
    const upright = `function (c) { const g = c.getContext('2d'), p = (x, y) => { const d = g.getImageData(c.width * x, c.height * y, 1, 1).data; return d[0] > 150 ? 'r' : d[1] > 150 ? 'g' : d[2] > 150 ? 'b' : '?'; };
        return (c.width > c.height ? '' : 'wrong shape ') + p(.2, .2) + p(.8, .2) + p(.2, .8) + p(.8, .8); }`;
    for (let o = 1; o <= 8; o++) {
        const seen = await js(`new Promise((ok, no) => Photo.load({ src: 'smb', path: 'orient/${o}.jpg' }, { zoom: 'off', blur: true }, (e, s) => e ? no(e) : ok([(${upright})(s.photo), s.info.orientation, s.info.taken])))`);
        assert.deepEqual(seen, ['rgbb', o, '2018-01-08T18:44:38'], 'orientation ' + o);
        const raw = fs.readFileSync(path.join(dir, 'share', 'raw', o + '.jpg')).toString('base64');
        const byHand = await js(`new Promise(ok => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'), t = ${o} > 4; c.width = 600; c.height = 400;
            const g = c.getContext('2d'); g.setTransform(...Photo.matrix(${o}, 600, 400)); g.drawImage(i, 0, 0, t ? 400 : 600, t ? 600 : 400); ok((${upright})(c)); }; i.src = 'data:image/jpeg;base64,${raw}'; })`);
        assert.equal(byHand, 'rgbb', 'matrix for orientation ' + o);
    }

    // by name, with damaged files in between
    await js(`Settings.values.order = 'name'; 1`);
    await set('location', '/photos\\show/');
    await pick('connect');
    await until(`document.querySelector('.slide .photo')`, 'first photo');
    const seen = [];
    for (let i = 0; i < 7; i++) {
        await steady(); seen.push(await shown());
        if (/portrait/.test(seen[i])) await shot('portrait');
        await turn(39);
    }
    const names = ['24 megapixels.jpg', 'first.gif', 'full.png', 'old.bmp', 'portrait & 100%.jpg', 'small.webp'];
    assert.deepEqual(seen, names.concat(names[0]), 'by name, and around again');
    await steady();
    const report = await js('ajReport()');
    console.log(report);
    assert.match(report, /Skipped 2/, 'the damaged files are counted');
    await turn(37); assert.equal(await shown(), names[0], 'left goes back');
    await key(13); assert.equal(await js(`document.getElementById('notice').textContent`), 'Paused');
    await key(13); assert.equal(await js(`document.getElementById('notice').textContent`), 'Playing');
    await key(13, 900); assert.equal(await js(`document.getElementById('report').hidden`), false, 'holding OK opens the details');
    await key(10009); assert.equal(await js(`document.getElementById('report').hidden`), true);

    // text on the screen: only certain dates
    await sleep(300);
    assert.deepEqual(await texts(), ['date:8 January 2018']);
    await key(10009); await pick('display');
    await key(40); assert.equal(await js(`document.querySelector('.row.sel').id`), 'row-transition');
    await pick('photoDate'); await pick('folder'); await pick('clock'); await pick('clock'); await pick('corner'); await pick('textSize');
    const t3 = await texts();
    assert.deepEqual(t3.slice(0, 2), ['date:8 January 2018, 18:44', 'folder:Počitnice š ž 🌞']);
    assert.match(t3[2], /^clock:\d\d:\d\d  ·  \d+ [A-Z][a-z]+ 20\d\d$/);
    assert.equal(await js(`document.getElementById('text').className`), 'text bottom-left large');
    await pick('corner'); await pick('corner');                          // top right, next to the menu
    // the crossfade duration is an advanced setting, and only there with a crossfade
    assert.equal(await js(`!!document.getElementById('row-fadeTime')`), false, 'hidden until asked for');
    await pick('advancedDisplay'); assert.equal(await value('fadeTime'), '1.5 s');
    await shot('display');
    assert.ok(await js(`document.querySelector('#menu .message').getBoundingClientRect().bottom <= 1080`), 'the longest menu fits the screen');
    await pick('transition'); assert.equal(await js(`!!document.getElementById('row-fadeTime')`), false, 'no duration without a crossfade');
    await pick('transition'); await pick('fadeTime'); await pick('fadeTime'); assert.equal(await value('fadeTime'), '3 s');
    // fit, background and zoom are drawn again at once
    assert.equal(await js(`!!document.querySelector('.slide .back')`), true);
    await pick('blur'); await until(`!document.querySelector('.slide .back')`, 'blur off');
    await pick('fit'); await until(`document.querySelector('.slide .photo').width === 1920 && document.querySelector('.slide .photo').height === 1080`, 'fill');
    await key(37); assert.equal(await value('fit'), 'Whole photo', 'left changes a value too');
    await key(10009);
    await pick('order'); await pick('order'); assert.equal(await value('order'), 'Shuffle');
    await key(10009); await key(10009);
    assert.equal(await js(`Menu.isOpen()`), false, 'Back leaves the menu');
    await steady(); const fadeStart = Date.now();
    await turn(39);
    assert.ok(Date.now() - fadeStart >= 2900, 'the crossfade takes 3 s'); await js(`Settings.values.fadeTime = 1500; 1`);
    assert.equal((await texts()).filter(x => /^date/.test(x)).length, /24/.test(await shown()) ? 1 : 0, 'no date for photos that have none');

    // the dates are read once and kept; the app continues at the same photo
    await until(`Library.state().listed && Library.state().read === Library.state().toRead`);
    await sleep(300);
    const last = await shown();
    await cdp('Page.reload'); await sleep(500);
    await until(`window.Show && Show.info().slide`, 'starts by itself');
    assert.equal(await shown(), last, 'continues where it was');
    await until(`Library.state().listed`);
    assert.equal(await js(`Library.state().toRead`), 0, 'nothing is read again');

    // turning a photo is only remembered on the TV; no file has changed in any way
    await steady(); await key(38); await sleep(1500); assert.equal(await js(`Show.info().slide.entry.turn`), 1);
    assert.deepEqual(files(), before, 'the same files, contents and times');
    assert.equal(smb.writes, 0);
    assert.deepEqual(errors, []);
});
