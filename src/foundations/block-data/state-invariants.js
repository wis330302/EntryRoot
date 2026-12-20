'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.state-invariants/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;

    const GENERATED_STATE = /^(?:ers0[a-z]?[0-9a-f]{24}[0-9a-z]*|erstate|erinfo|erret)$/;
    const OWN_LIST = /^ers0r([0-9a-f]{24})([0-9a-f]{24})[0-9a-z]{4}$/;
    const WORKER = /^ers0g[0-9a-f]{48}(?:[0-9a-z]{4}|access[0-9]+)$/;
    const OWNER_PARAM = /^stringParam_.+p0$/;
    const FREE_TEXT_BLOCKS = new Set(['text', 'number', 'angle', 'function_field_label']);
    const isBlock = (value) =>
        value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string';
    const parse = (text) => {
        if (typeof text !== 'string') return text ?? null;
        try {
            return JSON.parse(text);
        } catch {
            return null;
        }
    };
    const isFreeText = (type, index) =>
        FREE_TEXT_BLOCKS.has(type) || globalThis.Entry?.block?.[type]?.params?.[index]?.type === 'TextInput';
    const ownerLiteral = (param) => {
        if (!isBlock(param)) return { kind: 'unknown' };
        if (OWNER_PARAM.test(param.type)) return { kind: 'inherit' };
        if (!['text', 'number'].includes(param.type)) return { kind: 'unknown' };
        const value = Number(param.params?.[0]);
        return Number.isSafeInteger(value) && value >= 0 ? { kind: 'owner', value } : { kind: 'unknown' };
    };

    const ownerBranch = (block) => {
        if (block.type !== 'if_else') return null;
        const test = block.params?.[0];
        if (
            !isBlock(test) ||
            test.type !== 'boolean_basic_operator' ||
            test.params?.[1] !== 'LESS_OR_EQUAL' ||
            !OWNER_PARAM.test(String(test.params?.[0]?.type || '')) ||
            test.params?.[2]?.type !== 'text'
        )
            return null;
        const limit = Number(test.params[2].params?.[0]);
        return Number.isInteger(limit) ? limit : null;
    };

    const checkInvariants = (project) => {
        const objects = Array.isArray(project?.objects) ? project.objects : [];
        const functions = new Map(
            (Array.isArray(project?.functions) ? project.functions : []).map((item) => [
                String(item.id),
                item,
            ]),
        );
        const variables = new Map(
            (Array.isArray(project?.variables) ? project.variables : []).map((item) => [
                String(item.id),
                item,
            ]),
        );

        const known = new Set([
            ...objects.map((object) => String(object.id)),
            ...variables.keys(),
            ...(project?.messages || []).map((item) => String(item.id)),
            ...[...functions.values()].flatMap((item) =>
                (item.localVariables || []).map((local) => String(local.id)),
            ),
        ]);
        const objectIds = new Set(objects.map((object) => String(object.id)));
        const parsed = new Map();
        const contentOf = (id) => {
            if (!parsed.has(id)) parsed.set(id, parse(functions.get(id)?.content));
            return parsed.get(id);
        };
        const violations = new Map();
        const note = (kind, detail) => {
            const key = `${kind}:${JSON.stringify(detail)}`;
            if (!violations.has(key)) violations.set(key, { kind, ...detail });
        };
        let unknownOwnerCalls = 0;

        for (const object of objects) {
            const objectId = String(object.id);
            const tokens = new Map();
            const visited = new Set();

            const walk = (value, where, owner, lo, hi, site) => {
                if (Array.isArray(value)) {
                    value.forEach((item) => walk(item, where, owner, lo, hi, site));
                    return;
                }
                if (!isBlock(value)) return;
                const limit = owner === null ? null : ownerBranch(value);
                if (limit !== null) {
                    walk(value.params, where, owner, lo, hi, site);
                    if (owner <= limit)
                        walk(value.statements?.[0], where, owner, lo, Math.min(hi, limit), site);
                    else walk(value.statements?.[1], where, owner, Math.max(lo, limit + 1), hi, site);
                    return;
                }
                if (value.type.startsWith('func_')) {
                    const id = value.type.slice(5);
                    if (!functions.has(id))
                        note('missing-function', { object: objectId, function: id, where, site });
                    else {
                        let next = null;
                        if (WORKER.test(id)) {
                            const literal = ownerLiteral(value.params?.[0]);
                            if (literal.kind === 'owner') next = literal.value;
                            else if (literal.kind === 'inherit' && owner !== null) next = owner;
                            else {
                                unknownOwnerCalls += 1;
                                next = undefined;

                                if (
                                    !/^ers0/.test(String(where)) &&
                                    literal.kind === 'unknown' &&
                                    !isBlock(value.params?.[0])
                                ) {
                                    note('owner-unknown', { object: objectId, function: id, where, site });
                                }
                            }
                        }
                        const key = `${id}:${next}`;
                        if (next !== undefined && !visited.has(key)) {
                            visited.add(key);
                            walk(
                                contentOf(id),
                                id,
                                next,
                                0,
                                Number.MAX_SAFE_INTEGER,
                                /^ers0/.test(id) ? site : id,
                            );
                        }
                    }
                }
                (value.params || []).forEach((param, index) => {
                    if (
                        typeof param !== 'string' ||
                        !GENERATED_STATE.test(param) ||
                        isFreeText(value.type, index)
                    )
                        return;
                    if (!known.has(param)) {
                        note('missing-state', { object: objectId, state: param, where, site });
                        return;
                    }
                    const own = OWN_LIST.exec(param);
                    if (!own) return;
                    const holder = String(variables.get(param)?.object ?? '');
                    if (holder !== objectId)
                        note('foreign-state', { object: objectId, state: param, holder, where, site });
                    const seen = tokens.get(own[1]);
                    if (seen && seen !== own[2])
                        note('binding-ambiguous', { object: objectId, prefix: own[1], site });
                    tokens.set(own[1], own[2]);
                });
                walk(value.params, where, owner, lo, hi, site);
                walk(value.statements, where, owner, lo, hi, site);
            };
            walk(parse(object.script), objectId, null, 0, Number.MAX_SAFE_INTEGER, objectId);
        }
        const orphans = [...variables.values()]
            .filter(
                (item) =>
                    OWN_LIST.test(String(item.id)) && item.object && !objectIds.has(String(item.object)),
            )
            .map((item) => String(item.id));
        const list = [...violations.values()];
        return { ok: list.length === 0, violations: list, orphanOwnLists: orphans, unknownOwnerCalls };
    };

    const api = Object.freeze({ contract: CONTRACT, checkInvariants });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;
    globalThis[KEY] = api;
})();
