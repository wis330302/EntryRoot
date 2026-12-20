'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.reference-integrity/1';
    const KEY = Symbol.for(CONTRACT);
    if (typeof window !== 'undefined' && globalThis[KEY]?.contract === CONTRACT) return;

    const GENERATED_STATE =
        /^(?:ers0[a-z]?[0-9a-f]{24}[0-9a-z]*|ersfc[0-9a-f]{20}(?:counter|flow|credit|remaining|prepared|applied|start[xyrd]|target[xyrd])|erstate|erret)$/;
    const EDITOR_FLOW = /^entryroot_flow_[0-9a-f]{24}_[a-z][a-z0-9_]*$/;
    const EDITOR_FIELD = /^entryroot_[a-z][a-z0-9_]{0,31}$/;

    const OWN_LIST = /^ers0r[0-9a-f]{24}([0-9a-f]{24})[0-9a-z]{4}$/;

    const FREE_TEXT_BLOCKS = new Set(['text', 'number', 'angle', 'function_field_label']);
    const isFreeText = (type, index) =>
        FREE_TEXT_BLOCKS.has(type) || globalThis.Entry?.block?.[type]?.params?.[index]?.type === 'TextInput';

    const TABLE_BLOCKS = new Set([
        'append_row_to_table',
        'insert_row_to_table',
        'delete_row_from_table',
        'set_value_from_table',
        'save_current_table',
        'get_table_count',
        'get_value_from_table',
        'get_value_from_last_row',
        'calc_values_from_table',
        'open_table',
        'open_table_wait',
        'open_table_chart',
        'get_coefficient',
        'set_value_from_cell',
        'get_value_from_cell',
        'get_value_v_lookup',
    ]);
    const isTableInput = (type, index) => {
        const block = globalThis.Entry?.block?.[type];
        if (block?.params?.[index]?.menuName === 'tables') return true;
        if (Number.isInteger(block?.paramsKeyMap?.MATRIX)) return block.paramsKeyMap.MATRIX === index;
        return index === 0 && TABLE_BLOCKS.has(type);
    };
    const isBlock = (value) =>
        value && typeof value === 'object' && !Array.isArray(value) && typeof value.type === 'string';
    const parse = (text) => {
        try {
            return JSON.parse(text);
        } catch {
            return null;
        }
    };

    const localsOf = (functions) =>
        functions.flatMap((item) => (item.localVariables || []).map((local) => String(local.id)));

    const walkBlocks = (value, visit) => {
        if (Array.isArray(value)) {
            value.forEach((item) => walkBlocks(item, visit));
            return;
        }
        if (!isBlock(value)) return;
        visit(value);
        walkBlocks(value.params, visit);
        walkBlocks(value.statements, visit);
    };

    // 일반 문자열과 리소스 식별자가 일치할 수 있으므로 참조 입력을 구분해 검사한다.
    const checkReferences = (project) => {
        const functions = Array.isArray(project?.functions) ? project.functions : [];
        const tables = new Set(
            (Array.isArray(project?.tables) ? project.tables : []).map((item) => String(item?.id)),
        );
        const known = new Set([
            ...functions.map((item) => String(item.id)),
            ...localsOf(functions),
            ...(project?.variables || []).map((item) => String(item.id)),
            ...(project?.messages || []).map((item) => String(item.id)),
            ...(project?.objects || []).map((item) => String(item.id)),
        ]);
        const functionIds = new Set(functions.map((item) => String(item.id)));
        const owners = new Set(
            (project?.variables || []).map((item) => OWN_LIST.exec(String(item.id))?.[1]).filter(Boolean),
        );

        const leftovers = new Set();
        const isLeftover = (id, inFunction) => {
            const owner = OWN_LIST.exec(id)?.[1];
            return inFunction && owner !== undefined && !owners.has(owner);
        };
        const found = new Map();
        const note = (kind, id, where) => {
            const key = `${kind}:${id}`;
            const entry = found.get(key) || { kind, id, count: 0, where: new Set() };
            entry.count += 1;
            entry.where.add(where);
            found.set(key, entry);
        };
        const scan = (text, where, inFunction) => {
            const tree = typeof text === 'string' ? parse(text) : text;
            if (!tree) {
                if (text) note('unreadable', where, where);
                return;
            }
            walkBlocks(tree, (block) => {
                if (EDITOR_FLOW.test(block.type)) note('editor', block.type, where);
                if (block.type === 'coordinate_object') {
                    const index = globalThis.Entry?.block?.coordinate_object?.paramsKeyMap?.COORDINATE ?? 3;
                    const field = block.params?.[index];
                    if (typeof field === 'string' && EDITOR_FIELD.test(field)) note('editor', field, where);
                }
                if (block.type.startsWith('func_') && !functionIds.has(block.type.slice(5)))
                    note('function', block.type.slice(5), where);
                (block.params || []).forEach((param, index) => {
                    if (
                        typeof param !== 'string' ||
                        !GENERATED_STATE.test(param) ||
                        isFreeText(block.type, index)
                    )
                        return;
                    if (isTableInput(block.type, index)) {
                        if (!tables.has(param)) note('state', param, where);
                        return;
                    }
                    if (known.has(param)) return;
                    if (isLeftover(param, inFunction)) leftovers.add(param);
                    else note('state', param, where);
                });
            });
        };
        for (const object of project?.objects || []) scan(object.script, String(object.id), false);
        for (const item of functions) scan(item.content, String(item.id), true);
        const problems = [...found.values()]
            .map((item) => ({ ...item, where: [...item.where].slice(0, 8) }))
            .sort((a, b) => (a.kind === b.kind ? b.count - a.count : a.kind.localeCompare(b.kind)));
        return { ok: problems.length === 0, problems, leftovers: leftovers.size };
    };

    const api = Object.freeze({ contract: CONTRACT, checkReferences });
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    const summary = { last: null };
    let lastNotice = { text: '', at: 0 };

    const onSaved = (artifact, mode = 'save') => {
        const outcome = checkReferences(artifact);
        summary.last = {
            ok: outcome.ok,
            problems: outcome.problems.length,
            leftovers: outcome.leftovers,
            sample: outcome.problems.slice(0, 5),
        };
        if (outcome.ok) return outcome;

        const text =
            mode + '|' + outcome.problems.map((item) => `${item.kind}:${item.id}:${item.count}`).join('|');
        const now = Date.now();
        if (text === lastNotice.text && now - lastNotice.at < 30000) return outcome;
        lastNotice = { text, at: now };
        const calls = outcome.problems
            .filter((item) => item.kind === 'function')
            .reduce((sum, item) => sum + item.count, 0);
        const remaining = outcome.problems
            .filter((item) => item.kind === 'editor')
            .reduce((sum, item) => sum + item.count, 0);
        const detail = remaining
            ? `순정 블록으로 변환되지 않은 곳이 ${remaining}개 있습니다.`
            : calls
              ? `존재하지 않는 함수를 ${calls}곳에서 호출합니다.`
              : '작품 안의 블록이나 참조를 읽을 수 없습니다.';
        const title = mode === 'backup' ? '자동 복구본을 확인해 주세요' : '저장한 작품을 확인해 주세요';
        globalThis.Entry?.toast?.alert?.(
            title,
            detail + ' 편집기를 닫기 전에 별도 파일로 저장하고 사본을 다시 열어 확인해 주세요.',
            true,
        );
        return outcome;
    };
    globalThis[KEY] = Object.freeze({ ...api, onSaved, diagnostics: () => ({ ...summary }) });
    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !owner?.register?.({
                id: 'entryroot.reference-integrity/v1',
                immutable: true,
                savedForm: true,
                transform: (artifact) => ({ artifact }),
                finalCheck: onSaved,
            })
        ) {
            setTimeout(register, 100);
        }
    };
    register();
})();
