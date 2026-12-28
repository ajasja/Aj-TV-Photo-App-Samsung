/* What to show: a range of months, on this day, on this month. The date of today is set by the test. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const openPage = require('./page.js');

test('choosing by date', async t => {
    const { dir, smbPort, smb, errors, cdp, js, until, key, shot, set, pick, value, shown, steady, turn, sleep } = await openPage(t, 18212);
    const album = path.join(dir, 'share', 'album'); fs.mkdirSync(album);
    const add = name => fs.copyFileSync(path.join(dir, 'share', 'show', 'Počitnice š ž 🌞', 'first.gif'), path.join(album, name + '.gif'));
    ['2018-01-08', '2018-12-28', '2019-06-01', '2020-12-30', '2023-12-05', 'unknown'].forEach(add);
    const today = day => js(`Filter.today = () => '${day}'; 1`);
    const sum = () => js(`document.querySelector('.row.sum').textContent`), title = () => js(`document.querySelector('#menu h1').textContent`);
    const list = () => js(`Library.state() && Show.info().count`), notice = () => js(`document.getElementById('notice').hidden ? '' : document.getElementById('notice').textContent`);
    const empty = () => js(`document.getElementById('empty').hidden ? '' : document.getElementById('empty').textContent`);
    const said = () => js(`Menu.message()`);
    await today('2026-12-28');
    await js(`Settings.values.order = 'name'; Settings.values.fadeTime = 500; Settings.values.time = 300; 1`);
    await set('host', '127.0.0.1'); await set('user', 'aj'); await set('pass', 'x'); await set('location', 'photos/album');
    await pick('advanced'); await set('port', String(smbPort)); await pick('connect');
    await until(`Library.state().listed && Show.info().slide`); await steady();
    assert.equal(await shown(), '2018-01-08.gif');

    // dates that are not set say what that means
    await key(10009); await pick('what');
    assert.equal(await sum(), 'All 6 photos');
    assert.deepEqual([await value('from'), await value('to')], ['No limit (oldest: January 2018)', 'No limit (newest: December 2023)']);
    assert.equal(await js(`!!document.getElementById('row-clear')`), false);
    await shot('what');
    // from December 2018: a year, then a month
    await pick('from'); assert.deepEqual(await js(`[].map.call(document.querySelectorAll('.row'), r => r.textContent)`), ['No limit', '20182 photos', '20191 photo', '20201 photo', '20231 photo']);
    await pick('y2018'); assert.deepEqual([await title(), await js(`document.querySelector('.row.sel').id`)], ['From 2018', 'row-m2018-01']);
    await shot('months');
    await pick('m2018-12'); assert.deepEqual([await title(), await sum(), await value('from')], ['What to show', 'From December 2018 onwards: 4 of 6 photos', 'December 2018']);
    assert.match(await js(`document.getElementById('row-undated').textContent`), /^1 photo without a certain date/);
    await pick('to'); await pick('y2020'); assert.equal(await js(`document.querySelector('.row.sel').id`), 'row-m2020-12'); await key(13);
    assert.equal(await sum(), 'From December 2018 to December 2020: 3 of 6 photos');
    await shot('what-range');
    assert.ok(await js(`document.querySelector('.row.sum').getBoundingClientRect().bottom > 1030 && !document.querySelector('.row.sum').nextSibling`), 'the summary is at the very bottom');
    assert.equal(await list(), 6, 'the slideshow changes only when leaving the page');
    await key(10009); assert.equal(await list(), 3);
    await steady(); await until(`Show.info().slide.entry.date.slice(0, 4) === '2018' && /12-28/.test(Show.info().slide.entry.path)`, 'the photo that does not match goes'); await steady();
    await key(10009); await turn(39); assert.equal(await shown(), '2019-06-01.gif');
    await turn(37); await turn(37); assert.equal(await shown(), '2020-12-30.gif', 'back never leaves the choice');

    // an end before the start moves the other date
    await key(10009); await pick('what'); await pick('to'); await pick('y2018'); await pick('m2018-01');
    assert.deepEqual([await value('from'), await value('to'), await said()], ['January 2018', 'January 2018', 'From was moved to January 2018 as well.']);
    await pick('clear'); assert.equal(await sum(), 'All 6 photos');

    // on this day, also within the dates, and wider when there is nothing
    const nearRow = () => js(`!!document.getElementById('row-near')`);
    await pick('when'); assert.equal(await sum(), '28 December: 1 of 6 photos'); assert.equal(await nearRow(), false);
    await pick('when'); assert.deepEqual([await value('when'), await value('near'), await sum()], ['Near this day', '3 days', '25 to 31 December: 2 of 6 photos']);
    await key(10009); assert.equal(await list(), 2); await pick('what');
    await pick('near'); await key(37); await key(37); assert.deepEqual([await value('near'), await sum()], ['2 days', '26 to 30 December: 2 of 6 photos']);
    await key(37); assert.deepEqual([await value('near'), await sum()], ['1 day', '27 to 29 December: 1 of 6 photos']); await shot('near');
    assert.equal(await js(`[].map.call(document.querySelectorAll('.row'), r => r.id).slice(0, 4).join(' ')`), 'row-when row-from row-to row-near');
    await key(10009); assert.equal(await list(), 1, 'only the number of days changed'); await pick('what');
    assert.equal(await js(`JSON.parse(localStorage.settings).near`), 1);
    await js(`Menu.draw('when')`); await key(37); assert.deepEqual([await value('when'), await nearRow()], ['On this day', false]);
    await pick('from'); await pick('y2019'); await key(13);
    assert.equal(await sum(), '28 December, from January 2019 onwards: 1 of 6 photos');
    assert.equal(await js(`document.getElementById('row-wide').textContent`), 'No photos from 28 December, showing 25 to 31 December');
    await key(10009); assert.equal(await notice(), 'No photos from 28 December, showing 25 to 31 December');
    await key(10009); await steady(); assert.equal(await shown(), '2020-12-30.gif');

    // a new day; a restart keeps the choice
    await today('2026-06-01'); await until(`/2019-06-01/.test(Show.info().slide.entry.path)`, 'a new day'); await steady();
    await today('2026-05-01'); await until(`!document.getElementById('empty').hidden`, 'nothing in May');
    assert.match(await empty(), /^No photos for: 1 May, from January 2019 onwards/);
    assert.equal(await js(`document.querySelectorAll('.slide').length`), 0); await shot('empty');
    await key(39); await key(37); await key(38);                            // nothing to turn or change
    add('2021-05-20'); await js(`new Promise(ok => Library.check(ok))`);
    await until(`Show.info().slide && /2021-05-20/.test(Show.info().slide.entry.path)`, 'a new photo ends the empty screen'); assert.equal(await empty(), '');
    await steady();

    // on this month is not widened; a choice without photos is refused
    await today('2026-03-01'); await until(`!document.getElementById('empty').hidden`);
    await key(10009); await pick('what'); await pick('when'); await pick('when'); await pick('when'); assert.equal(await value('when'), 'All days'); await key(10009); await key(10009);
    await until(`Show.info().slide`); await steady(); assert.equal(await list(), 4);
    await key(10009); await pick('what'); await pick('when'); await pick('when'); await pick('when'); assert.equal(await sum(), 'March, from January 2019 onwards: 0 of 7 photos'); await key(10009);
    assert.match(await said(), /^No photos for: March, .* The earlier choice was kept\.$/); assert.equal(await js(`Settings.values.when`), 'all'); assert.equal(await list(), 4);
    await key(10009);
    await cdp('Page.reload'); await sleep(500); await until(`window.Show && Show.info().slide && Library.state().listed`);
    assert.equal(await list(), 4); assert.match(await js(`ajReport()`), /Showing From January 2019 onwards/);
    assert.equal(smb.writes, 0); assert.deepEqual(errors, []);
});
