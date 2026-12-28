/* The slideshow: loads photos ahead, fades between them and shows the text. */
var Show = (function () {
    'use strict';
    var FADE = 1500, SAVER_AFTER = 300000;
    var s = Settings.values, $ = function (id) { return document.getElementById(id); };
    var order = null, source = '', running = false, waiting = true, resumePath = '', began = 0;
    var before = null, current = null, ahead = null;       // at most three slides are kept
    var cancel = null, fading = false, paused = false, covered = false, wanted = 0;
    var timer = 0, saverTimer = 0, skipped = [], lastFade = '', onEmpty = null;

    function drop(slide) {
        if (!slide || !slide.el) return null;
        if (slide.el.parentNode) slide.el.parentNode.removeChild(slide.el);
        var c = slide.el.querySelectorAll('canvas');
        for (var i = 0; i < c.length; i++) c[i].width = c[i].height = 0;     // frees the memory at once
        slide.el = null;
        return null;
    }
    function look() { return { zoom: s.zoom, blur: s.blur && s.fit === 'whole', fill: s.fit === 'fill' }; }
    function stopLoading() { if (cancel) cancel(); cancel = null; hold(); }
    function hold() { Library.hold(fading || !!cancel); }

    /* Loads a photo. When the source is gone it keeps trying; a photo that is itself bad is skipped. */
    function load(getEntry, cb) {
        stopLoading();
        var entry = getEntry(), stopped = false, retry = 0;
        if (!entry) return;
        var abort = Photo.load(entry, look(), function (err, slide) {
            if (stopped) return drop(slide);
            if (!err) { cancel = null; hold(); $('offline').hidden = true; return cb(slide); }
            if (err.kind === 'server' || err.kind === 'service' || err.kind === 'login' || err.kind === 'share') {
                $('offline').hidden = false;
                retry = setTimeout(function () { load(getEntry, cb); }, 5000);
                return;
            }
            skipped.push(entry.path.split('/').pop() + ': ' + err.message);
            order.skip(entry);
            if (order.count()) return load(getEntry, cb);
            cancel = null; hold();
            if (!current) { running = false; onEmpty('None of the photos could be shown.'); }
        });
        cancel = function () { stopped = true; clearTimeout(retry); abort(); };
        hold();
    }
    function next() { return order.next(); }
    /* Gets the next photo ready while the current one is on the screen. */
    function prepare() {
        if (ahead || cancel || !running) return;
        load(next, function (slide) {
            if (order.count() === 1 && current && slide.entry === current.entry) return drop(slide);
            ahead = slide;
            if (wanted) advance();
        });
    }
    function advance() {
        if (fading) { wanted = 1; return; }
        clearTimeout(timer);
        if (!ahead) { wanted = 1; return prepare(); }
        wanted = 0;
        var slide = ahead; ahead = null;
        show(slide);
    }
    function back() {
        if (fading) { wanted = -1; return; }
        var entry = order.previous();
        wanted = 0;
        if (!entry) return notice('This is the first photo.');
        clearTimeout(timer);
        if (before && before.entry === entry) { var b = before; before = null; stopLoading(); return show(b, true); }
        load(function () { return entry.path && order.previous() === entry ? entry : order.previous() || order.next(); }, function (slide) { show(slide, true); });
    }
    /* Puts a slide on the screen. backwards: the old slide becomes the next one. inPlace: the same photo, drawn anew. */
    function show(slide, backwards, inPlace) {
        var old = current, frames = [], fade = inPlace || s.transition === 'none' ? 0 : old ? FADE : 400;
        current = slide; fading = true; hold();
        if (!inPlace) { order.moveTo(slide.entry); savePosition(); }
        slide.el.style.transition = slide.photo.style.transition = 'none';
        slide.el.style.opacity = fade ? 0 : 1;
        slide.photo.style.transform = 'scale(' + slide.from + ')';
        $('stage').appendChild(slide.el);
        slide.el.getBoundingClientRect();                       // so that the changes below are animated
        if (fade) slide.el.style.transition = 'opacity ' + fade + 'ms linear';
        slide.photo.style.transition = 'transform ' + (s.time * 1000 + FADE) + 'ms linear';
        slide.el.style.opacity = 1;
        slide.photo.style.transform = 'scale(' + slide.to + ')';
        setTimeout(drawText, fade / 2);
        (function frame(t) {
            if (current !== slide) return;
            if (t) frames.push(t);
            if (fade ? frames.length && t - frames[0] > fade : frames.length > 1) return shown();
            requestAnimationFrame(frame);
        })();
        function shown() {
            fading = false; hold();
            if (fade && old && frames.length > 2) {
                for (var j = 1, worst = 0; j < frames.length; j++) worst = Math.max(worst, frames[j] - frames[j - 1]);
                lastFade = Math.round((frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0])) + ' frames/s, longest frame ' + Math.round(worst) + ' ms';
            }
            if (inPlace) drop(old);
            else if (old) {
                old.el.parentNode.removeChild(old.el);
                if (backwards) { drop(ahead); ahead = old; } else { drop(before); before = old; }
            }
            if (wanted) return wanted > 0 ? advance() : back();
            schedule(); prepare();
        }
    }
    function schedule() { clearTimeout(timer); if (running && !paused && !covered) timer = setTimeout(advance, s.time * 1000); }

    /* ── text on the screen ── */
    function clockText() {
        if (s.clock === 'off') return '';
        var now = Dates.fromTime(Date.now());
        return now.slice(11, 16) + (s.clock === 'datetime' ? '  ·  ' + Dates.show(now, false, Platform.language()) : '');
    }
    function folderName(path) {
        var parts = path.split('/');
        return parts.length > 1 ? parts[parts.length - 2] : Settings.login().share;
    }
    function drawText() {
        var box = $('text'), lines = [], e = current && current.entry;
        if (e) {
            /* The photo itself is read by now, so its date is known even before the index gets there. */
            var date = current.info.taken || (e.sure ? e.date : '');
            if (s.photoDate !== 'off' && date) lines.push(['date', Dates.show(date, s.photoDate === 'datetime', Platform.language())]);
            if (s.folder) lines.push(['folder', folderName(e.path)]);
            if (clockText()) lines.push(['clock', clockText()]);
        }
        box.className = s.corner + ' ' + s.textSize;
        box.textContent = '';
        lines.forEach(function (l) { var d = document.createElement('div'); d.className = l[0]; d.textContent = l[1]; box.appendChild(d); });
        /* Moves a few pixels every three minutes, to protect the screen. */
        var step = Math.floor(Date.now() / 180000);
        box.style.transform = 'translate(' + (step * 5 % 13 - 6) + 'px,' + (step * 7 % 11 - 5) + 'px)';
    }
    setInterval(function () { if (running) drawText(); }, 5000);

    var noticeTimer = 0;
    function notice(text) {
        $('notice').textContent = text; $('notice').hidden = false;
        clearTimeout(noticeTimer); noticeTimer = setTimeout(function () { $('notice').hidden = true; }, 2500);
    }

    /* ── control ── */
    function savePosition() {
        var p = order.position();
        p.source = source;
        try { localStorage.setItem('position', JSON.stringify(p)); } catch (e) {}
    }
    /* A new source: everything of the old one goes. Photos arrive through photosChanged. */
    function open(newSource, empty) {
        stop();
        source = newSource; onEmpty = empty; skipped = []; running = waiting = true; paused = false; began = Date.now();
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem('position')); } catch (e) {}
        if (saved && saved.source !== source) saved = null;
        resumePath = saved ? saved.path : '';
        order = Order.create(saved);
        order.setMode(s.order, reverse());
    }
    function reverse() { return s.order === 'date' ? s.newestFirst : s.order === 'name' && s.reverseName; }
    function photosChanged() {
        if (!running) return;
        var lib = Library.state();
        order.setPhotos(lib.photos.slice());
        if (!waiting) {
            if (ahead && s.order !== 'shuffle' && ahead.entry !== order.next()) ahead = drop(ahead);
            if (!fading) prepare();
            return;
        }
        if (!lib.photos.length) { if (lib.listed) { running = false; onEmpty('There are no photos in this folder.'); } return; }
        /* Wait a moment for the remembered photo, or in a sorted order for the first one. */
        var first = resumePath ? order.resume(resumePath) : null;
        if (!first && !lib.listed && (resumePath || s.order !== 'shuffle') && Date.now() - began < 3000) return;
        waiting = false;
        load(function () { var f = first; first = null; return f || order.next(); }, function (slide) { show(slide); });
    }
    function orderChanged() {
        if (!running) return;
        order.setMode(s.order, reverse());
        if (waiting) return;
        ahead = drop(ahead);
        if (current) { stopLoading(); if (!fading) prepare(); }
    }
    /* Fit, zoom or background changed: draw the current photo again and forget the others. */
    function lookChanged() {
        if (!current || !running) return;
        before = drop(before); ahead = drop(ahead);
        var entry = current.entry;
        load(function () { return entry; }, function (slide) {
            (function put() { if (!running) return drop(slide); if (fading) return setTimeout(put, 100); show(slide, false, true); })();
        });
    }
    function stop() {
        running = false; stopLoading(); clearTimeout(timer); wanted = 0; fading = false;
        before = drop(before); current = drop(current); ahead = drop(ahead); hold();
        $('stage').textContent = ''; $('text').textContent = ''; $('offline').hidden = true;
        saver();
    }
    /* The TV's screensaver stays off during the slideshow. After 5 minutes of pause it may come. The TV can forget this, so it is repeated. */
    function saver() {
        clearTimeout(saverTimer);
        if (running && !paused && !covered) Platform.screenSaver(false);
        else saverTimer = setTimeout(function () { Platform.screenSaver(true); }, running ? SAVER_AFTER : 0);
    }
    setInterval(function () { if (running && !paused && !covered) Platform.screenSaver(false); }, 60000);
    function togglePause() { paused = !paused; notice(paused ? 'Paused' : 'Playing'); if (!fading) schedule(); saver(); }
    function cover(on) { covered = on; if (!fading) schedule(); saver(); }      // a menu is open

    return { open: open, stop: stop, photosChanged: photosChanged, orderChanged: orderChanged, lookChanged: lookChanged,
             textChanged: drawText, next: advance, back: back, togglePause: togglePause, cover: cover, notice: notice,
             running: function () { return running; },
             info: function () { return { slide: current, position: order && order.position(), count: order ? order.count() : 0, skipped: skipped, fade: lastFade }; } };
})();
