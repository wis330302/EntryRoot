'use strict';

(() => {
    const CONTRACT = 'entryroot.name-choices/1';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]?.contract === CONTRACT) return;

    const COMMAND = -91031;
    const MAX_NAME = 64;
    const BOUND_CALL = /^func_ers0(g?)([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/;
    let collections = [];
    let stored = new Map();
    let installedOn = null;
    let originalUpdateList = null;

    const validName = (value) =>
        typeof value === 'string' &&
        value.trim().length > 0 &&
        [...value].length <= MAX_NAME &&
        !/[\u0000-\u001f\u007f]/.test(value);
    const language = () => globalThis.Lang?.type || 'ko';
    const korean = () => language() === 'ko';
    const labelOf = (collection) =>
        collection.labels[language()] || collection.labels.ko || collection.labels.en;
    const filterType = (index) => `erplugin_name_${index}`;
    const collectionByType = (type) => {
        const match = /^erplugin_name_(\d+)$/.exec(String(type || ''));
        return match ? collections[Number(match[1])] || null : null;
    };
    const storedOf = (key) => stored.get(key) || [];

    const nameIndexOf = (input, type) => {
        if (type === `func_${input.functionId}`) return input.ordinal;
        if (!input.boundPrefix) return -1;
        const match = BOUND_CALL.exec(type);
        if (!match || match[2] !== input.boundPrefix || match[3] !== input.boundSuffix) return -1;
        return input.ordinal + (match[1] ? 1 : 0);
    };
    const projectCodes = () => {
        const Entry = globalThis.Entry;
        return [
            ...(Entry?.container?.getAllObjects?.() || []).map((object) => object?.script),
            ...Object.values(Entry?.variableContainer?.functions_ || {}).map((func) => func?.content),
        ].filter((code) => typeof code?.getBlockList === 'function');
    };

    const nameCarriers = (collection) => {
        const found = [];
        for (const code of projectCodes()) {
            for (const block of code.getBlockList(false) || []) {
                const type = String(block?.type || '');
                if (!type.startsWith('func_')) continue;
                for (const input of collection.inputs) {
                    const index = nameIndexOf(input, type);
                    const carrier = index >= 0 ? block.params?.[index] : null;
                    if (carrier?.type === 'text' && typeof carrier.params?.[0] === 'string') {
                        found.push([block, carrier, carrier.params[0]]);
                    }
                }
            }
        }
        return found;
    };

    const renameInFunctionBackup = (collection, from, to) => {
        const Func = globalThis.Entry?.Func;
        if (!Func?.isEdit || typeof Func._backupContent !== 'string') return;
        let threads;
        try {
            threads = JSON.parse(Func._backupContent);
        } catch {
            return;
        }
        let changed = false;
        const visit = (value) => {
            if (Array.isArray(value)) {
                value.forEach(visit);
                return;
            }
            if (!value || typeof value !== 'object') return;
            const type = String(value.type || '');
            if (type.startsWith('func_')) {
                for (const input of collection.inputs) {
                    const index = nameIndexOf(input, type);
                    const carrier = index >= 0 ? value.params?.[index] : null;
                    if (carrier?.type === 'text' && carrier.params?.[0] === from) {
                        carrier.params[0] = to;
                        changed = true;
                    }
                }
            }
            visit(value.params);
            visit(value.statements);
        };
        visit(threads);
        if (changed) Func._backupContent = JSON.stringify(threads);
    };
    const fixedOf = (collection) => [...new Set(collection.inputs.flatMap((input) => input.fixed))];

    const removedKey = (key) => `${key}#removed`;
    const removedOf = (collection) => storedOf(removedKey(collection.key));
    const defaultsOf = (collection) =>
        (collection.defaults || []).filter((name) => validName(name) && !fixedOf(collection).includes(name));
    const usedNames = (collection) => {
        const fixed = fixedOf(collection);
        const used = [];
        for (const [, , name] of nameCarriers(collection)) {
            if (validName(name) && !used.includes(name) && !fixed.includes(name)) used.push(name);
        }
        return used;
    };

    const namesOf = (collection) => {
        const fixed = fixedOf(collection);
        const names = storedOf(collection.key).filter((name) => !fixed.includes(name));
        for (const name of usedNames(collection)) if (!names.includes(name)) names.push(name);
        const removed = removedOf(collection);
        for (const name of defaultsOf(collection)) {
            if (names.includes(name) || removed.includes(name)) continue;
            if (Number.isInteger(collection.max) && names.length >= collection.max) break;
            names.push(name);
        }
        return names;
    };
    const shownDefault = (collection, name) =>
        defaultsOf(collection).includes(name) && !removedOf(collection).includes(name);

    const refreshViews = () => {
        const vc = globalThis.Entry?.variableContainer;
        if (vc && collectionByType(vc.viewMode_)) vc.updateList();
        else if (vc?.viewMode_ === 'all') vc.updateList();
    };

    const setRemoved = (key, name, removed) => {
        const list = storedOf(removedKey(key)).filter((item) => item !== name);
        if (removed) list.push(name);
        if (list.length) stored.set(removedKey(key), list);
        else stored.delete(removedKey(key));
    };
    const apply = (change) => {
        const collection = collections.find((item) => item.key === change.key);
        if (change.op === 'dismiss' || change.op === 'undismiss') {
            setRemoved(change.key, change.name, change.op === 'dismiss');
            refreshViews();
            return;
        }

        if (change.dismiss) setRemoved(change.key, change.name, true);
        if (change.undismiss) setRemoved(change.key, change.op === 'rename' ? change.to : change.name, false);
        const names = [...storedOf(change.key)];
        if (change.op === 'add') {
            if (!names.includes(change.name))
                names.splice(Math.min(change.at ?? names.length, names.length), 0, change.name);
        } else if (change.op === 'remove') {
            const at = names.indexOf(change.name);
            if (at >= 0) names.splice(at, 1);
        } else if (change.op === 'rename') {
            const at = names.indexOf(change.name);
            if (change.unstore) {
                if (at >= 0) names.splice(at, 1);
            } else if (at >= 0) names[at] = change.to;
            else if (change.store) names.push(change.to);

            for (const [block, carrier, name] of collection ? nameCarriers(collection) : []) {
                if (name !== change.name) continue;
                carrier.params[0] = change.to;
                block.view?.reDraw?.();
            }
            if (collection) renameInFunctionBackup(collection, change.name, change.to);
        }
        if (names.length) stored.set(change.key, names);
        else stored.delete(change.key);
        refreshViews();
    };
    const inverseOf = (change) => {
        if (change.op === 'add')
            return {
                key: change.key,
                op: 'remove',
                name: change.name,
                ...(change.undismiss ? { dismiss: true } : {}),
            };
        if (change.op === 'remove')
            return {
                key: change.key,
                op: 'add',
                name: change.name,
                at: change.at,
                ...(change.dismiss ? { undismiss: true } : {}),
            };
        if (change.op === 'dismiss') return { key: change.key, op: 'undismiss', name: change.name };
        if (change.op === 'undismiss') return { key: change.key, op: 'dismiss', name: change.name };
        return {
            key: change.key,
            op: 'rename',
            name: change.to,
            to: change.name,
            ...(change.store ? { unstore: true } : {}),
            ...(change.unstore ? { store: true } : {}),
            ...(change.dismiss ? { undismiss: true } : {}),
            ...(change.undismiss ? { dismiss: true } : {}),
        };
    };
    const ensureCommand = () => {
        const Entry = globalThis.Entry;
        if (!Entry?.Command || !Entry?.STATIC?.RECORDABLE) return false;
        if (Entry.Command[COMMAND]?.__entryRootNameChoice) return true;
        const command = {
            do(change) {
                apply(change);
            },
            state(change) {
                return [inverseOf(change)];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: COMMAND,
        };
        Object.defineProperty(command, '__entryRootNameChoice', { value: true });
        Entry.Command[COMMAND] = command;
        return true;
    };
    const run = (change) => {
        if (ensureCommand()) globalThis.Entry.do(COMMAND, change);
        else apply(change);
    };

    const toast = (message) => globalThis.Entry?.toast?.alert?.(korean() ? '이름' : 'Name', message);
    const full = (collection) =>
        Number.isInteger(collection.max) && namesOf(collection).length >= collection.max;
    const taken = (collection, name) =>
        fixedOf(collection).includes(name) || namesOf(collection).includes(name);
    const addName = (collection, raw) => {
        const base = String(raw || '').trim() || labelOf(collection);
        if (!validName(base)) return toast(korean() ? '이름이 너무 깁니다.' : 'The name is too long.');
        if (full(collection)) return;

        if (
            removedOf(collection).includes(base) &&
            defaultsOf(collection).includes(base) &&
            !taken(collection, base)
        ) {
            run({ key: collection.key, op: 'undismiss', name: base });
            return;
        }
        let name = base;
        for (let n = 2; taken(collection, name); n += 1) name = `${base} ${n}`;
        run({ key: collection.key, op: 'add', name });
    };
    const renameName = (collection, from, raw, input) => {
        const to = String(raw || '').trim();
        if (to === from) {
            input.value = from;
            return;
        }
        if (!validName(to)) {
            input.value = from;
            return toast(korean() ? '이름을 입력해 주세요.' : 'Enter a name.');
        }
        if (taken(collection, to)) {
            input.value = from;
            return toast(korean() ? '같은 이름이 이미 있습니다.' : 'The name already exists.');
        }
        run({
            key: collection.key,
            op: 'rename',
            name: from,
            to,
            ...(storedOf(collection.key).includes(from) ? {} : { store: true }),
            ...(shownDefault(collection, from) ? { dismiss: true } : {}),
        });
    };
    const removeName = (collection, name) => {
        const at = storedOf(collection.key).indexOf(name);
        if (at >= 0)
            run({
                key: collection.key,
                op: 'remove',
                name,
                at,
                ...(shownDefault(collection, name) ? { dismiss: true } : {}),
            });
        else if (shownDefault(collection, name)) run({ key: collection.key, op: 'dismiss', name });
    };

    const itemView = (collection, name) => {
        const create = globalThis.Entry.createElement;
        const view = create('div').addClass('list default_message');
        const box = create('div').addClass('inpt_box').appendTo(view);
        const inputWrapper = create('div').addClass('inpt').appendTo(box);
        const input = create('input').addClass('editBoxInput').appendTo(inputWrapper);
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('type', 'text');
        input.value = name;
        input.onkeydown = (event) => {
            if (event.key === 'Enter') input.blur();
        };
        input.onblur = () => renameName(collection, name, input.value, input);
        const del = create('a').addClass('del').appendTo(box);
        del.href = '#';
        del.onclick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            removeName(collection, name);
        };
        return view;
    };
    const listBlock = (collection) => {
        const create = globalThis.Entry.createElement;
        const wrapper = create('div').addClass('entryVariableSplitterWorkspace message unfold');
        const box = create('div').addClass('attr_box').appendTo(wrapper);
        const list = create('div').addClass('list').appendTo(box);
        for (const name of namesOf(collection)) list.appendChild(itemView(collection, name));
        return wrapper;
    };
    const addControls = (collection) => {
        const create = globalThis.Entry.createElement;
        const label = labelOf(collection);
        const button = create('button').addClass('entryVariableAddWorkspace');
        button.textContent = korean() ? `${label} 추가하기` : `Add ${label}`;
        const panel = create('div').addClass('message_inpt off');
        const wrapper = create('div').addClass('msdAddSpaceWrapper').appendTo(panel);
        const subject = create('span').addClass('box_sjt').appendTo(wrapper);
        subject.textContent = korean() ? `${label} 이름` : `${label} name`;
        const input = create('input').appendTo(wrapper);
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('type', 'text');
        input.setAttribute(
            'placeholder',
            korean() ? `${label} 이름을 입력해 주세요.` : `Enter the ${label} name.`,
        );
        const buttons = create('div').addClass('entryVariableAddSpaceButtonWrapperWorkspace').appendTo(panel);
        const cancel = create('a')
            .addClass('entryVariableAddSpaceCancelWorkspace')
            .addClass('entryVariableAddSpaceButtonWorkspace')
            .appendTo(buttons);
        cancel.href = '#';
        cancel.textContent = globalThis.Lang?.Buttons?.cancel || (korean() ? '취소' : 'Cancel');
        const confirm = create('a')
            .addClass('entryVariableAddSpaceConfirmWorkspace')
            .addClass('entryVariableAddSpaceButtonWorkspace')
            .appendTo(buttons);
        confirm.href = '#';
        confirm.textContent = korean() ? `${label} 추가` : `Add ${label}`;
        const close = () => {
            panel.addClass('off');
            input.value = '';
        };
        const submit = () => {
            const value = input.value;
            close();
            addName(collection, value);
        };
        button.onclick = () => {
            if (panel.hasClass('off')) {
                panel.removeClass('off');
                input.focus();
            } else close();
        };
        cancel.onclick = (event) => {
            event.preventDefault();
            close();
        };
        confirm.onclick = (event) => {
            event.preventDefault();
            submit();
        };
        input.onkeydown = (event) => {
            if (event.key === 'Enter') submit();
        };
        return [button, panel];
    };

    let deferredRows = 0;
    let pendingRows = null;
    const renderNameRows = (vc) => {
        if (!vc.listView_) return;
        if (deferredRows) {
            pendingRows = vc;
            return;
        }
        if (vc.viewMode_ === 'all') {
            const list = vc.listView_.querySelector('.entryVariableSplitterWorkspace.all .list');
            if (!list) return;
            for (const item of collections) {
                for (const name of namesOf(item)) list.appendChild(itemView(item, name));
            }
            return;
        }
        const collection = collectionByType(vc.viewMode_);
        if (!collection) return;
        vc.clearListElement();

        if (!full(collection)) {
            const [button, panel] = addControls(collection);
            vc.listView_.appendChild(button);
            vc.listView_.appendChild(panel);
        }
        vc.listView_.appendChild(listBlock(collection));
        vc.updateSelected?.();
    };

    const NAME_ROWS_SETTLE_MS = 150;
    let nameRowsQuietAt = 0;
    let nameRowsTimer = null;
    let nameRowsQueued = false;
    const settleNameRows = (vc) => {
        if (nameRowsQueued) return;
        nameRowsQueued = true;
        queueMicrotask(() => {
            nameRowsQueued = false;
            if (installedOn === vc) settleNameRowsNow(vc);
        });
    };
    const settleNameRowsNow = (vc) => {
        const burst = performance.now() < nameRowsQuietAt;
        if (!burst) {
            renderNameRows(vc);
            nameRowsQuietAt = performance.now() + NAME_ROWS_SETTLE_MS;
            return;
        }
        nameRowsQuietAt = performance.now() + NAME_ROWS_SETTLE_MS;
        if (nameRowsTimer !== null) clearTimeout(nameRowsTimer);
        nameRowsTimer = setTimeout(() => {
            nameRowsTimer = null;
            nameRowsQuietAt = 0;
            if (installedOn === vc) renderNameRows(vc);
        }, NAME_ROWS_SETTLE_MS);
    };

    const install = () => {
        const Entry = globalThis.Entry;
        const vc = Entry?.variableContainer;
        const table = vc?.view_?.querySelector?.('table.entryVariableSelectorWorkspace');
        if (!vc || !table || typeof vc.createSelectButton !== 'function') return false;
        for (const row of [...table.querySelectorAll('tr[data-entryroot-name-row]')]) row.remove();
        for (const type of Object.keys(vc._filterTabs || {}))
            if (/^erplugin_name_\d+$/.test(type)) delete vc._filterTabs[type];
        collections.forEach((collection, index) => {
            const row = Entry.createElement('tr');
            row.setAttribute('data-entryroot-name-row', '');
            const cell = vc.createSelectButton(filterType(index));
            cell.setAttribute('colspan', '2');
            const text = cell.querySelector('span.text');
            if (text) text.textContent = labelOf(collection);
            row.appendChild(cell);
            table.appendChild(row);
        });
        const all = table.querySelector('td.allButton');
        if (all) all.setAttribute('rowspan', String(2 + collections.length));

        const listWorkspace = vc.view_.querySelector('.entryVariableListWorkspace');
        if (listWorkspace) {
            listWorkspace.style.top = '';
            if (collections.length) {
                const baseTop = parseFloat(getComputedStyle(listWorkspace).top) || 0;
                const rowHeight = table.rows[1]?.getBoundingClientRect().height || 40;
                listWorkspace.style.top = `${baseTop + rowHeight * collections.length}px`;
            }
        }
        if (installedOn !== vc) {
            installedOn = vc;
            originalUpdateList = vc.updateList;
            vc.updateList = function (...args) {
                const collection = collectionByType(this.viewMode_);
                if (!collection || !this.listView_) {
                    const result = Reflect.apply(originalUpdateList, this, args);
                    if (this.viewMode_ === 'all' && this.listView_ && collections.length)
                        settleNameRows(this);
                    return result;
                }
                settleNameRows(this);
                return undefined;
            };
        }
        if (/^erplugin_name_\d+$/.test(String(vc.viewMode_)) && !collectionByType(vc.viewMode_))
            vc.selectFilter('all');
        return true;
    };

    const api = Object.freeze({
        contract: CONTRACT,
        deferRows() {
            deferredRows += 1;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                if (--deferredRows || !pendingRows) return;
                const vc = pendingRows;
                pendingRows = null;
                if (installedOn === vc && !nameRowsQueued && nameRowsTimer === null) settleNameRows(vc);
            };
        },
        configure({ collections: next } = {}) {
            collections = (Array.isArray(next) ? next : []).filter(
                (item) => item && typeof item.key === 'string' && item.labels && Array.isArray(item.inputs),
            );
            install();
            return true;
        },

        options(key, fixed = [], current) {
            const collection = collections.find((item) => item.key === key);
            const names = [...fixed];
            for (const name of collection ? namesOf(collection) : storedOf(key))
                if (!names.includes(name)) names.push(name);
            if (validName(current) && !names.includes(current)) names.push(current);
            return names.map((name) => [name, name]);
        },

        snapshot() {
            const out = {};
            for (const [key, names] of stored) if (names.length) out[key] = [...names];
            for (const collection of collections) {
                const defaults = defaultsOf(collection);
                if (!defaults.length) continue;
                const used = usedNames(collection),
                    removed = removedOf(collection);
                const names = storedOf(collection.key).filter(
                    (name) => !defaults.includes(name) || removed.includes(name) || used.includes(name),
                );
                for (const name of defaults)
                    if (used.includes(name) && !names.includes(name)) names.push(name);
                if (names.length) out[collection.key] = names;
                else delete out[collection.key];
            }
            return Object.keys(out).length ? out : null;
        },
        restore(value) {
            stored = new Map();
            if (value && typeof value === 'object' && !Array.isArray(value)) {
                for (const [key, names] of Object.entries(value)) {
                    if (Array.isArray(names)) stored.set(key, [...new Set(names.filter(validName))]);
                }
            }
            refreshViews();
        },
        reinstall: install,
        diagnostics: () => ({
            collections: collections.map((item) => item.key),
            stored: Object.fromEntries(stored),
        }),
    });
    globalThis[KEY] = api;
})();
