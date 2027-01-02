'use strict';

export const PAGE_SCRIPT_MATCHES = Object.freeze(['https://playentry.org/ws/*']);

export const MAIN_WORLD_SCRIPTS = Object.freeze(
    [
        ['foundation', 'foundation/artifact-compiler.js'],
        ['foundation', 'sdk/project-structure.js'],
        ['foundation', 'sdk/project-format.js'],
        ['foundation', 'foundations/block-data/function-scan.js'],
        ['foundation', 'foundation/change-notify.js'],
        ['foundation', 'foundations/block-data/choice-bindings.js'],
        ['foundation', 'foundations/block-data/stored-choices.js'],
        ['foundation', 'foundations/block-data/repeat-compiler.js'],
        ['foundation', 'foundations/block-data/flow-choice.js'],
        ['foundation', 'foundations/block-data/value-choice.js'],
        ['official', 'official/physics/displacement.js'],
        ['official', 'official/camera/layer-update-data.js'],
        ['official', 'official/camera/layer-update.js'],
        ['foundation', 'entry/progress-main.js'],
        ['official', 'official/time/portable-repeat.js'],
        ['official', 'official/time/control-forms.js'],
        ['official', 'official/time/control-upgrade.js'],
        ['official', 'official/time/physics-clock.js'],
        ['foundation', 'foundations/block-data/name-choice.js'],
        ['foundation', 'foundations/block-data/dropdown-spec.js'],
        ['official', 'official/optimization/native-value-fold.js'],
        ['official', 'official/optimization/native-value-inline.js'],
        ['official', 'official/physics/debug-visualization.js'],
        ['foundation', 'official/view/edit-view.js'],
        ['foundation', 'official/view/palette-keep.js'],
        ['foundation', 'official/view/editor-scale.js'],
        ['foundation', 'foundations/editor-surface/native-painter.js'],
        ['foundation', 'foundations/editor-surface/entry-adapter.js'],
        ['foundation', 'foundations/block-runtime/entry-adapter.js'],
        ['foundation', 'foundations/block-authoring/entry-adapter.js'],
        ['foundation', 'foundations/block-data/owner-outline.js'],

        ['projection', 'foundations/block-data/service-inline.js'],
        ['projection', 'foundations/block-data/call-profile.js'],
        ['foundation', 'foundations/block-data/saved-identity.js'],
        ['projection', 'foundations/block-data/function-labels.js'],
        ['foundation', 'foundations/block-data/reference-integrity.js'],
        ['foundation', 'foundations/block-data/state-invariants.js'],
        ['projection', 'foundations/block-data/state-list-order.js'],
        ['foundation', 'foundations/block-data/visible-frame.js'],
        ['foundation', 'foundations/asset-document/entry-adapter-v2-codec.js'],
        ['foundation', 'foundations/asset-document/entry-adapter-v2.js'],
        ['foundation', 'foundations/asset-document/entry-adapter.js'],
        ['foundation', 'foundations/authored-data/entry-adapter.js'],
        ['foundation', 'foundations/block-data/editor/assembly.js'],
        ['foundation', 'foundations/block-data/editor/primitives.js'],
        ['foundation', 'foundations/block-data/editor/block-views.js'],
        ['foundation', 'foundations/block-data/editor/project-ownership.js'],
        ['foundation', 'foundations/block-data/editor/model-views.js'],
        ['foundation', 'foundations/block-data/editor/function-choices.js'],
        ['foundation', 'foundations/block-data/editor/function-editing.js'],
        ['foundation', 'foundations/block-data/editor/snapshots.js'],
        ['foundation', 'foundations/block-data/editor/plan-validation.js'],
        ['foundation', 'foundations/block-data/editor/native-contracts.js'],
        ['foundation', 'foundations/block-data/editor/native-compiler.js'],
        ['foundation', 'foundations/block-data/editor/adapter-lifecycle.js'],
        ['foundation', 'foundations/block-data/editor/lowering.js'],
        ['foundation', 'foundations/block-data/editor/runtime-functions.js'],
        ['foundation', 'foundations/block-data/editor/plan-compaction.js'],
        ['foundation', 'foundations/block-data/editor/package-state.js'],
        ['foundation', 'foundations/block-data/editor/object-bindings.js'],
        ['foundation', 'foundations/block-data/editor/cloning.js'],
        ['foundation', 'foundations/block-data/editor/commands.js'],
        ['foundation', 'foundations/block-data/editor/service-signals.js'],
        ['foundation', 'foundations/block-data/editor/service-clock.js'],
        ['foundation', 'foundations/block-data/editor/service-host.js'],
        ['foundation', 'foundations/block-data/editor/service-objects.js'],
        ['foundation', 'foundations/block-data/editor/service-lifecycle.js'],
        ['foundation', 'foundations/block-data/editor/binding-plans.js'],
        ['foundation', 'foundations/block-data/editor/service-restore.js'],
        ['foundation', 'foundations/block-data/editor/dependencies.js'],
        ['foundation', 'foundations/block-data/editor/owner-normalization.js'],
        ['foundation', 'foundations/block-data/editor/import-lifecycle.js'],
        ['foundation', 'foundations/block-data/editor/presentation-validation.js'],
        ['foundation', 'foundations/block-data/editor/first-use.js'],
        ['foundation', 'foundations/block-data/editor/state-sharing.js'],
        ['foundation', 'foundations/block-data/editor/object-metrics.js'],
        ['foundation', 'foundations/block-data/editor/sample-analysis.js'],
        ['foundation', 'foundations/block-data/editor/sample-scheduling.js'],
        ['foundation', 'foundations/block-data/editor/metric-lifecycle.js'],
        ['foundation', 'foundations/block-data/editor/placement.js'],
        ['foundation', 'foundations/block-data/editor/palette-actions.js'],
        ['foundation', 'foundations/block-data/editor/presentation.js'],
        ['foundation', 'foundations/block-data/editor/tool-actions.js'],
        ['foundation', 'foundations/block-data/editor/dropdowns.js'],
        ['foundation', 'foundations/block-data/editor/transport.js'],
        ['foundation', 'foundation/page-api.js'],
    ].map(([tier, path]) => Object.freeze({ tier, path })),
);

export const ISOLATED_WORLD_SCRIPTS = Object.freeze(
    [
        'foundation/host-action-router.js',
        'foundations/code/host.js',
        'entry/host.js',
        'foundations/asset-document/host.js',
        'foundations/authored-data/host.js',
        'foundations/editor-surface/host.js',
        'foundations/block-runtime/host.js',
        'foundations/block-authoring/host.js',
    ].map((path) => Object.freeze({ tier: 'host', path })),
);

const shared = ({ tier, path }) =>
    tier === 'foundation' &&
    path !== 'foundations/block-data/editor/tool-actions.js' &&
    (path.startsWith('foundation/') ||
        path.startsWith('foundations/block-data/') ||
        path.startsWith('entry/') ||
        path === 'sdk/project-structure.js' ||
        path === 'sdk/project-format.js');

const firstOptional = MAIN_WORLD_SCRIPTS.findIndex((row) => !shared(row));
const prefixLength = firstOptional < 0 ? MAIN_WORLD_SCRIPTS.length : firstOptional;
const paths = (rows) => rows.map((row) => row.path);

export function modeScripts(mode) {
    const remaining = MAIN_WORLD_SCRIPTS.slice(prefixLength);
    if (mode === 'lite') return { main: paths(remaining.filter(shared)), isolated: [] };
    if (mode !== 'normal') throw Error('EDITOR_MODE_INVALID');
    return {
        main: paths(remaining),
        isolated: paths(ISOLATED_WORLD_SCRIPTS).filter((file) => file !== 'entry/host.js'),
    };
}

export function contentScriptsManifest() {
    return [
        {
            matches: [...PAGE_SCRIPT_MATCHES],
            js: paths(MAIN_WORLD_SCRIPTS.slice(0, prefixLength)),
            run_at: 'document_start',
            world: 'MAIN',
        },
        { matches: [...PAGE_SCRIPT_MATCHES], js: ['entry/start.js'], run_at: 'document_start' },
        { matches: [...PAGE_SCRIPT_MATCHES], js: ['entry/host.js'], run_at: 'document_idle' },
    ];
}
