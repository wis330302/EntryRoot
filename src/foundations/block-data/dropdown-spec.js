'use strict';

(() => {
    const symbol = Symbol.for('entryroot.dropdown-options/1');
    if (globalThis[symbol]) return;
    const own = (obj, key) => Object.hasOwn(obj, key);
    const record = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj);
    const keys = (obj, required, optional = []) =>
        record(obj) &&
        required.every((k) => own(obj, k)) &&
        Object.keys(obj).every((k) => required.includes(k) || optional.includes(k));
    const clean = (s, n = 64) =>
        typeof s === 'string' &&
        s.length > 0 &&
        s.length <= n &&
        s.trim() === s &&
        s.normalize('NFC') === s &&
        !/[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/u.test(s);
    const displayName = (s, id) =>
        clean(s, 32) && !s.includes('&value') ? s : id.split('.').at(-1).slice(0, 64);
    const local = (s) => typeof s === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(s);
    const name = (s) => clean(s, 160) && !s.startsWith('#');
    const matchText = (s) =>
        typeof s === 'string' &&
        s.length <= 256 &&
        s.normalize('NFC') === s &&
        !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s);
    const plugin = (s) =>
        typeof s === 'string' &&
        s.length <= 128 &&
        /^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z](?:[a-z0-9-]*[a-z0-9])?){1,7}$/.test(s);
    const ordinal = (s) => typeof s === 'string' && /^-?[1-9]\d{0,5}$/.test(s);
    const targetValid = (t) => {
        if (keys(t, ['block', 'param']))
            return (
                name(t.block) &&
                (name(t.param) || (typeof t.param === 'string' && /^#[1-9]\d{0,4}$/.test(t.param)))
            );
        if (keys(t, ['menu'])) return name(t.menu);
        if (t?.plugin !== '*' && !plugin(t?.plugin)) return false;
        if (keys(t, ['plugin', 'setting'])) return local(t.setting) || t.setting === '*';
        if (keys(t, ['plugin', 'collection'])) return local(t.collection) || t.collection === '*';
        return (
            keys(t, ['plugin', 'function', 'input']) &&
            (local(t.function) || t.function === '*') &&
            (local(t.input) || ['*', '@choice', '@mode'].includes(t.input))
        );
    };
    function actionValid(a, target, canCall) {
        if (keys(a, ['value'])) return matchText(a.value);
        if (keys(a, ['label'])) return matchText(a.label);
        if (keys(a, ['text']))
            return (
                !target.setting &&
                !target.input?.startsWith('@') &&
                clean(a.text) &&
                !a.text.includes('&value')
            );
        if (keys(a, ['call'], ['retain']))
            return (
                !target.setting &&
                local(a.call) &&
                (!own(a, 'retain') || a.retain === true) &&
                canCall(a.call)
            );
        const key = own(a || {}, 'index') ? 'index' : 'shift';
        return (
            keys(a, [key], ['prefix', 'suffix', 'contains']) &&
            ordinal(a[key]) &&
            ['prefix', 'suffix', 'contains'].every((k) => !own(a, k) || clean(a[k]))
        );
    }
    function valid(rules, canCall = () => true) {
        if (!Array.isArray(rules) || !rules.length || rules.length > 256) return false;
        const seen = new Set();
        let size = 0;
        for (const row of rules) {
            if (
                !keys(row, ['target', 'options']) ||
                !targetValid(row.target) ||
                !Array.isArray(row.options) ||
                !row.options.length ||
                (size += row.options.length) > 512
            )
                return false;
            const scope = JSON.stringify(Object.entries(row.target).sort());
            for (const item of row.options) {
                if (
                    !keys(item, ['id', 'labels', 'action']) ||
                    !local(item.id) ||
                    !keys(item.labels, ['ko', 'en'], ['jp', 'vn']) ||
                    Object.values(item.labels).some((s) => !clean(s) || s.includes('&value')) ||
                    !actionValid(item.action, row.target, canCall) ||
                    seen.has(scope + item.id)
                )
                    return false;
                seen.add(scope + item.id);
            }
        }
        return true;
    }

    const matches = (key, value) => value != null && (key === '*' || value === key);
    function accepts(t, slot) {
        if (slot.setting != null) return matches(t.plugin, slot.plugin) && matches(t.setting, slot.setting);
        if (t.block)
            return (
                (t.block === '*' || slot.blocks.includes(t.block)) &&
                (t.param === '*' || slot.keys.includes(t.param))
            );
        if (t.menu) return matches(t.menu, slot.menu);
        if (!matches(t.plugin, slot.plugin)) return false;
        if (t.collection) return matches(t.collection, slot.collection);
        return (
            matches(t.input, slot.input) &&
            (matches(t.function, slot.function) || matches(t.function, slot.group))
        );
    }

    function resolve(a, pairs, current) {
        const at = (rows) => (rows.length === 1 ? rows[0] : null);
        if (a.value !== undefined) return at(pairs.filter((p) => String(p[1]) === a.value));
        if (a.label !== undefined) return at(pairs.filter((p) => String(p[0]) === a.label));
        const rows = pairs.filter(
            ([label]) =>
                (!a.prefix || String(label).startsWith(a.prefix)) &&
                (!a.suffix || String(label).endsWith(a.suffix)) &&
                (!a.contains || String(label).includes(a.contains)),
        );
        if (!rows.length) return null;
        if (a.index !== undefined) {
            const n = Number(a.index);
            return rows.at(n < 0 ? n : n - 1) || null;
        }
        const index = rows.findIndex((p) => (Array.isArray(current) ? p === current : p[1] === current));
        const step = Number(a.shift);
        const start = index >= 0 ? index : step < 0 ? 0 : -1;
        return rows[(((start + step) % rows.length) + rows.length) % rows.length];
    }
    function options(sources, slot, pairs, current, language = 'ko', providers) {
        const result = [];
        for (const source of sources)
            for (const row of source.rules) {
                const scoped = providers?.get(row.target.plugin);
                if (!accepts(row.target, scoped ? { ...slot, plugin: row.target.plugin } : slot)) continue;
                for (const item of row.options) {
                    const a = item.action;
                    const pair = a.call
                        ? null
                        : a.text
                          ? slot.text
                              ? [a.text, a.text]
                              : null
                          : resolve(a, scoped?.pairs || pairs, scoped?.value ?? current);
                    if (!a.call && (!pair || !['string', 'number', 'boolean'].includes(typeof pair[1])))
                        continue;
                    const caption = item.labels[language] || item.labels.en;
                    result.push({
                        source,
                        item,
                        label: caption + ' · ' + (source.name || source.packageId),
                        pair,
                    });
                }
            }
        const totals = new Map();
        for (const row of result) totals.set(row.label, (totals.get(row.label) || 0) + 1);
        const seen = new Set();
        for (const row of result) {
            const base = row.label;
            let n = totals.get(base) > 1 ? 1 : 2;
            if (n === 1 || seen.has(base)) {
                do {
                    row.label = '(' + n++ + ') ' + base;
                } while (seen.has(row.label));
            }
            seen.add(row.label);
        }
        return result;
    }
    const ordered = (sources) =>
        [...sources].sort(
            (a, b) => a.packageId.localeCompare(b.packageId, 'en') || a.digest.localeCompare(b.digest, 'en'),
        );
    const sourceValid = (s) =>
        keys(s, ['packageId', 'digest', 'rules'], ['name']) &&
        plugin(s.packageId) &&
        (!own(s, 'name') || (clean(s.name) && !s.name.includes('&value'))) &&
        typeof s.digest === 'string' &&
        /^[a-f0-9]{64}$/.test(s.digest) &&
        valid(s.rules);
    Object.defineProperty(globalThis, symbol, {
        value: Object.freeze({ valid, sourceValid, ordered, options, displayName }),
    });
})();
