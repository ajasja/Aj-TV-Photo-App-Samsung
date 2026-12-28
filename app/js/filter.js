/* Which photos are shown: a range of months, and on top of it only this day, the
 * days near it (`near` on either side) or this month of any year.
 * A choice is { when: 'all' | 'day' | 'near' | 'month', near: 3, from: '2018-03' or '', to: '2020-06' or '' }.
 * Photos without a certain date are only part of an unlimited choice. */
var Filter = (function () {
    'use strict';
    var D = typeof Dates === 'object' ? Dates : require('./dates.js');

    var NEAR = 3;                                               // how far "on this day" goes when it finds nothing
    function width(c) { return c && c.when === 'near' && c.near || NEAR; }

    function today() { return Dates.fromTime(Date.now()).slice(0, 10); }
    function active(c) { return c.when !== 'all' || !!c.from || !!c.to; }
    function inRange(c, date) { var m = date.slice(0, 7); return (!c.from || m >= c.from) && (!c.to || m <= c.to); }
    /* The day `step` days after a "2026-12-28" */
    function shift(day, step) { return new Date(Date.UTC(+day.slice(0, 4), day.slice(5, 7) - 1, +day.slice(8, 10) + step)).toISOString().slice(0, 10); }
    function leap(year) { return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0); }
    /* { '12-27': true, '12-28': true, ... }. 29 February counts as the 28th in years without it. */
    function daysAround(day, width) {
        var days = {};
        for (var i = -width; i <= width; i++) {
            var d = shift(day, i);
            days[d.slice(5)] = true;
            if (d.slice(5) === '02-28' && !leap(+d.slice(0, 4))) days['02-29'] = true;
        }
        return days;
    }
    /* { photos, undated, wide }. When "on this day" finds nothing and `final` is set, it takes 3 days on either
     * side (wide 1), then the whole month (wide 2). "Near this day" goes on to the month too. Nothing else is widened. */
    function select(photos, c, day, final) {
        if (!active(c)) return { photos: photos.slice(), undated: 0, wide: 0 };
        var dated = photos.filter(function (p) { return p.sure; }), undated = photos.length - dated.length;
        dated = dated.filter(function (p) { return inRange(c, p.date); });
        function on(days) { return dated.filter(function (p) { return days[p.date.slice(5, 10)]; }); }
        function month() { return dated.filter(function (p) { return p.date.slice(5, 7) === day.slice(5, 7); }); }
        var wide = 0, found = c.when === 'all' ? dated : c.when === 'month' ? month() : on(daysAround(day, c.when === 'near' ? width(c) : 0));
        if ((c.when === 'day' || c.when === 'near') && final && !found.length) {
            found = on(daysAround(day, width(c))); wide = 1;
            if (!found.length) { found = month(); wide = 2; }
            if (!found.length) wide = 0;
        }
        return { photos: found, undated: undated, wide: wide };
    }

    function monthName(m) { return D.MONTHS[m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
    function dayName(day) { return +day.slice(8, 10) + ' ' + D.MONTHS[day.slice(5, 7) - 1]; }
    /* "25 to 31 December" */
    function nearName(day, c) {
        var a = dayName(shift(day, -width(c))), b = dayName(shift(day, width(c)));
        return (a.split(' ')[1] === b.split(' ')[1] ? a.split(' ')[0] : a) + ' to ' + b;
    }
    function range(c) {
        if (c.from && c.from === c.to) return 'in ' + monthName(c.from);
        if (c.from && c.to) return 'from ' + monthName(c.from) + ' to ' + monthName(c.to);
        return c.from ? 'from ' + monthName(c.from) + ' onwards' : c.to ? 'up to ' + monthName(c.to) : '';
    }
    /* "28 December, from March 2018 onwards" */
    function describe(c, day) {
        var parts = [c.when === 'day' ? dayName(day) : c.when === 'near' ? nearName(day, c) : c.when === 'month' ? D.MONTHS[day.slice(5, 7) - 1] : '', range(c)];
        var s = parts.filter(function (x) { return x; }).join(', ');
        return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All photos';
    }
    function note(wide, day, c) {
        if (!wide) return '';
        return 'No photos from ' + (c.when === 'near' ? nearName(day, c) : dayName(day)) + ', showing ' + (wide === 1 ? nearName(day, c) : 'all of ' + D.MONTHS[day.slice(5, 7) - 1]);
    }
    /* { '2018': 12, '2018-01': 3, ... , first: '2018-01', last: '2026-12' } */
    function count(photos) {
        var n = { first: '', last: '' };
        photos.forEach(function (p) {
            if (!p.sure) return;
            var m = p.date.slice(0, 7), y = m.slice(0, 4);
            n[y] = (n[y] || 0) + 1; n[m] = (n[m] || 0) + 1;
            if (!n.first || m < n.first) n.first = m;
            if (m > n.last) n.last = m;
        });
        return n;
    }
    return { today: today, active: active, select: select, describe: describe, note: note, count: count, monthName: monthName };
})();
if (typeof module === 'object') module.exports = Filter;
