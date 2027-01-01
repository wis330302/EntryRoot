'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.visible-frame/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;

    const PREFIX = 'erfp';
    const NAME = '화면 갱신';
    const FUNCTION_ID = 'erfpfn';

    const n = (v) => ({ type: 'number', params: [String(v)] });
    const local = (k) => `${FUNCTION_ID}_${k}`;
    const get = (k) => ({ type: 'get_func_variable', params: [local(k), null] });
    const set = (k, v) => ({ type: 'set_func_variable', params: [local(k), v, null] });
    const self = (c) => ({ type: 'coordinate_object', params: [null, 'self', null, c] });
    const cmp = (a, op, b) => ({ type: 'boolean_basic_operator', params: [a, op, b] });
    const and = (a, b) => ({ type: 'boolean_and_or', params: [a, 'AND', b] });
    const calc = (a, op, b) => ({ type: 'calc_basic', params: [a, op, b] });
    const either = (c, yes, no) => ({ type: 'if_else', params: [c, null, null], statements: [yes, no] });
    const bold = () => ({ type: 'text_change_effect', params: ['fontBold', 'on', null] });

    const LOCALS = ['t', 'l', 'z'];

    const frame = () => [
        either(
            cmp(self('x'), 'NOT_EQUAL', get('l')),
            [set('l', self('x')), bold(), set('z', n(0))],
            [set('z', calc(get('z'), 'PLUS', n(1)))],
        ),
    ];

    const functionContent = () =>
        JSON.stringify([
            [
                {
                    type: 'function_create_value',
                    params: [{ type: 'function_field_label', params: [NAME, null] }, null, null, n(0)],
                    statements: [
                        [
                            set('t', calc(self('y'), 'PLUS', n(1))),
                            { type: 'locate_y', params: [get('t'), null] },
                            set('l', self('x')),
                            {
                                type: 'repeat_while_true',
                                params: [
                                    and(cmp(self('y'), 'EQUAL', get('t')), cmp(get('z'), 'LESS', n(120))),
                                    'while',
                                    null,
                                ],
                                statements: [frame()],
                            },
                        ],
                    ],
                },
            ],
        ]);
    const frameFunction = () => ({
        id: FUNCTION_ID,
        type: 'value',
        useLocalVariables: true,
        content: functionContent(),
        localVariables: LOCALS.map((k) => ({ id: local(k), name: k, value: 0 })),
    });

    const caller = () => ({
        type: 'repeat_inf',
        params: [null, null],
        statements: [[{ type: 'wait_second', params: [{ type: `func_${FUNCTION_ID}`, params: [] }, null] }]],
    });

    const ticker = () => ({
        type: 'repeat_inf',
        params: [null, null],
        statements: [[{ type: 'locate_x', params: [calc(self('x'), 'PLUS', n(1)), null] }]],
    });
    const script = () =>
        JSON.stringify([
            [{ type: 'when_run_button_click', params: [null] }, caller()],
            [{ type: 'when_run_button_click', params: [null] }, ticker()],
            [{ type: 'when_scene_start', params: [null] }, caller()],
            [{ type: 'when_scene_start', params: [null] }, ticker()],
        ]);

    const legacyLoop = () => ({ type: 'repeat_inf', params: [null, null], statements: [[bold()]] });
    const legacyScripts = () => [
        JSON.stringify([
            [{ type: 'when_run_button_click', params: [null] }, legacyLoop()],
            [{ type: 'when_scene_start', params: [null] }, legacyLoop()],
        ]),
        JSON.stringify([[{ type: 'when_run_button_click', params: [null] }, caller()]]),
        JSON.stringify([
            [{ type: 'when_run_button_click', params: [null] }, caller()],
            [
                { type: 'when_run_button_click', params: [null] },
                {
                    type: 'repeat_inf',
                    params: [null, null],
                    statements: [[{ type: 'locate_x', params: [n(1), null] }]],
                },
            ],
            [{ type: 'when_scene_start', params: [null] }, caller()],
            [
                { type: 'when_scene_start', params: [null] },
                {
                    type: 'repeat_inf',
                    params: [null, null],
                    statements: [[{ type: 'locate_x', params: [n(1), null] }]],
                },
            ],
        ]),
    ];
    const drawer = (sceneId) => ({
        id: PREFIX + sceneId,
        name: NAME,
        script: script(),
        objectType: 'textBox',
        rotateMethod: 'free',
        scene: sceneId,
        sprite: { pictures: [], sounds: [] },
        selectedPictureId: null,
        lock: false,
        text: '.',
        entity: {
            x: 0,
            y: 0,
            regX: 0,
            regY: 0,
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            direction: 90,
            width: 20,
            height: 20,

            visible: false,
            text: '.',
            font: 'bold 20px Nanum Gothic',
            colour: '#000000',
            bgColor: 'transparent',
            textAlign: 0,
            lineBreak: false,
            underLine: false,
            strike: false,
        },
    });

    const defaults = {
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    };
    const dataKeys = new Set(['id', 'x', 'y', 'type', 'params', 'statements']);
    const essence = (value) => {
        if (Array.isArray(value)) return value.map(essence);
        if (!value || typeof value !== 'object') return value ?? null;
        for (const [key, field] of Object.entries(value)) {
            if (dataKeys.has(key) || (Object.hasOwn(defaults, key) && defaults[key] === field)) continue;
            if (key === 'extensions' && Array.isArray(field) && !field.length) continue;
            throw new Error('FRAME_BLOCK_CHANGED');
        }
        const params = essence(value.params || []);
        if (value.type === 'number' && typeof params[0] === 'number') params[0] = String(params[0]);
        while (params.length && params.at(-1) === null) params.pop();
        return { type: value.type ?? null, params, statements: essence(value.statements || []) };
    };
    const essenceOf = (text) => {
        try {
            return JSON.stringify(essence(JSON.parse(text)));
        } catch {
            return null;
        }
    };
    const CURRENT_SCRIPT = essenceOf(script());
    const CURRENT_FUNCTION = essenceOf(functionContent());
    const SCRIPT_ESSENCES = new Set([CURRENT_SCRIPT, ...legacyScripts().map(essenceOf)]);
    const legacyContent = (blocks) => {
        const value = JSON.parse(functionContent());
        value[0][0].statements = [blocks];
        return essenceOf(JSON.stringify(value));
    };
    const PREVIOUS_FUNCTION = legacyContent([legacyLoop()]);
    const EMPTY_FUNCTION = legacyContent([]);
    const shape = drawer('').entity;
    const untouched = (item) => {
        const e = item.entity;
        if (
            !e ||
            item.lock !== false ||
            item.rotateMethod !== 'free' ||
            item.selectedPictureId != null ||
            item.sprite?.pictures?.length !== 0 ||
            item.sprite?.sounds?.length !== 0
        )
            return false;
        if (e.font !== 'bold 20px Nanum Gothic' && e.font !== '20px Nanum Gothic') return false;
        if (e.fontSize != null && e.fontSize !== 20) return false;

        if (e.width !== 20 && !(e.fontSize === 20 && e.width > 0 && e.width < 20)) return false;
        for (const key of Object.keys(shape)) {
            if (key === 'x' || key === 'y' || key === 'font' || key === 'width') continue;
            if (e[key] !== shape[key]) return false;
        }
        return true;
    };
    const isDrawer = (item) =>
        item?.objectType === 'textBox' &&
        typeof item.scene === 'string' &&
        item.id === PREFIX + item.scene &&
        item.name === NAME &&
        typeof item.script === 'string' &&
        item.text === '.' &&
        untouched(item) &&
        SCRIPT_ESSENCES.has(essenceOf(item.script));
    const isFrameFunction = (item) => {
        if (item?.id !== FUNCTION_ID || item.type !== 'value' || !Array.isArray(item.localVariables))
            return false;
        const body = essenceOf(item.content);
        if (body === CURRENT_FUNCTION && item.useLocalVariables !== true) return false;
        const expected =
            body === CURRENT_FUNCTION
                ? LOCALS
                : body === PREVIOUS_FUNCTION
                  ? []
                  : body === EMPTY_FUNCTION
                    ? ['c']
                    : null;
        return (
            expected !== null &&
            item.localVariables.length === expected.length &&
            expected.every((k) =>
                item.localVariables.some(
                    (v) => v?.id === local(k) && v.name === k && (v.value === 0 || v.value === '0'),
                ),
            )
        );
    };

    const identityKey = Symbol.for('entryroot.block-data.saved-identity/1');
    const SERVICE = /^ers0o[0-9a-f]{24}[0-9a-z]{4}$/;
    const GENERATED_FUNCTION =
        /^ers0(?:g[0-9a-f]{48}(?:[0-9a-z]{4}|access[0-9]+)|d?[0-9a-f]{48}[0-9a-z]{4}|[0-9a-f]{24}[0-9a-z]{4})$/;
    const READ_ONLY = new Set([
        'function_create_value',
        'function_field_label',
        'function_field_string',
        'function_field_boolean',
        'number',
        'text',
        'calc_basic',
        'calc_operation',
        'boolean_basic_operator',
        'boolean_and_or',
        'boolean_not',
        'get_variable',
        'get_func_variable',
        'length_of_list',
        'value_of_index_from_list',
        'coordinate_object',
    ]);
    const inspect = (text, visit) => {
        const root = JSON.parse(text);
        if (!Array.isArray(root)) throw new Error('ENTRY_SCRIPT_SHAPE');
        const stack = [root];
        while (stack.length) {
            const next = stack.pop();
            if (Array.isArray(next)) {
                for (const item of next) stack.push(item);
            } else if (next && typeof next === 'object') {
                if (typeof next.type !== 'string') throw new Error('ENTRY_BLOCK_SHAPE');
                visit(next.type);
                if (next.params) stack.push(next.params);
                if (next.statements) stack.push(next.statements);
            }
        }
    };

    // 계산 전용 값은 순정 블록이 갱신한다. 효과가 있는 함수는 호출자를 따라 필요한 장면만 찾는다.
    const frameScenes = (project) => {
        const objects = project.objects;
        const functions = Array.isArray(project.functions) ? project.functions : [];
        const needed = new Set();
        const all = new Set(objects.map((item) => item?.scene));
        for (const item of objects) {
            if (!SERVICE.test(item?.id) || /^\s*\[\s*\]\s*$/.test(item.script)) continue;
            if (!item.scene) return all;
            needed.add(item.scene);
        }
        if (needed.size === all.size || !functions.length) return needed;
        const compact = globalThis[identityKey]?.isSavedForm?.(project);
        const generated = new Set();
        for (const fn of functions) {
            if (GENERATED_FUNCTION.test(fn?.id) || (compact && /^er[ie][nv][0-9a-z]{3,}$/.test(fn?.id))) {
                generated.add(fn.id);
            }
        }
        if (!generated.size) return needed;
        const affected = new Set();
        const callers = new Map();
        try {
            const analyze = (fn, own) => {
                const command = own && fn.type === 'normal';
                let header = false,
                    waits = false;
                if (own && !command && fn.type !== 'value') affected.add(fn.id);
                inspect(fn.content, (type) => {
                    if (command && type === 'function_create') {
                        header = true;
                        return;
                    }
                    if (command && type === 'wait_second') {
                        waits = true;
                        return;
                    }
                    if (type.startsWith('func_')) {
                        const to = type.slice(5);
                        if (own && !generated.has(to)) affected.add(fn.id);
                        if (!callers.has(to)) callers.set(to, new Set());
                        callers.get(to).add(fn.id);
                    } else if (own && !READ_ONLY.has(type) && !/^(?:string|boolean)Param_/.test(type)) {
                        affected.add(fn.id);
                    }
                });
                if (command && !(header && waits)) affected.add(fn.id);
            };
            for (const fn of functions) if (generated.has(fn?.id)) analyze(fn, true);
            if (!affected.size) return needed;
            for (const fn of functions) {
                if (!generated.has(fn?.id) && /func_|\\u/.test(fn?.content)) analyze(fn, false);
            }

            for (const id of affected) for (const caller of callers.get(id) || []) affected.add(caller);
            for (const item of objects) {
                if (needed.has(item?.scene) || !/func_|\\u/.test(item?.script)) continue;
                inspect(item.script, (type) => {
                    if (type.startsWith('func_') && affected.has(type.slice(5))) needed.add(item.scene);
                });
            }
        } catch {
            return all;
        }
        return needed;
    };

    const keepSaved = (project) =>
        !globalThis[identityKey] &&
        Array.isArray(project?.variables) &&
        project.variables.some(
            (v) => v?.id === 'erinfo' && v.variableType === 'list' && typeof v.array?.[0]?.data === 'string',
        );
    const strip = (project, mine = null) => {
        if (keepSaved(project)) return project;
        const { objects, functions } = project || {};
        const fn = Array.isArray(functions) && functions.find((item) => item?.id === FUNCTION_ID);
        if (fn && !isFrameFunction(fn)) return project;
        const removable = (item) => (!mine || mine.drawers.has(item?.id)) && isDrawer(item);
        const drop = Array.isArray(objects) && objects.some(removable);
        const kept = drop ? objects.filter((item) => !removable(item)) : objects;

        const calls = (text) => typeof text === 'string' && /"type"\s*:\s*"func_erfpfn"/.test(text);
        const dropFunction =
            fn &&
            (!mine || mine.fn) &&
            !(kept || []).some((item) => calls(item?.script)) &&
            !functions.some((item) => item !== fn && calls(item?.content));
        if (!drop && !dropFunction) return project;
        const next = { ...project };
        if (drop) next.objects = kept;
        if (dropFunction) next.functions = functions.filter((item) => item !== fn);
        return next;
    };

    // 이전 화면 갱신용 객체를 먼저 제거해 다시 저장해도 장면마다 한 번만 추가한다.
    const addDrawers = (project) => {
        if (!Array.isArray(project?.objects) || !Array.isArray(project?.scenes)) return project;
        const base = strip(project);
        const functions = Array.isArray(base.functions) ? base.functions : [];
        const shared = functions.find((item) => item?.id === FUNCTION_ID);

        if (shared && (!isFrameFunction(shared) || essenceOf(shared.content) !== CURRENT_FUNCTION))
            return base;
        const needed = frameScenes(base);
        if (!needed.size) return base;
        const ids = new Set(base.objects.map((item) => item?.id));
        const scenes = new Set(base.scenes.map((scene) => scene?.id));

        const slots = new Map();
        for (const item of base.objects) {
            const id = item?.scene;
            if (typeof id !== 'string' || !needed.has(id) || !scenes.has(id)) continue;
            const slot = slots.get(id);
            if (!slot) slots.set(id, { first: item, last: item });
            else {
                if (!slot.service && SERVICE.test(item.id)) slot.service = item;
                slot.last = item;
            }
        }
        const packed = shared && keepSaved(base);
        for (const [id, slot] of slots) {
            if (!ids.has(PREFIX + id)) slot.frame = drawer(id);
            else if (packed && slot.service && isDrawer(slot.last)) slot.frame = slot.last;
            else slots.delete(id);
        }
        if (!slots.size) return base;
        const objects = [];
        for (const item of base.objects) {
            const slot = slots.get(item?.scene);
            if (slot && item === slot.frame) continue;
            if (slot && item === slot.service) objects.push(slot.frame);
            objects.push(item);
            if (slot && !slot.service && item === slot.first) objects.push(slot.frame);
        }
        return { ...base, objects, functions: shared ? functions : [...functions, frameFunction()] };
    };

    const boldFont = (font) => typeof font === 'string' && font.split(' ').includes('bold');
    const reprojectDrawers = (project) => {
        const objects = Array.isArray(project?.objects) ? project.objects : [];
        const current = objects.filter(isDrawer);
        const fn = Array.isArray(project?.functions) && project.functions.find(isFrameFunction);
        if (!current.length && !fn) return project;
        const next = addDrawers(project);
        if (next === project || !fn || essenceOf(fn.content) !== CURRENT_FUNCTION) return next;
        const required = next.objects.filter(isDrawer);

        if (
            !current.length ||
            required.length !== current.length ||
            !current.every((item) => essenceOf(item.script) === CURRENT_SCRIPT && boldFont(item.entity?.font))
        )
            return next;
        if (objects.every((item, i) => item?.id === next.objects[i]?.id)) return project;

        const existing = new Map(current.map((item) => [item.id, item]));
        if (!required.every((item) => existing.has(item.id))) return next;
        return { ...project, objects: next.objects.map((item) => existing.get(item?.id) || item) };
    };

    const owned = { drawers: new Set(), fn: false };

    const needsReconcile = (entry) => {
        if (
            owned.fn ||
            entry?.stateManager?.undoStack_?.length ||
            entry?.stateManager?.redoStack_?.length ||
            entry?.playground?.viewMode_ === 'picture'
        )
            return false;
        if (!entry?.variableContainer?.functions_?.[FUNCTION_ID]) return false;
        if (
            !globalThis[identityKey] &&
            typeof entry.variableContainer.getList?.('erinfo')?.array_?.[0]?.data === 'string'
        ) {
            const fn = entry.variableContainer.functions_[FUNCTION_ID];
            const objects = (entry.container?.getAllObjects?.() || []).filter(
                (item) => item?.objectType === 'textBox' && item.id === PREFIX + sceneIdOf(item),
            );
            remember({
                functions: [
                    {
                        id: fn.id,
                        type: fn.type,
                        useLocalVariables: fn.useLocalVariables,
                        localVariables: fn.localVariables,
                        content: fn.content?.stringify?.(),
                    },
                ],
                objects: objects.map((item) => item.toJSON?.() || item),
            });
            return false;
        }
        return (
            entry.container
                ?.getAllObjects?.()
                .some(
                    (item) =>
                        item?.name === NAME &&
                        item.objectType === 'textBox' &&
                        item.id === PREFIX + sceneIdOf(item),
                ) === true
        );
    };
    const remember = (project) => {
        owned.drawers.clear();

        const fn = project?.functions?.find?.((item) => item?.id === FUNCTION_ID);
        owned.fn = isFrameFunction(fn);
        if (fn && !owned.fn) return;
        for (const item of project?.objects || []) if (isDrawer(item)) owned.drawers.add(item.id);
    };
    const sceneIdOf = (item) => (typeof item?.scene === 'string' ? item.scene : item?.scene?.id);
    const ownedObject = (item) =>
        Boolean(item) &&
        owned.drawers.has(String(item.id)) &&
        item.objectType === 'textBox' &&
        item.name === NAME &&
        String(item.id) === PREFIX + String(sceneIdOf(item));
    const ownedFunctionId = (id) => owned.fn && String(id ?? '') === FUNCTION_ID;
    const stripOwned = (project, mine = owned) => strip(project, mine);

    const api = Object.freeze({
        contract: CONTRACT,
        addDrawers,
        strip,
        isDrawer,
        isFrameFunction,
        reprojectDrawers,
        stripOwned,
        remember,
        isLiveDrawer: (item) => ownedObject(item),
        isLiveFrameFunction: (item) => ownedFunctionId(item?.id),
        PREFIX,
        FUNCTION_ID,
    });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    globalThis[KEY] = api;
    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];

        const stripped = owner?.register?.({
            id: 'entryroot.a-visible-frame-strip/v1',
            immutable: true,
            savedForm: true,
            transform: (artifact) => ({ artifact: stripOwned(artifact) }),
        });
        if (
            !stripped ||
            !owner.register({
                id: 'entryroot.visible-frame/v1',
                immutable: true,
                savedForm: true,
                needsReconcile,
                transform: (artifact) => ({ artifact: addDrawers(artifact) }),
                reproject: (artifact) => {
                    const next = reprojectDrawers(artifact);
                    remember(next);
                    return { artifact: next, changed: next !== artifact };
                },
            })
        ) {
            if (stripped) owner.unregister?.('entryroot.a-visible-frame-strip/v1');
            setTimeout(register, 100);
        }
    };
    register();
})();
