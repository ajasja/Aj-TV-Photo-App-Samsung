/* Picking a share and folder from lists. Left or "Up to …" goes one level up, Back returns to the
 * settings. It uses a connection of its own, so the slideshow goes on, and nothing changes until a folder is chosen. */
var Browse = (function () {
    'use strict';
    var collator = new Intl.Collator('sl', { numeric: true, sensitivity: 'base' });

    /* parts: [] for the list of shares, else the share and the folders below it */
    function level(parts, options, selected, start) {
        var data = null, error = '', loading = false;
        var page = { title: parts.length ? parts[parts.length - 1] : 'Shares', rows: rows, left: parts.length ? up : null };
        function up() { Menu.replace(level(parts.slice(0, -1), options, parts[parts.length - 1], start)); }
        function load() {
            loading = true; error = '';
            var login = options.login();
            login.share = parts[0] || ''; login.path = parts.slice(1).join('/');
            Api.post('/browse', login, function (err, r) {
                loading = false;
                var here = Menu.page() === page;
                if (err && start && here && parts.length && (err.kind === 'folder' || err.kind === 'share')) return up();    // the folder in the settings is gone
                if (err) error = options.explain(err);
                else { start = false; data = { folders: r.folders.sort(collator.compare), photos: r.photos }; }
                if (here) Menu.draw(selected && 'to ' + selected);
                selected = '';
            });
        }
        function rows() {
            if (!data && !error && !loading) load();
            var list = [parts.length > 1 && { id: 'path', info: parts.join('/') }];
            var upRow = parts.length && { id: 'up', label: '‹  Up to ' + (parts[parts.length - 2] || 'the list of shares'), run: up };
            if (error) return list.concat({ id: 'error', info: error }, { id: 'again', label: 'Try again', run: function () { error = ''; Menu.draw(); } }, upRow);
            if (!data) return list.concat({ id: 'loading', info: 'Reading…' });
            if (parts.length) list.push({ id: 'use', label: 'Use this folder', run: function () { options.choose(parts.join('/')); } }, upRow,
                { id: 'photos', info: (data.photos === 1 ? '1 photo' : data.photos + ' photos') + ' directly in this folder' + (data.folders.length ? ', and these folders:' : ', no other folders') });
            else if (!data.folders.length) list.push({ id: 'none', info: 'The server lists no shares.' });
            return list.concat(data.folders.map(function (name) {
                return { id: 'to ' + name, label: name, right: true, run: function () { Menu.replace(level(parts.concat(name), options)); } };
            }));
        }
        return page;
    }
    /* Starts at the folder in the settings. options: { location, login(), explain(error), choose(path) } */
    function open(options) {
        var at = Settings.parseLocation(options.location), parts = at.share ? [at.share].concat(at.path ? at.path.split('/') : []) : [];
        Menu.open(level(parts, options, '', true));
    }
    return { open: open };
})();
