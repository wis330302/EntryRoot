'use strict';

(() => {
    const JSON = globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.ownJSON ?? globalThis.JSON;

    const ID = 'entryroot.native-value-inline/v1';
    const MARKER = ID;
    const MAX_EXPRESSION_BLOCKS = 64;
    const KEY = Symbol.for(ID);
    if (globalThis[KEY]) return;
    const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
    if (owner?.contract !== 'entryroot.artifact-compiler/1') return;

    const PURE = new Set([
        'number',
        'text',
        'calc_basic',
        'calc_operation',
        'quotient_and_mod',
        'value_of_index_from_list',
        'get_variable',
    ]);
    const DEFAULTS = Object.freeze({
        x: 0,
        y: 0,
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const PASSIVE_FIELDS = new Set([
        'id',
        'type',
        'params',
        'statements',
        ...Object.keys(DEFAULTS),
        'extensions',
    ]);
    let lastEvent = null;
    const isBlock = (v) =>
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        typeof v.type === 'string' &&
        typeof v.id === 'string';
    const emptyStatements = (v) =>
        !Object.hasOwn(v, 'statements') || (Array.isArray(v.statements) && v.statements.length === 0);
    const plainBlock = (v) =>
        isBlock(v) &&
        emptyStatements(v) &&
        !Object.hasOwn(v, 'comment') &&
        !Object.hasOwn(v, '_backupParams') &&
        Object.keys(v).every((key) => PASSIVE_FIELDS.has(key)) &&
        (!Object.hasOwn(v, 'extensions') || (Array.isArray(v.extensions) && v.extensions.length === 0));
    const expressionFits = (root) => {
        let remaining = MAX_EXPRESSION_BLOCKS;
        const pending = [root];
        while (pending.length) {
            const block = pending.pop();
            if (!isBlock(block) || --remaining < 0) return false;
            for (const value of block.params || []) {
                if (value && typeof value === 'object') pending.push(value);
            }
        }
        return true;
    };
    const pure = (v, params, uses, order) => {
        if (!plainBlock(v) || !Array.isArray(v.params)) return false;
        if (v.type.startsWith('stringParam_')) {
            if (v.params.length) return false;
            if (params === null) return true;
            const index = params.indexOf(v.type);
            if (index < 0 || uses[index] !== 0) return false;
            uses[index] = 1;
            order.push(index);
            return true;
        }

        if (params === null && v.type === 'get_func_variable') return true;
        if (!PURE.has(v.type)) return false;
        if (v.type === 'calc_basic' && !['PLUS', 'MINUS', 'MULTI', 'DIVIDE'].includes(v.params[1]))
            return false;
        if (
            v.type === 'calc_operation' &&
            !['floor', 'ceil', 'round', 'abs', 'sqrt', 'sin', 'cos', 'tan'].includes(v.params[3])
        )
            return false;
        if (v.type === 'quotient_and_mod' && !['MOD', 'QUOTIENT'].includes(v.params[5])) return false;
        for (const child of v.params) {
            if (child && typeof child === 'object' && (!isBlock(child) || !pure(child, params, uses, order)))
                return false;
        }
        return true;
    };
    const formalParams = (field) => {
        if (!field || field.type !== 'function_field_label' || !Array.isArray(field.params)) return null;
        const names = [];
        let current = field.params[1];
        while (current && names.length < 24) {
            if (
                current.type !== 'function_field_string' ||
                !Array.isArray(current.params) ||
                current.params.length !== 2
            )
                return null;
            const [param, next] = current.params;
            if (!param || !/^stringParam_[a-z0-9]+$/.test(param.type) || names.includes(param.type))
                return null;
            names.push(param.type);
            current = next;
        }
        return current ? null : names;
    };
    const definitions = (project) => {
        const found = new Map();
        if (!Array.isArray(project.functions)) return found;
        for (const fn of project.functions) {
            if (!fn || typeof fn.id !== 'string' || fn.type !== 'value' || typeof fn.content !== 'string')
                continue;
            let graph;
            try {
                graph = JSON.parse(fn.content);
            } catch {
                continue;
            }
            if (
                !Array.isArray(graph) ||
                graph.length !== 1 ||
                !Array.isArray(graph[0]) ||
                graph[0].length !== 1
            )
                continue;
            const head = graph[0][0];
            if (
                !head ||
                head.type !== 'function_create_value' ||
                !Array.isArray(head.params) ||
                head.params.length !== 4
            )
                continue;
            const statements = head.statements;

            if (
                !Array.isArray(statements) ||
                statements.length !== 1 ||
                !Array.isArray(statements[0]) ||
                statements[0].length !== 1 ||
                statements[0][0]?.type !== 'wait_until_true' ||
                !plainBlock(statements[0][0]) ||
                statements[0][0]?.params?.length !== 2 ||
                statements[0][0].params[1] !== null ||
                statements[0][0].params[0]?.type !== 'True' ||
                !plainBlock(statements[0][0].params[0])
            )
                continue;
            const names = formalParams(head.params[0]);
            if (!names || !plainBlock(head.params[3]) || !expressionFits(head.params[3])) continue;
            const uses = names.map(() => 0);
            const order = [];

            if (
                !pure(head.params[3], names, uses, order) ||
                uses.some((count) => count !== 1) ||
                order.some((index, position) => index !== position)
            )
                continue;
            found.set(`func_${fn.id}`, { expression: head.params[3], names });
        }
        return found;
    };
    const build = (call, def) => {
        if (
            !isBlock(call) ||
            !emptyStatements(call) ||
            Object.hasOwn(call, 'comment') ||
            (Object.hasOwn(call, 'extensions') &&
                (!Array.isArray(call.extensions) || call.extensions.length !== 0)) ||
            !Array.isArray(call.params) ||
            call.params.length !== def.names.length
        )
            return null;
        if (!call.params.every((arg) => pure(arg, null, null))) return null;
        const position = new Map(def.names.map((name, i) => [name, i]));
        const copy = (v, root = false) => {
            if (Array.isArray(v)) return v.map((item) => copy(item));
            if (!v || typeof v !== 'object') return v;
            if (position.has(v.type)) return call.params[position.get(v.type)];
            if (!isBlock(v)) return v;
            return {
                ...v,
                id: root ? call.id : `eri_${call.id}_${v.id}`,
                params: v.params.map((item) => copy(item)),
            };
        };
        const result = copy(def.expression, true);

        for (const [key, value] of Object.entries(call)) {
            if (key !== 'type' && key !== 'params' && key !== 'statements' && key !== '_backupParams')
                result[key] = value;
        }
        return result;
    };
    const walk = (value, rewrite) => {
        if (Array.isArray(value)) {
            let next = value;
            for (let i = 0; i < value.length; i++) {
                const child = walk(value[i], rewrite);
                if (child === value[i]) continue;
                if (next === value) next = value.slice();
                next[i] = child;
            }
            return next;
        }
        if (!isBlock(value)) return value;
        const replacement = rewrite(value);
        if (replacement !== value) return replacement;
        let next = value;
        for (const key of ['params', 'statements']) {
            if (!Array.isArray(value[key])) continue;
            const child = walk(value[key], rewrite);
            if (child === value[key]) continue;
            if (next === value) next = { ...value };
            next[key] = child;
        }
        return next;
    };
    const rewriteProject = (project, rewrite, hint) => {
        if (!project || typeof project !== 'object') return project;
        let result = project;
        for (const [collection, field] of [
            ['objects', 'script'],
            ['functions', 'content'],
        ]) {
            if (!Array.isArray(project[collection])) continue;
            let models = project[collection];
            for (let i = 0; i < models.length; i++) {
                const model = models[i];
                const source = model?.[field];
                if (typeof source !== 'string' || !source.includes(hint)) continue;
                let graph;
                try {
                    graph = JSON.parse(source);
                } catch {
                    continue;
                }
                if (!Array.isArray(graph)) continue;
                const next = walk(graph, rewrite);
                if (next === graph) continue;
                if (result === project) result = { ...project };
                if (models === project[collection]) models = project[collection].slice();
                models[i] = { ...model, [field]: JSON.stringify(next) };
                result[collection] = models;
            }
        }
        return result;
    };
    const normalized = (v) => {
        if (Array.isArray(v)) return v.map(normalized);
        if (!v || typeof v !== 'object') return v;
        const result = {};
        for (const [key, value] of Object.entries(v)) {
            if (
                key === '_backupParams' ||
                (Object.hasOwn(DEFAULTS, key) && value === DEFAULTS[key]) ||
                (key === 'extensions' && Array.isArray(value) && value.length === 0)
            )
                continue;
            result[key] = normalized(value);
        }
        return result;
    };
    const outerFields = (v) => {
        const result = { ...v };
        delete result.type;
        delete result.params;
        delete result.statements;
        delete result._backupParams;
        return normalized(result);
    };
    const specification = {
        id: ID,
        immutable: true,
        savedForm: true,
        transform(project) {
            return { artifact: project, detail: { inlined: 0 } };
        },
        reproject(project) {
            const defs = definitions(project);
            const stats = { restored: 0, edited: 0 };
            const artifact = rewriteProject(
                project,
                (node) => {
                    const backup = node._backupParams;
                    if (!Array.isArray(backup) || backup.length !== 2 || backup[0] !== MARKER) return node;
                    const original = backup[1];
                    const def = isBlock(original) && defs.get(original.type);
                    const expected = def && build(original, def);
                    if (
                        expected &&
                        JSON.stringify(normalized(node)) === JSON.stringify(normalized(expected)) &&
                        JSON.stringify(outerFields(node)) === JSON.stringify(outerFields(original))
                    ) {
                        stats.restored++;
                        return original;
                    }
                    stats.edited++;
                    const current = { ...node };
                    delete current._backupParams;
                    return current;
                },
                MARKER,
            );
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
