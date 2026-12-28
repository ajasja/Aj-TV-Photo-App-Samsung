/* All settings, kept in the app's private storage on the TV. */
var Settings = (function () {
    'use strict';
    var DEFAULTS = {
        host: '', location: '', guest: false, user: '', pass: '', advanced: false, port: '445', domain: '',
        when: 'all', near: 3, from: '', to: '',
        order: 'shuffle', newestFirst: false, reverseName: false,
        time: 10, transition: 'fade', advancedDisplay: false, fadeTime: 1500, zoom: 'off', fit: 'whole', blur: true,
        clock: 'off', photoDate: 'date', folder: false, corner: 'bottom-right', textSize: 'medium', autoStart: true, checkEvery: 15
    };
    var values = {};

    /* "media\photos/2018" to { share: 'media', path: 'photos/2018' }. Both slashes work, in any mix.
     * A full address such as \\server\media\photos also gives the server name. */
    function parseLocation(text) {
        text = String(text || '').trim();
        var full = /^[\\\/]{2}[^\\\/]/.test(text);
        var parts = text.split(/[\\\/]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s; });
        var host = full ? parts.shift() : '';
        return { host: host || '', share: parts[0] || '', path: parts.slice(1).join('/') };
    }
    function save() { try { localStorage.setItem('settings', JSON.stringify(values)); } catch (e) {} }
    function load() {
        var saved = null, old = null;
        try { saved = JSON.parse(localStorage.getItem('settings')); old = JSON.parse(localStorage.getItem('m1')); } catch (e) {}
        if (!saved && old) {                                    // from version 0.1
            saved = old;
            saved.location = [old.share, old.path].filter(function (s) { return s; }).join('/');
        }
        for (var k in DEFAULTS) values[k] = saved && typeof saved[k] === typeof DEFAULTS[k] ? saved[k] : DEFAULTS[k];
        if (old) { save(); try { localStorage.removeItem('m1'); } catch (e2) {} }
    }
    /* What the service needs to connect */
    function login() {
        var l = parseLocation(values.location);
        return { host: values.host.trim() || l.host, port: values.port.trim() || '445', share: l.share, path: l.path,
                 guest: values.guest, user: values.user.trim(), pass: values.pass, domain: values.domain.trim() };
    }
    return { values: values, load: load, save: save, login: login, parseLocation: parseLocation };
})();
if (typeof module === 'object') module.exports = Settings;
