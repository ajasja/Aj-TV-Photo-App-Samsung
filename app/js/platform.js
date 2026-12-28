/* What only a TV has: the background service, remote buttons and the screensaver.
 * On a PC all of this is skipped. */
var Platform = (function () {
    'use strict';
    var VERSION = '__APP_VERSION__';
    var SERVICE_ID = 'AjTvPhotos.service';
    var notes = [];
    function note(s) { notes.push(s); }

    function onTv() { return typeof tizen !== 'undefined' && !!tizen.application; }
    function capability(key) { try { return tizen.systeminfo.getCapability(key); } catch (e) { return ''; } }
    function tizenVersion() { return String(capability('http://tizen.org/feature/platform.version') || ''); }

    /* Tizen 4 to 8 */
    function startOld() {
        function launch() {
            try { tizen.application.launch(SERVICE_ID, function () { note('launch ok'); }, function (e) { note('launch: ' + e.message); }); }
            catch (e) { note('launch threw: ' + e.message); }
        }
        try {
            tizen.application.launchAppControl(new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'),
                SERVICE_ID, function () { note('launchAppControl ok'); },
                function (e) { note('launchAppControl: ' + e.message); launch(); });
        } catch (e) { note('launchAppControl threw: ' + e.message); launch(); }
    }
    /* Tizen 9 and later have a module for it, which only a module script can import. */
    function startNew() {
        var s = document.createElement('script');
        if (!('noModule' in s)) return;
        window.addEventListener('wrt-service-error', function () { note('wrt:service failed'); });
        s.type = 'module';
        s.textContent = "import { Service } from 'wrt:service';" +
            "Promise.resolve(new Service('" + SERVICE_ID + "').start()).catch(function () { window.dispatchEvent(new Event('wrt-service-error')); });";
        document.body.appendChild(s);
        note('wrt:service tried');
    }

    /* Tries the usual way first, the other way after 4 s and the first again after 12 s.
     * The first start after an install can take 30 s. */
    function startService(attempt) {
        if (!onTv()) return;
        var newer = parseInt(tizenVersion(), 10) >= 9;
        if ((attempt === 1) === newer) startOld(); else startNew();
    }

    function registerKeys() {
        ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'Info'].forEach(function (k) {
            try { tizen.tvinputdevice.registerKey(k); } catch (e) {}
        });
    }
    function screenSaver(on) {
        try {
            var a = webapis.appcommon, s = a.AppCommonScreenSaverState;
            a.setScreenSaver(on ? s.SCREEN_SAVER_ON : s.SCREEN_SAVER_OFF, function () {}, function (e) { note('screensaver: ' + e.message); });
        } catch (e) {}
    }
    function language() { return /^sl/i.test(navigator.language || '') ? 'sl' : 'en'; }
    function exit() { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }
    function tvModel() { return String(capability('http://tizen.org/system/model_name') || ''); }
    /* Older TVs write the version without the word Chrome: "69.0.3497.106/5.5 TV Safari" */
    function browserVersion() { return (/(?:Chrome\/|\) )(\d+\.[\d.]+)/.exec(navigator.userAgent) || [])[1] || '?'; }

    return { VERSION: VERSION, notes: notes, onTv: onTv, tizenVersion: tizenVersion, startService: startService,
             registerKeys: registerKeys, screenSaver: screenSaver, exit: exit, language: language, tvModel: tvModel, browserVersion: browserVersion };
})();
