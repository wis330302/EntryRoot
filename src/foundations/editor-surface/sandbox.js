'use strict';

function surfaceDomAllows(policy, tag, name, value) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) return false;
    if (tag === 'body') return name.startsWith('data-');
    if (name.startsWith('data-') || name.startsWith('aria-')) return true;
    if (!policy.globalAttributes.includes(name) && !(policy.attributes[tag] || []).includes(name))
        return false;
    if (value === null) return true;
    if (tag === 'input' && name === 'type') return policy.inputTypes.includes(value.toLowerCase());
    if (tag === 'img' && name === 'src') {
        return /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]*={0,2}$/.test(value);
    }
    return true;
}

function editorSurfaceWorker() {
    let channel = null;
    let pacer = null;
    let lifecycle = null;
    let currentContext = null;
    let currentViewport = null;
    let transientValue = null;
    let callbackChain = Promise.resolve();
    let nextRequestId = 0;
    let policy = null;
    let gesture = null;
    let ops = [];
    let nextNodeId = 2;
    const pending = new Map();
    const editorListeners = new Set();
    const state = new WeakMap();
    const byId = new Map();
    const listened = new Set();
    const documentListeners = new Map();

    const released = new FinalizationRegistry((id) => {
        if (byId.get(id)?.deref()) return;
        byId.delete(id);
        record({ op: 'release', id });
    });
    const track = (id, node) => {
        byId.set(id, new WeakRef(node));
        released.register(node, id);
    };
    const limited = (value, limit, code) => {
        if (value.length > limit) throw new DOMException(code, 'QuotaExceededError');
        return value;
    };

    function flushOps() {
        while (ops.length) channel.postMessage({ type: 'DOM', ops: ops.splice(0, 10000) });
    }

    const port = Object.freeze({
        postMessage(message) {
            flushOps();
            channel.postMessage(message);
        },
    });
    function record(op) {
        if (!ops.length) queueMicrotask(flushOps);
        ops.push(op);
    }

    function exactObject(value, keys) {
        return Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => Object.hasOwn(value, key)),
        );
    }

    function jsonClone(value, maximumBytes = 65536, limitCode = 'SURFACE_TRANSIENT_STATE_LIMIT') {
        const serialized = JSON.stringify(value);
        if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > maximumBytes) {
            throw new TypeError(limitCode);
        }
        return JSON.parse(serialized);
    }

    const domError = (code, name = 'NotSupportedError') => new DOMException(code, name);
    const nodeState = (node) => {
        const item = state.get(node);
        if (!item) throw new TypeError('SURFACE_DOM_NODE_INVALID');
        return item;
    };

    class SurfaceEvent {
        constructor(type, init = {}) {
            Object.assign(this, init);
            this.type = String(type);
            this.bubbles = Boolean(init.bubbles);
            this.cancelable = Boolean(init.cancelable);
            this.defaultPrevented = false;
            this.isTrusted = false;
            this.target = null;
            this.currentTarget = null;
            this.timeStamp = init.timeStamp ?? performance.now();
            this.stopped = false;
            this.stoppedNow = false;
        }
        preventDefault() {
            if (this.cancelable) this.defaultPrevented = true;
        }
        stopPropagation() {
            this.stopped = true;
        }
        stopImmediatePropagation() {
            this.stopped = true;
            this.stoppedNow = true;
        }
    }

    function callListeners(store, node, event) {
        const items = store.get(event.type);
        if (!items) return;
        event.currentTarget = node;
        for (const item of [...items]) {
            if (!items.includes(item)) continue;
            if (item.once) items.splice(items.indexOf(item), 1);
            try {
                if (typeof item.listener === 'function') item.listener.call(node, event);
                else item.listener?.handleEvent?.(event);
            } catch (error) {
                queueMicrotask(() => {
                    throw error;
                });
            }
            if (event.stoppedNow) break;
        }
    }

    function dispatch(target, event) {
        event.target = target;
        const path = [];
        for (let node = target; node; node = state.get(node).parent) path.push(node);
        for (const node of event.bubbles ? path : [target]) {
            callListeners(state.get(node).listeners, node, event);
            if (event.stopped) break;
        }
        if (event.bubbles && !event.stopped && path.at(-1) === body) {
            callListeners(documentListeners, surfaceDocument, event);
        }
        event.currentTarget = null;
        return !event.defaultPrevented;
    }

    function addListener(store, type, listener, options) {
        if (!listener) return;
        type = String(type);
        const items = store.get(type) || [];
        store.set(type, items);
        if (!items.some((item) => item.listener === listener)) {
            items.push({ listener, once: Boolean(options?.once) });
        }
        if (policy.events.includes(type) && !listened.has(type)) {
            listened.add(type);
            record({ op: 'listen', type });
        }
    }

    function removeListener(store, type, listener) {
        const items = store.get(String(type));
        const index = items?.findIndex((item) => item.listener === listener) ?? -1;
        if (index >= 0) items.splice(index, 1);
    }

    class SurfaceNode {
        get parentNode() {
            return nodeState(this).parent;
        }
        get parentElement() {
            return nodeState(this).parent;
        }
        get ownerDocument() {
            return surfaceDocument;
        }
        get nextSibling() {
            const parent = nodeState(this).parent;
            if (!parent) return null;
            const list = state.get(parent).children;
            return list[list.indexOf(this) + 1] || null;
        }
        get previousSibling() {
            const parent = nodeState(this).parent;
            if (!parent) return null;
            const list = state.get(parent).children;
            return list[list.indexOf(this) - 1] || null;
        }
        get isConnected() {
            for (let node = this; node; node = state.get(node).parent) if (node === body) return true;
            return false;
        }
        remove() {
            detach(this);
        }
    }

    class SurfaceText extends SurfaceNode {
        get nodeType() {
            return 3;
        }
        get nodeName() {
            return '#text';
        }
        get data() {
            return nodeState(this).data;
        }
        set data(value) {
            const item = nodeState(this);
            item.data = limited(String(value), 1048576, 'SURFACE_DOM_TEXT_LIMIT');
            record({ op: 'data', id: item.id, value: item.data });
        }
        get nodeValue() {
            return this.data;
        }
        set nodeValue(value) {
            this.data = value;
        }
        get textContent() {
            return this.data;
        }
        set textContent(value) {
            this.data = value;
        }
    }

    function createText(value) {
        const data = limited(String(value), 1048576, 'SURFACE_DOM_TEXT_LIMIT');
        const node = new SurfaceText();
        const id = nextNodeId++;
        state.set(node, { id, parent: null, data });
        track(id, node);
        record({ op: 'text', id, value: data });
        return node;
    }

    const toNode = (item) => (item instanceof SurfaceNode ? item : createText(item));

    function detach(node) {
        const item = nodeState(node);
        const parent = item.parent;
        if (!parent) return;
        const parentState = state.get(parent);
        parentState.children.splice(parentState.children.indexOf(node), 1);
        item.parent = null;
        record({
            op: 'children',
            id: parentState.id,
            ids: parentState.children.map((child) => state.get(child).id),
        });
    }

    function checkInsert(parent, nodes, total) {
        if (parent === body) throw domError('SURFACE_DOM_BODY_CHILDREN_UNSUPPORTED', 'HierarchyRequestError');
        if (total > 10000) throw new DOMException('SURFACE_DOM_CHILDREN_LIMIT', 'QuotaExceededError');
        for (const node of nodes) {
            if (node === body || node === root || (node instanceof SurfaceElement && node.contains(parent))) {
                throw domError('SURFACE_DOM_HIERARCHY_INVALID', 'HierarchyRequestError');
            }
        }
    }

    function insert(parent, items, reference) {
        const nodes = [...new Set(items.map(toNode))];
        const parentState = nodeState(parent);
        checkInsert(
            parent,
            nodes,
            parentState.children.length + nodes.filter((node) => state.get(node).parent !== parent).length,
        );
        if (reference !== null && (!state.has(reference) || state.get(reference).parent !== parent)) {
            throw domError('SURFACE_DOM_REFERENCE_INVALID', 'NotFoundError');
        }
        for (const node of nodes) {
            if (state.get(node).parent === parent) {
                parentState.children.splice(parentState.children.indexOf(node), 1);
            } else detach(node);
        }
        const index =
            reference === null || nodes.includes(reference)
                ? parentState.children.length
                : parentState.children.indexOf(reference);
        parentState.children.splice(index, 0, ...nodes);
        for (const node of nodes) state.get(node).parent = parent;
        record({
            op: 'children',
            id: parentState.id,
            ids: parentState.children.map((child) => state.get(child).id),
        });
    }

    function collectText(node) {
        const item = state.get(node);
        return item.children ? item.children.map(collectText).join('') : item.data;
    }

    const cssName = (name) =>
        String(name).startsWith('--')
            ? String(name)
            : String(name) === 'cssFloat'
              ? 'float'
              : String(name).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    const dataName = (key) => {
        if (/-[a-z]/.test(key)) throw domError(`SURFACE_DOM_DATASET_NAME_INVALID: ${key}`, 'SyntaxError');
        return `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
    };
    const camelData = (name) => name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

    function parseCss(text) {
        const styles = new Map();
        for (const part of String(text).split(';')) {
            const index = part.indexOf(':');
            if (index > 0)
                styles.set(part.slice(0, index).trim().toLowerCase(), part.slice(index + 1).trim());
        }
        return styles;
    }

    function setAttribute(element, name, value) {
        const item = nodeState(element);
        name = String(name).toLowerCase();
        value = value === null ? null : limited(String(value), 1048576, 'SURFACE_DOM_ATTRIBUTE_LIMIT');
        if (!surfaceDomAllows(policy, item.tag, name, value)) {
            throw domError(`SURFACE_DOM_ATTRIBUTE_UNSUPPORTED: ${item.tag}[${name}]`);
        }
        if (value === null) item.attributes.delete(name);
        else item.attributes.set(name, value);
        if (name === 'style') item.styles = parseCss(value ?? '');
        record({ op: 'attr', id: item.id, name, value });
    }

    function styleOf(element) {
        const item = nodeState(element);
        const writable = (value) => {
            if (item.id === 1) throw domError('SURFACE_DOM_BODY_STYLE_UNSUPPORTED');
            return limited(value, 65536, 'SURFACE_DOM_STYLE_LIMIT');
        };
        const write = (name, value) => {
            const key = limited(cssName(name), 128, 'SURFACE_DOM_STYLE_LIMIT');
            value = writable(value === null || value === undefined ? '' : String(value));
            if (value) item.styles.set(key, value);
            else item.styles.delete(key);
            record({ op: 'style', id: item.id, name: key, value });
        };
        item.style ||= new Proxy(
            {},
            {
                get(_, key) {
                    if (key === 'cssText')
                        return [...item.styles].map(([name, value]) => `${name}: ${value};`).join(' ');
                    if (key === 'setProperty') return (name, value) => write(name, value);
                    if (key === 'removeProperty') return (name) => write(name, '');
                    if (key === 'getPropertyValue') return (name) => item.styles.get(cssName(name)) ?? '';
                    return typeof key === 'string' ? (item.styles.get(cssName(key)) ?? '') : undefined;
                },
                set(_, key, value) {
                    if (typeof key !== 'string') return false;
                    if (key === 'cssText') {
                        const text = writable(String(value));
                        item.styles = parseCss(text);
                        record({ op: 'style', id: item.id, name: null, value: text });
                    } else write(key, value);
                    return true;
                },
            },
        );
        return item.style;
    }

    function datasetOf(element) {
        const item = nodeState(element);
        item.dataset ||= new Proxy(
            {},
            {
                get: (_, key) => (typeof key === 'string' ? item.attributes.get(dataName(key)) : undefined),
                set(_, key, value) {
                    if (typeof key !== 'string') return false;
                    setAttribute(element, dataName(key), String(value));
                    return true;
                },
                deleteProperty(_, key) {
                    if (typeof key === 'string' && item.attributes.has(dataName(key)))
                        setAttribute(element, dataName(key), null);
                    return true;
                },
                has: (_, key) => typeof key === 'string' && item.attributes.has(dataName(key)),
                ownKeys: () =>
                    [...item.attributes.keys()].filter((name) => name.startsWith('data-')).map(camelData),
                getOwnPropertyDescriptor(_, key) {
                    const value = typeof key === 'string' ? item.attributes.get(dataName(key)) : undefined;
                    return value === undefined
                        ? undefined
                        : { value, writable: true, enumerable: true, configurable: true };
                },
            },
        );
        return item.dataset;
    }

    function classListOf(element) {
        const list = () => (element.getAttribute('class') || '').split(/\s+/).filter(Boolean);
        const write = (names) => element.setAttribute('class', [...new Set(names)].join(' '));
        const api = {
            add: (...names) => write([...list(), ...names.map(String)]),
            remove: (...names) => write(list().filter((name) => !names.map(String).includes(name))),
            toggle(name, force) {
                const present = list().includes(String(name));
                const wanted = force === undefined ? !present : Boolean(force);
                if (wanted !== present) (wanted ? api.add : api.remove)(name);
                return wanted;
            },
            contains: (name) => list().includes(String(name)),
            replace(oldName, newName) {
                if (!list().includes(String(oldName))) return false;
                write(list().map((name) => (name === String(oldName) ? String(newName) : name)));
                return true;
            },
            item: (index) => list()[index] ?? null,
            get length() {
                return list().length;
            },
            get value() {
                return element.getAttribute('class') || '';
            },
            toString: () => element.getAttribute('class') || '',
            [Symbol.iterator]: () => list()[Symbol.iterator](),
        };
        return Object.freeze(api);
    }

    function parseSelector(source) {
        const text = String(source);
        const fail = () => {
            throw domError(`SURFACE_DOM_SELECTOR_UNSUPPORTED: ${text}`, 'SyntaxError');
        };
        const groups = [];
        let complex = [];
        let compound = null;
        let combinator = null;
        let index = 0;
        const name = () => {
            const match = /^-?[_a-zA-Z][-_a-zA-Z0-9]*/.exec(text.slice(index));
            if (!match) fail();
            index += match[0].length;
            return match[0];
        };
        const open = () => {
            if (!compound) {
                compound = {
                    tag: null,
                    id: null,
                    classes: [],
                    attributes: [],
                    combinator: complex.length ? combinator || ' ' : null,
                };
                complex.push(compound);
                combinator = null;
            }
            return compound;
        };
        while (index < text.length) {
            const char = text[index];
            if (/\s/.test(char)) {
                index += 1;
                if (compound) {
                    compound = null;
                    combinator ||= ' ';
                }
            } else if (char === '>') {
                if (!complex.length) fail();
                index += 1;
                compound = null;
                combinator = '>';
            } else if (char === ',') {
                if (!complex.length || combinator === '>') fail();
                groups.push(complex);
                complex = [];
                compound = null;
                combinator = null;
                index += 1;
            } else if (char === '*') {
                if (compound) fail();
                open();
                index += 1;
            } else if (char === '#') {
                index += 1;
                open().id = name();
            } else if (char === '.') {
                index += 1;
                open().classes.push(name());
            } else if (char === '[') {
                const match =
                    /^\[\s*([-_a-zA-Z0-9]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([-_a-zA-Z0-9]+))\s*)?\]/.exec(
                        text.slice(index),
                    );
                if (!match) fail();
                index += match[0].length;
                open().attributes.push({
                    name: match[1].toLowerCase(),
                    value: match[2] ?? match[3] ?? match[4] ?? null,
                });
            } else {
                if (compound) fail();
                open().tag = name().toLowerCase();
            }
        }
        if (!complex.length || combinator === '>') fail();
        groups.push(complex);
        return groups;
    }

    function matchesCompound(element, compound) {
        const item = state.get(element);
        if (compound.tag && compound.tag !== item.tag) return false;
        if (compound.id && item.attributes.get('id') !== compound.id) return false;
        const classes = (item.attributes.get('class') || '').split(/\s+/);
        return (
            compound.classes.every((name) => classes.includes(name)) &&
            compound.attributes.every(
                ({ name, value }) =>
                    item.attributes.has(name) && (value === null || item.attributes.get(name) === value),
            )
        );
    }

    function matchesComplex(element, complex, index = complex.length - 1) {
        if (!(element instanceof SurfaceElement) || !matchesCompound(element, complex[index])) return false;
        if (index === 0) return true;
        let parent = state.get(element).parent;
        if (complex[index].combinator === '>')
            return Boolean(parent) && matchesComplex(parent, complex, index - 1);
        for (; parent; parent = state.get(parent).parent)
            if (matchesComplex(parent, complex, index - 1)) return true;
        return false;
    }

    function query(scope, selectors, first) {
        const groups = parseSelector(selectors);
        const found = [];
        const walk = (node) => {
            for (const child of state.get(node).children) {
                if (!(child instanceof SurfaceElement)) continue;
                if (groups.some((complex) => matchesComplex(child, complex))) {
                    found.push(child);
                    if (first) return true;
                }
                if (walk(child)) return true;
            }
            return false;
        };
        walk(scope);
        return found;
    }

    const formValue = (element, item) => {
        if (item.tag === 'output') return collectText(element);
        if (Object.hasOwn(item.props, 'value')) return item.props.value;
        if (item.tag === 'textarea') return collectText(element);
        if (item.tag === 'select') {
            const options = query(element, 'option', false);
            const chosen =
                options.find(
                    (option) =>
                        state.get(option).props.selected ?? state.get(option).attributes.has('selected'),
                ) || options[0];
            return chosen ? chosen.value : '';
        }
        if (item.tag === 'option') return item.attributes.get('value') ?? collectText(element);
        return item.attributes.get('value') ?? '';
    };

    class SurfaceElement extends SurfaceNode {
        get nodeType() {
            return 1;
        }
        get tagName() {
            return nodeState(this).tag.toUpperCase();
        }
        get nodeName() {
            return this.tagName;
        }
        get localName() {
            return nodeState(this).tag;
        }
        get childNodes() {
            return nodeState(this).children.slice();
        }
        get children() {
            return nodeState(this).children.filter((node) => node instanceof SurfaceElement);
        }
        get firstChild() {
            return nodeState(this).children[0] || null;
        }
        get lastChild() {
            return nodeState(this).children.at(-1) || null;
        }
        get firstElementChild() {
            return this.children[0] || null;
        }
        get lastElementChild() {
            return this.children.at(-1) || null;
        }
        get childElementCount() {
            return this.children.length;
        }
        append(...items) {
            insert(this, items, null);
        }
        prepend(...items) {
            insert(this, items, nodeState(this).children[0] || null);
        }
        appendChild(node) {
            insert(this, [node], null);
            return node;
        }
        insertBefore(node, reference) {
            insert(this, [node], reference ?? null);
            return node;
        }
        removeChild(node) {
            if (state.get(node)?.parent !== this) throw domError('SURFACE_DOM_NOT_CHILD', 'NotFoundError');
            detach(node);
            return node;
        }
        replaceChild(node, old) {
            this.insertBefore(node, old);
            return this.removeChild(old);
        }
        replaceChildren(...items) {
            const nodes = [...new Set(items.map(toNode))];
            checkInsert(this, nodes, nodes.length);
            const item = nodeState(this);
            for (const child of item.children) if (!nodes.includes(child)) state.get(child).parent = null;
            for (const node of nodes) if (state.get(node).parent !== this) detach(node);
            item.children = nodes;
            for (const node of nodes) state.get(node).parent = this;
            record({ op: 'children', id: item.id, ids: nodes.map((node) => state.get(node).id) });
        }
        contains(node) {
            for (let current = node; current; current = state.get(current)?.parent)
                if (current === this) return true;
            return false;
        }
        get textContent() {
            return collectText(this);
        }
        set textContent(value) {
            const text = value === null || value === undefined ? '' : String(value);
            this.replaceChildren(...(text ? [text] : []));
        }
        get innerText() {
            return this.textContent;
        }
        set innerText(value) {
            this.textContent = value;
        }
        get innerHTML() {
            throw domError('SURFACE_DOM_HTML_UNSUPPORTED');
        }
        set innerHTML(value) {
            if (String(value ?? '') !== '') throw domError('SURFACE_DOM_HTML_UNSUPPORTED');
            this.replaceChildren();
        }
        get id() {
            return this.getAttribute('id') ?? '';
        }
        set id(value) {
            this.setAttribute('id', value);
        }
        get className() {
            return this.getAttribute('class') ?? '';
        }
        set className(value) {
            this.setAttribute('class', value);
        }
        get classList() {
            return classListOf(this);
        }
        get dataset() {
            return datasetOf(this);
        }
        get style() {
            return styleOf(this);
        }
        getAttribute(name) {
            return nodeState(this).attributes.get(String(name).toLowerCase()) ?? null;
        }
        getAttributeNames() {
            return [...nodeState(this).attributes.keys()];
        }
        hasAttribute(name) {
            return nodeState(this).attributes.has(String(name).toLowerCase());
        }
        setAttribute(name, value) {
            setAttribute(this, name, value);
        }
        removeAttribute(name) {
            if (this.hasAttribute(name)) setAttribute(this, name, null);
        }
        toggleAttribute(name, force) {
            const wanted = force === undefined ? !this.hasAttribute(name) : Boolean(force);
            if (wanted && !this.hasAttribute(name)) this.setAttribute(name, '');
            if (!wanted) this.removeAttribute(name);
            return wanted;
        }
        get value() {
            return formValue(this, nodeState(this));
        }
        set value(value) {
            const item = nodeState(this);
            if (item.tag === 'output') {
                this.textContent = value;
                return;
            }
            if (!['input', 'textarea', 'select'].includes(item.tag)) {
                this.setAttribute('value', value);
                return;
            }
            item.props.value = String(value ?? '');
            record({ op: 'prop', id: item.id, name: 'value', value: item.props.value });
        }
        get checked() {
            const item = nodeState(this);
            return item.props.checked ?? item.attributes.has('checked');
        }
        set checked(value) {
            const item = nodeState(this);
            item.props.checked = Boolean(value);
            record({ op: 'prop', id: item.id, name: 'checked', value: item.props.checked });
        }
        get selected() {
            const item = nodeState(this);
            return item.props.selected ?? item.attributes.has('selected');
        }
        set selected(value) {
            const item = nodeState(this);
            item.props.selected = Boolean(value);
            record({ op: 'prop', id: item.id, name: 'selected', value: item.props.selected });
        }
        get selectedIndex() {
            const item = nodeState(this);
            if (Object.hasOwn(item.props, 'selectedIndex')) return item.props.selectedIndex;
            const options = query(this, 'option', false);
            return options.length
                ? Math.max(
                      0,
                      options.findIndex((option) => option.selected),
                  )
                : -1;
        }
        set selectedIndex(value) {
            const item = nodeState(this);
            item.props.selectedIndex = Math.trunc(Number(value));
            delete item.props.value;
            record({ op: 'prop', id: item.id, name: 'selectedIndex', value: item.props.selectedIndex });
        }
        addEventListener(type, listener, options) {
            addListener(nodeState(this).listeners, type, listener, options);
        }
        removeEventListener(type, listener) {
            removeListener(nodeState(this).listeners, type, listener);
        }
        dispatchEvent(event) {
            const wrapped =
                event instanceof SurfaceEvent
                    ? event
                    : new SurfaceEvent(event.type, {
                          bubbles: event.bubbles,
                          cancelable: event.cancelable,
                          detail: event.detail,
                      });
            return dispatch(this, wrapped);
        }
        click() {
            dispatch(this, new SurfaceEvent('click', { bubbles: true, cancelable: true }));
        }
        focus() {
            if (this !== body) record({ op: 'focus', id: nodeState(this).id });
        }
        blur() {
            if (this !== body) record({ op: 'blur', id: nodeState(this).id });
        }
        setPointerCapture(pointerId) {
            capture(this, pointerId, true);
        }
        releasePointerCapture(pointerId) {
            capture(this, pointerId, false);
        }
        querySelector(selectors) {
            return query(this, selectors, true)[0] ?? null;
        }
        querySelectorAll(selectors) {
            return query(this, selectors, false);
        }
        matches(selectors) {
            return parseSelector(selectors).some((complex) => matchesComplex(this, complex));
        }
        closest(selectors) {
            for (let node = this; node; node = state.get(node).parent)
                if (node.matches(selectors)) return node;
            return null;
        }
    }

    const reflected = {
        title: 'title',
        lang: 'lang',
        dir: 'dir',
        name: 'name',
        placeholder: 'placeholder',
        min: 'min',
        max: 'max',
        step: 'step',
        alt: 'alt',
        src: 'src',
        htmlFor: 'for',
        role: 'role',
        label: 'label',
        autocomplete: 'autocomplete',
    };
    for (const [property, attribute] of Object.entries(reflected)) {
        Object.defineProperty(SurfaceElement.prototype, property, {
            get() {
                return this.getAttribute(attribute) ?? '';
            },
            set(value) {
                this.setAttribute(attribute, value);
            },
        });
    }
    for (const [property, attribute] of Object.entries({
        hidden: 'hidden',
        disabled: 'disabled',
        readOnly: 'readonly',
        required: 'required',
        multiple: 'multiple',
        open: 'open',
    })) {
        Object.defineProperty(SurfaceElement.prototype, property, {
            get() {
                return this.hasAttribute(attribute);
            },
            set(value) {
                this.toggleAttribute(attribute, Boolean(value));
            },
        });
    }
    for (const [property, attribute] of Object.entries({
        tabIndex: 'tabindex',
        maxLength: 'maxlength',
        minLength: 'minlength',
        rows: 'rows',
        cols: 'cols',
        width: 'width',
        height: 'height',
        colSpan: 'colspan',
        rowSpan: 'rowspan',
        size: 'size',
    })) {
        Object.defineProperty(SurfaceElement.prototype, property, {
            get() {
                const value = this.getAttribute(attribute);
                return value === null ? 0 : Number(value);
            },
            set(value) {
                this.setAttribute(attribute, String(Math.trunc(Number(value))));
            },
        });
    }
    Object.defineProperty(SurfaceElement.prototype, 'type', {
        get() {
            const value = this.getAttribute('type');
            return (
                value ?? (this.localName === 'button' ? 'submit' : this.localName === 'input' ? 'text' : '')
            );
        },
        set(value) {
            this.setAttribute('type', value);
        },
    });

    function createElement(tag, id = nextNodeId++) {
        tag = String(tag).toLowerCase();
        if (id > 1 && !policy.tags.includes(tag)) throw domError(`SURFACE_DOM_TAG_UNSUPPORTED: ${tag}`);
        const element = new SurfaceElement();
        state.set(element, {
            id,
            tag,
            parent: null,
            children: [],
            attributes: new Map(),
            styles: new Map(),
            listeners: new Map(),
            props: {},
        });
        track(id, element);
        if (id > 1) record({ op: 'element', id, tag });
        return element;
    }

    function capture(element, pointerId, on) {
        if (!Number.isFinite(Number(pointerId)))
            throw domError('SURFACE_DOM_POINTER_INVALID', 'NotFoundError');
        if (element !== body)
            record({ op: 'capture', id: nodeState(element).id, pointerId: Number(pointerId), on });
    }

    for (const type of [
        'click',
        'dblclick',
        'contextmenu',
        'input',
        'change',
        'keydown',
        'keyup',
        'focus',
        'blur',
        'pointerdown',
        'pointermove',
        'pointerup',
        'pointercancel',
        'mousedown',
        'mousemove',
        'mouseup',
        'wheel',
    ]) {
        Object.defineProperty(SurfaceElement.prototype, `on${type}`, {
            get() {
                return nodeState(this).handlers?.[type]?.value ?? null;
            },
            set(value) {
                const item = nodeState(this);
                item.handlers ||= {};
                const prior = item.handlers[type];
                if (prior) removeListener(item.listeners, type, prior.wrapper);
                delete item.handlers[type];
                if (typeof value !== 'function') return;
                const element = this;
                const wrapper = (event) => {
                    if (value.call(element, event) === false) event.preventDefault();
                };
                item.handlers[type] = { value, wrapper };
                addListener(item.listeners, type, wrapper);
            },
        });
    }

    let body = null;
    let root = null;
    const surfaceDocument = Object.freeze({
        get body() {
            return body;
        },
        createElement: (tag) => createElement(tag),
        createElementNS(namespace, tag) {
            if (namespace !== 'http://www.w3.org/1999/xhtml')
                throw domError('SURFACE_DOM_NAMESPACE_UNSUPPORTED');
            return createElement(tag);
        },
        createTextNode: (value) => createText(value),
        getElementById(id) {
            if (root.id === String(id)) return root;
            return query(root, '*', false).find((element) => element.id === String(id)) || null;
        },
        querySelector: (selectors) => body.querySelector(selectors),
        querySelectorAll: (selectors) => body.querySelectorAll(selectors),
        addEventListener: (type, listener, options) =>
            addListener(documentListeners, type, listener, options),
        removeEventListener: (type, listener) => removeListener(documentListeners, type, listener),
    });

    function realEvent(detail) {
        const target = byId.get(detail.targetId)?.deref();
        if (!(target instanceof SurfaceElement)) return;
        const item = state.get(target);
        if (typeof detail.value === 'string' && ['input', 'textarea', 'select'].includes(item.tag)) {
            item.props.value = detail.value;
        }
        if (typeof detail.checked === 'boolean' && item.tag === 'input') item.props.checked = detail.checked;
        if (Number.isInteger(detail.selectedIndex) && item.tag === 'select') {
            item.props.selectedIndex = detail.selectedIndex;
            query(target, 'option', false).forEach((option, index) => {
                state.get(option).props.selected = index === detail.selectedIndex;
            });
        }
        const { type, targetId, value, checked, selectedIndex, gesture: token, ...fields } = detail;
        const event = new SurfaceEvent(type, fields);
        event.isTrusted = true;
        gesture = token ?? null;
        try {
            dispatch(target, event);
        } finally {
            gesture = null;
        }
    }

    function ask(build) {
        return new Promise((resolve, reject) => {
            const message = build();
            pending.set(message.requestId, { resolve, reject });
            flushOps();
            pacer.send(message);
        });
    }

    function beginUserAction(foundation, profile) {
        return ask(() => ({
            type: 'ACTION_GRANT_REQUEST',
            requestId: String(++nextRequestId),
            foundation,
            profile,
            gesture,
        }));
    }

    function requestFoundation(foundation, profile, data, actionGrant) {
        return ask(() => ({
            type: 'FOUNDATION_REQUEST',
            requestId: String(++nextRequestId),
            gesture,
            ...(actionGrant === undefined ? {} : { actionGrant }),
            payload: {
                foundation,
                profile,
                data: jsonClone(data, 8388608, 'SURFACE_FOUNDATION_REQUEST_LIMIT'),
            },
        }));
    }

    function registrationApi(payload) {
        const assets = Object.freeze(
            Object.fromEntries(
                payload.ui.assets.map((asset) => [
                    asset.id,
                    `data:${asset.mediaType};base64,${asset.base64}`,
                ]),
            ),
        );
        const stateApi = Object.freeze({
            get: () => jsonClone(transientValue),
            set(value) {
                transientValue = jsonClone(value);
                port.postMessage({ type: 'TRANSIENT_STATE', value: transientValue });
            },
        });
        const api = {};
        Object.defineProperties(api, {
            root: { enumerable: true, value: root },
            context: { enumerable: true, get: () => currentContext },
            locale: { enumerable: true, value: payload.locale },
            viewport: { enumerable: true, get: () => currentViewport },
            theme: { enumerable: true, value: Object.freeze(payload.theme) },
            transientState: { enumerable: true, value: stateApi },
            assets: { enumerable: true, value: assets },
            requestFoundation: { enumerable: true, value: requestFoundation },
            beginUserAction: { enumerable: true, value: beginUserAction },
            editor: {
                enumerable: true,
                value: Object.freeze({
                    request(data) {
                        return ask(() => ({
                            type: 'EDITOR_REQUEST',
                            requestId: `editor:${++nextRequestId}`,
                            data: jsonClone(data, 8388608, 'SURFACE_EDITOR_REQUEST_LIMIT'),
                        }));
                    },
                    save(grant, foundation, profile, data) {
                        return ask(() => ({
                            type: 'EDITOR_SAVE',
                            requestId: `editor-save:${++nextRequestId}`,
                            grant,
                            payload: {
                                foundation,
                                profile,
                                data: jsonClone(data, 8388608, 'SURFACE_EDITOR_SAVE_LIMIT'),
                            },
                        }));
                    },
                    cancelSave(grant) {
                        return ask(() => ({
                            type: 'EDITOR_SAVE_CANCEL',
                            requestId: `editor-save-cancel:${++nextRequestId}`,
                            grant,
                        }));
                    },
                    subscribe(listener) {
                        if (typeof listener !== 'function') throw new TypeError('SURFACE_LISTENER_INVALID');
                        editorListeners.add(listener);
                        return () => editorListeners.delete(listener);
                    },
                }),
            },
        });
        return Object.freeze(api);
    }

    async function initialize(payload) {
        currentContext = Object.freeze(payload.context);
        currentViewport = Object.freeze(payload.viewport);
        transientValue = jsonClone(payload.transientState);
        body = createElement('body', 1);
        root = createElement('div', 0);
        state.get(root).parent = body;
        state.get(body).children.push(root);
        state.get(root).attributes = new Map([
            ['id', 'entryroot-surface-root'],
            ['data-entryroot-slot', payload.slot],
            ['data-entryroot-contribution', payload.contribution.id],
        ]);
        Object.assign(self, {
            document: surfaceDocument,
            Node: SurfaceNode,
            Element: SurfaceElement,
            HTMLElement: SurfaceElement,
            Text: SurfaceText,
        });
        let registrations = 0;
        const EntryRootSurface = Object.freeze({
            register(value) {
                registrations += 1;
                if (
                    registrations !== 1 ||
                    !exactObject(value, ['mount', 'contextChanged', 'visibilityChanged', 'dispose']) ||
                    Object.values(value).some((item) => typeof item !== 'function')
                ) {
                    throw new TypeError('SURFACE_REGISTRATION_INVALID');
                }
                lifecycle = value;
            },
        });
        const run = new Function('EntryRootSurface', `"use strict";\n${payload.ui.program}`);
        run(EntryRootSurface);
        if (registrations !== 1 || !lifecycle) throw new Error('SURFACE_REGISTRATION_MISSING');
        await lifecycle.mount(registrationApi(payload));
        port.postMessage({ type: 'READY' });
    }

    async function handle(message) {
        if (!message || typeof message !== 'object' || Array.isArray(message)) return;
        if (message.type === 'INIT' && !lifecycle) {
            policy = message.policy;
            await initialize(message.payload);
        } else if (message.type === 'CONTEXT' && lifecycle) {
            currentContext = Object.freeze(message.context);
            await lifecycle.contextChanged(currentContext);
        } else if (message.type === 'VISIBILITY' && lifecycle) {
            await lifecycle.visibilityChanged(Boolean(message.visible));
        } else if (message.type === 'VIEWPORT' && lifecycle) {
            currentViewport = Object.freeze(message.viewport);
        } else if (message.type === 'DISPOSE') {
            if (lifecycle) await lifecycle.dispose();
            lifecycle = null;
            port.postMessage({ type: 'DISPOSED' });
        } else if (message.type === 'EDITOR_EVENT') {
            for (const listener of editorListeners) await listener(message.value);
        } else if (
            [
                'FOUNDATION_RESPONSE',
                'ACTION_GRANT_RESPONSE',
                'EDITOR_RESPONSE',
                'EDITOR_SAVE_RESPONSE',
            ].includes(message.type)
        ) {
            pacer.settle(message.requestId);
            const waiter = pending.get(message.requestId);
            if (!waiter) return;
            pending.delete(message.requestId);
            if (message.ok) waiter.resolve(message.result);
            else waiter.reject(new Error(message.code || 'FOUNDATION_REQUEST_FAILED'));
        }
    }

    self.onmessage = ({ ports }) => {
        if (!ports[0]) return;
        self.onmessage = null;
        channel = ports[0];
        pacer = entryRootRequestPacer((message) => channel.postMessage(message));
        channel.onmessage = (event) => {
            if (event.data?.type === 'DOM_EVENT') {
                realEvent(event.data.event);
                return;
            }

            if (
                [
                    'FOUNDATION_RESPONSE',
                    'ACTION_GRANT_RESPONSE',
                    'EDITOR_RESPONSE',
                    'EDITOR_SAVE_RESPONSE',
                ].includes(event.data?.type)
            ) {
                void handle(event.data).catch((error) => {
                    port.postMessage({ type: 'ERROR', code: error?.message || 'SURFACE_RUNTIME_ERROR' });
                });
                return;
            }
            callbackChain = callbackChain
                .then(() => handle(event.data))
                .catch((error) => {
                    port.postMessage({ type: 'ERROR', code: error?.message || 'SURFACE_RUNTIME_ERROR' });
                });
        };
    };
}

(() => {
    const root = document.getElementById('entryroot-surface-root');
    const POLICY = Object.freeze({
        tags: [
            'section',
            'div',
            'span',
            'p',
            'h1',
            'h2',
            'h3',
            'h4',
            'h5',
            'h6',
            'header',
            'footer',
            'main',
            'nav',
            'article',
            'aside',
            'ul',
            'ol',
            'li',
            'dl',
            'dt',
            'dd',
            'button',
            'input',
            'textarea',
            'select',
            'option',
            'optgroup',
            'label',
            'output',
            'img',
            'strong',
            'em',
            'b',
            'i',
            'u',
            's',
            'small',
            'code',
            'pre',
            'kbd',
            'mark',
            'sub',
            'sup',
            'br',
            'hr',
            'table',
            'caption',
            'thead',
            'tbody',
            'tfoot',
            'tr',
            'th',
            'td',
            'fieldset',
            'legend',
            'details',
            'summary',
            'progress',
            'meter',
            'figure',
            'figcaption',
            'blockquote',
        ],
        globalAttributes: [
            'id',
            'class',
            'title',
            'lang',
            'dir',
            'hidden',
            'tabindex',
            'role',
            'style',
            'spellcheck',
            'translate',
        ],
        attributes: {
            input: [
                'type',
                'name',
                'value',
                'placeholder',
                'disabled',
                'readonly',
                'required',
                'min',
                'max',
                'step',
                'maxlength',
                'minlength',
                'size',
                'checked',
                'autocomplete',
                'inputmode',
                'pattern',
            ],
            button: ['type', 'name', 'value', 'disabled'],
            textarea: [
                'name',
                'placeholder',
                'disabled',
                'readonly',
                'required',
                'rows',
                'cols',
                'maxlength',
                'minlength',
                'wrap',
                'autocomplete',
            ],
            select: ['name', 'disabled', 'multiple', 'size', 'required'],
            option: ['value', 'selected', 'disabled', 'label'],
            optgroup: ['label', 'disabled'],
            label: ['for'],
            output: ['for', 'name'],
            img: ['src', 'alt', 'width', 'height', 'decoding'],
            td: ['colspan', 'rowspan', 'headers'],
            th: ['colspan', 'rowspan', 'headers', 'scope', 'abbr'],
            progress: ['value', 'max'],
            meter: ['value', 'min', 'max', 'low', 'high', 'optimum'],
            details: ['open'],
            ol: ['start', 'reversed', 'type'],
            li: ['value'],
            fieldset: ['disabled', 'name'],
        },
        inputTypes: [
            'text',
            'search',
            'number',
            'range',
            'checkbox',
            'radio',
            'color',
            'email',
            'tel',
            'url',
            'date',
            'time',
            'datetime-local',
            'month',
            'week',
            'hidden',
            'button',
        ],
        events: [
            'click',
            'dblclick',
            'contextmenu',
            'input',
            'change',
            'keydown',
            'keyup',
            'focus',
            'blur',
            'focusin',
            'focusout',
            'pointerdown',
            'pointermove',
            'pointerup',
            'pointercancel',
            'pointerover',
            'pointerout',
            'pointerenter',
            'pointerleave',
            'mousedown',
            'mousemove',
            'mouseup',
            'mouseover',
            'mouseout',
            'mouseenter',
            'mouseleave',
            'wheel',
            'toggle',
        ],
    });
    const EVENT_FIELDS = [
        'key',
        'code',
        'repeat',
        'isComposing',
        'altKey',
        'ctrlKey',
        'metaKey',
        'shiftKey',
        'button',
        'buttons',
        'clientX',
        'clientY',
        'offsetX',
        'offsetY',
        'pageX',
        'pageY',
        'movementX',
        'movementY',
        'pointerId',
        'pointerType',
        'pressure',
        'isPrimary',
        'deltaX',
        'deltaY',
        'deltaZ',
        'deltaMode',
        'detail',
        'inputType',
        'data',
    ];
    const GESTURE_TYPES = ['click', 'pointerup', 'keydown', 'change'];
    const RESPONSES = [
        'FOUNDATION_RESPONSE',
        'ACTION_GRANT_RESPONSE',
        'EDITOR_RESPONSE',
        'EDITOR_SAVE_RESPONSE',
    ];
    const nodes = new Map([
        [0, root],
        [1, document.body],
    ]);
    const nodeIds = new WeakMap([
        [root, 0],
        [document.body, 1],
    ]);
    const listened = new Set();
    const outstanding = new Map();
    const gestures = new Map();
    let nextGesture = 0;
    let connected = false;
    let host = null;
    let box = null;
    let ready = false;
    let disposeTimer = null;
    let queuedState = null;

    function exactObject(value, keys) {
        return Boolean(
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((key) => Object.hasOwn(value, key)),
        );
    }

    function applyTheme(theme) {
        const value = (group, name) => theme?.[group]?.[name] || '';
        const variables = {
            '--entry-font-family': value('root', 'fontFamily'),
            '--entry-font-size': value('root', 'fontSize'),
            '--entry-font-weight': value('root', 'fontWeight'),
            '--entry-line-height': value('root', 'lineHeight'),
            '--entry-text-color': value('root', 'color'),
            '--entry-surface-background': value('surface', 'backgroundColor'),
            '--entry-painter-options-background': value('painterOptions', 'backgroundColor'),
            '--entry-button-height': value('button', 'height'),
            '--entry-button-padding': value('button', 'padding'),
            '--entry-button-border': value('button', 'border'),
            '--entry-button-radius': value('button', 'borderRadius'),
            '--entry-button-background': value('button', 'backgroundColor'),
            '--entry-button-color': value('button', 'color'),
            '--entry-button-font-family': value('button', 'fontFamily'),
            '--entry-button-font-size': value('button', 'fontSize'),
            '--entry-button-font-weight': value('button', 'fontWeight'),
            '--entry-button-line-height': value('button', 'lineHeight'),
            '--entry-input-height': value('input', 'height'),
            '--entry-input-padding': value('input', 'padding'),
            '--entry-input-border': value('input', 'border'),
            '--entry-input-radius': value('input', 'borderRadius'),
            '--entry-input-background': value('input', 'backgroundColor'),
            '--entry-input-color': value('input', 'color'),
            '--entry-input-font-family': value('input', 'fontFamily'),
            '--entry-input-font-size': value('input', 'fontSize'),
            '--entry-input-font-weight': value('input', 'fontWeight'),
            '--entry-input-line-height': value('input', 'lineHeight'),
            '--entry-tab-height': value('tab', 'height'),
            '--entry-tab-padding': value('tab', 'padding'),
            '--entry-tab-border': value('tab', 'border'),
            '--entry-tab-radius': value('tab', 'borderRadius'),
            '--entry-tab-background': value('tab', 'backgroundColor'),
            '--entry-tab-color': value('tab', 'color'),
            '--entry-tab-font-family': value('tab', 'fontFamily'),
            '--entry-tab-font-size': value('tab', 'fontSize'),
            '--entry-tab-font-weight': value('tab', 'fontWeight'),
            '--entry-tab-line-height': value('tab', 'lineHeight'),
            '--entry-selected-tab-background': value('selectedTab', 'backgroundColor'),
            '--entry-selected-tab-color': value('selectedTab', 'color'),
            '--entry-list-padding': value('list', 'padding'),
            '--entry-list-border': value('list', 'border'),
            '--entry-list-radius': value('list', 'borderRadius'),
            '--entry-list-background': value('list', 'backgroundColor'),
            '--entry-list-color': value('list', 'color'),
            '--entry-list-font-family': value('list', 'fontFamily'),
            '--entry-list-font-size': value('list', 'fontSize'),
            '--entry-list-font-weight': value('list', 'fontWeight'),
            '--entry-list-line-height': value('list', 'lineHeight'),
            '--entry-panel-padding': value('panel', 'padding'),
            '--entry-panel-border': value('panel', 'border'),
            '--entry-panel-radius': value('panel', 'borderRadius'),
            '--entry-panel-background': value('panel', 'backgroundColor'),
            '--entry-panel-color': value('panel', 'color'),
            '--entry-panel-font-family': value('panel', 'fontFamily'),
            '--entry-panel-font-size': value('panel', 'fontSize'),
            '--entry-panel-font-weight': value('panel', 'fontWeight'),
            '--entry-panel-line-height': value('panel', 'lineHeight'),
        };
        for (const [name, item] of Object.entries(variables)) {
            document.documentElement.style.setProperty(name, item);
        }
    }

    function installStyles(stylesheet) {
        const base = document.createElement('style');
        base.textContent = `
html, body, #entryroot-surface-root { width:100%; height:100%; margin:0; }
* { box-sizing:border-box; }
body { overflow:hidden; background:var(--entry-surface-background); color:var(--entry-text-color); font-family:var(--entry-font-family); font-size:var(--entry-font-size); font-weight:var(--entry-font-weight); line-height:var(--entry-line-height); }
.entryroot-panel { padding:var(--entry-panel-padding); border:var(--entry-panel-border); border-radius:var(--entry-panel-radius); background:var(--entry-panel-background); color:var(--entry-panel-color); font-family:var(--entry-panel-font-family); font-size:var(--entry-panel-font-size); font-weight:var(--entry-panel-font-weight); line-height:var(--entry-panel-line-height); }
.entryroot-list { margin:0; padding:var(--entry-list-padding); border:var(--entry-list-border); border-radius:var(--entry-list-radius); background:var(--entry-list-background); color:var(--entry-list-color); font-family:var(--entry-list-font-family); font-size:var(--entry-list-font-size); font-weight:var(--entry-list-font-weight); line-height:var(--entry-list-line-height); }
.entryroot-button { height:var(--entry-button-height); padding:var(--entry-button-padding); border:var(--entry-button-border); border-radius:var(--entry-button-radius); background:var(--entry-button-background); color:var(--entry-button-color); font-family:var(--entry-button-font-family); font-size:var(--entry-button-font-size); font-weight:var(--entry-button-font-weight); line-height:var(--entry-button-line-height); }
.entryroot-input { height:var(--entry-input-height); padding:var(--entry-input-padding); border:var(--entry-input-border); border-radius:var(--entry-input-radius); background:var(--entry-input-background); color:var(--entry-input-color); font-family:var(--entry-input-font-family); font-size:var(--entry-input-font-size); font-weight:var(--entry-input-font-weight); line-height:var(--entry-input-line-height); }
.entryroot-tab { height:var(--entry-tab-height); padding:var(--entry-tab-padding); border:var(--entry-tab-border); border-radius:var(--entry-tab-radius); background:var(--entry-tab-background); color:var(--entry-tab-color); font-family:var(--entry-tab-font-family); font-size:var(--entry-tab-font-size); font-weight:var(--entry-tab-font-weight); line-height:var(--entry-tab-line-height); }
.entryroot-tab[aria-selected="true"] { background:var(--entry-selected-tab-background); color:var(--entry-selected-tab-color); }
[hidden] { display:none !important; }
`;
        const plugin = document.createElement('style');
        plugin.textContent = stylesheet;
        document.head.append(base, plugin);
    }

    function setChildren(parent, wanted) {
        const keep = new Set(wanted);
        for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
        let reference = parent.firstChild;
        for (const node of wanted) {
            if (node === reference) reference = reference.nextSibling;
            else parent.insertBefore(node, reference);
        }
    }

    const newId = (id) => Number.isSafeInteger(id) && id > 1 && !nodes.has(id);
    const shortText = (value, limit = 1048576) => typeof value === 'string' && value.length <= limit;

    function applyOps(ops) {
        for (const op of ops) {
            const node = nodes.get(op?.id);
            const element = node instanceof Element && node !== document.body ? node : null;
            if (op?.op === 'element') {
                if (!newId(op.id) || !POLICY.tags.includes(op.tag)) return false;
                const created = document.createElement(op.tag);
                nodes.set(op.id, created);
                nodeIds.set(created, op.id);
            } else if (op?.op === 'text') {
                if (!newId(op.id) || !shortText(op.value)) return false;
                const created = document.createTextNode(op.value);
                nodes.set(op.id, created);
                nodeIds.set(created, op.id);
            } else if (op?.op === 'data') {
                if (!(node instanceof Text) || !shortText(op.value)) return false;
                node.data = op.value;
            } else if (op?.op === 'children') {
                if (!element || !Array.isArray(op.ids) || op.ids.length > 10000) return false;
                const wanted = op.ids.map((id) => nodes.get(id));
                if (
                    wanted.some(
                        (child) =>
                            !child ||
                            child === root ||
                            child === document.body ||
                            (child instanceof Element && child.contains(element)),
                    )
                )
                    return false;
                setChildren(element, wanted);
            } else if (op?.op === 'attr') {
                const tag = node === document.body ? 'body' : element?.localName;
                if (
                    !tag ||
                    typeof op.name !== 'string' ||
                    (op.value !== null && !shortText(op.value)) ||
                    !surfaceDomAllows(POLICY, tag, op.name, op.value)
                )
                    return false;
                if (op.value === null) node.removeAttribute(op.name);
                else node.setAttribute(op.name, op.value);
            } else if (op?.op === 'style') {
                if (!element || !shortText(op.value, 65536) || (op.name !== null && !shortText(op.name, 128)))
                    return false;
                if (op.name === null) element.style.cssText = op.value;
                else element.style.setProperty(op.name, op.value);
            } else if (op?.op === 'prop') {
                const valid = {
                    value: 'string',
                    checked: 'boolean',
                    selected: 'boolean',
                    selectedIndex: 'number',
                };
                if (
                    !element ||
                    typeof op.value !== valid[op.name] ||
                    !(op.name in element) ||
                    (op.name === 'value' && !shortText(op.value))
                )
                    return false;
                element[op.name] = op.value;
            } else if (op?.op === 'focus' || op?.op === 'blur') {
                if (!element) return false;
                if (op.op === 'focus') element.focus({ preventScroll: true });
                else element.blur();
            } else if (op?.op === 'capture') {
                if (!element) return false;
                try {
                    if (op.on) element.setPointerCapture(op.pointerId);
                    else element.releasePointerCapture(op.pointerId);
                } catch {}
            } else if (op?.op === 'release') {
                if (Number.isSafeInteger(op.id) && op.id > 1 && node && !node.isConnected)
                    nodes.delete(op.id);
            } else if (op?.op === 'listen') {
                if (!POLICY.events.includes(op.type)) return false;
                listen(op.type);
            } else return false;
        }
        return true;
    }

    function forward(event) {
        if (!box || box.stopped) return;
        let target = event.target;
        while (target && !nodeIds.has(target)) target = target.parentNode;

        const targetId = nodeIds.get(target) ?? 1;
        const element = nodes.get(targetId);
        const detail = { type: event.type, targetId, bubbles: event.bubbles, cancelable: event.cancelable };
        for (const key of EVENT_FIELDS) {
            if (['string', 'number', 'boolean'].includes(typeof event[key])) detail[key] = event[key];
        }
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) detail.value = element.value;
        if (element.tagName === 'INPUT') detail.checked = element.checked;
        if (element.tagName === 'SELECT') detail.selectedIndex = element.selectedIndex;

        if (event.isTrusted && GESTURE_TYPES.includes(event.type)) {
            const now = performance.now();
            for (const [id, at] of gestures) {
                if (now - at <= 1000) break;
                gestures.delete(id);
            }
            detail.gesture = ++nextGesture;
            gestures.set(detail.gesture, now);
        }
        box.post({ type: 'DOM_EVENT', event: detail });
    }

    function listen(type) {
        if (listened.has(type)) return;
        listened.add(type);
        document.addEventListener(type, forward, true);
    }

    const userInitiated = (token) => gestures.has(token) && performance.now() - gestures.get(token) <= 1000;

    function flushState() {
        if (!queuedState) return;
        const { value } = queuedState;
        queuedState = null;
        host.postMessage({ type: 'TRANSIENT_STATE', value });
    }

    function toHost(message) {
        flushState();
        host.postMessage(message);
    }

    function admit(data, responseType) {
        const now = performance.now();
        for (const [id, item] of outstanding) if (now - item.at > 30000) outstanding.delete(id);
        if (
            typeof data.requestId !== 'string' ||
            data.requestId.length > 64 ||
            outstanding.has(data.requestId) ||
            outstanding.size >= 64 ||
            !box.spend()
        )
            return false;
        outstanding.set(data.requestId, { type: responseType, at: now });
        return true;
    }

    const jsonCopy = (value, limit) => {
        if (value === undefined) return { value };
        try {
            const serialized = JSON.stringify(value);
            if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > limit)
                return null;
            return { value: JSON.parse(serialized) };
        } catch {
            return null;
        }
    };

    function fromWorker(data) {
        if (data?.type === 'DOM')
            return Array.isArray(data.ops) && data.ops.length <= 100000 && applyOps(data.ops);
        if (data?.type === 'READY') {
            if (ready) return false;
            ready = true;
            toHost({ type: 'READY' });
            return true;
        }
        if (data?.type === 'ERROR') {
            if (!box.spend()) return false;
            toHost({ type: 'ERROR', code: String(data.code || 'SURFACE_RUNTIME_ERROR').slice(0, 200) });
            return true;
        }
        if (data?.type === 'TRANSIENT_STATE') {
            const copy = jsonCopy(data.value, 65536);
            if (!copy) return false;

            if (!queuedState) setTimeout(flushState, 16);
            queuedState = { value: copy.value };
            return true;
        }
        if (data?.type === 'DISPOSED') {
            finishDispose();
            return true;
        }
        if (data?.type === 'FOUNDATION_REQUEST') {
            const body =
                exactObject(data.payload, ['foundation', 'profile', 'data']) &&
                jsonCopy(data.payload.data, 8388608);
            const names = jsonCopy(
                [data.payload?.foundation, data.payload?.profile, data.actionGrant ?? null],
                8192,
            );
            if (!body || !names || !admit(data, 'FOUNDATION_RESPONSE')) return false;
            const [foundation, profile, actionGrant] = names.value;
            toHost({
                type: 'FOUNDATION_REQUEST',
                requestId: data.requestId,
                userInitiated: userInitiated(data.gesture),
                ...(data.actionGrant === undefined ? {} : { actionGrant }),
                payload: { foundation, profile, data: body.value },
            });
            return true;
        }
        if (data?.type === 'ACTION_GRANT_REQUEST') {
            const names = jsonCopy([data.foundation ?? null, data.profile ?? null], 8192);
            if (!names || !admit(data, 'ACTION_GRANT_RESPONSE')) return false;
            toHost({
                type: 'ACTION_GRANT_REQUEST',
                requestId: data.requestId,
                foundation: names.value[0],
                profile: names.value[1],
                userInitiated: userInitiated(data.gesture),
            });
            return true;
        }
        if (data?.type === 'EDITOR_REQUEST') {
            const body = jsonCopy(data.data, 8388608);
            if (!body || !admit(data, 'EDITOR_RESPONSE')) return false;
            toHost({ type: 'EDITOR_REQUEST', requestId: data.requestId, data: body.value });
            return true;
        }
        if (data?.type === 'EDITOR_SAVE') {
            const body =
                exactObject(data.payload, ['foundation', 'profile', 'data']) &&
                jsonCopy(data.payload.data, 8388608);
            const names = jsonCopy(
                [data.grant ?? null, data.payload?.foundation, data.payload?.profile],
                8192,
            );
            if (!body || !names || !admit(data, 'EDITOR_SAVE_RESPONSE')) return false;
            const [grant, foundation, profile] = names.value;
            toHost({
                type: 'EDITOR_SAVE',
                requestId: data.requestId,
                grant,
                payload: { foundation, profile, data: body.value },
            });
            return true;
        }
        if (data?.type === 'EDITOR_SAVE_CANCEL') {
            const names = jsonCopy([data.grant ?? null], 8192);
            if (!names || !admit(data, 'EDITOR_SAVE_RESPONSE')) return false;
            toHost({ type: 'EDITOR_SAVE_CANCEL', requestId: data.requestId, grant: names.value[0] });
            return true;
        }
        return false;
    }

    function finishDispose() {
        clearTimeout(disposeTimer);
        box?.stop('SURFACE_DISPOSED');
        host.close();
    }

    function startWorker(payload) {
        root.dataset.entryrootSlot = payload.slot;
        root.dataset.entryrootContribution = payload.contribution.id;
        applyTheme(payload.theme);
        if (
            payload.slot === 'entry.playground.picture.native-painter' &&
            ['bottom-area', 'bottom-area-full'].includes(payload.contribution.panel)
        ) {
            document.body.style.backgroundColor =
                'var(--entry-painter-options-background, var(--entry-surface-background))';
        }
        installStyles(payload.ui.stylesheet);
        listen('input');
        listen('change');
        box = EntryRootSandboxWorker.start(editorSurfaceWorker, {
            helpers: [surfaceDomAllows],
            onMessage: fromWorker,
            onStop(code) {
                if (code !== 'SURFACE_DISPOSED') toHost({ type: 'ERROR', code });
            },
        });
        box.post({ type: 'INIT', payload, policy: POLICY });
    }

    function acceptConnection(event) {
        const message = event.data;
        if (
            connected ||
            event.source !== parent ||
            event.origin !== 'https://playentry.org' ||
            !exactObject(message, ['kind', 'nonce']) ||
            message.kind !== 'entryroot.surface.connect' ||
            typeof message.nonce !== 'string' ||
            !/^[0-9a-f-]{36}$/.test(message.nonce) ||
            event.ports.length !== 1
        )
            return;
        connected = true;
        window.removeEventListener('message', acceptConnection);
        host = event.ports[0];
        host.onmessage = ({ data }) => {
            if (!data || typeof data !== 'object' || Array.isArray(data)) return;
            if (data.type === 'INIT' && !box) {
                startWorker(data.payload);
            } else if (!box || box.stopped) {
                return;
            } else if (RESPONSES.includes(data.type)) {
                if (outstanding.get(data.requestId)?.type !== data.type) return;
                outstanding.delete(data.requestId);
                box.post(data);
            } else if (data.type === 'DISPOSE') {
                box.post({ type: 'DISPOSE' });
                disposeTimer = setTimeout(finishDispose, 3000);
            } else if (['CONTEXT', 'VISIBILITY', 'VIEWPORT', 'EDITOR_EVENT'].includes(data.type)) {
                box.post(data);
            }
        };
        host.start();
        host.postMessage({ type: 'CONNECTED', nonce: message.nonce });
    }

    window.addEventListener('message', acceptConnection);
})();
