/* Milestone 1: type the connection details, then show photos and measure how the TV copes. */
(function () {
    'use strict';
    var KEY = { left: 37, up: 38, right: 39, down: 40, ok: 13, back: 10009, esc: 27, info: 457, done: 65376, cancel: 65385,
                playPause: 10252, play: 415, pause: 19 };
    var FADE = 1500, PHOTO_TIME = 10000, MAX_PHOTOS = 200, MAX_FOLDERS = 200;
    var TYPES = /\.(jpe?g|png|webp|bmp|gif)$/i;
    var $ = function (id) { return document.getElementById(id); };
    var report = {}, view = 'setup';

    var s = { host: '', port: '445', share: '', path: '', guest: false, user: '', pass: '', domain: '', zoom: 'off', blur: true };
    try { var saved = JSON.parse(localStorage.getItem('m1') || '{}'); for (var k in s) if (k in saved) s[k] = saved[k]; } catch (e) {}
    function save() { try { localStorage.setItem('m1', JSON.stringify(s)); } catch (e) {} }

    /* ── form ── */
    var rows = [
        { id: 'host', label: 'Server name or IP address' }, { id: 'port', label: 'Port' },
        { id: 'share', label: 'Share' }, { label: 'Find shares', run: findShares },
        { id: 'path', label: 'Start folder (optional)' },
        { id: 'guest', label: 'Login', values: [[false, 'User and password'], [true, 'Guest']] },
        { id: 'user', label: 'User' }, { id: 'pass', label: 'Password', type: 'password' }, { id: 'domain', label: 'Domain (optional)' },
        { id: 'zoom', label: 'Slow zoom', values: [['off', 'Off'], ['subtle', 'Subtle'], ['strong', 'Strong']] },
        { id: 'blur', label: 'Blurred background', values: [[true, 'On'], [false, 'Off']] },
        { label: 'Connect and show photos', run: connect }
    ];
    var sel = 0, busy = false;
    function valueText(r) { return r.values.filter(function (v) { return v[0] === s[r.id]; })[0][1]; }
    function buildForm() {
        rows.forEach(function (r, i) {
            r.el = document.createElement('div');
            r.el.className = 'row';
            r.el.id = 'row-' + (r.id || r.run.name);
            var label = document.createElement(r.run ? 'b' : 'label');
            label.textContent = r.label;
            r.el.appendChild(label);
            if (r.values) { r.out = document.createElement('b'); r.out.textContent = valueText(r); r.el.appendChild(r.out); }
            else if (!r.run) {
                r.input = document.createElement('input');
                r.input.type = r.type || 'text';
                r.input.value = s[r.id];
                r.input.tabIndex = -1;
                r.input.oninput = function () { s[r.id] = r.input.value; };
                r.el.appendChild(r.input);
            }
            r.el.onclick = function () { select(i); if (!r.input) activate(); };
            $('rows').appendChild(r.el);
        });
        select(s.host ? rows.length - 1 : 0);
    }
    function select(i) {
        rows[sel].el.classList.remove('sel');
        sel = (i + rows.length) % rows.length;
        rows[sel].el.classList.add('sel');
    }
    function activate() {
        var r = rows[sel];
        if (r.run) { if (!busy) r.run(); }
        else if (r.values) {
            for (var i = 0; r.values[i][0] !== s[r.id];) i++;
            s[r.id] = r.values[(i + 1) % r.values.length][0];
            r.out.textContent = valueText(r);
        } else r.input.focus();
    }
    function say(text) { $('message').textContent = text; }
    var WORDS = { server: 'Server not found or not answering', login: 'Login refused', share: 'Share not found or not allowed',
                  folder: 'Folder not found', service: 'Problem on the TV' };
    function explain(err) { busy = false; say((WORDS[err.kind] || 'It did not work') + ': ' + err.message); }
    function login() {
        return { host: s.host.trim(), port: s.port.trim(), share: s.share.trim(), path: s.path.trim(), guest: s.guest,
                 user: s.user.trim(), pass: s.pass, domain: s.domain.trim() };
    }
    var shares = [], shareAt = -1;
    function findShares() {
        if (shares.length) return nextShare();          // OK again: the next one
        busy = true; say('Looking for shares…');
        Api.post('/shares', login(), function (err, r) {
            if (err) return explain(err);
            busy = false; shares = r.shares; shareAt = -1;
            if (shares.length) nextShare(); else say('The server lists no shares.');
        });
    }
    function nextShare() {
        shareAt = (shareAt + 1) % shares.length;
        s.share = rows[2].input.value = shares[shareAt].name;
        say('Shares: ' + shares.map(function (x) { return x.name; }).join(', ') + '. Press OK for the next one.');
    }
    function connect() {
        busy = true; save(); say('Connecting…');
        var t = Date.now();
        Api.post('/connect', login(), function (err, r) {
            if (err) return explain(err);
            report.smb = r.dialect + (r.signing ? ', signed' : '') + ', connected in ' + (Date.now() - t) + ' ms';
            say('Connected. Looking for photos…');
            findPhotos(login().path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));
        });
    }

    /* ── photos ── */
    var photos = [], scanId = 0;
    function findPhotos(root) {
        var queue = [root], folders = 0, t = Date.now(), id = ++scanId, began = false;
        photos = [];
        (function next() {
            if (id !== scanId) return;
            if (!queue.length || folders >= MAX_FOLDERS || photos.length >= MAX_PHOTOS) {
                busy = false;
                report.scan = folders + ' folders, ' + photos.length + ' photos in ' + (Date.now() - t) + ' ms' + (queue.length ? ' (stopped early)' : '');
                if (!photos.length) say('No photos found there.');
                return;
            }
            var path = queue.shift();
            Api.get('/list', { src: 'smb', path: path }, function (err, r) {
                if (id !== scanId) return;
                folders++;
                if (err && folders === 1) return explain(err);
                (r ? r.entries : []).forEach(function (e) {
                    if (e.hidden || /^[.@]/.test(e.name)) return;
                    var full = (path ? path + '/' : '') + e.name;
                    if (e.isDir) queue.push(full);
                    else if (TYPES.test(e.name) && e.size) photos.push({ src: 'smb', path: full, size: e.size });
                });
                if (photos.length && !began) { began = true; startShow(); }
                next();
            });
        })();
    }

    /* ── slideshow ── */
    var at = -1, current = null, ahead = null, showId = 0, paused = false, timer = 0, fading = false, skipped = [];
    function startShow() {
        showId++; at = -1; paused = loading = false; wanted = 0; skipped = [];
        drop(current); drop(ahead); current = ahead = null;
        $('setup').hidden = true; view = 'show';
        go(1);
    }
    function stopShow() {
        showId++; scanId++; busy = false;
        clearTimeout(timer);
        drop(current); drop(ahead); current = ahead = null; fading = false;
        $('stage').textContent = '';
        $('setup').hidden = false; $('report').hidden = true; view = 'setup'; say('');
        Platform.screenSaver(true);
    }
    function drop(slide) {
        if (!slide || !slide.el) return;
        if (slide.el.parentNode) slide.el.parentNode.removeChild(slide.el);
        var c = slide.el.querySelectorAll('canvas');
        for (var i = 0; i < c.length; i++) c[i].width = c[i].height = 0;     // frees the memory at once
        slide.el = null;
    }
    function indexAfter(i, step) { return ((i + step) % photos.length + photos.length) % photos.length; }
    /* Loads the photo `step` places on. A bad one is skipped; the current photo stays until one works. */
    function loadFrom(i, step, cb) {
        var id = showId, tries = 0;
        (function attempt() {
            Photo.load(photos[i], { zoom: s.zoom, blur: s.blur }, function (err, slide) {
                if (id !== showId) return drop(slide);
                if (!err) return cb(slide, i);
                skipped.push(photos[i].path.split('/').pop() + ': ' + err.message);
                if (++tries >= Math.min(photos.length, 20)) return notice('None of the photos could be shown.');
                i = indexAfter(i, step);
                attempt();
            });
        })();
    }
    var wanted = 0, loading = false;
    function go(step) {
        if (fading || loading) { wanted = step; return; }
        clearTimeout(timer);
        if (step === 1 && ahead) { var a = ahead; ahead = null; return show(a, a.index); }
        drop(ahead); ahead = null; loading = true;
        loadFrom(indexAfter(at, at < 0 ? 1 : step), step, function (slide, i) { loading = false; show(slide, i); });
    }
    function show(slide, i) {
        var old = current, id = showId, frames = [];
        at = i; current = slide; fading = true;
        $('stage').appendChild(slide.el);
        slide.el.getBoundingClientRect();               // so that the changes below are animated
        slide.el.style.transition = 'opacity ' + (old ? FADE : 300) + 'ms linear';
        slide.el.style.opacity = 1;
        slide.photo.style.transition = 'transform ' + (PHOTO_TIME + FADE) + 'ms linear';
        slide.photo.style.transform = 'scale(1)';
        Platform.screenSaver(false);
        (function frame(t) {
            if (id !== showId) return;
            if (t) frames.push(t);
            if (frames.length && t - frames[0] > (old ? FADE : 300)) return shown();
            requestAnimationFrame(frame);
        })();
        function shown() {
            fading = false; drop(old);
            for (var j = 1, worst = 0; j < frames.length; j++) worst = Math.max(worst, frames[j] - frames[j - 1]);
            if (old) report.fade = Math.round((frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0])) + ' frames/s, longest frame ' + Math.round(worst) + ' ms';
            drawReport();
            if (wanted) { var w = wanted; wanted = 0; return go(w); }
            schedule();
            loading = true;                             // the next photo, after the fade so that it stays smooth
            loadFrom(indexAfter(at, 1), 1, function (next, n) {
                loading = false; next.index = n; ahead = next; report.next = next.times;
                if (wanted) { var w = wanted; wanted = 0; go(w); }
            });
        }
    }
    function schedule() { clearTimeout(timer); if (!paused) timer = setTimeout(function () { go(1); }, PHOTO_TIME); }
    var noticeTimer = 0;
    function notice(text) {
        $('notice').textContent = text; $('notice').hidden = false;
        clearTimeout(noticeTimer); noticeTimer = setTimeout(function () { $('notice').hidden = true; }, 2500);
    }

    /* ── measurements ── */
    function ms(n) { return Math.round(n) + ' ms'; }
    function reportText() {
        var c = current, mem = performance.memory, out = [
            'App ' + Platform.VERSION + '   TV ' + (Platform.tvModel() || '-') + '   Tizen ' + (Platform.tizenVersion() || '-') + '   Chromium ' + Platform.browserVersion(),
            'Service: Node ' + report.node + ', started in ' + report.serviceStart + ' ms (' + Platform.notes.join('; ') + ')',
            'Page ' + innerWidth + ' x ' + innerHeight + ', pixel ratio ' + devicePixelRatio + ', screen ' + screen.width + ' x ' + screen.height,
            'Browser rotates photos itself: ' + report.rotates + ', canvas blur: ' + report.filter,
            'SMB ' + report.smb,
            'Scan ' + (report.scan || 'running, ' + photos.length + ' photos'),
            'Memory: page ' + (mem ? Math.round(mem.usedJSHeapSize / 1048576) + ' MB' : '?') + ', service ' + report.memory + ' MB',
            'Crossfade ' + (report.fade || '-')
        ];
        if (c) out.push('', c.entry.path + '  (' + (at + 1) + ' of ' + photos.length + ')',
            c.info.width + ' x ' + c.info.height + ', ' + (c.info.bytes / 1048576).toFixed(1) + ' MB, orientation ' + c.info.orientation + ', taken ' + (c.info.taken || '-'),
            'download ' + ms(c.times.download) + ' (' + (c.info.bytes / 1048.576 / c.times.download).toFixed(1) + ' MB/s), decode and scale ' + ms(c.times.decode) + ', background ' + ms(c.times.background));
        if (skipped.length) out.push('', 'Skipped ' + skipped.length + ', last: ' + skipped[skipped.length - 1]);
        return out.join('\n');
    }
    function drawReport() {
        if ($('report').hidden) return;
        $('report').textContent = reportText();
        Api.get('/ping', null, function (e, r) { if (r) report.memory = r.memoryMB; });
    }
    function toggleReport() { $('report').hidden = !$('report').hidden; drawReport(); }
    window.ajReport = reportText;                       // for the debug connection

    /* ── remote control ── */
    var okTimer = 0, okLong = false;
    document.addEventListener('keydown', function (e) {
        var c = e.keyCode, typing = document.activeElement && document.activeElement.tagName === 'INPUT';
        if (view === 'setup') {
            if (typing) {
                if (c === KEY.ok || c === KEY.done || c === KEY.cancel || c === KEY.esc || c === KEY.back) { document.activeElement.blur(); e.preventDefault(); }
                else if (c === KEY.up || c === KEY.down) { document.activeElement.blur(); select(sel + (c === KEY.up ? -1 : 1)); e.preventDefault(); }
                return;
            }
            if (c === KEY.up) select(sel - 1);
            else if (c === KEY.down) select(sel + 1);
            else if (c === KEY.ok) activate();
            else if (c === KEY.back) Platform.exit();
            else return;
            return e.preventDefault();
        }
        if (c === KEY.ok) {
            if (!okTimer && !okLong) okTimer = setTimeout(function () { okTimer = 0; okLong = true; toggleReport(); }, 700);
        } else if (c === KEY.playPause || c === KEY.play || c === KEY.pause) togglePause();
        else if (c === KEY.left) go(-1);
        else if (c === KEY.right) go(1);
        else if (c === KEY.info) toggleReport();
        else if (c === KEY.back || c === KEY.esc) stopShow();
        else return;
        e.preventDefault();
    });
    document.addEventListener('keyup', function (e) {
        if (e.keyCode !== KEY.ok) return;
        if (okTimer) { clearTimeout(okTimer); okTimer = 0; togglePause(); }
        okLong = false;
    });
    function togglePause() {
        paused = !paused;
        notice(paused ? 'Paused' : 'Playing');
        if (paused) clearTimeout(timer); else if (!fading) schedule();
    }

    /* ── start ── */
    buildForm();
    $('setup').hidden = false;
    Platform.registerKeys();
    report.filter = typeof document.createElement('canvas').getContext('2d').filter === 'string';
    Photo.checkRotation(function (r) { report.rotates = r; });
    busy = true; say('Starting the background service. The first time can take half a minute…');
    Api.ready(function (err, r, waited) {
        if (err) return explain(err);
        busy = false; report.node = r.node; report.memory = r.memoryMB; report.serviceStart = waited;
        say('Ready.');
    });
    setInterval(drawReport, 2000);
})();
