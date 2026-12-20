'use strict';

(() => {
    const CONTRACT = 'entryroot.block-data.function-labels/1';
    const KEY = Symbol.for(CONTRACT);
    if (globalThis[KEY]?.contract === CONTRACT) return;

    const LABEL = /"type":"function_field_label","params":\["((?:[^"\\]|\\.)*)",/;
    const WORKER_ID = /^ers0g([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/;
    const HEAD = 1024;

    const pagePlans = () => {
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        return [...(menu?.__entryRootPendingPackages?.values?.() || [])]
            .map((s) => s?.plan)
            .concat(menu?.__entryRootPresentationArchivePlans || []);
    };
    const nameIndex = (plans) => {
        const index = new Map();
        for (const plan of plans)
            for (const m of plan?.functions || []) {
                if (index.has(m.id) || !Array.isArray(m.template)) continue;
                const text = m.template
                    .filter((seg) => typeof seg?.text === 'string')
                    .map((seg) => seg.text)
                    .join(' ')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (text && text !== '공유 연결') index.set(m.id, text);
            }
        return index;
    };

    const systemName = (artifact, pkg) => {
        const stems = new Set(
            (artifact.messages || [])
                .filter((x) => String(x?.id || '').startsWith(`ers0m${pkg}`))
                .map((x) =>
                    String(x.name ?? '')
                        .replace(/ · [^·]*$/, '')
                        .trim(),
                )
                .filter(Boolean),
        );
        return stems.size === 1 ? [...stems][0] : null;
    };
    const create = (planSource = pagePlans) => {
        const relabel = (artifact) => {
            if (!Array.isArray(artifact?.functions)) return { artifact, count: 0 };
            let index = null,
                packages = null,
                count = 0;
            const functions = artifact.functions.map((f) => {
                const m = WORKER_ID.exec(String(f?.id || ''));
                if (!m || typeof f.content !== 'string') return f;

                const head = LABEL.exec(f.content.slice(0, HEAD));
                if (!head) return f;
                const current = JSON.parse(`"${head[1]}"`);
                const system = systemName(artifact, m[1]);

                if (current !== '공유 연결' && current !== system) return f;
                if (!index) {
                    index = nameIndex(planSource());
                    packages = new Set([...index.keys()].map((id) => id.slice(4, 28)));
                }

                if (!packages.has(m[1])) return f;
                const name = index.get(`ers0${m[1]}${m[2]}`) ?? system;
                if (!name || name === current) return f;
                const content =
                    f.content.slice(0, head.index) +
                    head[0].replace(`"${head[1]}"`, JSON.stringify(name)) +
                    f.content.slice(head.index + head[0].length);
                count += 1;
                return { ...f, content };
            });
            return count ? { artifact: { ...artifact, functions }, count } : { artifact, count: 0 };
        };
        return { relabel };
    };

    const api = Object.freeze({ contract: CONTRACT, create });
    globalThis[KEY] = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    const engine = create();

    const safe = (artifact) => {
        try {
            return engine.relabel(artifact);
        } catch {
            return { artifact, count: 0 };
        }
    };
    const register = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !owner?.register?.({
                id: 'entryroot.function-labels/v1',
                immutable: true,
                transform: (artifact) => ({ artifact: safe(artifact).artifact }),
                backup: (artifact) => safe(artifact).artifact,
                reproject: (artifact) => {
                    const out = safe(artifact);
                    return {
                        artifact: out.artifact,
                        changed: out.count > 0,
                        detail: { relabeled: out.count },
                    };
                },
            })
        )
            setTimeout(register, 100);
    };
    register();
})();
