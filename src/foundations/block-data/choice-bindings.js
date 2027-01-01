'use strict';

(() => {
    const key = Symbol.for('entryroot.choice-bindings/1');
    if (globalThis[key]) return;
    const claim = (plan, capability, binding) => {
        if (!capability) return null;
        const list = plan.provides.filter(
            (item) => item.capability === capability && item.binding === binding,
        );
        return list.length === 1 ? list[0] : null;
    };
    const own = (provider) =>
        provider &&
        (provider.index === undefined || Number.isInteger(provider.index)) &&
        /^ers0r[0-9a-f]{24}[0-9a-z]{4}$/.test(String(provider.entryId))
            ? {
                  prefix: provider.entryId.slice(5, 29),
                  suffix: provider.entryId.slice(-4),
                  ...(provider.index === undefined ? { kind: 'variable' } : { index: provider.index }),
              }
            : null;
    const shared = (provider) =>
        !provider
            ? null
            : provider.index === undefined
              ? { kind: 'variable', entryId: provider.entryId }
              : { kind: 'list', entryId: provider.entryId, index: provider.index };
    function frame(plan, choice) {
        const cells = (pair) =>
            pair
                ? {
                      self: own(claim(plan, pair.self, 'object')),
                      shared: shared(claim(plan, pair.shared, 'package')),
                  }
                : null;
        return {
            ownerKey: plan.package.admittedDigest,
            kind: 'frame',
            nativeBlock: choice.nativeBlock,
            template: choice.template,
            options: choice.options,
            selected: choice.selected,
            inputs: choice.inputs.map((input) => ({
                name: input.name,
                offset: cells(input.offset),
                scale: cells(input.scale),
            })),
        };
    }
    function values(plan, label) {
        return (plan.valueChoices || []).flatMap((declaration) =>
            declaration.options.map((option) => ({
                ownerKey: plan.package.admittedDigest,
                packageId: plan.package.id,
                nativeBlock: declaration.nativeBlock,
                value: option.value,
                label: label(option.labels),
                base: option.base,
                self: own(claim(plan, option.selfCapability, 'object')),
                shared: shared(claim(plan, option.sharedCapability, 'package')),
                ...(Object.hasOwn(option, 'selfScaleCapability')
                    ? {
                          selfScale: own(claim(plan, option.selfScaleCapability, 'object')),
                          sharedScale: shared(claim(plan, option.sharedScaleCapability, 'package')),
                      }
                    : {}),
            })),
        );
    }

    // 저장할 때 합친 목록과 오브젝트별 상태에서 원래 입력이 읽을 칸을 찾는다.
    function addresses(project) {
        const rows = Array.isArray(project?.variables) ? project.variables : [];
        const byId = new Map(rows.map((v) => [v?.id, v]));
        const moved = new Map(),
            bundles = new Map();
        const data = byId.get('erinfo')?.array?.[0]?.data;
        let info;
        if (typeof data === 'string' && byId.has('erstate')) {
            try {
                info = JSON.parse(data);
            } catch {
                /* 일반 목록은 그대로 읽는다. */
            }
        }
        if (info && [1, 2, 3].includes(info.v)) {
            for (const m of Array.isArray(info.moved) ? info.moved : []) {
                if (m?.v?.id && Array.isArray(m.src)) moved.set(m.v.id, m);
            }
            for (const v of Array.isArray(info.bundles) ? info.bundles : []) {
                if (v?.id && v.object != null) bundles.set(v.id, v);
            }
        }
        const list = (id, index) => {
            const model = byId.get(id);
            if (
                model?.variableType !== 'list' ||
                !Number.isSafeInteger(index) ||
                index < 1 ||
                !Array.isArray(model.array) ||
                index > model.array.length
            )
                return null;
            return { kind: 'list', id, index };
        };
        function locate(id, index) {
            const src = moved.get(id)?.src;
            if (src) {
                const [kind, head, n, length] = src;
                if (kind === 'v' && index === undefined) return list('erstate', head + 1);
                if (kind === 't' && index <= n) return list('erstate', head + index);
                if (kind === 'p' && index <= length) return list(head, n + index);
                return null;
            }
            const v = bundles.get(id);
            if (v && Array.isArray(info.owners) && Array.isArray(info.columns)) {
                const group = String(v.name).replace(/\d+$/, '');
                const row = info.owners.indexOf(v.object);
                const col = info.columns.findIndex((c) => c && !c.lift && c.g === group && c.r === index);
                return row >= 0 && col >= 0 ? list('erstate', row * info.columns.length + col + 1) : null;
            }
            const model = byId.get(id);
            if (index === undefined)
                return model?.variableType === 'variable' ? { kind: 'variable', id } : null;
            return model?.variableType === 'list' ? { kind: 'list', id, index } : null;
        }
        const owners = new Map();
        for (const v of [...rows, ...bundles.values(), ...[...moved.values()].map((m) => m.v)]) {
            if (v?.object == null || !v.id) continue;
            const owner = String(v.object);
            if (!owners.has(owner)) owners.set(owner, new Set());
            owners.get(owner).add(v.id);
        }
        const cell = (self, pattern, common, objectId) => {
            if (self && pattern && objectId) {
                const ids = [...(owners.get(String(objectId)) || [])].filter((id) => pattern.test(id));
                if (ids.length === 1) {
                    const local = locate(ids[0], self.index);
                    if (local) return local;
                }
            }
            return common && locate(common.entryId, common.index);
        };
        return { cell, locate, moved: (id) => moved.has(id) || bundles.has(id) };
    }
    globalThis[key] = Object.freeze({ frame, values, addresses });
})();
