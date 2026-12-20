'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('snapshots', (bindings) => {
    const { withNativeStringify, canonical, digest, jsonClone, boundedTitle } = bindings;

    const contract = () => ({
        exportProject: typeof globalThis.Entry?.exportProject,
        entryDo: typeof globalThis.Entry?.do,
        func: typeof globalThis.Entry?.Func,
        funcCreate: globalThis.Entry?.STATIC?.COMMAND_TYPES?.funcCreate ?? null,
        funcCreateUndo:
            globalThis.Entry?.Command?.[globalThis.Entry?.STATIC?.COMMAND_TYPES?.funcCreate]?.undo ?? null,
        getFunction: typeof globalThis.Entry?.variableContainer?.getFunction,
        removeFunction: typeof globalThis.Entry?.variableContainer?.removeFunction,
        undo: typeof globalThis.Entry?.stateManager?.undo,
        getUndoStack: typeof globalThis.Entry?.stateManager?.getUndoStack,
        cancelLastCommand: typeof globalThis.Entry?.stateManager?.cancelLastCommand,
        undoStack: Array.isArray(globalThis.Entry?.stateManager?.undoStack_) ? 'array' : 'other',
        redoStack: Array.isArray(globalThis.Entry?.stateManager?.redoStack_) ? 'array' : 'other',
        engineState: typeof globalThis.Entry?.engine?.isState,
    });
    const identityRows = (items, idOf) => (items || []).map((item) => [String(idOf(item) ?? ''), item]);
    const sameIdentityRows = (left, right) =>
        left.length === right.length &&
        left.every((row, index) => row[0] === right[index][0] && row[1] === right[index][1]);
    const samePresentationIdentity = (left, right) =>
        Boolean(
            left &&
            right &&
            left.container === right.container &&
            left.variableContainer === right.variableContainer &&
            left.stateManager === right.stateManager &&
            sameIdentityRows(left.objects, right.objects) &&
            sameIdentityRows(left.scenes, right.scenes) &&
            sameIdentityRows(left.functions, right.functions) &&
            sameIdentityRows(left.variables, right.variables) &&
            sameIdentityRows(left.lists, right.lists) &&
            sameIdentityRows(left.messages, right.messages),
        );
    const capture = (purpose = 'canonical') => {
        const Entry = globalThis.Entry;
        if (top !== self || location.origin !== 'https://playentry.org') {
            return { status: 'NOT_READY', code: 'ENTRY_SCOPE_MISMATCH' };
        }
        const facts = contract();
        const failedFact = [
            ['exportProject', facts.exportProject === 'function'],
            ['entryDo', facts.entryDo === 'function'],
            ['func', facts.func === 'function'],
            ['getFunction', facts.getFunction === 'function'],
            ['removeFunction', facts.removeFunction === 'function'],
            ['undo', facts.undo === 'function'],
            ['getUndoStack', facts.getUndoStack === 'function'],
            ['cancelLastCommand', facts.cancelLastCommand === 'function'],
            ['engineState', facts.engineState === 'function'],
            ['undoStack', facts.undoStack === 'array'],
            ['redoStack', facts.redoStack === 'array'],
            ['funcCreate', facts.funcCreate !== null],
            ['funcCreateUndo', ['string', 'number'].includes(typeof facts.funcCreateUndo)],
        ].find(([, valid]) => !valid)?.[0];
        if (failedFact) {
            return { status: 'NOT_READY', code: `ENTRY_CONTRACT_${failedFact}_MISMATCH` };
        }

        if (!Entry.engine.isState('stop')) {
            return { status: 'NOT_READY', code: 'ENTRY_PROJECT_RUNNING' };
        }
        if (purpose === 'presentation') {
            try {
                return {
                    status: 'CAPTURED',
                    contractCanonical: canonical(facts),
                    projectIdentity: {
                        container: Entry.container,
                        variableContainer: Entry.variableContainer,
                        stateManager: Entry.stateManager,
                        objects: identityRows(Entry.container.getAllObjects?.() || [], (item) => item?.id),
                        scenes: identityRows(Entry.scene?.getScenes?.() || [], (item) => item?.id),
                        functions: Object.entries(Entry.variableContainer.functions_ || {})
                            .sort(([left], [right]) => left.localeCompare(right, 'en'))
                            .map(([id, item]) => [String(id), item]),
                        variables: identityRows(
                            Entry.variableContainer.variables_ || [],
                            (item) => item?.id_ ?? item?.id,
                        ),
                        lists: identityRows(
                            Entry.variableContainer.lists_ || [],
                            (item) => item?.id_ ?? item?.id,
                        ),
                        messages: identityRows(
                            Entry.variableContainer.messages_ || [],
                            (item) => item?.id_ ?? item?.id,
                        ),
                    },
                };
            } catch {
                return { status: 'NOT_READY', code: 'ENTRY_PROJECT_SNAPSHOT_FAILED' };
            }
        }
        let exported;
        try {
            const exporter = Entry.exportProject.__entryRootRawExport || Entry.exportProject;
            exported = withNativeStringify(() => Reflect.apply(exporter, Entry, []));
        } catch {
            return { status: 'NOT_READY', code: 'ENTRY_PROJECT_SNAPSHOT_FAILED' };
        }
        if (
            !exported ||
            !Array.isArray(exported.objects) ||
            !exported.objects.length ||
            !Array.isArray(exported.functions)
        ) {
            return { status: 'NOT_READY', code: 'ENTRY_PROJECT_SNAPSHOT_FAILED' };
        }
        try {
            const project = jsonClone(exported);
            return {
                status: 'CAPTURED',
                projectCanonical: canonical(project),
                contractCanonical: canonical(facts),
                functionIds: project.functions.map((item) => String(item.id)).sort(),
                targetLabel: boundedTitle(),
            };
        } catch {
            return { status: 'NOT_READY', code: 'ENTRY_PROJECT_SNAPSHOT_FAILED' };
        }
    };
    const snapshot = async () => {
        const captured = capture();
        if (captured.status !== 'CAPTURED') return captured;
        try {
            const [projectDigest, entryContractFingerprint] = await Promise.all([
                digest(captured.projectCanonical),
                digest(captured.contractCanonical),
            ]);
            const result = {
                status: 'READY',
                projectDigest,
                entryContractFingerprint,
                functionIds: captured.functionIds,
                targetLabel: captured.targetLabel,
            };
            return result;
        } catch {
            return { status: 'NOT_READY', code: 'ENTRY_PROJECT_SNAPSHOT_FAILED' };
        }
    };

    return { samePresentationIdentity, capture, snapshot };
});
