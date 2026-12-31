'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('presentation-validation', (bindings) => {
    const {
        has,
        exactKeys,
        canonical,
        pluginFunctionType,
        withAdapterChoiceField,
        exactOptionalKeys,
        localIdPattern,
        paletteOrder,
        validatePlan,
    } = bindings;

    const validateCategories = (categories) => {
        const labelRules = {
            ko: { codePoints: 5, words: 1 },
            en: { codePoints: 9, words: 1 },
            jp: { codePoints: 8, words: 1 },
            vn: { codePoints: 17, words: 4 },
        };
        const invalidText = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
        const validLabel = (value, language) => {
            const rule = labelRules[language];
            return (
                typeof value === 'string' &&
                [...value].length >= 1 &&
                [...value].length <= rule.codePoints &&
                value.normalize('NFC') === value &&
                value.trim() === value &&
                !/[^\S ]/u.test(value) &&
                !value.includes('  ') &&
                value.split(' ').length <= rule.words &&
                !invalidText.test(value)
            );
        };
        if (!Array.isArray(categories) || categories.length > 128) {
            throw new Error('PRESENTATION_CATEGORIES_INVALID');
        }
        const categoryIds = new Set();
        const blockTypes = new Set();
        const presented = [];
        for (const category of categories) {
            const labelKeys =
                category?.labels && typeof category.labels === 'object' && !Array.isArray(category.labels)
                    ? Object.keys(category.labels)
                    : [];
            const iconUrls = category?.iconUrls;
            const declaredAppearance = category?.appearance;
            const vectorIcons = category?.icons;
            const vectorMode = vectorIcons !== undefined;
            const customAppearanceValid =
                declaredAppearance === undefined
                    ? !vectorMode
                    : exactOptionalKeys(
                          declaredAppearance,
                          [
                              'blockColor',
                              'outerLine',
                              'selectedColor',
                              ...(vectorMode ? ['emphasizedColor'] : []),
                          ],
                          vectorMode ? [] : ['emphasizedColor'],
                      ) &&
                      Object.values(declaredAppearance).every(
                          (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value),
                      );
            const vectorIconsValid =
                !vectorMode ||
                (exactKeys(vectorIcons, ['normal', 'selected', 'block']) &&
                    Object.values(vectorIcons).every(
                        (icon) =>
                            exactKeys(icon, ['layers']) &&
                            Array.isArray(icon.layers) &&
                            icon.layers.length >= 1 &&
                            icon.layers.length <= 64,
                    ));
            let customIconValid = false;
            if (iconUrls && exactKeys(iconUrls, ['normal', 'selected', 'block'])) {
                const values = Object.values(iconUrls);
                const dataIcons = values.every(
                    (value) =>
                        typeof value === 'string' &&
                        /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) &&
                        value.length <= 131072,
                );
                let extensionIcons = false;
                if (!dataIcons) {
                    try {
                        const urls = values.map((value) => new URL(value));
                        const allowedPath = (url) =>
                            ['/entry/plugin-package.svg', '/entry/plugin-package-on.svg'].includes(
                                url.pathname,
                            ) || /^\/official\/[a-z0-9][a-z0-9._/-]*\.svg$/.test(url.pathname);
                        extensionIcons = urls.every(
                            (url) =>
                                url.protocol === 'chrome-extension:' &&
                                /^[a-p]{32}$/.test(url.hostname) &&
                                url.hostname === urls[0].hostname &&
                                allowedPath(url) &&
                                !url.search &&
                                !url.hash,
                        );
                    } catch {
                        extensionIcons = false;
                    }
                }
                customIconValid = vectorMode ? dataIcons || extensionIcons : extensionIcons;
            }
            if (
                !exactOptionalKeys(
                    category,
                    ['id', 'labels', 'title', 'blocks', 'iconUrls'],
                    ['color', 'icon', 'appearance', 'icons'],
                ) ||
                !/^erplugin_[0-9a-f]{24}_[a-z][a-z0-9_-]{0,63}$/.test(category.id) ||
                (vectorMode
                    ? has(category, 'color') || has(category, 'icon')
                    : !localIdPattern.test(category.color) || !localIdPattern.test(category.icon)) ||
                !customAppearanceValid ||
                !vectorIconsValid ||
                !customIconValid ||
                !labelKeys.includes('ko') ||
                !labelKeys.includes('en') ||
                labelKeys.some((key) => !has(labelRules, key) || !validLabel(category.labels[key], key)) ||
                typeof category.title !== 'string' ||
                [...category.title].length < 1 ||
                [...category.title].length > 128 ||
                invalidText.test(category.title) ||
                !Array.isArray(category.blocks) ||
                category.blocks.length < 1 ||
                category.blocks.length > 256 ||
                categoryIds.has(category.id)
            ) {
                throw new Error('PRESENTATION_CATEGORY_INVALID');
            }
            const languageType = globalThis.Lang?.type;
            const fallbackType = globalThis.Lang?.fallbackType;
            const label = has(category.labels, languageType)
                ? category.labels[languageType]
                : has(category.labels, fallbackType)
                  ? category.labels[fallbackType]
                  : null;
            if (typeof label !== 'string') throw new Error('PRESENTATION_LANGUAGE_UNSUPPORTED');
            categoryIds.add(category.id);
            for (const blockType of category.blocks) {
                if (
                    typeof blockType !== 'string' ||
                    !pluginFunctionType.test(blockType) ||
                    blockTypes.has(blockType)
                ) {
                    throw new Error('PRESENTATION_BLOCK_INVALID');
                }
                blockTypes.add(blockType);
            }
            presented.push({ ...category, label });
        }
        return presented;
    };

    const validatePresentation = (packages) => {
        if (!Array.isArray(packages)) throw new Error('PRESENTATION_PACKAGES_INVALID');
        const flat = [];
        for (const item of packages) {
            if (
                !exactOptionalKeys(
                    item,
                    ['categories', 'plan', 'inputWidgets', 'functionChoices'],
                    ['flowChoices', 'inputBindings', 'nameCollections', 'palette', 'inactiveNativeTypes'],
                ) ||
                (item.inactiveNativeTypes !== undefined &&
                    (!Array.isArray(item.inactiveNativeTypes) ||
                        item.inactiveNativeTypes.length > 16 ||
                        item.inactiveNativeTypes.some(
                            (type) => typeof type !== 'string' || !localIdPattern.test(type),
                        ))) ||
                !Array.isArray(item.categories) ||
                !Array.isArray(item.inputWidgets) ||
                !Array.isArray(item.functionChoices) ||
                (item.palette !== undefined &&
                    (!Array.isArray(item.palette) ||
                        item.palette.length > 256 ||
                        item.palette.some((id) => typeof id !== 'string' || !localIdPattern.test(id)))) ||
                (item.flowChoices !== undefined && !Array.isArray(item.flowChoices)) ||
                (item.inputBindings !== undefined && !Array.isArray(item.inputBindings)) ||
                (item.nameCollections !== undefined &&
                    (!Array.isArray(item.nameCollections) || item.nameCollections.length > 16))
            ) {
                throw new Error('PRESENTATION_PACKAGE_INVALID');
            }
            const nameCollectionIds = new Set();
            for (const collection of item.nameCollections || []) {
                if (
                    !exactOptionalKeys(collection, ['id', 'labels'], ['max', 'defaults']) ||
                    !localIdPattern.test(collection.id) ||
                    nameCollectionIds.has(collection.id) ||
                    (collection.max !== undefined &&
                        !(
                            Number.isInteger(collection.max) &&
                            collection.max >= 1 &&
                            collection.max <= 256
                        )) ||
                    (collection.defaults !== undefined &&
                        (!Array.isArray(collection.defaults) ||
                            collection.defaults.length > 16 ||
                            collection.defaults.some(
                                (name) =>
                                    typeof name !== 'string' ||
                                    !name.trim() ||
                                    [...name].length > 64 ||
                                    /[\u0000-\u001f\u007f]/.test(name),
                            ))) ||
                    !collection.labels ||
                    typeof collection.labels !== 'object' ||
                    typeof collection.labels.ko !== 'string' ||
                    typeof collection.labels.en !== 'string'
                ) {
                    throw new Error('PRESENTATION_NAME_COLLECTION_INVALID');
                }
                nameCollectionIds.add(collection.id);
            }
            const validNameText = (value) =>
                typeof value === 'string' &&
                value.trim().length > 0 &&
                [...value].length <= 64 &&
                !/[\u0000-\u001f\u007f]/.test(value);
            validatePlan(item.plan);
            const bindingTargets = new Set();
            for (const binding of item.inputBindings || []) {
                const model = item.plan.functions.find(
                    (candidate) => candidate.sourceId === binding?.function,
                );
                const input = model?.inputs.find((candidate) => candidate.id === binding?.input);
                const target = `${binding?.function}\u0000${binding?.input}`;
                if (
                    !exactKeys(binding, ['function', 'input', 'collection', 'index', 'resolver']) ||
                    model?.visibility !== 'public' ||
                    model?.type !== 'normal' ||
                    !['package', 'object'].includes(model.binding) ||
                    input?.kind !== 'string' ||
                    typeof binding.index !== 'string' ||
                    !/^[1-9][0-9]{0,3}$/.test(binding.index) ||
                    Number(binding.index) > 5000 ||
                    typeof binding.collection !== 'string' ||
                    !binding.collection ||
                    typeof binding.resolver !== 'string' ||
                    !binding.resolver ||
                    typeof globalThis[Symbol.for('entryroot.foundation-call-input-resolvers/1')]?.get?.(
                        binding.resolver,
                    ) !== 'function' ||
                    bindingTargets.has(target)
                ) {
                    throw new Error('PRESENTATION_INPUT_BINDING_INVALID');
                }
                bindingTargets.add(target);
            }
            const inputWidgetIds = new Set();
            for (const descriptor of item.inputWidgets) {
                const model = item.plan.functions.find(
                    (candidate) => candidate.sourceId === descriptor?.function,
                );
                const input = model?.inputs.find((candidate) => candidate.id === descriptor?.input);
                const id = `${descriptor?.function}:${descriptor?.input}`;
                const nameWidget = descriptor?.widget === 'name';
                if (
                    (nameWidget
                        ? !exactOptionalKeys(
                              descriptor,
                              ['function', 'input', 'widget', 'collection'],
                              ['fixed'],
                          ) ||
                          !nameCollectionIds.has(descriptor.collection) ||
                          (descriptor.fixed !== undefined &&
                              (!Array.isArray(descriptor.fixed) ||
                                  !descriptor.fixed.length ||
                                  descriptor.fixed.length > 8 ||
                                  !descriptor.fixed.every(validNameText) ||
                                  new Set(descriptor.fixed).size !== descriptor.fixed.length))
                        : !exactOptionalKeys(descriptor, ['function', 'input', 'widget'], ['choices']) ||
                          !['angle', 'object', 'choice', 'collision', 'hidden'].includes(
                              descriptor.widget,
                          )) ||
                    !model ||
                    (descriptor.widget === 'choice'
                        ? canonical(descriptor.choices) !== canonical(input?.choices) ||
                          !Array.isArray(descriptor.choices)
                        : descriptor.choices !== undefined) ||
                    model.visibility !== 'public' ||
                    !['string', descriptor.widget].includes(input?.kind) ||
                    (descriptor.widget === 'hidden' &&
                        !bindingTargets.has(`${descriptor.function}\u0000${descriptor.input}`)) ||
                    inputWidgetIds.has(id)
                ) {
                    throw new Error('PRESENTATION_INPUT_WIDGET_INVALID');
                }
                inputWidgetIds.add(id);
            }
            const languageType = globalThis.Lang?.type;
            const fallbackType = globalThis.Lang?.fallbackType;
            const allowedLanguages = ['ko', 'en', 'jp', 'vn'];
            const invalidChoiceText = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
            const validLocalized = (value, template = false) => {
                const keys =
                    value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [];
                return (
                    keys.includes('ko') &&
                    keys.includes('en') &&
                    keys.every((key) => allowedLanguages.includes(key)) &&
                    Object.values(value).every(
                        (text) =>
                            typeof text === 'string' &&
                            [...text].length >= 1 &&
                            [...text].length <= 128 &&
                            text.normalize('NFC') === text &&
                            !invalidChoiceText.test(text) &&
                            (!template ||
                                (() => {
                                    const fields = [...text.matchAll(/%([1-9]\d*)/g)].map((match) =>
                                        Number(match[1]),
                                    );
                                    return (
                                        fields.length >= 1 &&
                                        fields.length <= 32 &&
                                        new Set(fields).size === fields.length &&
                                        (text.match(/%\d+/g) || []).length === fields.length
                                    );
                                })()),
                    )
                );
            };
            const localized = (value) =>
                has(value, languageType)
                    ? value[languageType]
                    : has(value, fallbackType)
                      ? value[fallbackType]
                      : value.en;
            const choiceFunctions = new Set();
            const functionChoices = item.functionChoices.map((descriptor) => {
                if (
                    !exactKeys(descriptor, ['representative', 'template', 'options']) ||
                    !localIdPattern.test(descriptor.representative) ||
                    !validLocalized(descriptor.template, true) ||
                    !Array.isArray(descriptor.options) ||
                    descriptor.options.length < 2 ||
                    descriptor.options.length > 16
                ) {
                    throw new Error('PRESENTATION_FUNCTION_CHOICE_INVALID');
                }
                const models = descriptor.options.map((option) => {
                    if (
                        !exactKeys(option, ['function', 'labels']) ||
                        !localIdPattern.test(option.function) ||
                        !validLocalized(option.labels) ||
                        choiceFunctions.has(option.function)
                    ) {
                        throw new Error('PRESENTATION_FUNCTION_CHOICE_INVALID');
                    }
                    const model = item.plan.functions.find(
                        (candidate) => candidate.sourceId === option.function,
                    );
                    if (
                        !model ||
                        model.visibility !== 'public' ||
                        model.presentation === 'boolean' ||
                        item.inputWidgets.some(
                            (widget) => widget.function === model.sourceId && widget.widget === 'hidden',
                        )
                    ) {
                        throw new Error('PRESENTATION_FUNCTION_CHOICE_INVALID');
                    }
                    choiceFunctions.add(option.function);
                    return { option, model };
                });
                const representative = models.find(
                    ({ option }) => option.function === descriptor.representative,
                );
                if (
                    !representative ||
                    models.some(
                        ({ model }) =>
                            model.category !== representative.model.category ||
                            model.binding !== representative.model.binding ||
                            model.type !== representative.model.type ||
                            canonical(
                                model.inputs.map((input) => ({
                                    kind: input.kind,
                                    ...(input.default === undefined ? {} : { default: input.default }),
                                })),
                            ) !==
                                canonical(
                                    representative.model.inputs.map((input) => ({
                                        kind: input.kind,
                                        ...(input.default === undefined ? {} : { default: input.default }),
                                    })),
                                ),
                    )
                ) {
                    throw new Error('PRESENTATION_FUNCTION_CHOICE_INVALID');
                }
                const expectedFields = Array.from(
                    {
                        length:
                            representative.model.inputs.length +
                            (representative.model.type === 'normal' ? 1 : 0) +
                            1,
                    },
                    (_, index) => index + 1,
                );
                if (
                    Object.values(descriptor.template).some((text) => {
                        const fields = [...text.matchAll(/%([1-9]\d*)/g)]
                            .map((match) => Number(match[1]))
                            .sort((a, b) => a - b);
                        return canonical(fields) !== canonical(expectedFields);
                    })
                ) {
                    throw new Error('PRESENTATION_FUNCTION_CHOICE_INVALID');
                }
                const template = localized(descriptor.template);
                const options = models.map(({ option, model }) => ({
                    sourceId: option.function,
                    blockType: `func_${model.id}`,
                    boundSuffix: model.binding === 'object' ? model.id.slice(-4) : null,
                    label: localized(option.labels),
                }));
                if (
                    typeof template !== 'string' ||
                    options.some((option) => typeof option.label !== 'string')
                ) {
                    throw new Error('PRESENTATION_LANGUAGE_UNSUPPORTED');
                }
                return {
                    representative: descriptor.representative,
                    category: representative.model.category,
                    template,
                    options,
                };
            });
            const flowNativeTypes = new Set();

            const frameCellsFor = (pair) => {
                if (pair === undefined) return null;
                const claim = (capability, binding) => {
                    if (capability === undefined) return null;
                    if (
                        (item.plan.provides || []).filter(
                            (entry) => entry.capability === capability && entry.binding === binding,
                        ).length !== 1
                    )
                        throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                    return capability;
                };
                return { self: claim(pair.self, 'object'), shared: claim(pair.shared, 'package') };
            };
            const frameFlowChoice = (descriptor) => {
                const schema = globalThis.Entry?.block?.[descriptor?.nativeBlock];
                if (
                    !exactKeys(descriptor, ['nativeBlock', 'template', 'options', 'inputs']) ||
                    !localIdPattern.test(descriptor.nativeBlock) ||
                    flowNativeTypes.has(descriptor.nativeBlock) ||
                    schema?.skeleton !== 'basic' ||
                    !Array.isArray(schema.params) ||
                    !Array.isArray(schema.statements) ||
                    schema.statements.length !== 0 ||
                    !validLocalized(descriptor.template, true) ||
                    !Array.isArray(descriptor.options) ||
                    descriptor.options.length !== 2 ||
                    !Array.isArray(descriptor.inputs) ||
                    descriptor.inputs.length < 1 ||
                    descriptor.inputs.length > 4
                ) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                const values = new Set();
                const options = descriptor.options.map((option) => {
                    if (
                        !exactKeys(option, ['value', 'labels']) ||
                        !localIdPattern.test(option.value) ||
                        values.has(option.value) ||
                        !validLocalized(option.labels)
                    ) {
                        throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                    }
                    values.add(option.value);
                    return { value: option.value, label: localized(option.labels) };
                });
                const selected = options.find((option) => option.value !== 'default')?.value;
                if (
                    !values.has('default') ||
                    !selected ||
                    options.some((option) => typeof option.label !== 'string')
                ) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                const inputs = descriptor.inputs.map((input) => {
                    const index = schema.paramsKeyMap?.[input?.input];
                    if (
                        !input ||
                        typeof input !== 'object' ||
                        typeof input.input !== 'string' ||
                        Object.keys(input).some((key) => !['input', 'offset', 'scale'].includes(key)) ||
                        (input.offset === undefined && input.scale === undefined) ||
                        !Number.isInteger(index) ||
                        schema.params[index]?.type !== 'Block' ||
                        schema.params[index].accept?.toLowerCase() === 'boolean'
                    ) {
                        throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                    }
                    return {
                        name: input.input,
                        offset: frameCellsFor(input.offset),
                        scale: frameCellsFor(input.scale),
                    };
                });
                const modeField = schema.params.length + 1;
                const expectedFields = [
                    ...Array.from({ length: schema.def?.params?.length || 0 }, (_, index) => index + 1),
                    modeField,
                ];
                if (
                    Object.values(descriptor.template).some((text) => {
                        const fields = [...text.matchAll(/%([1-9]\d*)/g)]
                            .map((match) => Number(match[1]))
                            .sort((a, b) => a - b);
                        return canonical(fields) !== canonical(expectedFields);
                    })
                )
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                flowNativeTypes.add(descriptor.nativeBlock);
                return {
                    kind: 'frame',
                    nativeBlock: descriptor.nativeBlock,
                    template: localized(descriptor.template),
                    options,
                    selected,
                    inputs,
                };
            };

            const adapterFlowChoice = (descriptor) => {
                const model = item.plan.functions.find(
                    (candidate) => candidate.sourceId === descriptor?.function,
                );
                const adapter =
                    model &&
                    (item.plan.nativeAdapters || []).find((candidate) => candidate.function === model.id);
                const schema = globalThis.Entry?.block?.[descriptor?.nativeBlock];
                const source =
                    typeof schema?.template === 'string'
                        ? schema.template
                        : globalThis.Lang?.template?.[descriptor?.nativeBlock];
                if (
                    !exactOptionalKeys(
                        descriptor,
                        ['kind', 'nativeBlock', 'function', 'options'],
                        ['existingOnly'],
                    ) ||
                    (descriptor.existingOnly !== undefined && descriptor.existingOnly !== true) ||
                    !localIdPattern.test(descriptor.nativeBlock) ||
                    flowNativeTypes.has(descriptor.nativeBlock) ||
                    !adapter ||
                    !Array.isArray(schema?.params) ||
                    !Array.isArray(schema?.statements) ||
                    typeof source !== 'string' ||
                    !Array.isArray(descriptor.options) ||
                    descriptor.options.length !== 2
                ) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                const options = descriptor.options.map((option) => {
                    if (
                        !exactKeys(option, ['value', 'labels']) ||
                        !localIdPattern.test(option.value) ||
                        !validLocalized(option.labels)
                    ) {
                        throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                    }
                    return { value: option.value, label: localized(option.labels) };
                });
                if (
                    options[0].value !== 'default' ||
                    options[1].value === 'default' ||
                    options.some((option) => typeof option.label !== 'string')
                ) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                flowNativeTypes.add(descriptor.nativeBlock);
                return {
                    kind: 'adapter',
                    ...(descriptor.existingOnly ? { existingOnly: true } : {}),
                    nativeBlock: descriptor.nativeBlock,
                    sourceFunction: descriptor.function,
                    template: withAdapterChoiceField(source, schema.params),
                    options,
                };
            };
            const readChoice = (descriptor) => {
                if (descriptor?.kind !== 'adapter' && descriptor && !has(descriptor, 'template')) {
                    const schema = globalThis.Entry?.block?.[descriptor.nativeBlock];
                    const text = schema?.template || globalThis.Lang?.template?.[descriptor.nativeBlock];
                    if (typeof text !== 'string' || !Array.isArray(schema?.params)) return null;
                    const source = withAdapterChoiceField(text, schema.params);
                    descriptor = { ...descriptor, template: { ko: source, en: source } };
                }

                if (Object.hasOwn(descriptor || {}, 'inputs')) {
                    return frameFlowChoice(descriptor);
                }
                if (descriptor?.kind === 'adapter') {
                    return adapterFlowChoice(descriptor);
                }
                const provider =
                    item.plan.provides?.filter((claim) => claim.capability === descriptor?.capability) || [];
                const schema = globalThis.Entry?.block?.[descriptor?.nativeBlock];
                if (
                    !exactKeys(descriptor, ['nativeBlock', 'capability', 'template', 'options']) ||
                    !localIdPattern.test(descriptor.nativeBlock) ||
                    flowNativeTypes.has(descriptor.nativeBlock) ||
                    typeof descriptor.capability !== 'string' ||
                    provider.length !== 1 ||
                    provider[0].kind !== 'variable' ||
                    provider[0].binding !== 'package' ||
                    !['wait_second', 'repeat_basic', 'repeat_inf', 'repeat_while_true'].includes(
                        descriptor.nativeBlock,
                    ) ||
                    !schema ||
                    !Array.isArray(schema.params) ||
                    !Array.isArray(schema.statements) ||
                    !validLocalized(descriptor.template, true) ||
                    !Array.isArray(descriptor.options) ||
                    descriptor.options.length < 2 ||
                    descriptor.options.length > 8
                ) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                const values = new Set();
                const options = descriptor.options.map((option) => {
                    if (
                        !exactKeys(option, ['value', 'labels']) ||
                        !localIdPattern.test(option.value) ||
                        values.has(option.value) ||
                        !validLocalized(option.labels)
                    ) {
                        throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                    }
                    values.add(option.value);
                    return { value: option.value, label: localized(option.labels) };
                });
                if (!values.has('default') || options.some((option) => typeof option.label !== 'string')) {
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                }
                const modeField = schema.params.length + 1;
                const expectedFields = [
                    ...Array.from({ length: schema.def?.params?.length || 0 }, (_, index) => index + 1),
                    modeField,
                ];
                if (
                    Object.values(descriptor.template).some((text) => {
                        const fields = [...text.matchAll(/%([1-9]\d*)/g)]
                            .map((match) => Number(match[1]))
                            .sort((a, b) => a - b);
                        return canonical(fields) !== canonical(expectedFields);
                    })
                )
                    throw new Error('PRESENTATION_FLOW_CHOICE_INVALID');
                flowNativeTypes.add(descriptor.nativeBlock);
                return {
                    nativeBlock: descriptor.nativeBlock,
                    capability: descriptor.capability,
                    scaleEntryId: provider[0].entryId,
                    scaleKind: provider[0].index === undefined ? 'variable' : 'list',
                    ...(provider[0].index === undefined
                        ? {}
                        : {
                              scaleIndex: provider[0].index,
                          }),
                    template: localized(descriptor.template),
                    options,
                };
            };
            const flowChoices = (item.flowChoices || [])
                .map((descriptor) => {
                    try {
                        return readChoice(descriptor);
                    } catch {
                        return null;
                    }
                })
                .filter(Boolean);
            const hiddenChoiceFunctions = new Set(
                item.functionChoices.flatMap((descriptor) =>
                    descriptor.options
                        .map((option) => option.function)
                        .filter((id) => id !== descriptor.representative),
                ),
            );
            const expected = item.plan.package.categories
                .map((source) => ({
                    id: `erplugin_${item.plan.package.admittedDigest.slice(0, 24)}_${source.id}`,
                    labels: source.labels,
                    ...(source.color === undefined ? {} : { color: source.color }),
                    ...(source.icon === undefined ? {} : { icon: source.icon }),
                    ...(source.appearance === undefined ? {} : { appearance: source.appearance }),
                    ...(source.icons === undefined ? {} : { icons: source.icons }),
                    blocks: paletteOrder(
                        item.plan.functions.filter(
                            (model) =>
                                model.visibility === 'public' &&
                                model.category === source.id &&
                                !hiddenChoiceFunctions.has(model.sourceId),
                        ),
                        item.palette,
                    ).map((model) => `func_${model.id}`),
                }))
                .filter((category) => category.blocks.length > 0);
            if (
                expected.length !== item.categories.length ||
                expected.some(
                    (category, index) =>
                        category.id !== item.categories[index]?.id ||
                        canonical(category.labels) !== canonical(item.categories[index]?.labels) ||
                        has(category, 'color') !==
                            Boolean(item.categories[index] && has(item.categories[index], 'color')) ||
                        category.color !== item.categories[index]?.color ||
                        has(category, 'icon') !==
                            Boolean(item.categories[index] && has(item.categories[index], 'icon')) ||
                        category.icon !== item.categories[index]?.icon ||
                        has(category, 'appearance') !==
                            Boolean(item.categories[index] && has(item.categories[index], 'appearance')) ||
                        (has(category, 'appearance') &&
                            canonical(category.appearance) !==
                                canonical(item.categories[index]?.appearance)) ||
                        has(category, 'icons') !==
                            Boolean(item.categories[index] && has(item.categories[index], 'icons')) ||
                        (has(category, 'icons') &&
                            canonical(category.icons) !== canonical(item.categories[index]?.icons)) ||
                        canonical(category.blocks) !== canonical(item.categories[index]?.blocks),
                )
            ) {
                throw new Error('PRESENTATION_PACKAGE_INVALID');
            }
            flat.push(
                ...item.categories.map((category) => ({
                    category,
                    plan: item.plan,
                    inputWidgets: item.inputWidgets,
                    functionChoices,
                    flowChoices,
                    inactiveNativeTypes: item.inactiveNativeTypes || [],
                    inputBindings: item.inputBindings || [],
                    nameCollections: item.nameCollections || [],
                })),
            );
        }
        const categories = validateCategories(flat.map((item) => item.category));
        return flat.map((item, index) => ({
            category: categories[index],
            plan: item.plan,
            inputWidgets: item.inputWidgets,
            functionChoices: item.functionChoices,
            flowChoices: item.flowChoices,
            inactiveNativeTypes: item.inactiveNativeTypes,
            inputBindings: item.inputBindings,
            nameCollections: item.nameCollections,
        }));
    };

    return { validatePresentation };
});
