'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('dropdowns', (bindings) => {
    const {
        JSON,
        jsonClone,
        schedule,
        pluginMenu,
        resolvePluginFunctionFacade,
        applyPluginFunctionFacade,
        templateInputsOf,
        changePresentedFunctionType,
        prepareFirstUseObjectBindings,
        prepareObjectFirstUse,
        finishObjectFirstUse,
        discardPreparedObjectUse,
        materializeFirstUse,
        finishFirstUse,
        restoreFirstUse,
        refreshLazyPackagePlan,
        refreshNativeAdapterConfiguration,
        reconcileAfterPlacement,
        DROPDOWN_COMMAND,
        adapterChoiceFor,
        queuePackageCleanup,
    } = bindings;
    const spec = globalThis[Symbol.for('entryroot.dropdown-options/1')];
    let hooks;

    function attach(Entry) {
        if (!Entry?.FieldDropdown?.prototype?.renderOptions) return false;
        for (const Type of [
            Entry.FieldDropdown,
            Entry.FieldDropdownDynamic,
            Entry.FieldDropdownExtra,
            Entry.FieldKeyboard,
        ]) {
            const proto = Type?.prototype;
            if (!proto || !Object.hasOwn(proto, 'renderOptions') || hooks.installed.has(proto)) continue;
            const original = proto.renderOptions;
            if (typeof original !== 'function') continue;
            const wrapped = function (...args) {
                let view;
                try {
                    view = hooks.controller?.open(this);
                } catch {
                    /* 알 수 없는 필드는 순정으로 연다. */
                }
                return Reflect.apply(original, view || this, args);
            };
            proto.renderOptions = wrapped;
            hooks.installed.set(proto, { original, wrapped });
        }
        return true;
    }
    function detach() {
        hooks.controller = null;
        for (const [proto, { original, wrapped }] of hooks.installed) {
            if (proto.renderOptions !== wrapped) continue;
            proto.renderOptions = original;
            hooks.installed.delete(proto);
        }
    }

    const languageOf = () =>
        globalThis.Lang?.type || globalThis.document?.documentElement?.lang?.split('-')[0] || 'ko';

    function joinDropdownChoices(sources, states, facades) {
        if (!sources?.length) return;
        const installed = new Map();
        for (const [digest, state] of states) {
            const functions = new Map();
            for (const model of state.plan.functions) {
                if (model.visibility !== 'public') continue;
                const type = 'func_' + model.id;
                const config = facades.get(type);
                if (!config?.dropdownTarget || config.nativeType) continue;
                functions.set(model.sourceId, { config, type, model });
            }
            const packageId = state.plan.package.id;
            installed.set(packageId, { functions, source: { packageId, digest } });
        }
        const signature = ({ config, model }) =>
            JSON.stringify([
                config.kind,
                templateInputsOf(model).map((input) => input.kind === 'boolean'),
                config.inputWidgets.map((w) => w === 'hidden'),
            ]);
        const joins = new Map();
        for (const source of sources) {
            const provider = installed.get(source.packageId);
            if (!provider || provider.source.digest !== source.digest) continue;
            for (const { target, options } of source.rules) {
                if (target.input !== '@choice') continue;
                const owner = installed.get(target.plugin);
                const parent = owner?.functions.get(target.function);
                if (!parent?.config.functionChoice || parent.config.dropdownTarget.group !== target.function)
                    continue;
                for (const item of options) {
                    const child = provider.functions.get(item.action.call);
                    if (!child || child.config.functionChoice || signature(child) !== signature(parent))
                        continue;
                    const join = { child, parent, item, source: owner.source };
                    joins.set(child.type, joins.has(child.type) ? null : join);
                }
            }
        }
        for (const join of joins.values()) {
            if (!join) continue;
            const { child, parent, item, source } = join;
            const group = parent.config.functionChoice;
            const label = item.labels[languageOf()] || item.labels.en;
            child.config.template = parent.config.template;
            child.config.functionChoice = {
                selected: child.model.sourceId,
                options: [{ sourceId: child.model.sourceId, label, blockType: child.type }],
            };
            child.config.joinedChoice = {
                source,
                group: parent.model.sourceId,
                pairs: group.options.map((option) => [option.label, option.sourceId]),
            };
        }
    }

    const stateFor = (digest) => pluginMenu()?.__entryRootPendingPackages?.get(digest);
    const configFor = (type) => resolvePluginFunctionFacade(pluginMenu(), type);
    function describe(field) {
        const block = field._block;
        const schema = block._schema;
        const flow = schema.__entryRootFlowChoice;
        const config = configFor(block.type);
        const target = config?.dropdownTarget;
        const native = flow?.nativeBlock || config?.nativeType;
        const offset = config?.nativeInputOffset || 0;
        const index = field._index;
        const param = schema.params?.[index];
        const keys = ['#' + (index + 1)];
        const addKeys = (map, i) => {
            for (const [key, position] of Object.entries(map || {})) if (position === i) keys.push(key);
        };
        addKeys(schema.paramsKeyMap, index);
        if (native) addKeys(globalThis.Entry.block[native]?.paramsKeyMap, index - offset);
        const mode =
            field._contents.type === 'EntryRootAdapterChoice' || keys.includes('ENTRYROOT_FLOW_MODE');
        const choice = field._contents.type === 'EntryRootFunctionChoice';
        const input = mode ? '@mode' : choice ? '@choice' : target?.inputs[index - offset];
        const collection = param?.entryRootNameCollection?.split(':')[1];
        const joined = choice ? config?.joinedChoice : null;
        const plugin = target?.plugin || (flow && stateFor(flow.ownerKey)?.plan.package.id);
        if (input) keys.push(input);
        return {
            blocks: [block.type, native].filter(Boolean),
            keys,
            menu: field._menuName,
            plugin: joined?.source.packageId || plugin,
            self: plugin,
            joined,
            function: joined?.group || target?.function || native,
            group: target?.group,
            input,
            collection,
            text:
                block.params[index]?.type === 'text' &&
                ['choice', 'name'].includes(param?.entryRootInputWidget),
        };
    }

    const snapshot = (block) => ({ type: block.type, params: jsonClone(block.toJSON().params || []) });
    const editable = (field) => {
        const Entry = globalThis.Entry;
        return (
            !field._block.readOnly &&
            !field.getBoard?.()?.readOnly &&
            Entry.engine?.isState?.('stop') &&
            !Entry.Func?.isEdit
        );
    };
    function callTarget(field, row) {
        const state = stateFor(row.source.digest);
        if (!state || state.active || state.plan.package.id !== row.source.packageId || !editable(field))
            return null;
        const block = field._block;
        const schema = block._schema;
        const kind = { basic: 'normal', basic_string_field: 'value', basic_boolean_field: 'boolean' }[
            schema.skeleton
        ];
        if (!kind || schema.event || schema.statements?.length || block.statements?.length) return null;
        const action = row.item.action;
        const model = state.plan.functions.find(
            (item) => item.sourceId === action.call && item.visibility === 'public',
        );
        const palette = model && 'func_' + model.id;
        const config = palette && configFor(palette);
        if (!config || config.kind !== kind || config.nativeType || block.type === palette) return null;
        const from = configFor(block.type);
        if (
            from?.dropdownTarget?.plugin === row.source.packageId &&
            from.dropdownTarget.function === action.call
        )
            return null;
        const inputs = templateInputsOf(model);
        const positions = [];
        for (let i = from?.nativeInputOffset || 0; i < schema.params.length; i++) {
            const param = schema.params[i];
            if (['Indicator', 'EntryRootIndicator', 'LineBreak'].includes(param.type)) continue;
            if (i === schema.paramsKeyMap?.ENTRYROOT_FLOW_MODE) continue;
            const value = block.params[i];
            if (param.type === 'Text' && value == null) continue;
            if (i === field._index && !action.retain) {
                if (value instanceof globalThis.Entry.Block && value.type !== 'text') return null;
                continue;
            }
            const input = inputs[positions.length];
            if (!input || (input.kind === 'boolean') !== (param.accept === 'boolean')) return null;
            if (
                !(value instanceof globalThis.Entry.Block) &&
                !['string', 'number', 'boolean'].includes(typeof value)
            )
                return null;
            positions.push(i);
        }
        if (positions.length !== inputs.length) return null;
        return { state, palette, positions, bound: model.binding === 'object', joined: config.joinedChoice };
    }
    function exchange(block, next) {
        const Entry = globalThis.Entry;
        const config = configFor(next.type);
        if (!Entry.block[next.type] || (config && !applyPluginFunctionFacade(next.type, config))) {
            throw Error('DROPDOWN_TARGET_UNAVAILABLE');
        }
        const oldEvents = block._schema.events || {};
        for (const [key, list] of Object.entries(block.events || {})) {
            if (Array.isArray(list))
                block.events[key] = list.filter(
                    (handler) => !handler?.__entryRootFirstUseHandler && !oldEvents[key]?.includes?.(handler),
                );
        }
        for (const child of block.params) if (child instanceof Entry.Block) child.destroyView();
        block.set({ params: jsonClone(next.params) });
        changePresentedFunctionType(block, next.type);
    }
    const issue = (code, id, from, to) => {
        const change = { id, from, to };
        hooks.issued.set(change, code);
        return change;
    };
    function ensureCommand(Entry) {
        const previous = Entry.Command?.[DROPDOWN_COMMAND];
        if (previous) return previous.__entryRootDropdown === true;
        if (!Entry.Command || !Entry.STATIC?.RECORDABLE) return false;
        const check = (change, code) => {
            if (!code || hooks.issued.get(change) !== code) throw Error('DROPDOWN_COMMAND_INVALID');
        };
        Entry.Command[DROPDOWN_COMMAND] = {
            __entryRootDropdown: true,
            do(change, code) {
                check(change, code);
                const block = code.findById(change.id);
                if (block?.type !== change.from.type) throw Error('DROPDOWN_BLOCK_CHANGED');
                try {
                    exchange(block, change.to);
                    code.changeEvent?.notify?.();
                } catch (error) {
                    exchange(block, change.from);
                    throw error;
                }
            },
            state(change, code) {
                check(change, code);
                return [issue(code, change.id, change.to, change.from), code];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: DROPDOWN_COMMAND,
        };
        return true;
    }

    function modes(field, slot) {
        if (slot.input !== '@mode') return [];
        const menu = pluginMenu();
        const Entry = globalThis.Entry;
        const block = field._block;
        const here = block._schema.__entryRootAdapterChoice?.customType || block.type;
        const native = menu?.__entryRootFlowChoiceTargets?.get(here);
        if (!native) return [];
        const entries = [];
        for (const [type, name] of menu.__entryRootFlowChoiceTargets) {
            if (name !== native) continue;
            const schema = Entry.block[type];
            const owner = schema?.__entryRootFlowChoice;
            const state = owner && stateFor(owner.ownerKey);
            if (!state) continue;
            const adapter = menu.__entryRootAdapterChoices.get(type);
            const options = schema.params[schema.paramsKeyMap.ENTRYROOT_FLOW_MODE].options;
            if (owner.kind === 'adapter' && !adapter) continue;
            const [label, selected] = options.find((pair) => pair[1] !== 'default');
            const plugin = state.plan.package.id;
            entries.push({
                here: type === here,
                type,
                native,
                plugin,
                options,
                selected,
                label: label + ' · ' + spec.displayName(state.providerName, plugin),
                state,
                adapter,
            });
        }
        return entries.sort((a, b) => a.plugin.localeCompare(b.plugin, 'en'));
    }
    function mergedModes(entries, pairs, value) {
        const providers = new Map();
        const targets = new Map();
        const plain = pairs.find((pair) => pair[1] === 'default');
        const all = [plain];
        let current = plain;
        for (const mode of entries) {
            const original = mode.options.find((pair) => pair[1] === mode.selected);
            const pair = [mode.label, mode.selected];
            providers.set(mode.plugin, { pairs: mode.options, value: mode.here ? value : 'default' });
            targets.set(original, mode);
            targets.set(pair, mode);
            all.push(pair);
            if (mode.here && value === mode.selected) current = pair;
        }
        return { all, providers, targets, current };
    }
    async function switchBlock(field, row, current) {
        const Entry = globalThis.Entry;
        const block = field._block;
        if (!current() || !editable(field)) return;
        const mode = row.mode;
        const target = mode
            ? {
                  state: mode.state,
                  palette: mode.adapter?.paletteType || mode.type,
                  bound: Boolean(mode.adapter),
              }
            : callTarget(field, row);
        if (!target || target.state.active) return;
        const { state, palette, positions, bound } = target;
        const from = snapshot(block);
        const text = (value) => ({
            id: Entry.Utils.generateId(),
            type: 'text',
            params: [String(value)],
            statements: [],
        });
        const offset = configFor(block.type)?.nativeInputOffset || 0;
        const params = mode
            ? from.params.slice(offset, offset + Entry.block[mode.native].params.length)
            : positions.map((i) => {
                  const p = from.params[i];
                  return p && typeof p === 'object' ? p : text(p);
              });
        if (mode && !bound) params.push(mode.selected);
        if (field._blockView.isInBlockMenu) {
            try {
                exchange(block, { type: palette, params });
            } catch (error) {
                exchange(block, from);
                throw error;
            }
            return;
        }
        const previous = adapterChoiceFor(from.type);
        const cleanup = () => {
            if (!previous || previous.digest === state.plan.package.admittedDigest) return;
            const history = Entry.stateManager.getUndoStack();
            const prior = stateFor(previous.digest);
            if (prior && !Entry.stateManager.isIgnoring?.())
                queuePackageCleanup(prior, history, history.at(-1));
        };
        const code = block.getCode();
        const unchanged = () =>
            current() &&
            code.findById(String(block.id)) === block &&
            editable(field) &&
            JSON.stringify(snapshot(block)) === JSON.stringify(from);
        if (!ensureCommand(Entry) || !unchanged()) return;
        if (mode && !bound) {
            Entry.do(DROPDOWN_COMMAND, issue(code, String(block.id), from, { type: palette, params }), code);
            cleanup();
            return;
        }
        refreshLazyPackagePlan(state);
        if (state.plan.dependencyStatus !== 'READY') throw Error('DROPDOWN_DEPENDENCY');
        let use;
        if (bound) {
            const object = Entry.container.getAllObjects().find((item) => item.script === code);
            if (!object) throw Error('DROPDOWN_OBJECT_UNAVAILABLE');
            const bindings = await prepareFirstUseObjectBindings(state, object, palette);
            if (!unchanged() || state.active || stateFor(state.plan.package.admittedDigest) !== state) return;
            for (const binding of bindings) state.objectBindings.set(binding.objectId, binding);
            use = prepareObjectFirstUse(state, palette, palette, bindings);
        } else use = materializeFirstUse(state, palette);
        if (!use) throw Error('DROPDOWN_PREPARE_FAILED');
        if (Number.isInteger(use.candidatePublicOwner)) params.unshift(text(use.candidatePublicOwner));
        try {
            Entry.do(
                DROPDOWN_COMMAND,
                issue(code, String(block.id), from, { type: use.blockType, params }),
                code,
            );
        } catch (error) {
            if (bound) discardPreparedObjectUse(use);
            else if (!use.existing) restoreFirstUse(use);
            state.active = false;
            refreshNativeAdapterConfiguration();
            throw error;
        }
        if (bound) finishObjectFirstUse({ ...use, healBlock: block, adapterOwnerApplied: true });
        else finishFirstUse(use);
        if (block.type !== use.blockType || !Entry.variableContainer.getFunction(use.blockType.slice(5))) {
            throw Error('DROPDOWN_COMMIT_FAILED');
        }
        cleanup();
        reconcileAfterPlacement();
    }

    function configureDropdowns(sources, grouped, host) {
        hooks = host;
        if (!sources.length && !grouped) {
            detach();
            return true;
        }
        if (!spec || !attach(globalThis.Entry)) return false;
        const ordered = spec.ordered(sources);
        const open = (field) => {
            const block = field._block;
            const type = block.type;
            const pairs = field._contents.options || [];
            if (!Array.isArray(pairs) || !pairs.every(Array.isArray)) return;
            const value = field.getValue();
            const slot = describe(field);
            const language = languageOf();
            const entries = grouped ? modes(field, slot) : [];
            const shared = entries.length > 1 ? mergedModes(entries, pairs, value) : null;
            const joined = slot.joined;
            const options = spec.options(
                ordered,
                slot,
                joined?.pairs || shared?.all || pairs,
                shared?.current || value,
                language,
                shared?.providers,
            );
            if (!options.length && !shared && !joined) return;
            const tokens = new Map();
            let number = 0;
            const taken = new Set(pairs.map((p) => String(p[1])));
            const combined = joined
                ? []
                : shared
                  ? pairs.filter((pair) => pair[1] === 'default')
                  : pairs.slice();
            const captions = new Set(combined.map((p) => String(p[0])));
            const unique = (label) => {
                let name = label;
                for (let n = 2; captions.has(name); n++) name = '(' + n + ') ' + label;
                captions.add(name);
                return name;
            };
            const append = (row, title) => {
                let token;
                do {
                    token = '__erd_' + ++number;
                } while (taken.has(token));
                tokens.set(token, row);
                combined.push([unique(title), token]);
            };
            const delegated = (call, label) => {
                const row = { label, source: joined.source, item: { action: { call } } };
                if (callTarget(field, row)) append(row, label);
            };
            if (joined) for (const [label, call] of joined.pairs) delegated(call, label);
            if (shared)
                for (const mode of entries) {
                    if (mode.here) combined.push([unique(mode.label), mode.selected]);
                    else append({ mode }, mode.label);
                }
            for (const row of options) {
                const target = shared?.targets.get(row.pair);
                if (target && !target.here) {
                    append({ mode: target }, row.label);
                } else if (row.pair && joined) {
                    delegated(row.pair[1], row.label);
                } else if (row.pair) {
                    if (shared) row.pair = pairs.find((p) => p[1] === row.pair[1]);
                    if (row.pair) append(row, row.label);
                } else if (joined && slot.self === row.source.packageId && row.item.action.call === value) {
                    combined.push([unique(row.label), value]);
                } else {
                    const action = callTarget(field, row);
                    if (!action) continue;
                    const suffix = action.joined
                        ? ''
                        : language === 'ko'
                          ? ' (블록 전환)'
                          : ' (replace block)';
                    append(row, row.label + suffix);
                }
            }
            if (!tokens.size) return;
            const contents = { ...field._contents, options: combined };
            const current = () =>
                hooks.controller?.open === open &&
                field._block === block &&
                block.type === type &&
                field.getValue() === value;
            const apply = (selected, ...args) => {
                const row = tokens.get(selected);
                if (!row) return field.applyValue(selected, ...args);
                if (!current()) return;
                if (row.pair) {
                    const [label, raw] = row.pair;
                    if (
                        row.item.action.text ||
                        field._contents.options?.some((p) => p[0] === label && p[1] === raw)
                    ) {
                        return field.applyValue(raw, ...args);
                    }
                    return;
                }

                schedule(() => switchBlock(field, row, current)).catch(() => {
                    globalThis.Entry?.toast?.warning?.('EntryRoot', '블록을 전환하지 못했습니다.');
                });
            };
            return new Proxy(field, {
                get(target, key) {
                    if (key === '_contents') return contents;
                    if (key === '_convert')
                        return (label, raw) => (tokens.has(raw) ? label : target._convert(label, raw));
                    if (key === 'applyValue') return apply;
                    if (key === 'destroyOption') return target.destroyOption.bind(target);
                    return Reflect.get(target, key, target);
                },
            });
        };
        hooks.controller = { open };
        return true;
    }
    return { configureDropdowns, joinDropdownChoices };
});
