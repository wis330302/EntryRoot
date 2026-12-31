'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('sample-scheduling', (bindings) => {
    const {
        JSON,
        deferListRedraw,
        markInternalServiceThread,
        withoutSampleShortcut,
        sampleThreadShape,
        serviceGatesSample,
        SHORTCUT_ID,
        sampleShortcutRun,
        sampleShortcutMayApply,
        sampleLeadMayApply,
        ownStateWritten,
        sampleShortcutGuard,
        shortcutGuardFor,
    } = bindings;

    const isSampleThreadOf = (blocks, packageState) => {
        const service = packageState?.plan?.projectService;
        if (!service?.sampleShortcut || !Array.isArray(blocks)) return false;
        const prefix = packageState.plan.package.admittedDigest.slice(0, 24);
        const [event, ...calls] = withoutSampleShortcut(blocks);
        return (
            event?.type === 'when_message_cast' &&
            String(event.params?.[1] || '').startsWith(`ers0m${prefix}`) &&
            event.params?.[1] !== service.sampleGate?.leadMessageId &&
            calls.length > 0 &&
            calls.every((call) => String(call?.type || '').startsWith('func_ers0')) &&
            String(calls.at(-1).type).endsWith(String(service.sampleFunction).slice(-4))
        );
    };
    const shortcutGuardIn = (thread) =>
        Array.isArray(thread) &&
        ['_if', 'if_else'].includes(thread[1]?.type) &&
        String(thread[1]?.id || '').startsWith(SHORTCUT_ID);

    const leadThreadIn = (thread) =>
        Array.isArray(thread) &&
        thread[0]?.type === 'when_message_cast' &&
        String(thread[0]?.id || '').startsWith(SHORTCUT_ID);
    const renumberThread = (thread, nextId) => {
        const renumber = (value) => {
            if (Array.isArray(value)) return value.map(renumber);
            if (!value || typeof value !== 'object') return value;
            const copy = Object.fromEntries(
                Object.entries(value).map(([key, item]) => [key, renumber(item)]),
            );
            if (typeof copy.type === 'string') copy.id = nextId();
            return copy;
        };
        return renumber(thread);
    };
    const withMessage = (thread, messageId) => {
        const [event, ...calls] = thread;
        const params = Array.isArray(event?.params) ? event.params.slice() : [null, null];
        params[1] = messageId;
        return [{ ...event, params }, ...calls];
    };
    const sampleLeadThread = (service, sample, objectId) => {
        let serial = 0;
        return renumberThread(
            withMessage(withoutSampleShortcut(sample), service.sampleGate.leadMessageId),
            () => `${SHORTCUT_ID}${objectId}_l${(serial++).toString(36)}`,
        );
    };

    const LEAD_BACK_ID = 'erlb';
    const leadSampleThread = (service, lead) => {
        const ids = [];
        const collect = (value) => {
            if (Array.isArray(value)) {
                value.forEach(collect);
                return;
            }
            if (!value || typeof value !== 'object') return;

            Object.values(value).forEach(collect);
            if (typeof value.type === 'string') ids.push(String(value.id ?? ''));
        };
        collect(lead);
        let at = 0;
        return renumberThread(withMessage(lead, service.sampleMessageId), () => {
            const id = ids[at++] ?? '';
            return id.startsWith(SHORTCUT_ID)
                ? `${LEAD_BACK_ID}${id.slice(SHORTCUT_ID.length)}`
                : `${LEAD_BACK_ID}${id}`;
        });
    };
    const leadServiceOf = (thread, packageStates) =>
        [...(packageStates?.values?.() || [])]
            .map((state) => state?.plan?.projectService)
            .find((service) => service?.sampleGate?.leadMessageId === thread?.[0]?.params?.[1]);

    const SHORTCUT_DEFAULTS = Object.freeze({
        movable: null,
        deletable: 1,
        emphasized: false,
        readOnly: null,
        copyable: true,
        assemble: true,
    });
    const exportShapedBlock = (value) => {
        if (Array.isArray(value)) return value.map(exportShapedBlock);
        if (!value || typeof value !== 'object') return value;
        const copy = Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, exportShapedBlock(item)]),
        );
        if (typeof copy.type !== 'string') return copy;
        for (const [key, item] of Object.entries(SHORTCUT_DEFAULTS))
            if (!Object.hasOwn(copy, key)) copy[key] = item;
        if (!Object.hasOwn(copy, 'extensions')) copy.extensions = [];
        if (!Object.hasOwn(copy, 'statements')) copy.statements = [];
        copy.x = 0;
        copy.y = 0;
        return copy;
    };

    const savedSamplePaths = (rows) => {
        const paths = new Map();
        for (const [signal, id, shortcut] of rows) {
            if (!paths.has(signal)) paths.set(signal, { objects: new Map(), plain: true });
            const route = paths.get(signal);
            route.objects.set(id, shortcut);
            if (shortcut) route.plain = false;
        }
        return paths;
    };

    const SAMPLE_PATHS = Symbol.for('entryroot.sample-paths/1');
    const loadedSamplePaths = () => globalThis.Entry?.engine?.[SAMPLE_PATHS];
    const reportSamplePaths = (event) => {
        const engine = globalThis.Entry?.engine;
        if (!engine) return;
        if (event.status === 'REPROJECT_FAILED') delete engine[SAMPLE_PATHS];
        if (event.status === 'REPROJECTED' && event.detail?.rows) {
            Object.defineProperty(engine, SAMPLE_PATHS, {
                configurable: true,
                value: savedSamplePaths(event.detail.rows),
            });
        }
    };
    const savedPlainSample = (paths, id, thread) => {
        const route = paths?.get(thread?.[0]?.params?.[1]);
        if (!route) return false;
        return route.objects.has(id) ? !route.objects.get(id) : route.plain;
    };
    const applySampleShortcutsToArtifact = (artifact, packageStates, paths, leadsOnly = false) => {
        const Entry = globalThis.Entry;
        const states = [...(packageStates?.values?.() || [])].filter(
            (state) =>
                state?.plan?.projectService?.sampleShortcut &&
                (!leadsOnly || serviceGatesSample(state.plan.projectService)),
        );
        if (!states.length || !Array.isArray(artifact?.objects))
            return { artifact, detail: { status: 'UNCHANGED', changed: 0 } };
        const signals =
            leadsOnly && states.map(({ plan }) => 'ers0m' + plan.package.admittedDigest.slice(0, 24));
        let changed = 0;
        const fnById = new Map((artifact.functions || []).map((item) => [String(item?.id), item]));

        const contents = new Map();
        const contentOf = (id) => {
            if (contents.has(id)) return contents.get(id);
            const item = fnById.get(id);
            let content = null;
            try {
                content =
                    typeof item?.content === 'string' ? JSON.parse(item.content) : (item?.content ?? null);
            } catch {
                content = null;
            }
            contents.set(id, content);
            return content;
        };
        const objects = artifact.objects.map((item) => {
            if (
                leadsOnly &&
                typeof item?.script === 'string' &&
                !signals.some((id) => item.script.includes(id))
            )
                return item;
            const live = Entry?.container?.getObject?.(item?.id);
            const script = typeof item?.script === 'string' ? JSON.parse(item.script) : item?.script;
            if (!live || !Array.isArray(script)) return item;
            const cellOf = (pattern, index) =>
                (artifact.variables || []).find(
                    (entry) =>
                        entry?.variableType === 'list' &&
                        String(entry.object ?? '') === String(item.id) &&
                        pattern.test(String(entry.id ?? '')),
                )?.array?.[index - 1]?.data;
            let touched = false;
            const next = script.map((thread) => {
                const state = states.find((candidate) => isSampleThreadOf(thread, candidate));

                if (state && sampleLeadMayApply(state.plan, script, contentOf, cellOf)) {
                    touched = true;
                    return exportShapedBlock(sampleLeadThread(state.plan.projectService, thread, item.id));
                }
                if (leadsOnly || !state) return thread;

                const guarded = shortcutGuardIn(thread);
                const base = guarded ? [thread[0], ...thread.slice(2)] : thread;
                const made =
                    state &&
                    !savedPlainSample(paths, item.id, thread) &&
                    sampleShortcutMayApply(state.plan, script, contentOf, cellOf)
                        ? shortcutGuardFor(state, packageStates, live, script, contentOf, cellOf)
                        : null;
                if (!made?.guard) {
                    if (guarded) touched = true;
                    return base;
                }
                const next = [base[0], exportShapedBlock(made.guard), ...base.slice(1)];
                if (guarded && JSON.stringify(next) === JSON.stringify(thread)) return thread;
                touched = true;
                return next;
            });
            if (!touched) return item;
            changed += 1;
            return { ...item, script: typeof item.script === 'string' ? JSON.stringify(next) : next };
        });
        return changed
            ? { artifact: { ...artifact, objects }, detail: { status: 'APPLIED', changed } }
            : { artifact, detail: { status: 'UNCHANGED', changed: 0 } };
    };

    const sampleThreadKey = (thread, packageStates) => {
        const states = [...(packageStates?.values?.() || [])];
        if (!states.some((state) => isSampleThreadOf(thread, state))) return null;
        return JSON.stringify(withoutSampleShortcut(thread), (key, value) =>
            key === 'id' || key === 'x' || key === 'y' ? undefined : value,
        );
    };
    const stripSampleShortcutsFromArtifact = (artifact, packageStates, paths) => {
        if (!Array.isArray(artifact?.objects)) return { artifact, changed: false };
        let changed = false;
        const objects = artifact.objects.map((item) => {
            let script = item?.script;
            if (typeof script === 'string') {
                try {
                    script = JSON.parse(script);
                } catch {
                    return item;
                }
            }
            if (!Array.isArray(script)) return item;
            const seen = new Set();
            const next = [];
            let touched = false;
            for (const raw of script) {
                const leadService = leadThreadIn(raw) ? leadServiceOf(raw, packageStates) : null;
                if (leadService) touched = true;
                const thread = leadService ? leadSampleThread(leadService, raw) : raw;

                const key = sampleThreadKey(thread, packageStates);
                if (key && seen.has(key)) {
                    touched = true;
                    continue;
                }
                if (key) seen.add(key);
                if (paths && key && !leadService)
                    paths.push([thread[0].params[1], item.id, shortcutGuardIn(thread)]);

                if (key && shortcutGuardIn(thread)) {
                    touched = true;
                    next.push([thread[0], ...thread.slice(2)]);
                } else next.push(thread);
            }
            if (!touched) return item;
            changed = true;
            return { ...item, script: typeof item.script === 'string' ? JSON.stringify(next) : next };
        });
        return { artifact: changed ? { ...artifact, objects } : artifact, changed };
    };

    const dedupeSampleThreadsInArtifact = (artifact, packageStates) => {
        if (!Array.isArray(artifact?.objects)) return { artifact, changed: false };
        const states = [...(packageStates?.values?.() || [])];
        let changed = false;
        const objects = artifact.objects.map((item) => {
            let script = item?.script;
            if (typeof script === 'string') {
                try {
                    script = JSON.parse(script);
                } catch {
                    return item;
                }
            }
            if (!Array.isArray(script)) return item;
            const seen = new Set();
            const next = script.filter((thread) => {
                const state = states.find((candidate) => isSampleThreadOf(thread, candidate));
                if (!state) return true;
                const key = `${shortcutGuardIn(thread)}:${sampleThreadShape(thread, state.plan.projectService)}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
            if (next.length === script.length) return item;
            changed = true;
            return { ...item, script: typeof item.script === 'string' ? JSON.stringify(next) : next };
        });
        return { artifact: changed ? { ...artifact, objects } : artifact, changed };
    };

    const holdingSavedForm = () => {
        try {
            return Boolean(
                globalThis[Symbol.for('entryroot.artifact-compiler/1')]?.facts?.().holdingVerbatim,
            );
        } catch {
            return false;
        }
    };

    const withVariableListPaused = (operation) => {
        const release = deferListRedraw();
        try {
            return operation();
        } finally {
            release();
        }
    };

    const createSampleThread = (code, source, index, serviceKey) => {
        const previous = code.__entryRootSampleThreadViews;
        const paths = [];
        const add = (blocks) => {
            if (blocks?.length && blocks.every((block) => block?.id))
                paths.push(blocks.map((block) => block.id));
            for (const block of blocks || []) (block.statements || []).forEach(add);
        };
        add(source);
        Object.defineProperty(code, '__entryRootSampleThreadViews', { configurable: true, value: paths });
        try {
            const thread = code.createThread(source, index);
            markInternalServiceThread(thread, serviceKey);
            return thread;
        } finally {
            if (previous) Object.defineProperty(code, '__entryRootSampleThreadViews', { value: previous });
            else delete code.__entryRootSampleThreadViews;
        }
    };
    const applySampleShortcuts = (packageStates, paths) =>
        withVariableListPaused(() => {
            const Entry = globalThis.Entry;
            const changed = Entry.creationChangedEvent;
            const keepSaved = holdingSavedForm();
            Entry.creationChangedEvent = null;

            const contents = new Map();
            const contentOf = (id) => {
                if (!contents.has(id)) {
                    let content = null;
                    try {
                        content = Entry.variableContainer.getFunction(id)?.content?.toJSON?.() ?? null;
                    } catch {
                        content = null;
                    }
                    contents.set(id, content);
                }
                return contents.get(id);
            };
            try {
                for (const packageState of packageStates?.values?.() || []) {
                    const service = packageState?.plan?.projectService;
                    if (!service?.sampleShortcut) continue;
                    for (const object of Entry.container?.getAllObjects?.() || []) {
                        const code = object?.script;
                        const samples = [],
                            leads = [];
                        for (const candidate of code?.getThreads?.() || []) {
                            const blocks = candidate.getBlocks();
                            if (
                                leadThreadIn(blocks) &&
                                service.sampleGate?.leadMessageId === blocks[0].params?.[1]
                            )
                                leads.push(candidate);
                            if (isSampleThreadOf(blocks, packageState)) samples.push(candidate);
                        }
                        if (!samples.length && !leads.length) continue;
                        const cellOf = (pattern, index) =>
                            (Entry.variableContainer.lists_ || []).find(
                                (list) =>
                                    String(list?.object_ ?? '') === String(object.id) &&
                                    pattern.test(String(list?.id_ ?? '')),
                            )?.array_?.[index - 1]?.data;

                        for (const lead of leads) {
                            if (keepSaved || sampleShortcutRun.swaps.some((swap) => swap.thread === lead))
                                continue;
                            sampleShortcutRun.swaps.push({
                                code,
                                thread: lead,
                                original: leadSampleThread(service, lead.toJSON()),
                                index: code.getThreadIndex(lead),
                                serviceKey: service.sampleMessageId,
                            });
                        }
                        if (leads.length) continue;
                        const threads = code.toJSON?.() ?? [];
                        if (sampleLeadMayApply(packageState.plan, threads, contentOf, cellOf)) {
                            const [sample] = samples;
                            const json = sample.toJSON();

                            const original =
                                keepSaved || !shortcutGuardIn(json) ? json : [json[0], ...json.slice(2)];
                            const index = code.getThreadIndex(sample);
                            sample.destroy(false);
                            const lead = createSampleThread(
                                code,
                                sampleLeadThread(service, json, object.id),
                                index,
                                service.sampleMessageId,
                            );
                            sampleShortcutRun.swaps.push({
                                code,
                                thread: lead,
                                original,
                                index,
                                serviceKey: service.sampleMessageId,
                            });
                            continue;
                        }

                        const mayApply = sampleShortcutMayApply(
                            packageState.plan,
                            threads,
                            contentOf,
                            cellOf,
                        );
                        for (const sample of samples) {
                            if (sampleShortcutRun.swaps.some((swap) => swap.thread === sample)) continue;
                            const json = sample.toJSON();
                            const guarded = shortcutGuardIn(json);
                            const base = guarded ? [json[0], ...json.slice(2)] : json;
                            const made =
                                mayApply && !savedPlainSample(paths, object.id, json)
                                    ? shortcutGuardFor(
                                          packageState,
                                          packageStates,
                                          object,
                                          threads,
                                          contentOf,
                                          cellOf,
                                      )
                                    : null;
                            if (!made?.guard && !guarded) continue;
                            const index = code.getThreadIndex(sample);
                            sample.destroy(false);
                            const next = createSampleThread(
                                code,
                                made?.guard ? [base[0], made.guard, ...base.slice(1)] : base,
                                index,
                                service.sampleMessageId,
                            );
                            sampleShortcutRun.swaps.push({
                                code,
                                thread: next,
                                original: keepSaved && guarded ? json : base,
                                index,
                                serviceKey: service.sampleMessageId,
                                ...(made?.degradable ? { degrade: { packageState, object, base } } : {}),
                            });
                        }
                    }
                }
                if (sampleShortcutRun.swaps.some((swap) => swap.degrade)) armLightWatch();
            } finally {
                Entry.creationChangedEvent = changed;
            }
        });

    const blockEditCommand = (type) =>
        (type >= 101 && type <= 124 && type !== 110 && type !== 112) ||
        type === 302 ||
        type === 303 ||
        (type >= 1001 && type <= 1009);
    const lightWatch = { listeners: [], pending: false };
    const disarmLightWatch = () => {
        for (const listener of lightWatch.listeners.splice(0)) {
            try {
                listener.destroy();
            } catch {}
        }
        lightWatch.pending = false;
    };
    const degradeLightShortcuts = () => {
        disarmLightWatch();
        const swaps = sampleShortcutRun.swaps.filter((swap) => swap.degrade);
        if (!swaps.length) return;
        const gates = new Set(
            swaps.map((swap) => swap.degrade.packageState.plan?.projectService?.sampleGate).filter(Boolean),
        );
        withVariableListPaused(() => {
            const Entry = globalThis.Entry;
            const changed = Entry.creationChangedEvent;
            Entry.creationChangedEvent = null;
            try {
                for (const swap of swaps) {
                    const { packageState, object, base } = swap.degrade;
                    delete swap.degrade;
                    const index = swap.code.getThreadIndex(swap.thread);
                    if (index < 0) continue;
                    let guard = null;
                    try {
                        const contentOf = (id) =>
                            Entry.variableContainer.getFunction(id)?.content?.toJSON?.() ?? null;
                        if (
                            !ownStateWritten(
                                packageState.plan.package.admittedDigest.slice(0, 24),
                                swap.code.toJSON?.() ?? [],
                                contentOf,
                            )
                        ) {
                            guard = sampleShortcutGuard(packageState, object);
                        }
                    } catch {
                        guard = null;
                    }
                    swap.thread.destroy(false);
                    swap.thread = createSampleThread(
                        swap.code,
                        guard ? [base[0], guard, ...base.slice(1)] : base,
                        index,
                        swap.serviceKey,
                    );
                }

                for (const gate of gates) {
                    const cell = Entry.variableContainer?.getList?.(gate.list)?.array_?.[gate.sent - 1];
                    if (cell) cell.data = '-1';
                }
            } finally {
                Entry.creationChangedEvent = changed;
            }
        });
    };

    const armLightWatch = () => {
        disarmLightWatch();
        const Entry = globalThis.Entry;
        const trip = () => {
            if (lightWatch.pending) return;
            lightWatch.pending = true;
            queueMicrotask(() => {
                if (lightWatch.pending) degradeLightShortcuts();
            });
        };
        const listen = (event, fn = trip) => {
            if (typeof event?.attach === 'function') lightWatch.listeners.push(event.attach(null, fn));
        };
        for (const object of Entry?.container?.getAllObjects?.() || []) listen(object?.script?.changeEvent);
        for (const func of Object.values(Entry?.variableContainer?.functions_ || {}))
            listen(func?.content?.changeEvent);
        listen(Entry?.commander?.doEvent, (type) => {
            if (blockEditCommand(type)) trip();
        });
    };
    const revertSampleShortcuts = () => {
        disarmLightWatch();
        if (!sampleShortcutRun.swaps.length) return;
        withVariableListPaused(() => {
            const Entry = globalThis.Entry;
            const changed = Entry.creationChangedEvent;
            Entry.creationChangedEvent = null;
            try {
                for (const swap of sampleShortcutRun.swaps.splice(0).reverse()) {
                    const index = swap.code.getThreadIndex(swap.thread);
                    swap.thread.destroy(false);
                    createSampleThread(
                        swap.code,
                        swap.original,
                        index >= 0 ? index : swap.index,
                        swap.serviceKey,
                    );
                }
            } finally {
                Entry.creationChangedEvent = changed;
            }
        });
    };

    return {
        shortcutGuardIn,
        SAMPLE_PATHS,
        loadedSamplePaths,
        reportSamplePaths,
        applySampleShortcutsToArtifact,
        stripSampleShortcutsFromArtifact,
        dedupeSampleThreadsInArtifact,
        applySampleShortcuts,
        revertSampleShortcuts,
    };
});
