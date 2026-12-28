/* Ties everything together: the menus, connecting, and the remote control. */
(function () {
    'use strict';
    var KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 10009: 'back', 27: 'back', 65376: 'done', 65385: 'back',
                 457: 'info', 10252: 'playPause', 415: 'playPause', 19: 'playPause' };
    var ONOFF = [[false, 'Off'], [true, 'On']];
    var $ = function (id) { return document.getElementById(id); };
    var s = Settings.values, service = {}, busy = false, connected = '', attempt = 0;

    /* ── menus ── */
    var mainPage = { title: "AJ's TV Photos", rows: function () {
        return [
            { id: 'start', label: Show.running() ? 'Continue slideshow' : 'Start slideshow', run: start },
            { id: 'source', label: 'Photo source', run: function () { Menu.open(sourcePage); } },
            { id: 'what', label: 'What to show', run: function () { Menu.open(whatPage); } },
            { id: 'order', label: 'Order', run: function () { Menu.open(orderPage); } },
            { id: 'display', label: 'Display', run: function () { Menu.open(displayPage); } },
            { id: 'updates', label: 'New photos', run: function () { Menu.open(updatesPage); } },
            { id: 'autoStart', label: 'Start slideshow when the app opens', key: 'autoStart', values: ONOFF },
            { id: 'about', label: 'About', run: function () { Menu.open(aboutPage); } },
            { id: 'exit', label: 'Exit', run: Platform.exit }
        ];
    } };
    var sourcePage = { title: 'Photo source', rows: function () {
        return [
            { id: 'host', label: 'Server name or IP address', key: 'host' },
            { id: 'browse', label: 'Browse…', run: browse },
            { id: 'location', label: 'Share and folder', key: 'location', hint: 'share/folder/subfolder' },
            { id: 'guest', label: 'Login', key: 'guest', values: [[false, 'User and password'], [true, 'Guest']], change: Menu.draw },
            !s.guest && { id: 'user', label: 'User', key: 'user' },
            !s.guest && { id: 'pass', label: 'Password', key: 'pass', type: 'password' },
            { id: 'advanced', label: 'Advanced settings', key: 'advanced', values: [[false, 'Hidden'], [true, 'Shown']], change: Menu.draw },
            s.advanced && { id: 'port', label: 'Port', key: 'port' },
            s.advanced && { id: 'domain', label: 'Domain (optional)', key: 'domain' },
            { id: 'connect', label: 'Connect and show photos', run: connect },
            { id: 'hint', info: 'Use an account that can only read the photos.' }
        ];
    } };
    var whatPage = { title: 'What to show', rows: function () {
        var lib = Library.state(), today = Filter.today(), n = Filter.count(lib.photos), all = lib.photos.length, left = lib.toRead - lib.read;
        var r = Filter.select(lib.photos, s, today, true), active = Filter.active(s);
        function limit(key, label, word, edge) {
            var text = s[key] ? Filter.monthName(s[key]) : 'No limit' + (edge ? ' (' + word + ': ' + Filter.monthName(edge) + ')' : '');
            return { id: key, label: label, value: text, dim: !s[key], right: true, run: function () { Menu.open(yearPage(key, label)); if (s[key]) Menu.draw('y' + s[key].slice(0, 4)); } };
        }
        return [
            { id: 'when', label: 'Photos', key: 'when', values: [['all', 'All days'], ['day', 'On this day'], ['near', 'Near this day'], ['month', 'On this month']], change: Menu.draw },
            limit('from', 'From', 'oldest', n.first),
            limit('to', 'To', 'newest', n.last),
            s.when === 'near' && { id: 'near', label: 'Days before and after', key: 'near', values: [1, 2, 3, 4, 5, 6, 7, 10, 14].map(function (d) { return [d, d === 1 ? '1 day' : d + ' days']; }), change: Menu.draw },
            (s.from || s.to) && { id: 'clear', label: 'Clear dates', run: function () { s.from = s.to = ''; Settings.save(); Menu.draw('from'); } },
            active && r.undated - left > 0 && { id: 'undated', foot: true, info: photosText(r.undated - left) + ' without a certain date left out.' },
            left > 0 && { id: 'reading', foot: true, info: 'Reading dates from the photos: ' + lib.read + ' of ' + lib.toRead },
            r.wide && { id: 'wide', foot: true, info: Filter.note(r.wide, today, s) },
            { id: 'sum', foot: true, sum: true, info: active ? Filter.describe(s, today) + (all ? ': ' + r.photos.length + ' of ' + photosText(all) : '') : all ? 'All ' + photosText(all) : 'All photos' }
        ];
    }, done: function () { Menu.say(Show.choiceChanged()); } };
    function photosText(n) { return n === 1 ? '1 photo' : (n || 0) + ' photos'; }
    /* Picking a month for one end of the range: first the year, then the month. */
    function yearPage(key, label) {
        return { title: label, rows: function () {
            var n = Filter.count(Library.state().photos), years = Object.keys(n).filter(function (k) { return /^\d{4}$/.test(k); }).sort();
            return [{ id: 'none', label: 'No limit', run: function () { s[key] = ''; Settings.save(); Menu.back(); } },
                !years.length && { id: 'unknown', info: 'No dates are known yet. Start the slideshow first.' }
            ].concat(years.map(function (y) {
                return { id: 'y' + y, label: y, value: photosText(n[y]), right: true, run: function () {
                    Menu.open(monthPage(key, label, y));
                    Menu.draw('m' + (s[key].slice(0, 4) === y ? s[key] : y + (key === 'from' ? '-01' : '-12')));
                } };
            }));
        } };
    }
    function monthPage(key, label, year) {
        return { title: label + ' ' + year, rows: function () {
            var n = Filter.count(Library.state().photos);
            return Dates.MONTHS.map(function (name, i) {
                var m = year + (i < 9 ? '-0' : '-') + (i + 1);
                return { id: 'm' + m, label: name, value: photosText(n[m]), dim: !n[m], run: function () {
                    var other = key === 'from' ? 'to' : 'from', moved = s[other] && (key === 'from' ? s.to < m : s.from > m);
                    s[key] = m;
                    if (moved) s[other] = m;
                    Settings.save(); Menu.back(); Menu.back();
                    if (moved) Menu.say((other === 'to' ? 'To' : 'From') + ' was moved to ' + Filter.monthName(m) + ' as well.');
                } };
            });
        } };
    }
    var orderPage = { title: 'Order', rows: function () {
        var lib = Library.state(), left = lib.toRead - lib.read, changed = Show.orderChanged;
        return [
            { id: 'order', label: 'Order', key: 'order', values: [['shuffle', 'Shuffle'], ['date', 'Date taken'], ['name', 'Name']], change: changed },
            s.order === 'date' && { id: 'dir', label: 'Direction', key: 'newestFirst', values: [[false, 'Oldest first'], [true, 'Newest first']], change: changed },
            s.order === 'name' && { id: 'dir', label: 'Direction', key: 'reverseName', values: [[false, 'A to Z'], [true, 'Z to A']], change: changed },
            s.order === 'shuffle' && { id: 'about', info: 'Every photo is shown once before any repeats.' },
            s.order === 'name' && { id: 'about', info: 'By folder, then file name.' },
            left > 0 && { id: 'reading', info: 'Reading dates from the photos: ' + lib.read + ' of ' + lib.toRead }
        ];
    } };
    var displayPage = { title: 'Display', rows: function () {
        var look = function () { Menu.draw(); Show.lookChanged(); }, text = function () { Menu.draw(); Show.textChanged(); };
        var hasText = s.clock !== 'off' || s.photoDate !== 'off' || s.folder;
        return [
            { id: 'time', label: 'Time per photo', key: 'time', values: [[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s'], [60, '1 minute'], [300, '5 minutes']] },
            { id: 'transition', label: 'Transition', key: 'transition', values: [['fade', 'Crossfade'], ['none', 'None']], change: Menu.draw },
            { id: 'zoom', label: 'Slow zoom', key: 'zoom', values: [['off', 'Off'], ['subtle', 'Subtle'], ['strong', 'Strong']], change: look },
            { id: 'fit', label: 'Fit', key: 'fit', values: [['whole', 'Whole photo'], ['fill', 'Fill screen']], change: look },
            s.fit === 'whole' && { id: 'blur', label: 'Blurred background', key: 'blur', values: ONOFF, change: look },
            { id: 'clock', label: 'Clock', key: 'clock', values: [['off', 'Off'], ['time', 'Time'], ['datetime', 'Time and date']], change: text },
            { id: 'photoDate', label: 'Photo date', key: 'photoDate', values: [['off', 'Off'], ['date', 'Date'], ['datetime', 'Date and time']], change: text },
            { id: 'folder', label: 'Folder name', key: 'folder', values: ONOFF, change: text },
            hasText && { id: 'corner', label: 'Text position', key: 'corner', values: [['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-left', 'Top left'], ['top-right', 'Top right']], change: text },
            hasText && { id: 'textSize', label: 'Text size', key: 'textSize', values: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], change: text },
            { id: 'advancedDisplay', label: 'Advanced settings', key: 'advancedDisplay', values: [[false, 'Hidden'], [true, 'Shown']], change: Menu.draw },
            s.advancedDisplay && s.transition === 'fade' && { id: 'fadeTime', label: 'Crossfade duration', key: 'fadeTime', values: [[500, '0.5 s'], [1000, '1 s'], [1500, '1.5 s'], [2000, '2 s'], [3000, '3 s'], [5000, '5 s']] }
        ];
    } };
    var updatesPage = { title: 'New photos', rows: function () {
        return [
            { id: 'checkEvery', label: 'Look for new photos', key: 'checkEvery', values: [[0, 'Only at the start'], [5, 'Every 5 minutes'], [15, 'Every 15 minutes'], [60, 'Every hour']], change: Library.plan },
            { id: 'check', label: 'Look now', run: checkNow },
            Library.state().checked && { id: 'checked', info: 'Last time: ' + Library.state().checked }
        ];
    } };
    function checkNow() {
        if (!Show.running()) return Menu.say('Start the slideshow first.');
        Menu.say('Looking for new photos…');
        var started = Library.check(function (err) { Menu.say(err ? explain(err) : ''); if (Menu.page() === updatesPage) Menu.draw(); });
        if (!started) Menu.say('The photos are still being read. Try again in a moment.');
    }
    var aboutPage = { title: 'About', rows: function () {
        return [
            { id: 'details', label: 'Show details and measurements', run: function () { toggleReport(); } },
            { id: 'keys', info: 'Up and Down turn the photo, OK pauses, Left and Right change it. The photo files are never changed.' },
            { id: 'version', info: "AJ's TV Photos " + Platform.VERSION + ', BSD 3-Clause licence' },
            { id: 'tessel', info: 'Based on Tessel by Patrick, https://github.com/PatrickSt1991/tessel-tizen-tv' }
        ];
    } };

    /* ── connecting ── */
    var WORDS = { server: 'Server not found or not answering', login: 'Login refused', share: 'Share not found or not allowed',
                  folder: 'Folder not found', service: 'Problem on the TV', setup: 'Something is missing' };
    function explain(err) { return (WORDS[err.kind] || 'It did not work') + ': ' + err.message; }
    /* The menu for a problem: the source settings, with the main menu behind them. */
    function problem(text) {
        busy = false; connected = '';
        Show.stop(); Library.close();
        if (Menu.page() !== sourcePage) { Menu.close(); Menu.open(mainPage); Menu.open(sourcePage, 'connect'); }
        Menu.say(text);
    }
    function identity(l) { return 'smb|' + [l.host, l.port, l.share].join('|').toLowerCase(); }
    function connect() {
        if (busy) return;
        var l = Settings.login();
        if (Settings.parseLocation(s.location).host && !s.host.trim()) { s.host = l.host; Settings.save(); }
        if (!l.host || !l.share) return problem('Enter the server and the share first.');
        busy = true; Menu.say('Connecting…');
        Show.stop(); Library.close();
        var t = Date.now(), id = ++attempt;
        Api.post('/connect', l, function (err, r) {
            if (id !== attempt) return;
            if (err) return problem(explain(err));
            busy = false; connected = identity(l) + '|' + l.path;
            service.smb = r.dialect + (r.signing ? ', signed' : '') + ', connected in ' + (Date.now() - t) + ' ms';
            service.began = Date.now(); service.scan = '';
            Menu.say(''); closeMenu();
            $('notice').hidden = true;
            Show.open(connected, problem);
            Library.open(identity(l), l.path, libraryChanged, function (e) { problem(explain(e)); });
        });
    }
    function libraryChanged() {
        var lib = Library.state();
        if (lib.listed && !service.scan) service.scan = lib.photos.length + ' photos in ' + lib.folders + ' folders, ' + (Date.now() - service.began) + ' ms';
        if (lib.listed && lib.read === lib.toRead && lib.read && !service.dates) service.dates = lib.read + ' dates read in ' + Math.round((Date.now() - service.began) / 1000) + ' s';
        Show.photosChanged();
    }
    function start() {
        var l = Settings.login();
        if (Show.running() && connected === identity(l) + '|' + l.path) return closeMenu();
        connect();
    }
    function browse() {
        if (busy) return;
        if (!Settings.login().host) return Menu.say('Enter the server first.');
        Menu.say('');
        Browse.open({ location: s.location, login: Settings.login, explain: explain, choose: function (path) {
            if (!s.host.trim()) s.host = Settings.login().host;         // it was part of the old location
            s.location = path; Settings.save();
            Menu.back(); Menu.draw('connect');
        } });
    }
    function openMenu() { Menu.say(''); Menu.open(mainPage, 'start'); Show.cover(true); document.body.className = 'menu'; }
    function closeMenu() { Menu.close(); Show.cover(false); document.body.className = ''; }
    Menu.setOnClose(function () { if (Show.running()) start(); else Platform.exit(); });

    /* ── details and measurements: Info, or hold OK ── */
    function ms(n) { return Math.round(n) + ' ms'; }
    function reportText() {
        var i = Show.info(), c = i.slide, lib = Library.state(), mem = performance.memory, out = [];
        if (c) out.push(c.entry.path,
            'Photo ' + (i.position ? i.position.place : '?') + ' of ' + i.count + ', taken ' + (c.info.taken || (c.entry.sure ? c.entry.date + ' (from the file name)' : 'unknown')),
            c.info.width + ' x ' + c.info.height + ', ' + (c.info.bytes / 1048576).toFixed(1) + ' MB, orientation ' + c.info.orientation + (c.turn ? ', turned by hand ' + c.turn * 90 + '°' : ''),
            'Download ' + ms(c.times.download) + ' (' + (c.info.bytes / 1048.576 / c.times.download).toFixed(1) + ' MB/s), decode and scale ' + ms(c.times.decode) + ', background ' + ms(c.times.background), '');
        out.push('App ' + Platform.VERSION + '   TV ' + (Platform.tvModel() || '-') + '   Tizen ' + (Platform.tizenVersion() || '-') + '   Chromium ' + Platform.browserVersion() + '   Node ' + service.node,
            'Showing ' + i.choice,
            'Page ' + innerWidth + ' x ' + innerHeight + ', browser rotates photos itself: ' + service.rotates,
            'Service started in ' + service.start + ' ms (' + Platform.notes.join('; ') + ')',
            'SMB ' + (service.smb || '-'),
            'Found ' + (service.scan || '-') + ', ' + (service.dates || 'dates ' + lib.read + ' of ' + lib.toRead),
            'Last look for new photos: ' + (lib.checked || '-'),
            'Memory: page ' + (mem ? Math.round(mem.usedJSHeapSize / 1048576) + ' MB' : '?') + ', service ' + service.memory + ' MB',
            'Crossfade ' + (i.fade || '-'));
        if (i.skipped.length) out.push('Skipped ' + i.skipped.length + ', last: ' + i.skipped[i.skipped.length - 1]);
        return out.join('\n');
    }
    function drawReport() {
        if ($('report').hidden) return;
        $('report').textContent = reportText();
        Api.get('/ping', null, function (e, r) { if (r) service.memory = r.memoryMB; });
    }
    function toggleReport(show) { $('report').hidden = show === undefined ? !$('report').hidden : !show; drawReport(); }
    window.ajReport = reportText;                       // for the debug connection

    /* ── remote control ── */
    var okTimer = 0, okLong = false;
    document.addEventListener('keydown', function (e) {
        var name = KEYS[e.keyCode];
        if (!$('report').hidden && (name === 'back' || (name === 'info') || (name === 'ok' && Menu.isOpen()))) { toggleReport(false); return e.preventDefault(); }
        if (Menu.isOpen()) { if (Menu.key(name)) e.preventDefault(); return; }
        if (name === 'ok') {
            if (!okTimer && !okLong) okTimer = setTimeout(function () { okTimer = 0; okLong = true; toggleReport(); }, 700);
        } else if (name === 'playPause') Show.togglePause();
        else if (name === 'left') Show.back();
        else if (name === 'right') Show.next();
        else if (name === 'up') Show.turn(1);
        else if (name === 'down') Show.turn(-1);
        else if (name === 'info') toggleReport();
        else if (name === 'back') openMenu();
        else return;
        e.preventDefault();
    });
    document.addEventListener('keyup', function (e) {
        if (KEYS[e.keyCode] !== 'ok') return;
        if (okTimer) { clearTimeout(okTimer); okTimer = 0; if (!Menu.isOpen()) Show.togglePause(); }
        okLong = false;
    });

    /* ── start ── */
    Settings.load();
    Platform.registerKeys();
    Photo.checkRotation(function (r) { service.rotates = r; });
    var ready = !!(Settings.login().host && Settings.login().share);
    if (!ready || !s.autoStart) { Menu.open(mainPage); if (!ready) Menu.open(sourcePage); }
    busy = true;
    var slow = setTimeout(function () {
        var text = 'Starting the background service. The first time can take half a minute…';
        if (Menu.isOpen()) Menu.say(text); else { $('notice').textContent = text; $('notice').hidden = false; }
    }, 1500);
    Api.ready(function (err, r, waited) {
        clearTimeout(slow); busy = false; $('notice').hidden = true;
        if (err) return problem(explain(err));
        service.node = r.node; service.memory = r.memoryMB; service.start = waited; service.ready = true;
        Menu.say('');
        if (ready && s.autoStart) connect();
    });
    window.ajReady = function () { return !!service.ready; };
    setInterval(function () {
        drawReport();
        var a = document.activeElement;
        if ((Menu.page() === orderPage || Menu.page() === whatPage) && !(a && a.tagName === 'INPUT')) Menu.draw();     // the number of dates read
    }, 2000);
})();
