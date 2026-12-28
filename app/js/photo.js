/* Turns a file into a slide: a still background with the photo above it. */
var Photo = (function () {
    'use strict';
    var MAX_PIXELS = 50e6;               // decoding more could close the app
    var ZOOM = { off: 1, subtle: 0.94, strong: 0.86 };
    /* 16 x 8 pixels with "rotate 90 degrees" in its EXIF data: a browser that rotates by itself says 8 x 16. */
    var TEST = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARASEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0CiiigD//2Q==';
    var selfRotating = null;

    function now() { return performance.now(); }
    function checkRotation(cb) {
        if (selfRotating !== null) return cb(selfRotating);
        var img = new Image();
        img.onload = function () { selfRotating = img.naturalWidth < img.naturalHeight; cb(selfRotating); };
        img.onerror = function () { selfRotating = false; cb(false); };
        img.src = TEST;
    }
    /* Canvas transform that puts a w x h result upright, for EXIF values 1 to 8. */
    function matrix(o, w, h) {
        return [null, [1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h],
                [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, w, 0], [0, -1, -1, 0, w, h], [0, -1, 1, 0, 0, h]][o];
    }
    /* The EXIF value after turning by hand, in steps of 90 degrees clockwise. */
    function turned(o, steps) {
        var ring = o === 2 || o === 4 || o === 5 || o === 7 ? [2, 7, 4, 5] : [1, 6, 3, 8];
        return ring[(ring.indexOf(o) + steps) % 4];
    }
    function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

    /* A small blurred and darkened copy that fills the screen. It is made once and stretched by the graphics chip. */
    function background(photo) {
        var W = 480, H = 270, c = canvas(W, H), g = c.getContext('2d', { alpha: false });
        var k = Math.max((W + 80) / photo.width, (H + 80) / photo.height), w = photo.width * k, h = photo.height * k;
        var hasFilter = typeof g.filter === 'string', small = canvas(Math.ceil(w / 4), Math.ceil(h / 4));
        small.getContext('2d').drawImage(photo, 0, 0, small.width, small.height);
        if (hasFilter) g.filter = 'blur(14px)';
        g.drawImage(small, (W - w) / 2, (H - h) / 2, w, h);
        if (hasFilter) g.filter = 'none';
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillRect(0, 0, W, H);
        return c;
    }

    /* options: { zoom, blur, fill }. cb(error, slide), slide = { el, photo, info, times, entry, turn, mtime, from, to }.
     * from and to are the sizes for the slow zoom. Returns a function that cancels. */
    function load(entry, options, cb) {
        var t0 = now(), hand = entry.turn || 0, mtime = entry.mtime, times = {}, dead = false, request = null, address = '';
        function done(err, slide) {
            if (dead) return;
            dead = true;
            clearTimeout(timer);
            if (address) URL.revokeObjectURL(address);
            cb(err, slide);
        }
        var timer = setTimeout(function () { if (request) request.abort(); done(new Error('took more than 15 seconds')); }, 15000);
        checkRotation(function (rotates) {
            request = Api.file(entry.src, entry.path, function (err, data) {
                if (err || dead) return done(err);
                times.download = now() - t0;
                var info = Exif.read(data);
                info.bytes = data.byteLength;
                if (info.width * info.height > MAX_PIXELS) return done(new Error('larger than 50 megapixels'));
                address = URL.createObjectURL(new Blob([data]));
                data = null;
                var img = new Image(), t1 = now();
                img.onerror = function () { done(new Error('damaged or not a photo')); };
                img.onload = function () {
                    if (dead) return;
                    try {
                        info.width = img.naturalWidth; info.height = img.naturalHeight;
                        if (info.width * info.height > MAX_PIXELS) throw new Error('larger than 50 megapixels');
                        done(null, build(img, info));
                    } catch (e) { done(e); }
                    img.onload = img.onerror = null;
                    img.src = '';                       // lets go of the full-size picture
                };
                img.src = address;

                function build(img, info) {
                    var o = turned(rotates ? 1 : info.orientation, hand), side = o > 4;
                    var pw = side ? info.height : info.width, ph = side ? info.width : info.height;
                    var sw = window.innerWidth, sh = window.innerHeight, dpr = window.devicePixelRatio || 1;
                    var k = Math[options.fill ? 'max' : 'min'](sw / pw, sh / ph);
                    var fw = Math.round(pw * k), fh = Math.round(ph * k), w = Math.min(fw, sw), h = Math.min(fh, sh);
                    var c = canvas(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))), g = c.getContext('2d');
                    g.imageSmoothingQuality = 'high';
                    var dw = Math.max(1, Math.round(fw * dpr)), dh = Math.max(1, Math.round(fh * dpr)), m = matrix(o, dw, dh);
                    m[4] -= (dw - c.width) / 2; m[5] -= (dh - c.height) / 2;      // fill: the middle of the photo
                    g.setTransform.apply(g, m);
                    g.drawImage(img, 0, 0, side ? dh : dw, side ? dw : dh);
                    g.getImageData(0, 0, 1, 1);         // waits for the drawing, so the time below is real
                    times.decode = now() - t1;
                    var t2 = now(), el = document.createElement('div');
                    el.className = 'slide';
                    if (options.blur && (w < sw || h < sh)) {
                        var b = background(c);
                        b.getContext('2d').getImageData(0, 0, 1, 1);
                        b.className = 'back';
                        el.appendChild(b);
                    }
                    times.background = now() - t2;
                    c.className = 'photo';
                    c.style.cssText = 'width:' + w + 'px;height:' + h + 'px;left:' + (sw - w) / 2 + 'px;top:' + (sh - h) / 2 + 'px;';
                    el.appendChild(c);
                    /* A whole photo grows to its full size, so nothing is cut off. A filling one starts there. */
                    var z = ZOOM[options.zoom];
                    return { el: el, photo: c, info: info, times: times, entry: entry, turn: hand, mtime: mtime, from: options.fill ? 1 : z, to: options.fill ? 1 / z : 1 };
                }
            });
        });
        return function () { if (!dead && request) request.abort(); dead = true; clearTimeout(timer); };
    }
    return { load: load, matrix: matrix, turned: turned, checkRotation: checkRotation };
})();
