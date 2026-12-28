/* The slideshow: loads photos ahead, fades between them and shows the text. */
var Show = (function () {
    'use strict';
    var SAVER_AFTER = 300000;
    var s = Settings.values, $ = function (id) { return document.getElementById(id); };
    var order = null, source = '', running = false, waiting = true, resumePath = '', began = 0;
    var before = null, current = null, ahead = null;       // at most three slides are kept
    var cancel = null, fading = false, paused = false, covered = false, wanted = 0;
    var timer = 0, turnTimer = 0, saverTimer = 0, skipped = [], lastFade = '', onEmpty = null;
    var oldText = null;                                     // the text that is fading out
    var chosen = {}, wide = 0, noted = '', day = '', blank = false, fresh = [];      // what to show, see filter.js

    function drop(slide) {
        if (!slide || !slide.el) return null;
        if (slide.el.parentNode) slide.el.parentNode.removeChild(slide.el);
        var c = slide.el.querySelectorAll('canvas');
        for (var i = 0; i < c.length; i++) c[i].width = c[i].height = 0;     // frees the memory at once
        slide.el = null;
        return null;
    }
    /* False when the photo was turned or its file changed after the slide was made. */
    function good(slide) { return slide.turn === (slide.entry.turn || 0) && slide.mtime === slide.entry.mtime; }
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
            if (current) return;
            if (Filter.active(chosen)) return empty('None of these photos could be shown.');
            running = false; onEmpty('None of the photos could be shown.');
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
        if (waiting) return;
        if (fading) { wanted = 1; return; }
        clearTimeout(timer);
        if (!ahead) { wanted = 1; return prepare(); }
        wanted = 0;
        var slide = ahead; ahead = null;
        show(slide);
    }
    function back() {
        if (waiting) return;
        if (fading) { wanted = -1; return; }
        var entry = order.previous();
        wanted = 0;
        if (!entry) return notice('This is the first photo.');
        clearTimeout(timer);
        if (before && before.entry === entry && good(before)) { var b = before; before = null; stopLoading(); return show(b, true); }
        load(function () { return entry.path && order.previous() === entry ? entry : order.previous() || order.next(); }, function (slide) { show(slide, true); });
    }
    /* Puts a slide on the screen. backwards: the old slide becomes the next one. inPlace: the same photo, drawn anew. */
    function show(slide, backwards, inPlace) {
        var old = current, frames = [], fade = inPlace || s.transition === 'none' ? 0 : old ? s.fadeTime : 400;
        current = slide; fading = true; hold();
        if (blank) { blank = false; $('empty').hidden = true; saver(); }
        if (!inPlace) { order.moveTo(slide.entry); savePosition(); }
        slide.el.style.transition = slide.photo.style.transition = 'none';
        slide.el.style.opacity = fade ? 0 : 1;
        slide.photo.style.transform = 'scale(' + slide.from + ')';
        $('stage').appendChild(slide.el);
        slide.el.getBoundingClientRect();                       // so that the changes below are animated
        if (fade) slide.el.style.transition = 'opacity ' + fade + 'ms linear';
        slide.photo.style.transition = 'transform ' + (s.time * 1000 + fade) + 'ms linear';
        slide.el.style.opacity = 1;
        slide.photo.style.transform = 'scale(' + slide.to + ')';
        drawText(fade);
        (function frame(t) {
            if (current !== slide) return;
            if (t) frames.push(t);
            if (fade ? frames.length && t - frames[0] > fade : frames.length > 1) return shown();
            requestAnimationFrame(frame);
        })();
        function shown() {
            fading = false; hold();
            if (oldText) drawText();
            if (fade && old && frames.length > 2) {
                for (var j = 1, worst = 0; j < frames.length; j++) worst = Math.max(worst, frames[j] - frames[j - 1]);
                lastFade = Math.round((frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0])) + ' frames/s, longest frame ' + Math.round(worst) + ' ms';
            }
            if (inPlace) drop(old);
            else if (old) {
                old.el.parentNode.removeChild(old.el);
                if (!good(old)) old = drop(old);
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
    function clearText() {
        if (oldText) oldText.parentNode.removeChild(oldText);
        oldText = null;
        $('text').textContent = '';
    }
    /* With a fade time, the text changes together with the photo. Without one it changes at once, also during a fade. */
    function drawText(fade) {
        var box = $('text'), lines = [], e = current && current.entry, first = !box.firstChild;
        if (oldText) { oldText.parentNode.removeChild(oldText); oldText = null; }
        if (fade) {
            oldText = box; box = oldText.cloneNode(false); oldText.id = '';
            oldText.parentNode.insertBefore(box, oldText.nextSibling);
        }
        if (e) {
            /* The photo itself is read by now, so its date is known even before the index gets there. */
            var date = current.info.taken || (e.sure ? e.date : '');
            if (s.photoDate !== 'off' && date) lines.push(['date', Dates.show(date, s.photoDate === 'datetime', Platform.language())]);
            if (s.folder) lines.push(['folder', folderName(e.path)]);
            if (clockText()) lines.push(['clock', clockText()]);
        }
        box.className = 'text ' + s.corner + ' ' + s.textSize;
        box.textContent = '';
        lines.forEach(function (l) { var d = document.createElement('div'); d.className = l[0]; d.textContent = l[1]; box.appendChild(d); });
        if (fade) fadeText(oldText, box, fade);
        if (fade && !first) return;
        /* Moves a few pixels every three minutes, to protect the screen. */
        var step = Math.floor(Date.now() / 180000);
        box.style.transform = 'translate(' + (step * 5 % 13 - 6) + 'px,' + (step * 7 % 11 - 5) + 'px)';
    }
    /* Lines that stay the same, at the same height, do not fade: two half-visible copies would look dimmed. */
    function fadeText(from, to, time) {
        var olds = [].slice.call(from.children), news = [].slice.call(to.children);
        var tops = olds.map(function (d) { return d.getBoundingClientRect().top; });
        news = news.filter(function (d) {
            var top = d.getBoundingClientRect().top;
            for (var i = 0; i < olds.length; i++) {
                if (olds[i].className === d.className && olds[i].textContent === d.textContent && Math.abs(tops[i] - top) < 1) {
                    olds[i].style.visibility = 'hidden';
                    return false;
                }
            }
            return true;
        });
        news.forEach(function (d) { d.style.opacity = 0; });
        olds.forEach(function (d) { d.style.opacity = 1; });
        to.getBoundingClientRect();                             // so that the changes below are animated
        news.concat(olds).forEach(function (d) { d.style.transition = 'opacity ' + time + 'ms linear'; });
        news.forEach(function (d) { d.style.opacity = 1; });
        olds.forEach(function (d) { d.style.opacity = 0; });
    }
    setInterval(function () { if (running && !oldText) drawText(); }, 5000);

    var noticeTimer = 0;
    function notice(text, time) {
        $('notice').textContent = text; $('notice').hidden = false;
        clearTimeout(noticeTimer); noticeTimer = setTimeout(function () { $('notice').hidden = true; }, time || 2500);
    }

    /* ── control ── */
    function savePosition() {
        var p = order.position();
        if (!p) return;
        p.source = source;
        try { localStorage.setItem('position', JSON.stringify(p)); } catch (e) {}
    }
    /* A new source: everything of the old one goes. Photos arrive through photosChanged. */
    function open(newSource, empty) {
        stop();
        source = newSource; onEmpty = empty; skipped = []; fresh = []; noted = ''; choose(); running = waiting = true; paused = false; began = Date.now();
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem('position')); } catch (e) {}
        if (saved && saved.source !== source) saved = null;
        resumePath = saved ? saved.path : '';
        order = Order.create(saved);
        order.setMode(s.order, reverse());
    }
    function reverse() { return s.order === 'date' ? s.newestFirst : s.order === 'name' && s.reverseName; }
    /* Everything read: only then is it certain that there are no photos for a choice. */
    function complete() { var lib = Library.state(); return lib.listed && lib.read === lib.toRead; }
    function choose() { chosen = { when: s.when, near: s.near, from: s.from, to: s.to }; }
    /* Gives the order the photos that match. final: no more are expected. */
    function filter(final) {
        var lib = Library.state();
        day = Filter.today();
        var r = Filter.select(lib.photos, chosen, day, final);
        wide = r.wide;
        order.setPhotos(r.photos);
        if (lib.listed) {
            /* New photos wait here until their date is known. */
            var known = {}, all = complete();
            fresh = fresh.concat(Library.takeFresh());
            r.photos.forEach(function (p) { known[p.path] = true; });
            order.found(fresh.filter(function (p) { return known[p.path]; }));
            fresh = fresh.filter(function (p) { return !all && !known[p.path]; });
        }
        var text = Filter.note(wide, day, chosen);
        if (text && text !== noted) notice(text, 8000);
        noted = text;
    }
    /* No photo to show: a text on a black screen. It goes on by itself when there is a photo again. */
    function empty(text) {
        stopLoading(); clearTimeout(timer); clearTimeout(turnTimer);
        fading = false; wanted = 0; waiting = true; resumePath = '';
        before = drop(before); current = drop(current); ahead = drop(ahead); hold();
        clearText(); $('empty').textContent = text; $('empty').hidden = false;
        if (!blank) { blank = true; saver(); }
    }
    function nothing() {
        if (!complete()) return 'Looking for photos: ' + Filter.describe(chosen, day) + '…';
        return 'No photos for: ' + Filter.describe(chosen, day) + '\nPress Back and open What to show to choose something else.';
    }
    /* What to show was changed in the menu. When nothing matches, the earlier choice stays: returns what to tell. */
    function choiceChanged() {
        if (s.when === chosen.when && s.near === chosen.near && s.from === chosen.from && s.to === chosen.to) return '';
        if (!running) return '';
        var old = chosen, lib = Library.state();
        choose();
        if (complete() && !Filter.select(lib.photos, chosen, Filter.today(), true).photos.length && order.count()) {
            var text = 'No photos for: ' + Filter.describe(chosen, Filter.today()) + '. The earlier choice was kept.';
            s.when = old.when; s.near = old.near; s.from = old.from; s.to = old.to; Settings.save();
            chosen = old;
            return text;
        }
        refresh();
        return '';
    }
    /* Applies the choice again: it was changed, or a new day began. The current photo stays if it still matches. */
    function refresh() {
        if (waiting) return photosChanged();
        filter(complete());
        if (!order.count()) return empty(nothing());
        savePosition();
        if (before && !order.has(before.entry)) before = drop(before);
        ahead = drop(ahead);
        stopLoading();
        if (!order.has(current.entry)) return advance();
        if (!fading) { schedule(); prepare(); }
    }
    setInterval(function () { if (running && chosen.when !== 'all' && day && day !== Filter.today()) refresh(); }, 5000);
    function photosChanged() {
        if (!running) return;
        var lib = Library.state();
        filter(complete() || !waiting);
        if (!waiting) {
            if (!order.count()) return empty(nothing());
            savePosition();
            if (before && (!good(before) || !order.has(before.entry))) before = drop(before);
            if (ahead && (!good(ahead) || !order.has(ahead.entry) || (s.order !== 'shuffle' && ahead.entry !== order.next()))) ahead = drop(ahead);
            if (!fading) prepare();
            return;
        }
        if (!lib.photos.length) { if (lib.listed) { running = false; onEmpty('There are no photos in this folder.'); } return; }
        if (!order.count()) return empty(nothing());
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
        redraw();
    }
    function redraw() {
        var entry = current.entry;
        function go() { if (running && !fading) { schedule(); prepare(); } }
        load(function () {
            if (order.has(entry)) return entry;
            go();                                               // the file is gone: keep what is on the screen
            return null;
        }, function (slide) {
            (function put() {
                if (!running || !current || current.entry !== entry || !good(slide)) { drop(slide); return go(); }
                if (fading) return setTimeout(put, 100);
                show(slide, false, true);
            })();
        });
    }
    /* Turns the photo by hand: at once on the screen, and drawn sharply when no more presses follow. */
    function turn(step) {
        if (!running || !current) return;
        var slide = current, entry = slide.entry, sw = window.innerWidth, sh = window.innerHeight;
        Library.turn(entry, step);
        slide.angle = (slide.angle || 0) + step * 90;
        var w = slide.photo.offsetWidth, h = slide.photo.offsetHeight, side = slide.angle % 180 !== 0;
        var k = side ? Math[s.fit === 'fill' ? 'max' : 'min'](sw / h, sh / w) : 1;
        slide.photo.style.transition = 'transform 250ms ease-out';
        slide.photo.style.transform = 'rotate(' + slide.angle + 'deg) scale(' + k + ')';
        clearTimeout(timer); clearTimeout(turnTimer);
        turnTimer = setTimeout(function () {
            if (!running || current !== slide) return;
            if (good(slide)) { if (!fading) schedule(); } else redraw();
        }, 500);
    }
    function stop() {
        running = false; stopLoading(); clearTimeout(timer); clearTimeout(turnTimer); wanted = 0; fading = false;
        before = drop(before); current = drop(current); ahead = drop(ahead); hold();
        $('stage').textContent = ''; clearText(); $('offline').hidden = true; $('empty').hidden = true; blank = false;
        saver();
    }
    /* The TV's screensaver stays off during the slideshow. After 5 minutes of pause it may come. The TV can forget this, so it is repeated. */
    function saver() {
        clearTimeout(saverTimer);
        if (running && !paused && !covered && !blank) Platform.screenSaver(false);
        else saverTimer = setTimeout(function () { Platform.screenSaver(true); }, running ? SAVER_AFTER : 0);
    }
    setInterval(function () { if (running && !paused && !covered && !blank) Platform.screenSaver(false); }, 60000);
    function togglePause() { paused = !paused; notice(paused ? 'Paused' : 'Playing'); if (!fading) schedule(); saver(); }
    function cover(on) { covered = on; if (!fading) schedule(); saver(); }      // a menu is open

    return { open: open, stop: stop, photosChanged: photosChanged, orderChanged: orderChanged, lookChanged: lookChanged, choiceChanged: choiceChanged,
             textChanged: function () { drawText(); }, turn: turn, next: advance, back: back, togglePause: togglePause, cover: cover, notice: notice,
             running: function () { return running; },
             info: function () { return { slide: current, fading: fading, position: order && order.position(), count: order ? order.count() : 0, skipped: skipped, choice: Filter.describe(chosen, day || Filter.today()) + (noted ? ' (' + noted + ')' : ''), fade: lastFade }; } };
})();
