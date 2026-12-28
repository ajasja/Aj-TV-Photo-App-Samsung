/* Menus for the remote: up and down move, OK selects, left and right change a value, Back goes one level up.
 *
 * A page is { title, rows(), left, done }; left() is what the left button does there, if anything special,
 * and done() is called when Back leaves the page. A row is one of
 *   { id, label, run, right }              something to do; right: the right button does it too
 *   { id, label, key, values, change }     a setting with a list of [value, text]
 *   { id, label, key, type, hint }         a text field
 *   { id, label, run, value, dim }         something to do that shows a value; dim: the value is not set
 *   { id, info, foot, sum }                text only; foot: at the very bottom of the menu; sum: the result, more visible */
var Menu = (function () {
    'use strict';
    var s = Settings.values, box = document.getElementById('menu'), stack = [], rows = [], list = null, drawn = null, onClose = null;

    function top() { return stack[stack.length - 1]; }
    function open(page, selected) { stack.push({ page: page, sel: selected || '' }); message = ''; draw(); }
    /* Back then leads to where it led before. */
    function replace(page) { stack.pop(); open(page); }
    function isOpen() { return stack.length > 0; }
    function close() { stack = []; box.hidden = true; }
    function back() {
        if (stack.length > 1) {
            var left = stack.pop().page;
            message = ''; draw();
            if (left.done) left.done();
            return;
        }
        onClose();
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    function draw(selected) {
        if (!isOpen()) return;
        var t = top(), scrolled = drawn === t && list ? list.scrollTop : 0;
        if (typeof selected === 'string' && selected) t.sel = selected;
        drawn = t;
        rows = t.page.rows().filter(function (r) { return r; });
        if (!rows.some(function (r) { return r.id === t.sel && !r.info; })) t.sel = (rows.filter(function (r) { return !r.info; })[0] || { id: '' }).id;
        box.textContent = ''; box.hidden = false;
        box.appendChild(el('h1', '', t.page.title));
        list = el('div', 'rows');
        box.appendChild(list);
        var foot = el('div', 'foot');
        rows.forEach(function (r) {
            var row = r.el = el('div', 'row' + (r.info ? ' info' : '') + (r.sum ? ' sum' : '') + (r.run && r.value ? ' pick' : ''));
            row.id = 'row-' + r.id;
            row.appendChild(el(r.run && !r.value ? 'b' : 'label', '', r.info || r.label));
            if (r.run && r.value) row.appendChild(el('b', 'value' + (r.dim ? ' dim' : ''), r.value));
            else if (r.values) row.appendChild(el('b', 'value', r.values.filter(function (v) { return v[0] === s[r.key]; })[0][1]));
            else if (r.key) {
                r.input = el('input');
                r.input.type = r.type || 'text'; r.input.value = s[r.key]; r.input.placeholder = r.hint || ''; r.input.tabIndex = -1;
                r.input.oninput = function () { s[r.key] = r.input.value; Settings.save(); };
                row.appendChild(r.input);
            }
            row.onclick = function () { if (r.info) return; select(r.id); if (!r.input) act(1); };
            (r.foot ? foot : list).appendChild(row);
        });
        box.appendChild(el('p', 'message', message));
        if (foot.firstChild) box.appendChild(foot);
        list.scrollTop = scrolled;
        select(t.sel);
    }
    function select(id) {
        top().sel = id;
        rows.forEach(function (r) { r.el.classList.toggle('sel', r.id === id); });
        scroll();
    }
    /* Long lists scroll, so that the selected row and what is above the first one can be seen. */
    function scroll() {
        var r = selected(), first = rows.filter(function (x) { return !x.info; })[0];
        if (r && r === first) list.scrollTop = 0;
        else if (r) {
            var up = r.el.offsetTop - 70, down = r.el.offsetTop + r.el.offsetHeight + 70 - list.clientHeight;
            if (list.scrollTop > up) list.scrollTop = up; else if (list.scrollTop < down) list.scrollTop = down;
        }
        list.classList.toggle('above', list.scrollTop > 1);
        list.classList.toggle('below', list.scrollTop + list.clientHeight < list.scrollHeight - 1);
    }
    function selected() { return rows.filter(function (r) { return r.id === top().sel; })[0]; }
    function move(step) {
        var able = rows.filter(function (r) { return !r.info; });
        if (able.length) select(able[(able.indexOf(selected()) + step + able.length) % able.length].id);
    }
    function act(step, keyOnly) {
        var r = selected();
        if (!r) return;
        if (r.run) { if (!keyOnly || (r.right && step > 0)) r.run(); }
        else if (r.values) {
            var i = r.values.map(function (v) { return v[0]; }).indexOf(s[r.key]);
            s[r.key] = r.values[(i + step + r.values.length) % r.values.length][0];
            Settings.save(); draw();
            if (r.change) r.change();
        } else if (!keyOnly) r.input.focus();
    }
    var message = '';
    function say(text) { message = text; var m = box.querySelector('.message'); if (m && isOpen()) { m.textContent = text; scroll(); } }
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
        else if (name === 'ok') act(1); else if (name === 'left') { if (top().page.left) top().page.left(); else act(-1, true); } else if (name === 'right') act(1, true);
        else if (name === 'back') back(); else return false;
        return true;
    }
    return { open: open, replace: replace, back: back, close: close, draw: draw, isOpen: isOpen, key: key, say: say,
             message: function () { return message; }, page: function () { return isOpen() ? top().page : null; },
             setOnClose: function (f) { onClose = f; } };
})();
