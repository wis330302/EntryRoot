'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('tool-actions', (bindings) => {
    const {
        capture,
        pluginMenu,
        currentPresentationPlans,
        hiddenObject,
        internalFunctionModel,
        internalStateModel,
        internalMessageModel,
    } = bindings;
    const internal = {
        objects: hiddenObject,
        functions: internalFunctionModel,
        variables: internalStateModel,
        lists: internalStateModel,
        messages: internalMessageModel,
    };
    const toolCounts = ['objects', 'scenes', 'functions', 'variables', 'lists', 'messages'];
    const toolProperties = new Map([
        ['x', ['getX', 'objectUpdatePosX']],
        ['y', ['getY', 'objectUpdatePosY']],
        ['rotation', ['getRotation', 'objectUpdateRotationValue']],
        ['direction', ['getDirection', 'objectUpdateDirectionValue']],
        ['size', ['getSize', 'objectUpdateSize']],
    ]);

    const readToolFacts = (names) => {
        if (
            !Array.isArray(names) ||
            names.length > toolCounts.length + toolProperties.size ||
            !names.every((key) => toolCounts.includes(key) || toolProperties.has(key))
        )
            return null;
        const captured = capture('presentation');
        if (captured.status !== 'CAPTURED') return null;
        const identity = captured.projectIdentity;
        const menu = pluginMenu();
        const plans = currentPresentationPlans(menu);
        const selected = identity.container.selectedObject;
        const object =
            selected &&
            identity.objects.some(([, item]) => item === selected) &&
            !hiddenObject(menu, selected, plans)
                ? selected
                : null;
        const facts = {};
        for (const key of new Set(names)) {
            if (toolCounts.includes(key)) {
                const hidden = internal[key];
                facts[key] = hidden
                    ? identity[key].reduce(
                          (count, [, item]) => count + (hidden(menu, item, plans) ? 0 : 1),
                          0,
                      )
                    : identity[key].length;
            } else if (object) {
                try {
                    const value = object.entity?.[toolProperties.get(key)[0]]?.();
                    if (Number.isFinite(value)) facts[key] = value;
                } catch {
                    /* 선택이 바뀌면 해당 항목만 비운다. */
                }
            }
        }
        return { facts, object };
    };

    const editToolTarget = (object, target) => {
        const Entry = globalThis.Entry;
        if (
            !object?.id ||
            !object.entity ||
            object.entity.isClone ||
            !toolProperties.has(target) ||
            !Entry.objectEditable ||
            object.getLock?.() !== false ||
            Entry.Func?.isEdit ||
            (Entry.playground?.object && Entry.playground.object !== object) ||
            Entry.container.getObject?.(object.id) !== object ||
            typeof object.setInputBlurred !== 'function' ||
            typeof object.updateCoordinateView !== 'function' ||
            typeof Entry.stage?.updateObject !== 'function'
        )
            return false;
        const manager = Entry.stateManager;
        const name = toolProperties.get(target)[1];
        const type = Entry.STATIC.COMMAND_TYPES[name];
        const command = Entry.Command[type];
        if (
            manager.isIgnoring?.() !== false ||
            manager.isRestoring?.() !== false ||
            manager._isRedoing ||
            typeof manager.addCommand !== 'function' ||
            !Number.isInteger(type) ||
            !command ||
            command.undo !== name ||
            command.skipUndoStack ||
            typeof command.state !== 'function' ||
            typeof command.do !== 'function' ||
            (!Entry.doCommandAll && Object.values(Entry.STATIC.COMMAND_TYPES_NOT_ALWAYS || {}).includes(type))
        )
            return false;
        if (target === 'rotation' && object.getRotateMethod?.() !== 'free') return false;

        if (target === 'direction' && !['none', 'free'].includes(object.getRotateMethod?.())) return false;
        return true;
    };

    const prepareToolEdit = (names, target) => {
        const source = readToolFacts(names);
        const object = source?.object;
        if (!editToolTarget(object, target) || !Number.isFinite(source.facts[target])) return null;
        if (target === 'size' && source.facts.size < 1) return null;
        const before = source.facts;
        const entity = object.entity;
        const manager = globalThis.Entry.stateManager;
        const name = toolProperties.get(target)[1];
        const top = manager.undoStack_.at(-1);
        const commit = (value) => {
            const next = readToolFacts(names);
            if (
                !next ||
                next.object !== object ||
                entity !== object.entity ||
                !editToolTarget(object, target) ||
                globalThis.Entry.stateManager !== manager ||
                manager.undoStack_.at(-1) !== top ||
                names.some((key) => before[key] !== next.facts[key]) ||
                !Number.isFinite(value) ||
                Math.abs(value) > 1000000 ||
                value === before[target] ||
                (target === 'size' && (value < 1 || value > 10000)) ||
                (['rotation', 'direction'].includes(target) && (value < 0 || value >= 360))
            )
                return 'STALE';
            const Entry = globalThis.Entry;

            try {
                Entry.do(name, object.id, value);
                const actual = entity[toolProperties.get(target)[0]]();
                if (
                    manager.undoStack_.at(-1)?.message === Entry.STATIC.COMMAND_TYPES[name] &&
                    manager.undoStack_.at(-1) !== top &&
                    Math.abs(value - actual) < 1e-7
                )
                    return 'APPLIED';
            } catch {}
            return 'CHECK_RESULT';
        };
        return { facts: { ...before }, commit };
    };
    return { readToolFacts, prepareToolEdit };
});
