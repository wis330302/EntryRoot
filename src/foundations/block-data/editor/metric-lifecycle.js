'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('metric-lifecycle', (bindings) => {
    const {
        JSON,
        liveSavedForm,
        keepServiceLeadsFirst,
        candidateNormalizeAccessCohorts,
        objectMetricSchemas,
        normalizeCandidateBlocks,
        objectMetricMemo,
        alignUnservedProviderReadsSafely,
        synchronizeObjectMetricProject,
        synchronizeLiveObjectMetrics,
        liveMetricStamp,
        SAMPLE_PATHS,
        loadedSamplePaths,
        reportSamplePaths,
        applySampleShortcutsToArtifact,
        stripSampleShortcutsFromArtifact,
        dedupeSampleThreadsInArtifact,
        applySampleShortcuts,
        revertSampleShortcuts,
    } = bindings;

    const ensureObjectMetricLifecycleBoundary = (packageStates) => {
        const Entry = globalThis.Entry;
        const engine = Entry?.engine;
        const artifactOwner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (
            !engine ||
            typeof engine.fireEvent !== 'function' ||
            artifactOwner?.contract !== 'entryroot.artifact-compiler/1'
        )
            return false;
        let controller = bindMetricEngine(engine, packageStates);

        artifactOwner.register({
            id: 'entryroot.sample-shortcut/v1',
            immutable: true,

            backup(artifact) {
                return applySampleShortcutsToArtifact(artifact, controller.packageStates, null, true)
                    .artifact;
            },
            transform(artifact) {
                try {
                    return applySampleShortcutsToArtifact(
                        artifact,
                        controller.packageStates,
                        loadedSamplePaths(),
                    );
                } catch (error) {
                    return {
                        artifact,
                        detail: { status: 'FAILED', code: error?.message || 'SAMPLE_SHORTCUT_FAILED' },
                    };
                }
            },
            reproject(artifact, context) {
                const current = globalThis.Entry?.engine;
                if (typeof current?.fireEvent !== 'function') return { artifact, changed: false };
                if (current.fireEvent.__entryRootObjectMetricController !== controller) {
                    controller = bindMetricEngine(current, controller.packageStates);
                }
                const rows = context?.deferNativeDefaults && loadedSamplePaths() ? null : [];
                try {
                    const result = stripSampleShortcutsFromArtifact(artifact, controller.packageStates, rows);
                    return rows ? { ...result, detail: { rows } } : result;
                } catch {
                    return { artifact, changed: false };
                }
            },
            report: reportSamplePaths,
        });

        artifactOwner.register({
            id: 'entryroot.sample-thread-dedupe/v1',
            immutable: true,
            savedForm: true,
            transform: (artifact) => ({ artifact }),
            reproject(artifact) {
                try {
                    return dedupeSampleThreadsInArtifact(artifact, controller.packageStates);
                } catch {
                    return { artifact, changed: false };
                }
            },
        });
        return artifactOwner.register({
            id: 'entryroot.object-metric-sync/v1',
            immutable: true,
            transform(artifact) {
                const stamp = controller.memoLive === false ? null : liveMetricStamp(controller.states);
                if (stamp === null || stamp !== controller.syncedStamp) {
                    try {
                        controller.last = synchronizeLiveObjectMetrics(controller.states);
                        controller.syncedStamp = stamp;
                    } catch (error) {
                        controller.syncedStamp = null;
                        controller.last = {
                            status: 'FAILED',
                            code: error?.message || 'ENTRY_OBJECT_METRIC_SYNC_FAILED',
                        };
                    }
                }
                const synced = synchronizeObjectMetricProject(artifact, controller.states);
                const aligned = alignUnservedProviderReadsSafely(synced.project, controller.states);
                const changed = synced.changed + aligned.changed;
                return {
                    artifact: aligned.project,
                    detail: {
                        status: changed ? 'SYNCHRONIZED' : 'UNCHANGED',
                        changed,
                        ...(aligned.failed ? { alignment: aligned.failed } : {}),
                    },
                };
            },
        });
    };

    const bindMetricEngine = (engine, packageStates) => {
        const states = [...(packageStates?.values?.() || [])];
        let controller = engine.fireEvent.__entryRootObjectMetricController;
        if (!controller) {
            const original = engine.fireEvent;

            controller = {
                states,
                packageStates,
                last: { status: 'UNCHANGED', changed: 0 },
                expectationMemo: objectMetricMemo,
                get samplePaths() {
                    return engine[SAMPLE_PATHS];
                },
            };

            const originalToggle = engine.toggleRun;
            if (typeof originalToggle === 'function') {
                engine.toggleRun = function (...args) {
                    if (engine.state === 'stop' && !liveSavedForm()) {
                        try {
                            keepServiceLeadsFirst(controller.packageStates);
                        } catch {}
                        const stamp = liveMetricStamp(controller.states);
                        try {
                            controller.last = synchronizeLiveObjectMetrics(controller.states);
                            controller.syncedStamp = stamp;
                        } catch (error) {
                            controller.syncedStamp = null;
                            controller.last = {
                                status: 'FAILED',
                                code: error?.message || 'ENTRY_OBJECT_METRIC_SYNC_FAILED',
                            };
                        }
                        try {
                            revertSampleShortcuts();
                            applySampleShortcuts(controller.packageStates, controller.samplePaths);
                        } catch {
                            try {
                                revertSampleShortcuts();
                            } catch {}
                        }
                    }
                    return Reflect.apply(originalToggle, this, args);
                };
            }
            const originalStop = engine.toggleStop;
            if (typeof originalStop === 'function') {
                engine.toggleStop = function (...args) {
                    try {
                        return Reflect.apply(originalStop, this, args);
                    } finally {
                        try {
                            revertSampleShortcuts();
                        } catch {}
                    }
                };
            }
            const wrapped = function (name, ...args) {
                return Reflect.apply(original, this, [name, ...args]);
            };
            Object.defineProperty(wrapped, '__entryRootObjectMetricController', {
                value: controller,
            });
            engine.fireEvent = wrapped;
        } else {
            controller.states = states;
            controller.packageStates = packageStates;
        }
        return controller;
    };

    let accessOwnerReconcileAttempted = null;
    const ensureAccessOwnerArtifactNormalization = () => {
        const owner = globalThis[Symbol.for('entryroot.artifact-compiler/1')];
        if (owner?.contract !== 'entryroot.artifact-compiler/1' || typeof owner.register !== 'function')
            return false;
        return owner.register({
            id: 'entryroot.owner-access-normalize/v1',
            immutable: true,
            transform(artifact) {
                return { artifact, detail: { status: 'UNCHANGED' } };
            },

            needsReconcile(Entry) {
                const functions = Entry?.variableContainer?.functions_;
                if (!functions || typeof functions !== 'object') return false;
                const helpers = Object.keys(functions)
                    .filter((id) => /^ers0g.+access\d+$/.test(id))
                    .sort()
                    .join(',');
                if (!helpers || helpers === accessOwnerReconcileAttempted) return false;
                accessOwnerReconcileAttempted = helpers;
                return true;
            },
            reproject(artifact) {
                try {
                    const helper = /^ers0g.+access\d+$/;
                    if (
                        !Array.isArray(artifact?.functions) ||
                        !artifact.functions.some((model) => helper.test(String(model?.id || '')))
                    ) {
                        return { artifact, changed: false, detail: { status: 'UNCHANGED' } };
                    }

                    const prefixes = [
                        ...new Set(
                            artifact.functions
                                .map((model) => String(model?.id || ''))
                                .filter((id) => helper.test(id))
                                .map((id) => id.replace(/access\d+$/, '')),
                        ),
                    ];
                    const schemas = objectMetricSchemas(
                        artifact.functions.filter((model) =>
                            prefixes.some((prefix) => String(model?.id || '').startsWith(prefix)),
                        ),
                    );
                    const outcome = candidateNormalizeAccessCohorts(artifact, schemas);
                    const cohorts = outcome.cohorts.map((item) => ({
                        status: item.status,
                        ...(item.code ? { code: item.code } : { owners: item.owners, helpers: item.helpers }),
                    }));
                    if (!outcome.changed)
                        return { artifact, changed: false, detail: { status: 'UNCHANGED', cohorts } };
                    const replaced = new Set(outcome.cohorts.flatMap((item) => item.workers || []));
                    const functions = outcome.project.functions.map((model) =>
                        replaced.has(model.id)
                            ? {
                                  ...model,
                                  content: JSON.stringify(
                                      normalizeCandidateBlocks(JSON.parse(model.content)),
                                  ),
                              }
                            : model,
                    );
                    return {
                        artifact: { ...outcome.project, functions },
                        changed: true,
                        detail: { status: 'NORMALIZED', cohorts },
                    };
                } catch (error) {
                    return {
                        artifact,
                        changed: false,
                        detail: {
                            status: 'SKIPPED',
                            code: String(error?.message || 'ACCESS_OWNER_NORMALIZE_FAILED').slice(0, 96),
                        },
                    };
                }
            },
        });
    };

    return { ensureObjectMetricLifecycleBoundary, ensureAccessOwnerArtifactNormalization };
});
