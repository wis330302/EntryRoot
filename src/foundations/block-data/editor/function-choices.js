'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('function-choices', (bindings, link) => {
    const {
        has,
        exactKeys,
        canonical,
        jsonClone,
        pluginFunctionType,
        FUNCTION_CHOICE_TYPE_COMMAND,
        ADAPTER_CHOICE_TYPE_COMMAND,
        withAdapterChoiceField,
        facadeFields,
        changePresentedFunctionType,
        adapterOwner,
        changeAdapterChoiceType,
        pluginMenu,
        liveSavedForm,
        savedFormCallTargets,
    } = bindings;
    let refreshNativeAdapterConfiguration,
        queuePackageCleanup,
        restoreFirstUse,
        materializeFirstUse,
        finishFirstUse,
        adapterChoiceFor,
        switchAdapterChoicePaletteBlock,
        attachAdapterChoice;
    link((ports) => {
        ({
            refreshNativeAdapterConfiguration,
            queuePackageCleanup,
            restoreFirstUse,
            materializeFirstUse,
            finishFirstUse,
            adapterChoiceFor,
            switchAdapterChoicePaletteBlock,
            attachAdapterChoice,
        } = ports);
    });

    const functionChoiceTargetType = (currentType, option) => {
        let targetType = option?.blockType || '';
        const bound = String(currentType).match(/^func_ers0(g?)([0-9a-f]{24})([0-9a-f]{24})[0-9a-z]{4}$/);
        if (bound && option?.boundSuffix) {
            targetType = `func_ers0${bound[1]}${bound[2]}${bound[3]}${option.boundSuffix}`;
        }
        return targetType;
    };
    const materializeFunctionChoiceTarget = (targetType, config, code) => {
        const Entry = globalThis.Entry;
        if (Entry.variableContainer.getFunction(targetType.slice(5))) {
            return { targetType, use: null };
        }
        const packageStates = Entry.getMainWS?.()?.getBlockMenu?.()?.__entryRootPendingPackages;
        const packageState = [...(packageStates?.values?.() || [])].find((state) =>
            config.boundPrefix
                ? state.plan.package.admittedDigest.slice(0, 24) === config.boundPrefix
                : state.plan.functions.some((model) => model.id === targetType.slice(5)),
        );
        if (!packageState) throw new Error('PRESENTATION_FUNCTION_CHOICE_PACKAGE_UNAVAILABLE');
        const objectBinding = config.boundPrefix
            ? [...packageState.objectBindings.values()].find(
                  (binding) => Entry.container?.getObject?.(binding.objectId)?.script === code,
              )
            : null;
        if (config.boundPrefix && !objectBinding) {
            throw new Error('PRESENTATION_FUNCTION_CHOICE_BINDING_UNAVAILABLE');
        }
        if (objectBinding) {
            const model = objectBinding.plan.functions.find(
                (item) => item.binding === 'object' && item.id.slice(-4) === config.boundSuffix,
            );
            if (!model || !objectBinding.functions.has(model.id)) {
                throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
            }
            targetType = `func_${model.id}`;
        }
        const use = materializeFirstUse(packageState, targetType, objectBinding);
        if (!use || !Entry.variableContainer.getFunction(targetType.slice(5))) {
            throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
        }
        return { targetType, use };
    };
    const ensurePluginFunctionChoiceCommand = () => {
        const Entry = globalThis.Entry;
        const current = Entry?.Command?.[FUNCTION_CHOICE_TYPE_COMMAND];
        if (current) return current.__entryRootFunctionChoiceCommand === true;
        if (!Entry?.Command || !Entry?.STATIC?.RECORDABLE) return false;
        const apply = (change, code) => {
            if (
                !exactKeys(change, ['blockId', 'fromType', 'toType']) ||
                typeof change.blockId !== 'string' ||
                !pluginFunctionType.test(change.fromType) ||
                !pluginFunctionType.test(change.toType) ||
                !code?.findById
            ) {
                throw new Error('PRESENTATION_FUNCTION_CHOICE_COMMAND_INVALID');
            }
            const block = code.findById(change.blockId);
            const menu = Entry.getMainWS?.()?.getBlockMenu?.();
            const from = resolvePluginFunctionFacade(menu, change.fromType);
            const to = resolvePluginFunctionFacade(menu, change.toType);
            const sameChoice =
                from?.functionChoice &&
                to?.functionChoice &&
                canonical(from.functionChoice.options.map((item) => item.sourceId)) ===
                    canonical(to.functionChoice.options.map((item) => item.sourceId));
            if (
                !block ||
                block.type !== change.fromType ||
                !sameChoice ||
                !Entry.variableContainer.getFunction(change.toType.slice(5)) ||
                !applyPluginFunctionFacade(change.toType, to)
            ) {
                throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
            }
            changePresentedFunctionType(block, change.toType);
            code.changeEvent?.notify?.();
        };
        const command = {
            do(change, code) {
                apply(change, code);
            },
            state(change, code) {
                return [
                    {
                        blockId: change.blockId,
                        fromType: change.toType,
                        toType: change.fromType,
                    },
                    code,
                ];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: FUNCTION_CHOICE_TYPE_COMMAND,
        };
        Object.defineProperty(command, '__entryRootFunctionChoiceCommand', { value: true });
        Entry.Command[FUNCTION_CHOICE_TYPE_COMMAND] = command;
        return true;
    };
    const ensureAdapterChoiceCommand = () => {
        const Entry = globalThis.Entry;
        const current = Entry?.Command?.[ADAPTER_CHOICE_TYPE_COMMAND];
        if (current) return current.__entryRootAdapterChoiceCommand === true;
        if (!Entry?.Command || !Entry?.STATIC?.RECORDABLE) return false;
        const apply = (change, code) => {
            if (
                !exactKeys(change, ['blockId', 'fromType', 'toType', 'nativeType', 'owner']) ||
                typeof change.blockId !== 'string' ||
                !code?.findById
            ) {
                throw new Error('PRESENTATION_ADAPTER_CHOICE_COMMAND_INVALID');
            }
            const block = code.findById(change.blockId);
            if (!block || block.type !== change.fromType || !Entry.block?.[change.toType]) {
                throw new Error('PRESENTATION_ADAPTER_CHOICE_TARGET_UNAVAILABLE');
            }
            if (pluginFunctionType.test(change.toType)) {
                const config = resolvePluginFunctionFacade(pluginMenu(), change.toType);
                if (!config?.adapterChoice || !applyPluginFunctionFacade(change.toType, config)) {
                    throw new Error('PRESENTATION_ADAPTER_CHOICE_TARGET_UNAVAILABLE');
                }
            }
            changeAdapterChoiceType(block, change.toType, change.nativeType, change.owner);
            code.changeEvent?.notify?.();
        };
        const command = {
            do(change, code) {
                apply(change, code);
            },
            state(change, code) {
                return [{ ...change, fromType: change.toType, toType: change.fromType }, code];
            },
            log() {
                return [];
            },
            recordable: Entry.STATIC.RECORDABLE.SUPPORT,
            validate: false,
            undo: ADAPTER_CHOICE_TYPE_COMMAND,
        };
        Object.defineProperty(command, '__entryRootAdapterChoiceCommand', { value: true });
        Entry.Command[ADAPTER_CHOICE_TYPE_COMMAND] = command;
        return true;
    };
    const ensurePluginFunctionChoicePresentation = () => {
        const Entry = globalThis.Entry;
        const blockViewPrototype = Entry?.BlockView?.prototype;
        if (
            !Entry?.FieldDropdown ||
            !Entry?.FieldDropdownDynamic ||
            !blockViewPrototype?._getSchemaParams ||
            !blockViewPrototype?._getTemplate ||
            !ensurePluginFunctionChoiceCommand() ||
            !ensureAdapterChoiceCommand()
        )
            return false;
        const carrier = (field) => {
            const value = field?._block?.params?.[field._index];
            return value instanceof Entry.Block && value.type === 'text' ? value : null;
        };
        const getCarrierValue = function () {
            return carrier(this)?.params?.[0] ?? this.value ?? '';
        };
        const setCarrierValue = function (value, reDraw) {
            const target = carrier(this);
            if (!target) {
                this.value = value;
                return;
            }
            if (this.value === value && target.params[0] === value) return;
            this.value = value;
            target.params[0] = value;
            if (reDraw) this._blockView.reDraw();
        };
        if (!Entry.FieldEntryRootObject?.__entryRootPresentationField) {
            class FieldEntryRootObject extends Entry.FieldDropdownDynamic {
                getValue() {
                    return getCarrierValue.call(this);
                }

                setValue(value, reDraw) {
                    setCarrierValue.call(this, value, reDraw);
                }

                getOptionCheckedValue() {
                    return this.getValue();
                }

                getTextByValue(value) {
                    const option = this._contents.options?.find((item) => item[1] === value);
                    return option?.[0] ?? (value || globalThis.Lang?.Blocks?.no_target || '');
                }

                renderOptions(...args) {
                    if (!this._menuName && typeof this._menuGenerator === 'function') {
                        const options = this._contents.entryRootNameOptions
                            ? this._contents.entryRootNameOptions(this._block)
                            : this._menuGenerator(this._block);
                        if (Array.isArray(options)) this._contents.options = options;
                    }
                    return super.renderOptions(...args);
                }
            }
            Object.defineProperty(FieldEntryRootObject, '__entryRootPresentationField', { value: true });
            Entry.FieldEntryRootObject = FieldEntryRootObject;
        }
        if (!Entry.FieldEntryRootInputChoice?.__entryRootPresentationField) {
            class FieldEntryRootInputChoice extends Entry.FieldDropdown {
                getValue() {
                    return getCarrierValue.call(this);
                }

                setValue(value, reDraw) {
                    setCarrierValue.call(this, value, reDraw);
                }

                getTextByValue(value) {
                    return (
                        this._contents.options?.find((item) => item[1] === value)?.[0] ?? String(value ?? '')
                    );
                }
            }
            Object.defineProperty(FieldEntryRootInputChoice, '__entryRootPresentationField', { value: true });
            Entry.FieldEntryRootInputChoice = FieldEntryRootInputChoice;
        }
        if (!Entry.FieldEntryRootFunctionChoice?.__entryRootPresentationField) {
            class FieldEntryRootFunctionChoice extends Entry.FieldDropdown {
                getValue() {
                    return this.value ?? this._contents?.selected ?? '';
                }

                applyValue(value) {
                    if (this.getValue() !== value) {
                        this.value = value;
                        this._nextValue = value;
                    }
                    this._setTextValue();
                    this.resize();
                }

                setValue(value) {
                    const option = this._contents?.targets?.[value];
                    if (!option) return;
                    this.value = value;
                }

                command() {
                    const startValue = this._startValue;
                    const nextValue = this._nextValue ?? this.getValue();
                    const code = this._code || this.getCode();
                    delete this._startValue;
                    delete this._nextValue;
                    delete this._code;
                    if (startValue === undefined || startValue === nextValue) return;
                    const option = this._contents?.targets?.[nextValue];
                    const currentType = String(this._block?.type || '');
                    let targetType = functionChoiceTargetType(currentType, option);
                    if (targetType === currentType) return;
                    const menu = Entry.getMainWS?.()?.getBlockMenu?.();
                    let config = resolvePluginFunctionFacade(menu, targetType);
                    if (!config) {
                        throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
                    }
                    if (this._blockView.isInBlockMenu) {
                        if (!Entry.block?.[targetType] || !applyPluginFunctionFacade(targetType, config)) {
                            throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
                        }
                        const mouseDown = this._block.events?.mousedown;
                        if (Array.isArray(mouseDown)) {
                            this._block.events.mousedown = mouseDown.filter(
                                (handler) => handler?.__entryRootFirstUseHandler !== true,
                            );
                        }
                        changePresentedFunctionType(this._block, targetType);
                        return;
                    }
                    let use = null;
                    try {
                        const materialized = materializeFunctionChoiceTarget(targetType, config, code);
                        targetType = materialized.targetType;
                        use = materialized.use;
                        config = resolvePluginFunctionFacade(menu, targetType);
                        if (
                            !Entry.block?.[targetType] ||
                            !config ||
                            !applyPluginFunctionFacade(targetType, config)
                        ) {
                            throw new Error('PRESENTATION_FUNCTION_CHOICE_TARGET_UNAVAILABLE');
                        }
                        Entry.do(
                            FUNCTION_CHOICE_TYPE_COMMAND,
                            {
                                blockId: String(this._block.id),
                                fromType: currentType,
                                toType: targetType,
                            },
                            code,
                        );
                        finishFirstUse(use);
                    } catch (error) {
                        if (use && !use.existing) {
                            restoreFirstUse(use);
                            use.packageState.active = false;
                            refreshNativeAdapterConfiguration();
                        }
                        throw error;
                    }
                }
            }
            Object.defineProperty(FieldEntryRootFunctionChoice, '__entryRootPresentationField', {
                value: true,
            });
            Entry.FieldEntryRootFunctionChoice = FieldEntryRootFunctionChoice;
        }
        if (!Entry.FieldEntryRootAdapterChoice?.__entryRootPresentationField) {
            class FieldEntryRootAdapterChoice extends Entry.FieldDropdown {
                functionSide() {
                    return Boolean(Entry.block?.[this._block?.type]?.__entryRootAdapterChoice);
                }

                getValue() {
                    return this.functionSide()
                        ? (this.value ?? this._contents?.value ?? '')
                        : super.getValue();
                }

                applyValue(value) {
                    if (this.getValue() !== value) {
                        this.value = value;
                        this._nextValue = value;
                    }
                    this._setTextValue();
                    this.resize();
                }

                setValue(value, reDraw) {
                    if (this.functionSide()) {
                        this.value = value;
                        return;
                    }

                    super.setValue('default', reDraw);
                }

                getTextByValue(value) {
                    return (
                        this._contents.options?.find((item) => item[1] === value)?.[0] ?? String(value ?? '')
                    );
                }

                command() {
                    const startValue = this._startValue;
                    const nextValue = this._nextValue ?? this.getValue();
                    const code = this._code || this.getCode();
                    delete this._startValue;
                    delete this._nextValue;
                    delete this._code;
                    if (startValue === undefined || startValue === nextValue) return;
                    const restore = () => {
                        this.value = startValue;
                        this._setTextValue();
                        this.resize();
                    };
                    const block = this._block;
                    const choice = adapterChoiceFor(block?.type);
                    if (!choice) {
                        restore();
                        return;
                    }
                    const toFunction = nextValue !== 'default';
                    if (this._blockView.isInBlockMenu) {
                        switchAdapterChoicePaletteBlock(block, choice, toFunction);
                        return;
                    }
                    if (!toFunction) {
                        Entry.do(
                            ADAPTER_CHOICE_TYPE_COMMAND,
                            {
                                blockId: String(block.id),
                                fromType: String(block.type),
                                toType: choice.customType,
                                nativeType: choice.nativeType,
                                owner: adapterOwner(block),
                            },
                            code,
                        );

                        const history = Entry.stateManager.getUndoStack();
                        const packageState = pluginMenu()?.__entryRootPendingPackages?.get?.(choice.digest);
                        if (packageState && !Entry.stateManager.isIgnoring?.()) {
                            queuePackageCleanup(packageState, history, history.at(-1));
                        }
                        return;
                    }

                    restore();
                    void attachAdapterChoice(block, choice, code);
                }
            }
            Object.defineProperty(FieldEntryRootAdapterChoice, '__entryRootPresentationField', {
                value: true,
            });
            Entry.FieldEntryRootAdapterChoice = FieldEntryRootAdapterChoice;
        }
        if (!blockViewPrototype._getTemplate.__entryRootFunctionChoiceBoundary) {
            const original = blockViewPrototype._getTemplate;
            const wrapped = function (...args) {
                const template = Reflect.apply(original, this, args);
                const choice =
                    this._schema?.__entryRootFunctionChoice || this._schema?.__entryRootAdapterChoice;
                if (!choice || args[0] === Entry.BlockView.RENDER_MODE_TEXT) return template;
                return choice.template;
            };
            Object.defineProperties(wrapped, {
                __entryRootFunctionChoiceBoundary: { value: true },
                __entryRootOriginal: { value: original },
            });
            blockViewPrototype._getTemplate = wrapped;
        }
        if (!blockViewPrototype._getSchemaParams.__entryRootFunctionChoiceBoundary) {
            const original = blockViewPrototype._getSchemaParams;
            const wrapped = function (...args) {
                let params = Reflect.apply(original, this, args) || [];
                if (this._schema?.__entryRootNativeFacade) {
                    const nativeObjectDropdown = Entry.block?.reach_something?.params?.find(
                        (item) => item.type === 'DropdownDynamic' && item.menuName === 'collision',
                    );
                    const appearance = {
                        bgColor: this._schema.outerLine,
                        arrowColor: globalThis.EntryStatic?.colorSet?.arrow?.default?.DEFAULT,
                        roundValue: 2,
                    };
                    const nameOwner = globalThis[Symbol.for('entryroot.name-choices/1')];
                    params = params.map((item, index) => {
                        if (item?.type === 'Dropdown' || item?.type === 'DropdownDynamic') {
                            const carrier = this.block?.params?.[index];
                            if (carrier instanceof Entry.Block && carrier.type === 'text') {
                                return {
                                    ...item,
                                    type:
                                        item.type === 'Dropdown' ? 'EntryRootInputChoice' : 'EntryRootObject',
                                };
                            }
                        }
                        if (item?.entryRootInputWidget === 'name') {
                            const value = this.block?.params?.[index];
                            if (
                                (value instanceof Entry.Block && value.type !== 'text') ||
                                typeof nameOwner?.options !== 'function'
                            )
                                return item;
                            const collection = item.entryRootNameCollection;
                            const fixed = item.entryRootNameFixed || [];
                            const currentName = (block) => block?.params?.[index]?.params?.[0];
                            return {
                                ...(nativeObjectDropdown || {
                                    type: 'DropdownDynamic',
                                    value: null,
                                    fontSize: 10,
                                }),
                                type: 'EntryRootObject',

                                menuName: (block) => {
                                    const name = currentName(block);
                                    return typeof name === 'string' ? [[name, name]] : [];
                                },
                                entryRootNameOptions: (block) =>
                                    nameOwner.options(collection, fixed, currentName(block)),
                                ...appearance,
                            };
                        }
                        if (item?.entryRootInputWidget === 'choice')
                            return {
                                type: 'EntryRootInputChoice',
                                options: item.entryRootChoices.map((value) => [value, value]),
                                ...appearance,
                            };
                        if (
                            ['object', 'collision'].includes(item?.entryRootInputWidget) &&
                            nativeObjectDropdown
                        )
                            return {
                                ...nativeObjectDropdown,
                                type: 'EntryRootObject',
                                menuName: item.entryRootInputWidget === 'collision' ? 'collision' : 'sprites',
                                ...appearance,
                            };
                        return item;
                    });
                }
                const adapterChoice = this._schema?.__entryRootAdapterChoice;
                if (adapterChoice) {
                    return [
                        ...params,
                        {
                            type: 'EntryRootAdapterChoice',
                            options: adapterChoice.options.map((option) => [option.label, option.value]),
                            value: adapterChoice.selected,
                            bgColor: this._schema.outerLine,
                            arrowColor: globalThis.EntryStatic?.colorSet?.arrow?.default?.DEFAULT,
                            roundValue: 2,
                        },
                    ];
                }
                const choice = this._schema?.__entryRootFunctionChoice;
                if (!choice) return params;
                return [
                    ...params,
                    {
                        type: 'EntryRootFunctionChoice',
                        options: choice.options.map((option) => [option.label, option.sourceId]),
                        selected: choice.selected,
                        targets: Object.fromEntries(
                            choice.options.map((option) => [
                                option.sourceId,
                                { blockType: option.blockType, boundSuffix: option.boundSuffix },
                            ]),
                        ),
                        bgColor: this._schema.outerLine,
                        arrowColor: globalThis.EntryStatic?.colorSet?.arrow?.default?.DEFAULT,
                        roundValue: 2,
                    },
                ];
            };
            Object.defineProperties(wrapped, {
                __entryRootFunctionChoiceBoundary: { value: true },
                __entryRootOriginal: { value: original },
            });
            blockViewPrototype._getSchemaParams = wrapped;
        }
        return true;
    };
    const restorePluginFunctionFacade = (blockType) => {
        const schema = globalThis.Entry?.block?.[blockType];
        const backup = schema?.__entryRootNativeFacade;
        if (schema && backup) {
            for (const field of facadeFields) {
                const item = backup[field];
                if (item.own) schema[field] = item.value;
                else delete schema[field];
            }
            delete schema.__entryRootNativeFacade;
        }
        if (schema) delete schema.__entryRootBlockIcon;
        if (schema) delete schema.__entryRootVisualIconOnly;
        if (schema) delete schema.__entryRootFunctionChoice;
        if (schema) delete schema.__entryRootAdapterChoice;
        return Boolean(schema);
    };
    const applyPluginFunctionFacade = (blockType, config) => {
        const schema = globalThis.Entry?.block?.[blockType];
        if (!schema || !config) return false;
        if (config.storedWorker) {
            if (schema.__entryRootNativeFacade) restorePluginFunctionFacade(blockType);

            if (typeof schema.template === 'string')
                schema.template = schema.template.replace(/%1(?!\d)/g, '');
            return true;
        }
        if (!schema.__entryRootNativeFacade) {
            const backup = Object.fromEntries(
                facadeFields.map((field) => [field, { own: has(schema, field), value: schema[field] }]),
            );
            Object.defineProperty(schema, '__entryRootNativeFacade', {
                configurable: true,
                value: backup,
            });
        } else if (schema.params?.at?.(-1)?.type === 'Indicator') {
            schema.__entryRootNativeFacade.params = {
                own: has(schema, 'params'),
                value: schema.params,
            };
            schema.__entryRootNativeFacade.template = {
                own: has(schema, 'template'),
                value: schema.template,
            };
        }
        const nativeEvents = schema.__entryRootNativeFacade.events.value || {};
        const events = {};
        for (const name of ['dataAdd', 'dataDestroy']) {
            if (Array.isArray(nativeEvents[name])) events[name] = nativeEvents[name].slice();
        }
        if (schema.__entryRootFirstUseHandler) {
            events.mousedown = [schema.__entryRootFirstUseHandler];
        }
        if (config.nativeType) {
            const source = globalThis.Entry?.block?.[config.nativeType];
            const sourceTemplate =
                typeof source?.template === 'string'
                    ? source.template
                    : globalThis.Lang?.template?.[config.nativeType];
            if (
                !source ||
                !source.skeleton ||
                !Array.isArray(source.params) ||
                typeof sourceTemplate !== 'string'
            )
                return false;
            schema.skeleton = source.skeleton;
            schema.color = source.color;
            schema.outerLine = source.outerLine;
            schema.emphasizedColor = source.emphasizedColor;
            schema.class = 'function_executor';
            const offset = config.nativeInputOffset || 0;
            schema.params = [
                ...(schema.__entryRootNativeFacade.params.value || []).slice(0, offset),
                ...source.params,
            ].map((item) => (item && typeof item === 'object' ? { ...item } : item));
            schema.template = sourceTemplate.replace(/%(\d+)/g, (_, n) => '%' + (Number(n) + offset));
            schema.events = events;
            schema.isFor = [`category_${config.category}`];
            delete schema.__entryRootBlockIcon;
            delete schema.__entryRootVisualIconOnly;
            delete schema.__entryRootFunctionChoice;
            if (config.adapterChoice) {
                Object.defineProperty(schema, '__entryRootAdapterChoice', {
                    configurable: true,
                    writable: true,
                    value: {
                        ...config.adapterChoice,
                        template: withAdapterChoiceField(schema.template, schema.params),
                    },
                });
            } else {
                delete schema.__entryRootAdapterChoice;
            }
            return true;
        }
        delete schema.__entryRootAdapterChoice;
        schema.skeleton =
            config.kind === 'boolean'
                ? 'basic_boolean_field'
                : config.kind === 'value'
                  ? 'basic_string_field'
                  : 'basic';
        schema.color = config.blockColor;
        schema.outerLine = config.outerLine;
        schema.emphasizedColor = config.emphasizedColor;
        schema.class = 'function_executor';
        let parameterIcon = false;

        let inputIndex = 0;
        const nativeObjectDropdown = globalThis.Entry?.block?.reach_something?.params?.find(
            (item) => item.type === 'DropdownDynamic' && item.menuName === 'collision',
        );
        if (
            config.inputWidgets?.some((widget) => ['object', 'collision'].includes(widget)) &&
            !nativeObjectDropdown
        ) {
            return false;
        }
        schema.params = (schema.__entryRootNativeFacade.params.value || [])
            .flatMap((item) => {
                if (item?.type !== 'Indicator') return [item];
                if (config.kind !== 'normal' || !config.blockIcon) return [];
                parameterIcon = true;
                return [{ ...item, type: 'EntryRootIndicator', img: config.blockIcon, size: 11 }];
            })
            .map((raw) => {
                if (raw?.type !== 'Block') return raw;

                const fallback = config.inputDefaults?.[inputIndex];
                const item =
                    raw.value === undefined && fallback !== undefined
                        ? { ...raw, value: jsonClone(fallback) }
                        : raw;
                const widget = config.inputWidgets?.[inputIndex++] || null;

                if (widget?.widget === 'choice')
                    return {
                        ...item,
                        entryRootInputWidget: 'choice',
                        entryRootChoices: widget.choices,
                    };
                if (widget?.widget === 'name')
                    return {
                        ...item,
                        entryRootInputWidget: 'name',
                        entryRootNameCollection: widget.collection,
                        entryRootNameFixed: widget.fixed,
                    };
                if (widget === 'hidden') return item;
                return ['object', 'collision'].includes(widget)
                    ? { ...item, entryRootInputWidget: widget }
                    : widget
                      ? { ...item, defaultType: widget }
                      : item;
            });
        if (parameterIcon) {
            Object.defineProperty(schema, '__entryRootBlockIcon', {
                configurable: true,
                writable: true,
                value: config.blockIcon,
            });
        } else {
            delete schema.__entryRootBlockIcon;
        }
        delete schema.__entryRootVisualIconOnly;
        if (config.functionChoice) {
            Object.defineProperty(schema, '__entryRootFunctionChoice', {
                configurable: true,
                writable: true,
                value: { ...config.functionChoice, template: config.template },
            });
        } else {
            delete schema.__entryRootFunctionChoice;
        }
        schema.template = parameterIcon
            ? `${config.schemaTemplate} %${schema.params.length}`
            : config.schemaTemplate;
        schema.events = events;
        schema.isFor = [`category_${config.category}`];
        return true;
    };
    const storedWorker = Object.freeze({ storedWorker: true });
    const resolvePluginFunctionFacade = (menu, blockType) => {
        const facades = menu?.__entryRootFacadeByBlockType;
        if (!String(blockType).startsWith('func_')) return facades?.get?.(blockType) ?? null;

        const savedTarget = liveSavedForm() ? savedFormCallTargets().get(String(blockType).slice(5)) : null;
        if (savedTarget) {
            const original = String(savedTarget.id).match(/^ers0g?([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/);
            if (!original) return null;
            const config =
                facades?.get?.(`func_${savedTarget.id}`) ||
                [...(facades?.values?.() || [])].find(
                    (item) => item.boundPrefix === original[1] && item.boundSuffix === original[2],
                );

            return config && !config.nativeType ? config : null;
        }
        const publicShared = String(blockType).match(/^func_ers0g([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/);
        if (publicShared) {
            const config = [...(facades?.values?.() || [])].find(
                (item) => item.boundPrefix === publicShared[1] && item.boundSuffix === publicShared[2],
            );
            if (config) {
                const shifted = (text) => text?.replace(/%(\d+)/g, (_, n) => '%' + (Number(n) + 1));
                return {
                    ...config,
                    nativeInputOffset: 1,
                    schemaTemplate: shifted(config.schemaTemplate),
                    template: shifted(config.template),
                    inputWidgets: [null, ...(config.inputWidgets || [])],
                    inputDefaults: [undefined, ...(config.inputDefaults || [])],
                };
            }
            return facades?.get?.(blockType) ?? storedWorker;
        }
        const direct = facades?.get?.(blockType);
        if (direct) return direct;
        const match = String(blockType).match(/^func_ers0([0-9a-f]{24})[0-9a-f]{24}([0-9a-z]{4})$/);
        if (!match) return null;
        for (const config of facades?.values?.() || []) {
            if (config.boundPrefix === match[1] && config.boundSuffix === match[2]) {
                return config;
            }
        }
        return null;
    };
    const suppressPluginFunctionEditEvent = (block) => {
        const handlers = block?.events?.dblclick;
        if (!Array.isArray(handlers) || !handlers.length) {
            return false;
        }

        handlers.splice(0);
        return true;
    };
    const reconcilePluginFunctionEditEvents = (menu, onlyBlockType = '') => {
        let changed = 0;
        for (const item of globalThis.Entry?.variableContainer?._functionRefs || []) {
            const block = item?.block;
            const blockType = String(block?.type || '');
            if (
                (onlyBlockType && blockType !== onlyBlockType) ||
                !resolvePluginFunctionFacade(menu, blockType)
            )
                continue;
            block._schema = globalThis.Entry?.block?.[blockType] || block._schema;
            if (suppressPluginFunctionEditEvent(block)) changed += 1;
        }
        return changed;
    };
    const ensurePluginFunctionReferenceBoundary = () => {
        const Entry = globalThis.Entry;
        const container = Entry?.variableContainer;
        const current = container?.addRef;
        if (typeof current !== 'function') return false;
        if (current.__entryRootPluginFunctionReferenceBoundary === true) return true;
        const wrapped = function (type, block, ...args) {
            const result = Reflect.apply(current, this, [type, block, ...args]);
            if (type !== '_functionRefs') return result;
            const blockType = String(block?.type || '');
            const menu = pluginMenu();
            const config = resolvePluginFunctionFacade(menu, blockType);
            if (!config) return result;
            applyPluginFunctionFacade(blockType, config);
            block._schema = Entry.block?.[blockType] || block._schema;

            suppressPluginFunctionEditEvent(block);
            return result;
        };
        Object.defineProperties(wrapped, {
            __entryRootPluginFunctionReferenceBoundary: { value: true },
            __entryRootOriginal: { value: current },
        });
        container.addRef = wrapped;
        return true;
    };

    return {
        functionChoiceTargetType,
        ensurePluginFunctionChoicePresentation,
        restorePluginFunctionFacade,
        applyPluginFunctionFacade,
        resolvePluginFunctionFacade,
        suppressPluginFunctionEditEvent,
        reconcilePluginFunctionEditEvents,
        ensurePluginFunctionReferenceBoundary,
    };
});
