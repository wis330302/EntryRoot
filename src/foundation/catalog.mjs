'use strict';

import { CATALOG } from '../sdk/catalog.mjs';

export { CATALOG, CATALOG_V5, CATALOG_V6, SUPPORTED_CATALOGS } from '../sdk/catalog.mjs';

function frozen(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) frozen(item);
    }
    return value;
}

function functionId(admittedDigest, index) {
    return `ers0${admittedDigest.slice(0, 24)}${index.toString(36).padStart(4, '0')}`;
}

function stateId(admittedDigest, index) {
    return `ers0r${admittedDigest.slice(0, 24)}${index.toString(36).padStart(4, '0')}`;
}

function sharedStateId(admittedDigest, index) {
    return `ers0s${admittedDigest.slice(0, 24)}${index.toString(36).padStart(4, '0')}`;
}

function serviceObjectId(admittedDigest) {
    return `ers0o${admittedDigest.slice(0, 24)}0000`;
}

function serviceMessageId(admittedDigest, index) {
    return `ers0m${admittedDigest.slice(0, 24)}${index.toString(36).padStart(4, '0')}`;
}

const HOST_CAPABILITY_PROVIDERS = frozen({
    'entryroot.host.nominal-tick-seconds/v1': {
        capability: 'entryroot.host.nominal-tick-seconds/v1',
        kind: 'variable',
        state: {
            id: 'nominal-tick-seconds',
            kind: 'variable',
            name: 'EntryRoot 기준 틱(초)',
            initial: { kind: 'literal', value: '0.016666666666666666' },

            entryId: 'ers0s3a842cdb4d08d344c999530b0000',
        },
        service: {
            capability: 'entryroot.host.nominal-tick-seconds/v1',
            recipe: 'entryroot.host-service.native-motion-first-step/v1',
            stateEntryId: 'ers0s3a842cdb4d08d344c999530b0000',

            controllerObjectId: 'ers0o962667b44ff904e09dc8dc830000',
            probeObjectId: 'ers0o2e7ed217856fdf2dd1a299cd0000',
            resetMessageId: 'ers0m50ab19ccb583dd64557b82090000',
            sampleMessageId: 'ers0ma5490be1b4da26225b1d5d380000',
            labels: {
                ko: 'EntryRoot 호스트 시계',
                en: 'EntryRoot Host Clock',
                jp: 'EntryRoot ホスト時計',
                vn: 'Đồng hồ máy chủ EntryRoot',
            },
        },
        usedBlockTypes: [
            'boolean_basic_operator',
            'coordinate_object',
            'locate_xy',
            'message_cast',
            'message_cast_wait',
            'move_xy_time',
            'repeat_inf',
            'set_variable',
            'stop_object',
        ],
    },
});

function parameterId(functionModelId, index) {
    return `${functionModelId}p${index.toString(36)}`;
}

function localId(functionModelId, index) {
    return `${functionModelId}_${index.toString(36)}`;
}

function functionBinding(document, source) {
    return source.binding || ((document.objectState || []).length ? 'object' : 'package');
}

function functionModel(document, source, admittedDigest, index) {
    const id = functionId(admittedDigest, index);
    return {
        id,
        sourceId: source.id,
        type: source.kind,
        visibility: source.visibility,
        binding: functionBinding(document, source),
        ...(source.presentation === undefined ? {} : { presentation: source.presentation }),
        ...(source.category === undefined ? {} : { category: source.category }),
        template: source.template,
        inputs: source.inputs.map((item, inputIndex) => ({
            ...item,
            parameterId: parameterId(id, inputIndex),
        })),
        locals: source.locals.map((item, localIndex) => ({
            ...item,
            entryId: localId(id, localIndex),
        })),
        body: source.body,
        ...(source.result === undefined ? {} : { result: source.result }),
    };
}

function stateModel(source, admittedDigest, index, idFactory) {
    return { ...source, entryId: idFactory(admittedDigest, index) };
}

function plannedModels(document, admittedDigest) {
    return document.functions.map((item, index) => functionModel(document, item, admittedDigest, index));
}

function usedBlockTypes(functions) {
    const types = new Set();
    const visit = (value) => {
        if (!value || typeof value !== 'object') return;
        if (value.kind === 'block') types.add(value.type);
        if (value.kind === 'imported') types.add('get_variable');
        for (const child of Object.values(value)) visit(child);
    };
    for (const item of functions) {
        visit(item.body);
        visit(item.result);
    }
    return [...types].sort();
}

export function describeCommit(document, admittedDigest) {
    const functions = plannedModels(document, admittedDigest);
    return frozen({
        schema: 'entryroot.commit-summary/2',
        package: {
            id: document.package.id,
            version: document.package.version,
            admittedDigest,
        },
        functions: functions.map((item) => ({
            id: item.id,
            sourceId: item.sourceId,
            type: item.type,
            visibility: item.visibility,
            binding: item.binding,
            ...(item.category === undefined ? {} : { category: item.category }),
        })),
    });
}

export function buildCommitPlan(document, admittedDigest) {
    const sharedState = (document.sharedState || []).map((item, index) =>
        stateModel(item, admittedDigest, index, sharedStateId),
    );
    const objectState = (document.objectState || []).map((item, index) =>
        stateModel(item, admittedDigest, index, stateId),
    );
    const functions = plannedModels(document, admittedDigest);
    const functionBySource = new Map(functions.map((item) => [item.sourceId, item]));
    const sharedStateBySource = new Map(sharedState.map((item) => [item.id, item]));
    const objectStateBySource = new Map(objectState.map((item) => [item.id, item]));
    const service = document.projectService;
    return frozen({
        schema: 'entryroot.commit-functions/10',
        package: {
            id: document.package.id,
            version: document.package.version,
            admittedDigest,
            categories: document.package.categories,
        },
        usedBlockTypes: usedBlockTypes(functions),
        sharedState,
        objectState,
        provides: (document.provides || []).map((item) => {
            const target = sharedStateBySource.get(item.state) || objectStateBySource.get(item.state);
            return {
                capability: item.capability,
                kind: target.kind,
                entryId: target.entryId,
                binding: objectStateBySource.has(item.state) ? 'object' : 'package',
            };
        }),
        uses: (document.uses || []).map((item, index) => ({
            id: item.id,
            capability: item.capability,
            kind: item.kind,
            optional: item.optional,
            binding: item.binding || 'package',
            ...(item.fallback === undefined
                ? {}
                : {
                      fallbackState: {
                          id: item.id,
                          kind: item.kind,
                          name: 'EntryRoot 공유 기본값',
                          initial: item.fallback,
                          entryId:
                              (item.binding || 'package') === 'object'
                                  ? stateId(admittedDigest, objectState.length + index)
                                  : sharedStateId(admittedDigest, sharedState.length + index),
                          ...((item.binding || 'package') === 'object'
                              ? {
                                    objectBinding: { ownerDigest: admittedDigest },
                                }
                              : {}),
                      },
                  }),
        })),
        resolvedImports: {},
        dependencyState: [],
        dependencyStatus: 'UNRESOLVED',
        hostServices: [],
        nativeAdapters: (document.nativeAdapters || []).map((item) => ({
            ...(item.nativeType === undefined
                ? { nativeSemantic: item.nativeSemantic }
                : { nativeType: item.nativeType }),
            function: functionBySource.get(item.function).id,
            sourceFunction: item.function,
            inputs: item.inputs,
        })),

        ...(document.valueChoices === undefined ? {} : { valueChoices: document.valueChoices }),
        ...(service === undefined
            ? {}
            : {
                  projectService: {
                      labels: service.labels,
                      ...(service.applyDispatch === undefined
                          ? {}
                          : {
                                applyDispatch: service.applyDispatch,
                            }),
                      ...(service.stepDispatch === undefined
                          ? {}
                          : {
                                stepDispatch: service.stepDispatch,
                            }),
                      ...(service.targetScope === undefined
                          ? {}
                          : {
                                targetScope: service.targetScope,
                            }),
                      ...(service.bindingScope === undefined
                          ? {}
                          : {
                                bindingScope: service.bindingScope,
                            }),
                      objectId: serviceObjectId(admittedDigest),
                      sampleMessageId: serviceMessageId(admittedDigest, 0),
                      applyMessageId: serviceMessageId(admittedDigest, 1),
                      stepFunction: functionBySource.get(service.stepFunction).id,
                      sampleFunction: functionBySource.get(service.sampleFunction).id,
                      applyFunction: functionBySource.get(service.applyFunction).id,
                      cloneFunction: functionBySource.get(service.cloneFunction).id,
                      ...(service.startFunction === undefined
                          ? {}
                          : {
                                startFunction: functionBySource.get(service.startFunction).id,
                            }),
                      ...(service.interpolateFunction === undefined
                          ? {}
                          : {
                                interpolateFunction: functionBySource.get(service.interpolateFunction).id,
                            }),
                      ...(service.leadFunction === undefined
                          ? {}
                          : {
                                leadFunction: functionBySource.get(service.leadFunction).id,
                            }),
                      ...(service.sampleShortcut === undefined
                          ? {}
                          : {
                                sampleShortcut: functionBySource.get(service.sampleShortcut).id,
                            }),
                      ...(service.sampleShortcutLight === undefined
                          ? {}
                          : {
                                sampleShortcutLight: {
                                    function: functionBySource.get(service.sampleShortcutLight.function).id,
                                    unread: [...service.sampleShortcutLight.unread],
                                },
                            }),

                      ...(service.sampleGate === undefined
                          ? {}
                          : {
                                sampleGate: {
                                    list: sharedStateBySource.get(service.sampleGate.state).entryId,
                                    version: Number(service.sampleGate.version),
                                    sent: Number(service.sampleGate.sent),
                                    leadFunction: functionBySource.get(service.sampleGate.lead).id,
                                    leadMessageId: serviceMessageId(admittedDigest, 2),
                                },
                            }),

                      ...(service.interpolateGate === undefined
                          ? {}
                          : {
                                interpolateGate: sharedStateBySource.get(service.interpolateGate).entryId,
                            }),

                      ...(service.signalDelivery === undefined
                          ? {}
                          : {
                                signalDelivery: service.signalDelivery,
                            }),
                  },
              }),
        functions,
    });
}

// 선택 의존성이 빠지면 기본값을 쓴다. 필수 항목이 없거나 제공자가 겹치면 상태 코드로 구분한다.
export function resolveCommitPlanImports(plans, selections = new Map()) {
    const providers = new Map();
    for (const provider of Object.values(HOST_CAPABILITY_PROVIDERS)) {
        providers.set(provider.capability, [{ host: provider }]);
    }
    for (const plan of plans) {
        for (const item of plan.provides || []) {
            if (!providers.has(item.capability)) providers.set(item.capability, []);
            providers.get(item.capability).push({ plan, item });
        }
    }
    return frozen(
        plans.map((plan) => {
            const resolvedImports = {};
            const dependencyState = [];
            const hostServices = [];
            const hostBlockTypes = [];
            let dependencyStatus = 'READY';
            for (const item of plan.uses || []) {
                let matches = providers.get(item.capability) || [];

                const selected = selections.get(item.capability);
                if (matches.length > 1 && selected && !matches.some((match) => match.host)) {
                    const picked = matches.filter(
                        ({ plan }) => plan.package.id + '@' + plan.package.version === selected,
                    );
                    if (picked.length === 1) matches = picked;
                }
                if (matches.length > 1) {
                    dependencyStatus = 'PROVIDER_AMBIGUOUS';
                    if (item.fallbackState) {
                        resolvedImports[item.id] = {
                            kind: item.kind,
                            entryId: item.fallbackState.entryId,
                            binding: item.binding,
                        };
                        dependencyState.push(item.fallbackState);
                    }
                    continue;
                }
                if (matches.length === 1) {
                    const provider = matches[0];
                    const providedKind = provider.host?.kind || provider.item?.kind;
                    const providedBinding = provider.host ? 'package' : provider.item?.binding;
                    if (providedKind !== item.kind || providedBinding !== item.binding) {
                        dependencyStatus = 'PROVIDER_KIND_MISMATCH';
                        if (item.fallbackState) {
                            resolvedImports[item.id] = {
                                kind: item.kind,
                                entryId: item.fallbackState.entryId,
                                binding: item.binding,
                            };
                            dependencyState.push(item.fallbackState);
                        }
                        continue;
                    }
                    if (provider.host) {
                        resolvedImports[item.id] = {
                            kind: item.kind,
                            entryId: provider.host.state.entryId,
                            binding: 'package',
                        };
                        dependencyState.push(provider.host.state);
                        hostServices.push(provider.host.service);
                        hostBlockTypes.push(...provider.host.usedBlockTypes);
                        continue;
                    }
                    const sourceStates =
                        provider.item.binding === 'object'
                            ? provider.plan.objectState
                            : provider.plan.sharedState;
                    const sourceState = sourceStates.find(
                        (candidate) => candidate.entryId === provider.item.entryId,
                    );
                    const state =
                        provider.item.binding === 'object' && sourceState
                            ? {
                                  ...sourceState,
                                  objectBinding: { ownerDigest: provider.plan.package.admittedDigest },
                              }
                            : sourceState;
                    if (!state) throw new Error('COMMIT_PROVIDER_STATE_MISSING');
                    resolvedImports[item.id] = {
                        kind: item.kind,
                        entryId: state.entryId,
                        binding: item.binding,
                    };
                    dependencyState.push(state);
                    continue;
                }
                if (!item.optional || !item.fallbackState) {
                    dependencyStatus = 'PROVIDER_MISSING';
                    continue;
                }
                resolvedImports[item.id] = {
                    kind: item.kind,
                    entryId: item.fallbackState.entryId,
                    binding: item.binding,
                };
                dependencyState.push(item.fallbackState);
            }
            return {
                ...plan,
                usedBlockTypes: [...new Set([...plan.usedBlockTypes, ...hostBlockTypes])].sort(),
                resolvedImports,
                dependencyState: [...new Map(dependencyState.map((item) => [item.entryId, item])).values()],
                dependencyStatus,
                hostServices: [...new Map(hostServices.map((item) => [item.capability, item])).values()],
            };
        }),
    );
}

export function publicBlockSummary(blockTypes) {
    return blockTypes.map((type) => ({
        id: type,
        meaning: `Entry 블록 ${type}`,
    }));
}
