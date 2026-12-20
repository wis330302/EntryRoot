'use strict';

(() => {
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;

    const ID = 'entryroot.native-value-fold/v1';
    const KEY = Symbol.for(ID);
    if (globalThis[KEY]) return;
    const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    if (owner?.contract !== 'entryroot.artifact-compiler/1') return;

    const MAX_ABS = 1000000;
    const MARKER = ID;
    const PASSIVE_FIELDS = new Set([
        'id',
        'type',
        'params',
        'statements',
        'x',
        'y',
        'movable',
        'deletable',
        'emphasized',
        'readOnly',
        'copyable',
        'assemble',
        'extensions',
    ]);
    let lastEvent = null;
    const isBlock = (value) =>
        value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string';
    const emptyStatements = (node) =>
        !Object.hasOwn(node, 'statements') ||
        (Array.isArray(node.statements) && node.statements.length === 0);
    const cleanNode = (node) =>
        !Object.hasOwn(node, '_backupParams') &&
        !Object.hasOwn(node, 'comment') &&
        emptyStatements(node) &&
        (!Object.hasOwn(node, 'extensions') ||
            (Array.isArray(node.extensions) && node.extensions.length === 0)) &&
        Object.keys(node).every((key) => PASSIVE_FIELDS.has(key));
    const integer = (value) => {
        if (typeof value !== 'string' && typeof value !== 'number') return null;
        const raw = String(value);
        if (!/^-?(?:0|[1-9][0-9]*)$/.test(raw) || raw === '-0') return null;
        const result = Number(raw);
        return Number.isSafeInteger(result) && Math.abs(result) <= MAX_ABS ? result : null;
    };
    const literal = (node, budget = { remaining: 64 }) => {
        if (!isBlock(node) || !cleanNode(node) || --budget.remaining < 0) return null;
        if (node.type === 'number') {
            return Array.isArray(node.params) && node.params.length === 1 ? integer(node.params[0]) : null;
        }
        if (node.type !== 'calc_basic' || !Array.isArray(node.params) || node.params.length !== 3)
            return null;
        const [leftNode, operator, rightNode] = node.params;
        if (!['PLUS', 'MINUS', 'MULTI'].includes(operator)) return null;
        const left = literal(leftNode, budget);
        const right = literal(rightNode, budget);
        if (left === null || right === null) return null;
        const result =
            operator === 'PLUS' ? left + right : operator === 'MINUS' ? left - right : left * right;
        return Number.isSafeInteger(result) && Math.abs(result) <= MAX_ABS ? result : null;
    };
    const leaves = (node, output = []) => {
        if (node.type === 'number') output.push(node);
        else {
            leaves(node.params[0], output);
            leaves(node.params[2], output);
        }
        return output;
    };
    const sameOuterFields = (current, original) => {
        const keys = new Set([...Object.keys(current), ...Object.keys(original)]);
        for (const key of keys) {
            if (key === 'params' || key === '_backupParams') continue;
            if (JSON.stringify(current[key]) !== JSON.stringify(original[key])) return false;
        }
        return true;
    };
    const pristineFoldNumber = (node, id, value) => {
        if (
            !isBlock(node) ||
            !cleanNode(node) ||
            node.type !== 'number' ||
            node.id !== id ||
            !Array.isArray(node.params) ||
            node.params.length !== 1 ||
            String(node.params[0]) !== value
        )
            return false;

        const defaults = {
            x: 0,
            y: 0,
            movable: null,
            deletable: 1,
            emphasized: false,
            readOnly: null,
            copyable: true,
            assemble: true,
        };
        return Object.entries(defaults).every(
            ([key, expected]) => !Object.hasOwn(node, key) || node[key] === expected,
        );
    };
    const walk = (value, rewrite, stats) => {
        if (Array.isArray(value)) {
            let result = value;
            for (let i = 0; i < value.length; i++) {
                const next = walk(value[i], rewrite, stats);
                if (next !== value[i]) {
                    if (result === value) result = value.slice();
                    result[i] = next;
                }
            }
            return result;
        }
        if (!isBlock(value)) return value;
        const replacement = rewrite(value, stats);
        if (replacement !== value) return replacement;
        let result = value;
        for (const key of ['params', 'statements']) {
            if (!Array.isArray(value[key])) continue;
            const next = walk(value[key], rewrite, stats);
            if (next !== value[key]) {
                if (result === value) result = { ...value };
                result[key] = next;
            }
        }
        return result;
    };
    const restore = (node, stats) => {
        if (
            !Array.isArray(node._backupParams) ||
            node._backupParams.length !== 3 ||
            node._backupParams[0] !== MARKER
        ) {
            return node;
        }
        const [, expected, original] = node._backupParams;
        if (
            !isBlock(original) ||
            original.type !== 'calc_basic' ||
            original.id !== node.id ||
            integer(expected) === null ||
            literal(original) !== integer(expected)
        ) {
            return node;
        }
        const originalLeaves = leaves(original);
        if (
            node.type === 'calc_basic' &&
            Array.isArray(node.params) &&
            node.params.length === 3 &&
            node.params[1] === 'PLUS' &&
            emptyStatements(node) &&
            sameOuterFields(node, original) &&
            pristineFoldNumber(node.params[0], originalLeaves[0]?.id, expected) &&
            pristineFoldNumber(node.params[2], originalLeaves[1]?.id, '0')
        ) {
            stats.restored += 1;
            return original;
        }

        stats.edited += 1;
        const next = { ...node };
        delete next._backupParams;
        return next;
    };
    const rewriteProject = (project, rewrite, stats, hint) => {
        if (!project || typeof project !== 'object') return project;
        let result = project;
        for (const [collection, fieldName] of [
            ['objects', 'script'],
            ['functions', 'content'],
        ]) {
            if (!Array.isArray(project[collection])) continue;
            let models = project[collection];
            for (let i = 0; i < models.length; i++) {
                const model = models[i];
                if (!model || typeof model !== 'object') continue;
                const source = model[fieldName];
                if (typeof source !== 'string' && !Array.isArray(source)) continue;
                if (typeof source === 'string' && !source.includes(hint)) continue;
                let graph;
                try {
                    graph = typeof source === 'string' ? JSON.parse(source) : source;
                } catch {
                    continue;
                }
                if (!Array.isArray(graph)) continue;
                const next = walk(graph, rewrite, stats);
                const output =
                    next === graph ? source : typeof source === 'string' ? JSON.stringify(next) : next;
                if (output === source) continue;
                if (result === project) result = { ...project };
                if (models === project[collection]) models = project[collection].slice();
                models[i] = { ...model, [fieldName]: output };
                result[collection] = models;
            }
        }
        return result;
    };
    const specification = {
        id: ID,
        immutable: true,
        savedForm: true,
        transform(project) {
            return { artifact: project, detail: { folded: 0 } };
        },
        reproject(project) {
            const stats = { restored: 0, edited: 0 };
            const artifact = rewriteProject(project, restore, stats, MARKER);
            return { artifact, changed: artifact !== project, detail: stats };
        },
        report(event) {
            lastEvent = event;
        },
    };
    let attempts = 0;
    const register = () => {
        if (owner.register(specification)) {
            Object.defineProperty(globalThis, KEY, {
                value: Object.freeze({ facts: () => Object.freeze({ installed: true, lastEvent }) }),
            });
        } else if (attempts++ < 600) {
            setTimeout(register, 100);
        }
    };
    register();
})();
