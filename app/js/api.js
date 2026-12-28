/* Requests to the background service. Callbacks get (error, result); error.kind says what went wrong. */
var Api = (function () {
    'use strict';
    var base = 'http://127.0.0.1:' + ((/[?&]port=(\d+)/.exec(location.search) || [])[1] || 8137);   // ?port= is for tests
    var token = '';

    /* Kept, because the service can outlive the page and only answers to the token it knows. */
    function getToken() {
        if (token) return token;
        try { token = localStorage.getItem('token') || ''; } catch (e) {}
        if (!token) {
            var b = new Uint8Array(24);
            crypto.getRandomValues(b);
            for (var i = 0; i < b.length; i++) token += (b[i] < 16 ? '0' : '') + b[i].toString(16);
            try { localStorage.setItem('token', token); } catch (e2) {}
        }
        return token;
    }
    function url(path, query) {
        var s = base + path + '?t=' + getToken();
        for (var k in query || {}) s += '&' + k + '=' + encodeURIComponent(query[k]);
        return s;
    }
    function problem(kind, message) { var e = new Error(message); e.kind = kind; return e; }
    /* ASCII only, because the oldest TVs may not decode UTF-8 in a request. */
    function ascii(o) {
        return JSON.stringify(o).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
    }
    function request(method, path, query, body, timeout, cb) {
        var x = new XMLHttpRequest();
        x.open(method, url(path, query));
        x.timeout = timeout;
        x.onload = function () {
            var r = null;
            try { r = JSON.parse(x.responseText); } catch (e) {}
            if (!r) return cb(problem('service', 'unreadable reply'));
            if (!r.ok) return cb(problem(r.kind, r.error));
            cb(null, r);
        };
        x.onerror = function () { cb(problem('service', 'the background service does not answer')); };
        x.ontimeout = function () { cb(problem('service', 'no answer in time')); };
        x.send(body ? ascii(body) : null);
    }
    function get(path, query, cb, timeout) { request('GET', path, query, null, timeout || 60000, cb); }
    function post(path, body, cb) { request('POST', path, null, body, 40000, cb); }

    /* Starts the service when needed, replaces one from an older version, and claims it. */
    function ready(cb) {
        var began = Date.now(), attempts = 0, quitSent = false;
        (function ask() {
            get('/ping', null, function (err, r) {
                var waited = Date.now() - began;
                if (!err && r.version === Platform.VERSION) return post('/claim', { token: getToken() }, function (e) { cb(e, r, waited); });
                if (!err && !quitSent) { quitSent = true; Platform.notes.push('replacing service ' + r.version); post('/quit', {}, function () {}); }
                if (waited > 35000) return cb(err || problem('service', 'an old version of the service is still running; restart the TV'));
                if (err && waited >= [0, 4000, 12000, Infinity][attempts]) Platform.startService(attempts++);
                setTimeout(ask, 300);
            }, 1500);
        })();
    }
    /* A whole file, or its first `bytes`, as an ArrayBuffer. Returns the request, so it can be aborted. */
    function file(src, path, cb, bytes) {
        var x = new XMLHttpRequest();
        x.open('GET', url('/file', { src: src, path: path }));
        if (bytes) x.setRequestHeader('Range', 'bytes=0-' + (bytes - 1));
        x.responseType = 'arraybuffer';
        x.timeout = 15000;
        x.onload = function () { 
            if (x.status === 200 || x.status === 206) return cb(null, x.response);
            var r = {};
            try { r = JSON.parse(String.fromCharCode.apply(null, new Uint8Array(x.response))); } catch (e) {}
            cb(problem(r.kind || 'file', r.error || 'could not read the file'));
        };
        x.onerror = function () { cb(problem('service', 'reading was interrupted')); };
        x.ontimeout = function () { cb(problem('file', 'took more than 15 seconds')); };
        x.send();
        return x;
    }
    return { get: get, post: post, ready: ready, file: file };
})();
