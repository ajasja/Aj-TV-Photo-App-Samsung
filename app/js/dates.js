/* Dates are texts in the photo's own local time: "2018-01-08T18:44:38", or "2018-01-08" when only the day is known. */
var Dates = (function () {
    'use strict';
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    function two(n) { return (n < 10 ? '0' : '') + n; }
    function fromTime(ms) {
        var d = new Date(ms);
        if (isNaN(d)) return '';
        return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
    }
    /* A date in a file name: IMG_20180108_184438, 2018-01-08 18.44.38, IMG-20180108-WA0001 */
    function fromName(name) {
        var re = /(^|\D)((?:19|20)\d\d)([-_.]?)(\d\d)\3(\d\d)(?!\d)(?:[-_ T.]{1,3}(\d\d)[-_.:]?(\d\d)[-_.:]?(\d\d)(?:\d{3})?(?!\d))?/g, m;
        while ((m = re.exec(name))) {
            var day = new Date(Date.UTC(+m[2], m[4] - 1, +m[5]));
            if (day.getUTCMonth() === m[4] - 1 && day.getUTCDate() === +m[5]) {
                var date = m[2] + '-' + m[4] + '-' + m[5];
                return m[6] && m[6] < '24' && m[7] < '60' && m[8] < '60' ? date + 'T' + m[6] + ':' + m[7] + ':' + m[8] : date;
            }
            re.lastIndex = m.index + 1;
        }
        return '';
    }
    function show(date, withTime, language) {
        var m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?/.exec(date || '');
        if (!m) return '';
        var s = language === 'sl' ? +m[3] + '. ' + +m[2] + '. ' + m[1] : +m[3] + ' ' + MONTHS[m[2] - 1] + ' ' + m[1];
        return withTime && m[4] ? s + ', ' + m[4] : s;
    }
    return { MONTHS: MONTHS, fromTime: fromTime, fromName: fromName, show: show };
})();
if (typeof module === 'object') module.exports = Dates;
