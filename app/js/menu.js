/* Menus for the remote: up and down move, OK selects, left and right change a value, Back goes one level up.
 *
 * A page is { title, rows() }. A row is one of
 *   { id, label, run }                     something to do
 *   { id, label, key, values, change }     a setting with a list of [value, text]
 *   { id, label, key, type, hint }         a text field
 *   { id, label, info }                    text only */
var Menu = (function () {
    'use strict';
    var s = Settings.values, box = document.getElementById('menu'), stack = [], rows = [], onClose = null;

    function top() { return stack[stack.length - 1]; }
    function open(page, selected) { stack.push({ page: page, sel: selected || '' }); draw(); }
    function isOpen() { return stack.length > 0; }
    function close() { stack = []; box.hidden = true; }
    function back() {
        if (stack.length > 1) { stack.pop(); return draw(); }
        onClose();
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    function draw() {
        if (!isOpen()) return;
        var t = top();
        rows = t.page.rows().filter(function (r) { return r; });
        if (!rows.some(function (r) { return r.id === t.sel && !r.info; })) t.sel = rows.filter(function (r) { return !r.info; })[0].id;
        box.textContent = ''; box.hidden = false;
        box.appendChild(el('h1', '', t.page.title));
        rows.forEach(function (r) {
            var row = r.el = el('div', 'row' + (r.info ? ' info' : ''));
            row.id = 'row-' + r.id;
            row.appendChild(el(r.run ? 'b' : 'label', '', r.info || r.label));
            if (r.values) row.appendChild(el('b', 'value', r.values.filter(function (v) { return v[0] === s[r.key]; })[0][1]));
            else if (r.key) {
                r.input = el('input');
                r.input.type = r.type || 'text'; r.input.value = s[r.key]; r.input.placeholder = r.hint || ''; r.input.tabIndex = -1;
                r.input.oninput = function () { s[r.key] = r.input.value; Settings.save(); };
                row.appendChild(r.input);
            }
            row.onclick = function () { if (r.info) return; select(r.id); if (!r.input) act(1); };
            box.appendChild(row);
        });
        box.appendChild(el('p', 'message', message));
        select(t.sel);
    }
    function select(id) {
        top().sel = id;
        rows.forEach(function (r) { r.el.classList.toggle('sel', r.id === id); });
    }
    function selected() { return rows.filter(function (r) { return r.id === top().sel; })[0]; }
    function move(step) {
        var list = rows.filter(function (r) { return !r.info; });
        select(list[(list.indexOf(selected()) + step + list.length) % list.length].id);
    }
    function act(step, keyOnly) {
        var r = selected();
        if (r.run) { if (!keyOnly) r.run(); }
        else if (r.values) {
            var i = r.values.map(function (v) { return v[0]; }).indexOf(s[r.key]);
            s[r.key] = r.values[(i + step + r.values.length) % r.values.length][0];
            Settings.save(); draw();
            if (r.change) r.change();
        } else if (!keyOnly) r.input.focus();
    }
    var message = '';
    function say(text) { message = text; var m = box.querySelector('.message'); if (m) m.textContent = text; }
    /* true when the key was used */
    function key(name) {
        var a = document.activeElement;
        if (a && a.tagName === 'INPUT') {
            if (name === 'left' || name === 'right' || !name) return false;      // moves the text cursor
            a.blur();
            if (name === 'up' || name === 'down') move(name === 'up' ? -1 : 1);
            return true;
        }
        if (name === 'up') move(-1); else if (name === 'down') move(1);
        else if (name === 'ok') act(1); else if (name === 'left') act(-1, true); else if (name === 'right') act(1, true);
        else if (name === 'back') back(); else return false;
        return true;
    }
    return { open: open, close: close, draw: draw, isOpen: isOpen, key: key, say: say,
             message: function () { return message; }, page: function () { return isOpen() ? top().page : null; },
             setOnClose: function (f) { onClose = f; } };
})();
