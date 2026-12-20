'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.state-list-order/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;

    const GENERATED = /^(?:ers0[0-9a-z]{20,}|erstate|erinfo|erret)$/;
    const listSlot = new Map([
        ['value_of_index_from_list', 1],
        ['add_value_to_list', 1],
        ['remove_value_from_list', 1],
        ['insert_value_to_list', 1],
        ['length_of_list', 1],
        ['is_included_in_list', 1],
        ['change_value_list_index', 0],
        ['show_list', 0],
        ['hide_list', 0],
    ]);
    const isList = (item) => item?.variableType === 'list';
    const isGenerated = (item) => GENERATED.test(String(item?.id));

    const referenceCounts = (project) => {
        const counts = new Map();
        const repeated = new Map();
        const owners = new Map(
            (project.variables || [])
                .filter((item) => isList(item) && item.object && isGenerated(item))
                .map((item) => [item.id, item.object]),
        );
        const scan = (text, functionId) => {
            if (typeof text !== 'string' || !text.includes('_list')) return;

            let root;
            try {
                root = JSON.parse(text);
            } catch {
                return;
            }
            const first = root?.[0]?.[0]?.statements?.[0]?.[0];
            const selector = first?.params?.[0];
            const dispatch =
                /^ere[nv][0-9a-z]{3,}$/.test(functionId) &&
                first?.type === 'if_else' &&
                selector?.type === 'boolean_basic_operator' &&
                selector.params?.[1] === 'LESS_OR_EQUAL' &&
                selector.params?.[0]?.type === `stringParam_${functionId}p0`;
            const local = dispatch ? new Map() : null;
            const stack = [root, 16, 1];
            while (stack.length) {
                const repeat = stack.pop();
                const weight = stack.pop();
                const value = stack.pop();
                if (!value || typeof value !== 'object') continue;
                if (Array.isArray(value)) {
                    for (const child of value) stack.push(child, weight, repeat);
                    continue;
                }
                const slot = listSlot.get(value.type);
                const id = slot === undefined ? undefined : value.params?.[slot];
                if (typeof id === 'string') {
                    counts.set(id, (counts.get(id) || 0) + weight * repeat);
                    if (local) local.set(id, (local.get(id) || 0) + weight * repeat);
                }
                const branch = value.type === '_if' || value.type === 'if_else';
                if (value.params?.length) stack.push(value.params, weight, repeat);
                if (value.statements?.length) {
                    const loop = value.type === 'repeat_basic' || value.type === 'repeat_while_true';
                    const next = value.type === 'repeat_inf' ? 4 : loop ? Math.max(repeat, 2) : repeat;
                    stack.push(value.statements, branch ? Math.max(1, weight / 2) : weight, next);
                }
            }

            if (local) {
                const unique = new Set();
                for (const id of local.keys()) if (owners.has(id)) unique.add(owners.get(id));
                for (const [id, n] of local) {
                    const active = Math.min(n, 256) / (owners.has(id) ? unique.size : 1);
                    if (n > active) repeated.set(id, (repeated.get(id) || 0) + n - active);
                }
            }
        };
        for (const item of project.functions || []) scan(item?.content, item?.id);
        for (const item of project.objects || []) scan(item?.script);
        return { counts, repeated };
    };

    const placeLists = (ranked, users, counts) => {
        const groups = [];
        for (const [i, item] of users.entries()) {
            const group = { start: i, size: 1, uses: counts.get(item.id) || 0 };
            while (groups.length) {
                const prior = groups[groups.length - 1];
                if (prior.uses * group.size >= group.uses * prior.size) break;
                groups.pop();
                group.start = prior.start;
                group.size += prior.size;
                group.uses += prior.uses;
            }
            groups.push(group);
        }
        const ordered = [];
        let at = 0;
        for (const group of groups) {
            while (at < ranked.length && (group.uses === 0 || ranked[at].uses * group.size > group.uses)) {
                ordered.push(ranked[at++].item);
            }
            for (let i = group.start; i < group.start + group.size; i++) ordered.push(users[i]);
        }
        while (at < ranked.length) ordered.push(ranked[at++].item);
        return ordered;
    };

    const orderStateLists = (project) => {
        const variables = project?.variables;
        if (!Array.isArray(variables)) return project;
        const lists = variables.filter(isList);
        const generated = lists.filter(isGenerated);
        if (generated.length < 2) return project;
        const { counts, repeated } = referenceCounts(project);
        const ranked = generated
            .map((item, index) => ({ item, index, uses: counts.get(item.id) || 0 }))
            .sort((a, b) => b.uses - a.uses || a.index - b.index);
        const order = placeLists(
            ranked,
            lists.filter((item) => !isGenerated(item)),
            counts,
        );

        if (repeated.size) {
            const score = (row) => row.uses - (repeated.get(row.item.id) || 0);
            ranked.sort((a, b) => score(b) - score(a));
            let i = 0;
            for (let j = 0; j < order.length; j++) if (isGenerated(order[j])) order[j] = ranked[i++].item;
        }

        let next = 0;
        const result = variables.map((item) => (isList(item) ? order[next++] : item));
        return result.every((item, index) => item === variables[index])
            ? project
            : { ...project, variables: result };
    };

    const api = Object.freeze({ contract: CONTRACT, orderStateLists });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    globalThis[KEY] = api;
    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];

        if (
            !owner?.register?.({
                id: 'entryroot.state-list-order/v1',
                immutable: true,
                savedForm: true,
                transform: (artifact) => ({ artifact: orderStateLists(artifact) }),
            })
        ) {
            setTimeout(register, 100);
        }
    };
    register();
})();
