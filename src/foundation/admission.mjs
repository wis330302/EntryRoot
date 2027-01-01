'use strict';

import { validatePortablePresentation } from './presentation.mjs';
import { validateEditor } from '../foundations/block-data/editor-tools.mjs';

const encoder = new TextEncoder();

const CAPPED = Object.freeze({
    folder: Object.freeze({
        maxCandidateFiles: 128,
        maxAggregateEligibleRawBytes: 33554432,
    }),
    raw: Object.freeze({
        maxRawBytesPerFile: 4194304,
        maxNestingDepth: 32,
        maxTokens: 524288,
        maxObjectMembersTotal: 262144,
        maxArrayElementsTotal: 131072,
        maxObjectKeyUtf8Bytes: 64,
        maxOneStringUtf8Bytes: 65536,

        maxAllStringsUtf8Bytes: 1572864,
    }),
    typed: Object.freeze({
        maxFunctions: 256,
        maxSharedState: 256,
        maxObjectState: 256,
        maxProvides: 256,
        maxUses: 256,
        maxNativeAdapters: 256,
        maxServiceActivationFunctions: 32,
        maxInputsPerFunction: 32,
        maxLocalsPerFunction: 128,
        maxTemplateSegmentsPerFunction: 64,
        maxNodesPerFunction: 4096,

        maxNodesPerPackage: 32768,
        maxNodeDepth: 256,
        maxNodeArguments: 64,
        maxBranchSlotsPerNode: 16,
        maxCategories: 128,
        maxUsedBlockTypes: 4096,
        maxAuthors: 8,
        maxPackageIdUtf8Bytes: 128,
        maxLocalIdUtf8Bytes: 64,
        maxBlockTypeUtf8Bytes: 128,
        maxPackageVersionAsciiBytes: 64,
        maxPackageNameCodePoints: 128,
        maxCategoryLabelCodePoints: Object.freeze({ ko: 5, en: 9, jp: 8, vn: 17 }),
        maxCategoryLabelWords: Object.freeze({ ko: 1, en: 1, jp: 1, vn: 4 }),
        maxIconLayersPerIcon: 64,
        maxIconPathUtf8Bytes: 4096,
        maxSummaryOrHelpCodePoints: 2048,
        maxTemplateTextSegmentCodePoints: 256,
        maxPresentationUtf8BytesPerPackage: 262144,
        maxLiteralTextUtf8BytesPerPackage: 524288,
    }),
    output: Object.freeze({
        maxDryRunArtifactBytesPerPackage: 16777216,
    }),
});

const UNBOUNDED = Number.POSITIVE_INFINITY;
const unbounded = (group, keep = []) =>
    Object.freeze(
        Object.fromEntries(
            Object.entries(group).map(([key, value]) => [key, keep.includes(key) ? value : UNBOUNDED]),
        ),
    );
export const LIMITS = Object.freeze({
    folder: CAPPED.folder,
    raw: Object.freeze({ ...unbounded(CAPPED.raw, ['maxObjectKeyUtf8Bytes']), maxNestingDepth: 512 }),
    typed: unbounded(CAPPED.typed, [
        'maxPackageIdUtf8Bytes',
        'maxLocalIdUtf8Bytes',
        'maxBlockTypeUtf8Bytes',
        'maxPackageVersionAsciiBytes',
        'maxPackageNameCodePoints',
        'maxCategoryLabelCodePoints',
        'maxCategoryLabelWords',
    ]),
    output: unbounded(CAPPED.output),
});
export const OFFICIAL_LIMITS = LIMITS;
export const admissionLimits = () => LIMITS;

let ACTIVE = LIMITS;
function withLimits(limits, run) {
    const previous = ACTIVE;
    ACTIVE = limits;
    try {
        return run();
    } finally {
        ACTIVE = previous;
    }
}

const REQUIRED_CODES = Object.freeze([
    'ERP_FOLDER_CANDIDATE_LIMIT',
    'ERP_FOLDER_AGGREGATE_BYTES_LIMIT',
    'ERP_FILE_BYTES_LIMIT',
    'ERP_SOURCE_UNREADABLE_OR_STALE',
    'ERP_UTF8_INVALID',
    'ERP_BOM_FORBIDDEN',
    'ERP_JSON_SYNTAX_INVALID',
    'ERP_JSON_DUPLICATE_MEMBER',
    'ERP_JSON_NUMBER_FORBIDDEN',
    'ERP_STRUCTURE_LIMIT',
    'ERP_UNKNOWN_FIELD',
    'ERP_REQUIRED_FIELD_MISSING',
    'ERP_FIELD_TYPE_INVALID',
    'ERP_FORMAT_UNSUPPORTED',
    'ERP_SDK_UNSUPPORTED',
    'ERP_RESOURCE_PROFILE_UNSUPPORTED',
    'ERP_IDENTIFIER_INVALID',
    'ERP_VERSION_INVALID',
    'ERP_DUPLICATE_LOCAL_IDENTIFIER',
    'ERP_PACKAGE_COORDINATE_COLLISION',
    'ERP_CATEGORY_REFERENCE_INVALID',
    'ERP_FUNCTION_REFERENCE_INVALID',
    'ERP_BLOCK_REFERENCE_INVALID',
    'ERP_NODE_REFERENCE_INVALID',
    'ERP_NODE_CONTEXT_INVALID',
    'ERP_FORBIDDEN_AUTHORITY_FORM',
    'ERP_PRESENTATION_INVALID',
    'ERP_EDITOR_INVALID',
    'ERP_DROPDOWN_INVALID',
    'ERP_TYPED_DOCUMENT_LIMIT',
]);

const FORBIDDEN_AUTHORITY_KEYS = new Set([
    'implementation',
    'javascript',
    'wasm',
    'webassembly',
    'callback',
    'rawentry',
    'targetlowering',
    'lowerer',
    'backend',
]);

const SEMVER_NO_BUILD =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;
const LOCAL_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const BLOCK_TYPE = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;
const CAPABILITY = /^[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*\/v[1-9]\d*$/;
const CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

export class AdmissionError extends Error {
    constructor(code, pointer = '', offset = null) {
        super(code);
        this.name = 'AdmissionError';
        this.code = code;
        this.pointer = String(pointer || '').slice(0, 256);
        this.offset = Number.isInteger(offset) ? offset : null;
    }
}

function reject(code, pointer, offset) {
    throw new AdmissionError(code, pointer, offset);
}

function byteLength(value) {
    return encoder.encode(value).byteLength;
}

function pointerPart(value) {
    return String(value).replace(/~/g, '~0').replace(/\//g, '~1');
}

function childPointer(pointer, key) {
    return `${pointer}/${pointerPart(key)}`;
}

function asBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw new TypeError('RAW_BYTES_REQUIRED');
}

function hasOnlyUnicodeScalars(value) {
    for (let index = 0; index < value.length; index += 1) {
        const code = value.charCodeAt(index);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = value.charCodeAt(index + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
            index += 1;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            return false;
        }
    }
    return true;
}

class StrictJsonParser {
    constructor(text, maxNestingDepth) {
        this.text = text;
        this.index = 0;
        this.maxNestingDepth = maxNestingDepth;
        this.ledger = {
            maxDepth: 0,
            tokens: 0,
            objectMembers: 0,
            arrayElements: 0,
            totalStringBytes: 0,
            maxStringBytes: 0,
            maxKeyBytes: 0,
        };
    }

    parse() {
        this.skipWhitespace();
        const value = this.value(1, '');
        this.skipWhitespace();
        if (this.index !== this.text.length) this.syntax();
        return { value, ledger: Object.freeze({ ...this.ledger }) };
    }

    syntax() {
        reject('ERP_JSON_SYNTAX_INVALID', '', this.index);
    }

    structure() {
        reject('ERP_STRUCTURE_LIMIT', '', this.index);
    }

    skipWhitespace() {
        while (/[\u0009\u000a\u000d\u0020]/.test(this.text[this.index] || '')) {
            this.index += 1;
        }
    }

    noteValue(depth) {
        this.ledger.tokens += 1;
        this.ledger.maxDepth = Math.max(this.ledger.maxDepth, depth);
        if (this.ledger.tokens > ACTIVE.raw.maxTokens || this.ledger.maxDepth > this.maxNestingDepth) {
            this.structure();
        }
    }

    noteString(value, isKey) {
        const bytes = byteLength(value);
        this.ledger.totalStringBytes += bytes;
        this.ledger.maxStringBytes = Math.max(this.ledger.maxStringBytes, bytes);
        if (isKey) this.ledger.maxKeyBytes = Math.max(this.ledger.maxKeyBytes, bytes);
        if (
            bytes > ACTIVE.raw.maxOneStringUtf8Bytes ||
            this.ledger.totalStringBytes > ACTIVE.raw.maxAllStringsUtf8Bytes ||
            this.ledger.maxKeyBytes > ACTIVE.raw.maxObjectKeyUtf8Bytes
        ) {
            this.structure();
        }
        if (!hasOnlyUnicodeScalars(value)) reject('ERP_UTF8_INVALID', '', this.index);
    }

    value(depth, pointer) {
        this.noteValue(depth);
        const current = this.text[this.index];
        if (current === '{') return this.object(depth, pointer);
        if (current === '[') return this.array(depth, pointer);
        if (current === '"') return this.string(false);
        if (current === '-' || /[0-9]/.test(current || '')) {
            reject('ERP_JSON_NUMBER_FORBIDDEN', pointer, this.index);
        }
        if (this.text.startsWith('true', this.index)) {
            this.index += 4;
            return true;
        }
        if (this.text.startsWith('false', this.index)) {
            this.index += 5;
            return false;
        }
        if (this.text.startsWith('null', this.index)) {
            this.index += 4;
            return null;
        }
        this.syntax();
    }

    string(isKey) {
        const start = this.index;
        this.index += 1;
        let escaped = false;
        while (this.index < this.text.length) {
            const code = this.text.charCodeAt(this.index);
            if (!escaped && code === 0x22) {
                this.index += 1;
                let value;
                try {
                    value = JSON.parse(this.text.slice(start, this.index));
                } catch {
                    this.syntax();
                }
                this.noteString(value, isKey);
                return value;
            }
            if (!escaped && code < 0x20) this.syntax();
            if (!escaped && code === 0x5c) escaped = true;
            else escaped = false;
            this.index += 1;
        }
        this.syntax();
    }

    object(depth, pointer) {
        const result = Object.create(null);
        const keys = new Set();
        this.index += 1;
        this.skipWhitespace();
        if (this.text[this.index] === '}') {
            this.index += 1;
            return result;
        }
        while (this.index < this.text.length) {
            if (this.text[this.index] !== '"') this.syntax();
            const keyOffset = this.index;
            const key = this.string(true);
            if (keys.has(key)) {
                reject('ERP_JSON_DUPLICATE_MEMBER', childPointer(pointer, key), keyOffset);
            }
            keys.add(key);
            this.ledger.objectMembers += 1;
            if (this.ledger.objectMembers > ACTIVE.raw.maxObjectMembersTotal) this.structure();
            this.skipWhitespace();
            if (this.text[this.index] !== ':') this.syntax();
            this.index += 1;
            this.skipWhitespace();
            Object.defineProperty(result, key, {
                configurable: false,
                enumerable: true,
                value: this.value(depth + 1, childPointer(pointer, key)),
                writable: true,
            });
            this.skipWhitespace();
            if (this.text[this.index] === '}') {
                this.index += 1;
                return result;
            }
            if (this.text[this.index] !== ',') this.syntax();
            this.index += 1;
            this.skipWhitespace();
        }
        this.syntax();
    }

    array(depth, pointer) {
        const result = [];
        this.index += 1;
        this.skipWhitespace();
        if (this.text[this.index] === ']') {
            this.index += 1;
            return result;
        }
        while (this.index < this.text.length) {
            const itemPointer = childPointer(pointer, result.length);
            result.push(this.value(depth + 1, itemPointer));
            this.ledger.arrayElements += 1;
            if (this.ledger.arrayElements > ACTIVE.raw.maxArrayElementsTotal) this.structure();
            this.skipWhitespace();
            if (this.text[this.index] === ']') {
                this.index += 1;
                return result;
            }
            if (this.text[this.index] !== ',') this.syntax();
            this.index += 1;
            this.skipWhitespace();
        }
        this.syntax();
    }
}

// JSON.parse로 원본을 읽으면 중복 키가 마지막 값으로 덮이므로 파싱 중에 검사한다.
export function parseStrictJson(input, maxNestingDepth, official = false) {
    if (official === true && ACTIVE !== OFFICIAL_LIMITS) {
        return withLimits(OFFICIAL_LIMITS, () => parseStrictJson(input, maxNestingDepth));
    }
    if (maxNestingDepth === undefined) maxNestingDepth = ACTIVE.raw.maxNestingDepth;
    if (
        !Number.isInteger(maxNestingDepth) ||
        maxNestingDepth < 1 ||
        maxNestingDepth > ACTIVE.raw.maxNestingDepth + 3
    ) {
        throw new TypeError('ERP_NESTING_LIMIT_INVALID');
    }
    const bytes = asBytes(input);
    if (bytes.byteLength > ACTIVE.raw.maxRawBytesPerFile) reject('ERP_FILE_BYTES_LIMIT');
    if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        reject('ERP_BOM_FORBIDDEN', '', 0);
    }
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        reject('ERP_UTF8_INVALID');
    }
    return new StrictJsonParser(text, maxNestingDepth).parse();
}

function isObject(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function expectObject(value, pointer) {
    if (!isObject(value)) reject('ERP_FIELD_TYPE_INVALID', pointer);
}

function expectArray(value, pointer) {
    if (!Array.isArray(value)) reject('ERP_FIELD_TYPE_INVALID', pointer);
}

function expectString(value, pointer) {
    if (typeof value !== 'string') reject('ERP_FIELD_TYPE_INVALID', pointer);
}

function exactKeys(value, required, optional, pointer) {
    expectObject(value, pointer);
    const allowed = new Set([...required, ...optional]);
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) {
            const normalized = key.toLowerCase().replace(/[^a-z]/g, '');
            reject(
                FORBIDDEN_AUTHORITY_KEYS.has(normalized)
                    ? 'ERP_FORBIDDEN_AUTHORITY_FORM'
                    : 'ERP_UNKNOWN_FIELD',
                childPointer(pointer, key),
            );
        }
    }
    for (const key of required) {
        if (!Object.hasOwn(value, key)) reject('ERP_REQUIRED_FIELD_MISSING', childPointer(pointer, key));
    }
}

function assertLocalId(value, pointer) {
    expectString(value, pointer);
    if (!LOCAL_ID.test(value) || byteLength(value) > ACTIVE.typed.maxLocalIdUtf8Bytes) {
        reject('ERP_IDENTIFIER_INVALID', pointer);
    }
}

function assertDottedId(value, minimumSegments, pointer) {
    expectString(value, pointer);
    const bytes = byteLength(value);
    const segments = value.split('.');
    if (
        bytes < 3 ||
        bytes > ACTIVE.typed.maxPackageIdUtf8Bytes ||
        segments.length < minimumSegments ||
        segments.length > 8 ||
        segments.some((segment) => !/^[a-z](?:[a-z0-9-]*[a-z0-9])?$/.test(segment))
    ) {
        reject('ERP_IDENTIFIER_INVALID', pointer);
    }
}

function assertPlainText(value, minimum, maximum, pointer) {
    expectString(value, pointer);
    const length = [...value].length;
    if (
        length < minimum ||
        length > maximum ||
        !hasOnlyUnicodeScalars(value) ||
        value.normalize('NFC') !== value ||
        CONTROL_OR_BIDI.test(value)
    ) {
        reject('ERP_FIELD_TYPE_INVALID', pointer);
    }
}

function assertVersion(value, pointer) {
    expectString(value, pointer);
    if (
        !/^[\x00-\x7F]+$/.test(value) ||
        byteLength(value) > ACTIVE.typed.maxPackageVersionAsciiBytes ||
        !SEMVER_NO_BUILD.test(value)
    ) {
        reject('ERP_VERSION_INVALID', pointer);
    }
}

function validatePackageIdentity(document) {
    assertDottedId(document.package.id, 2, '/package/id');
    assertVersion(document.package.version, '/package/version');
    assertPlainText(document.package.name, 1, ACTIVE.typed.maxPackageNameCodePoints, '/package/name');
}

export function validateCodePackage(document) {
    if (document.format !== 'entryroot.code-plugin' || !['1', '2'].includes(document.formatVersion)) {
        reject('ERP_FORMAT_UNSUPPORTED', '/formatVersion');
    }
    const keys = ['format', 'formatVersion', 'package', 'code'];
    if (document.formatVersion === '2') keys.push('capabilities');
    exactKeys(document, keys, [], '');
    if (document.formatVersion === '2') {
        const requested = document.capabilities;
        if (
            !Array.isArray(requested) ||
            requested.length > 2 ||
            requested.some((id) => id !== 'editor.tab' && id !== 'project.summary') ||
            new Set(requested).size !== requested.length
        ) {
            reject('ERP_FIELD_TYPE_INVALID', '/capabilities');
        }
    }
    exactKeys(document.package, ['id', 'version', 'name'], [], '/package');
    validatePackageIdentity(document);
    expectString(document.code, '/code');
    if (!document.code.trim() || !hasOnlyUnicodeScalars(document.code) || !document.package.name.trim())
        reject('ERP_FIELD_TYPE_INVALID', '/code');
}

function addPresentation(ledger, value, pointer) {
    ledger.presentationBytes += byteLength(value);
    if (ledger.presentationBytes > ACTIVE.typed.maxPresentationUtf8BytesPerPackage) {
        reject('ERP_TYPED_DOCUMENT_LIMIT', pointer);
    }
}

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const PAINT = /^(?:none|#[0-9a-f]{6})$/;
const PATH_COMMAND = /^[AaCcHhLlMmQqSsTtVvZz]$/;
const PATH_TOKEN = /[AaCcHhLlMmQqSsTtVvZz]|[-+]?(?:\d+(?:\.\d*)?|\.\d+)/g;
const PATH_ARITY = Object.freeze({ A: 7, C: 6, H: 1, L: 2, M: 2, Q: 4, S: 4, T: 2, V: 1 });

function assertDecimal(value, pointer, minimum = null) {
    expectString(value, pointer);
    if (
        !DECIMAL.test(value) ||
        !Number.isFinite(Number(value)) ||
        (minimum !== null && Number(value) < minimum)
    ) {
        reject('ERP_FIELD_TYPE_INVALID', pointer);
    }
}

function assertPathData(value, pointer, typed) {
    expectString(value, pointer);
    if (
        !value ||
        byteLength(value) > ACTIVE.typed.maxIconPathUtf8Bytes ||
        value.replace(PATH_TOKEN, '').replace(/[\s,]/g, '') !== ''
    ) {
        reject('ERP_FIELD_TYPE_INVALID', pointer);
    }
    const tokens = value.match(PATH_TOKEN) || [];
    if (!tokens.length || !/^[Mm]$/.test(tokens[0])) reject('ERP_FIELD_TYPE_INVALID', pointer);
    let index = 0;
    while (index < tokens.length) {
        const command = tokens[index++];
        if (!PATH_COMMAND.test(command)) reject('ERP_FIELD_TYPE_INVALID', pointer);
        const upper = command.toUpperCase();
        if (upper === 'Z') continue;
        const start = index;
        while (index < tokens.length && !PATH_COMMAND.test(tokens[index])) {
            if (!Number.isFinite(Number(tokens[index]))) reject('ERP_FIELD_TYPE_INVALID', pointer);
            index += 1;
        }
        const count = index - start;
        const arity = PATH_ARITY[upper];
        if (!arity || count < arity || count % arity !== 0) {
            reject('ERP_FIELD_TYPE_INVALID', pointer);
        }
        if (upper === 'A') {
            for (let offset = 0; offset < count; offset += arity) {
                if (
                    !['0', '1'].includes(tokens[start + offset + 3]) ||
                    !['0', '1'].includes(tokens[start + offset + 4])
                ) {
                    reject('ERP_FIELD_TYPE_INVALID', pointer);
                }
            }
        }
    }
    addPresentation(typed, value, pointer);
}

function assertPaint(value, pointer, typed) {
    expectString(value, pointer);
    if (!PAINT.test(value)) reject('ERP_FIELD_TYPE_INVALID', pointer);
    addPresentation(typed, value, pointer);
}

function validateIconLayer(layer, pointer, typed) {
    expectObject(layer, pointer);
    const common = ['strokeWidth', 'lineCap', 'lineJoin', 'transform'];
    if (layer.kind === 'path') {
        exactKeys(layer, ['kind', 'd', 'fill', 'stroke'], common, pointer);
        assertPathData(layer.d, childPointer(pointer, 'd'), typed);
    } else if (layer.kind === 'circle') {
        exactKeys(layer, ['kind', 'cx', 'cy', 'r', 'fill', 'stroke'], common, pointer);
        assertDecimal(layer.cx, childPointer(pointer, 'cx'));
        assertDecimal(layer.cy, childPointer(pointer, 'cy'));
        assertDecimal(layer.r, childPointer(pointer, 'r'), Number.EPSILON);
    } else if (layer.kind === 'rect') {
        exactKeys(
            layer,
            ['kind', 'x', 'y', 'width', 'height', 'fill', 'stroke'],
            ['rx', 'ry', ...common],
            pointer,
        );
        assertDecimal(layer.x, childPointer(pointer, 'x'));
        assertDecimal(layer.y, childPointer(pointer, 'y'));
        assertDecimal(layer.width, childPointer(pointer, 'width'), Number.EPSILON);
        assertDecimal(layer.height, childPointer(pointer, 'height'), Number.EPSILON);
        if (layer.rx !== undefined) assertDecimal(layer.rx, childPointer(pointer, 'rx'), 0);
        if (layer.ry !== undefined) assertDecimal(layer.ry, childPointer(pointer, 'ry'), 0);
    } else {
        reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'kind'));
    }
    assertPaint(layer.fill, childPointer(pointer, 'fill'), typed);
    assertPaint(layer.stroke, childPointer(pointer, 'stroke'), typed);
    if (layer.fill === 'none' && layer.stroke === 'none') {
        reject('ERP_FIELD_TYPE_INVALID', pointer);
    }
    if (layer.stroke !== 'none' && layer.strokeWidth === undefined) {
        reject('ERP_REQUIRED_FIELD_MISSING', childPointer(pointer, 'strokeWidth'));
    }
    if (layer.strokeWidth !== undefined) {
        assertDecimal(layer.strokeWidth, childPointer(pointer, 'strokeWidth'), Number.EPSILON);
        addPresentation(typed, layer.strokeWidth, childPointer(pointer, 'strokeWidth'));
    }
    if (layer.lineCap !== undefined) {
        if (!['butt', 'round', 'square'].includes(layer.lineCap)) {
            reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'lineCap'));
        }
        addPresentation(typed, layer.lineCap, childPointer(pointer, 'lineCap'));
    }
    if (layer.lineJoin !== undefined) {
        if (!['miter', 'round', 'bevel'].includes(layer.lineJoin)) {
            reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'lineJoin'));
        }
        addPresentation(typed, layer.lineJoin, childPointer(pointer, 'lineJoin'));
    }
    if (layer.transform !== undefined) {
        const transformPointer = childPointer(pointer, 'transform');
        exactKeys(layer.transform, ['translateX', 'translateY', 'scale'], [], transformPointer);
        assertDecimal(layer.transform.translateX, childPointer(transformPointer, 'translateX'));
        assertDecimal(layer.transform.translateY, childPointer(transformPointer, 'translateY'));
        assertDecimal(layer.transform.scale, childPointer(transformPointer, 'scale'), Number.EPSILON);
        for (const field of ['translateX', 'translateY', 'scale']) {
            addPresentation(typed, layer.transform[field], childPointer(transformPointer, field));
        }
    }
}

function validateVectorIcon(icon, pointer, typed) {
    exactKeys(icon, ['layers'], [], pointer);
    expectArray(icon.layers, childPointer(pointer, 'layers'));
    if (!icon.layers.length || icon.layers.length > ACTIVE.typed.maxIconLayersPerIcon) {
        reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'layers'));
    }
    icon.layers.forEach((layer, index) => validateIconLayer(layer, `${pointer}/layers/${index}`, typed));
}

function validateAppearance(appearance, pointer, typed, emphasizedRequired) {
    exactKeys(
        appearance,
        ['blockColor', 'outerLine', 'selectedColor', ...(emphasizedRequired ? ['emphasizedColor'] : [])],
        emphasizedRequired ? [] : ['emphasizedColor'],
        pointer,
    );
    for (const field of Object.keys(appearance)) {
        if (typeof appearance[field] !== 'string' || !/^#[0-9a-f]{6}$/.test(appearance[field])) {
            reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, field));
        }
        addPresentation(typed, appearance[field], childPointer(pointer, field));
    }
}

function assertLocalizedLabels(labels, pointer, typed, compact) {
    exactKeys(labels, ['ko', 'en'], ['jp', 'vn'], pointer);
    for (const [language, value] of Object.entries(labels)) {
        const valuePointer = childPointer(pointer, language);
        const maximum = compact ? ACTIVE.typed.maxCategoryLabelCodePoints[language] : 128;
        assertPlainText(value, 1, maximum, valuePointer);
        if (
            compact &&
            (value.trim() !== value ||
                /[^\S ]/u.test(value) ||
                value.includes('  ') ||
                value.split(' ').length > ACTIVE.typed.maxCategoryLabelWords[language])
        ) {
            reject('ERP_FIELD_TYPE_INVALID', valuePointer);
        }
        addPresentation(typed, value, valuePointer);
    }
}

function assertSlotName(value, pointer) {
    expectString(value, pointer);
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value)) {
        reject('ERP_IDENTIFIER_INVALID', pointer);
    }
}

function assertBlockType(value, pointer) {
    expectString(value, pointer);
    if (!BLOCK_TYPE.test(value) || byteLength(value) > ACTIVE.typed.maxBlockTypeUtf8Bytes) {
        reject('ERP_IDENTIFIER_INVALID', pointer);
    }
}

function assertNativeSemantic(value, pointer) {
    expectString(value, pointer);
    if (
        !/^[A-Za-z_$][A-Za-z0-9_$]{0,63}(?:\.[A-Za-z_$][A-Za-z0-9_$]{0,63}){1,7}$/.test(value) ||
        byteLength(value) > 256
    ) {
        reject('ERP_IDENTIFIER_INVALID', pointer);
    }
}

function assertLiteralNode(node, pointer, typed, expectedKind) {
    exactKeys(node, ['kind', 'value'], [], pointer);
    if (node.kind !== 'literal' || (typeof node.value !== 'string' && typeof node.value !== 'boolean')) {
        reject('ERP_FIELD_TYPE_INVALID', pointer);
    }
    const actualKind = typeof node.value === 'boolean' ? 'boolean' : 'string';
    if (expectedKind && actualKind !== expectedKind) {
        reject('ERP_NODE_CONTEXT_INVALID', pointer);
    }
    if (actualKind === 'string') {
        assertPlainText(node.value, 0, 65536, childPointer(pointer, 'value'));
        typed.literalTextBytes += byteLength(node.value);
        if (typed.literalTextBytes > ACTIVE.typed.maxLiteralTextUtf8BytesPerPackage) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', pointer);
        }
    }
    return actualKind;
}

function inputCarrierKind(kind) {
    return kind === 'boolean' ? 'boolean' : 'string';
}

function inputWidgetKind(input) {
    return ['object', 'choice'].includes(input.kind) ? input.kind : input.widget;
}

function validateFunctionDocument(document, catalog) {
    if (
        !isObject(catalog) ||
        catalog.format !== 'entryroot.erp-data' ||
        typeof catalog.formatVersion !== 'string' ||
        catalog.sdkVersion !== catalog.formatVersion ||
        catalog.resourceProfile !== `entryroot.s0-facade-data/${catalog.formatVersion}`
    ) {
        throw new Error('FOUNDATION_CATALOG_INVALID');
    }
    const typed = {
        nodes: 0,
        arguments: 0,
        branches: 0,
        presentationBytes: 0,
        literalTextBytes: 0,
    };
    exactKeys(
        document,
        ['format', 'formatVersion', 'package', 'requires', 'functions'],
        [
            'sharedState',
            'objectState',
            'projectService',
            ...(catalog.formatVersion === '7'
                ? [
                      'provides',
                      'uses',
                      'nativeAdapters',
                      'valueChoices',
                      'presentation',
                      'editor',
                      'dropdowns',
                  ]
                : []),
        ],
        '',
    );
    if (document.format !== catalog.format || document.formatVersion !== catalog.formatVersion) {
        reject('ERP_FORMAT_UNSUPPORTED', '/formatVersion');
    }

    exactKeys(
        document.package,
        ['id', 'version', 'name', 'categories'],
        ['summary', 'authors', 'license'],
        '/package',
    );
    validatePackageIdentity(document);
    addPresentation(typed, document.package.name, '/package/name');
    if (document.package.summary !== undefined) {
        assertPlainText(
            document.package.summary,
            0,
            ACTIVE.typed.maxSummaryOrHelpCodePoints,
            '/package/summary',
        );
        addPresentation(typed, document.package.summary, '/package/summary');
    }
    if (document.package.authors !== undefined) {
        expectArray(document.package.authors, '/package/authors');
        if (document.package.authors.length > ACTIVE.typed.maxAuthors) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/package/authors');
        }
        document.package.authors.forEach((author, index) => {
            const pointer = '/package/authors/' + index;
            assertPlainText(author, 1, 128, pointer);
            addPresentation(typed, author, pointer);
        });
    }
    if (document.package.license !== undefined) {
        assertPlainText(document.package.license, 1, 128, '/package/license');
        addPresentation(typed, document.package.license, '/package/license');
    }

    expectArray(document.package.categories, '/package/categories');
    const editorOnly =
        (document.editor !== undefined || document.dropdowns !== undefined) &&
        !document.package.categories.length;
    if (editorOnly) {
        exactKeys(
            document,
            ['format', 'formatVersion', 'package', 'requires', 'functions'],
            ['editor', 'dropdowns'],
            '',
        );
        if (!Array.isArray(document.functions) || document.functions.length)
            reject('ERP_EDITOR_INVALID', '/functions');
    }
    if (
        (!editorOnly && document.package.categories.length < 1) ||
        document.package.categories.length > ACTIVE.typed.maxCategories
    ) {
        reject('ERP_TYPED_DOCUMENT_LIMIT', '/package/categories');
    }
    const categories = new Set();
    document.package.categories.forEach((category, index) => {
        const pointer = '/package/categories/' + index;
        const legacy = catalog.formatVersion === '5';
        exactKeys(
            category,
            legacy ? ['id', 'labels', 'color', 'icon'] : ['id', 'labels', 'appearance', 'icons'],
            legacy ? ['appearance'] : [],
            pointer,
        );
        assertLocalId(category.id, childPointer(pointer, 'id'));
        if (legacy) {
            assertLocalId(category.color, childPointer(pointer, 'color'));
            assertLocalId(category.icon, childPointer(pointer, 'icon'));
        }
        if (category.appearance !== undefined) {
            const appearancePointer = childPointer(pointer, 'appearance');
            validateAppearance(category.appearance, appearancePointer, typed, !legacy);
        }
        if (!legacy) {
            const iconsPointer = childPointer(pointer, 'icons');
            exactKeys(category.icons, ['normal', 'selected', 'block'], [], iconsPointer);
            for (const field of ['normal', 'selected', 'block']) {
                validateVectorIcon(category.icons[field], childPointer(iconsPointer, field), typed);
            }
        }
        if (categories.has(category.id)) {
            reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(pointer, 'id'));
        }
        categories.add(category.id);
        assertLocalizedLabels(category.labels, childPointer(pointer, 'labels'), typed, true);
    });

    exactKeys(document.requires, ['sdkVersion', 'resourceProfile'], [], '/requires');
    if (document.requires.sdkVersion !== catalog.sdkVersion) {
        reject('ERP_SDK_UNSUPPORTED', '/requires/sdkVersion');
    }
    if (document.requires.resourceProfile !== catalog.resourceProfile) {
        reject('ERP_RESOURCE_PROFILE_UNSUPPORTED', '/requires/resourceProfile');
    }

    const stateIds = new Set();
    const validateState = (field, maximum) => {
        const items = document[field];
        const result = new Map();
        if (items === undefined) return result;
        const rootPointer = '/' + field;
        expectArray(items, rootPointer);
        if (items.length < 1 || items.length > maximum) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', rootPointer);
        }
        items.forEach((item, index) => {
            const pointer = rootPointer + '/' + index;

            const isTable = item?.kind === 'table' && field === 'sharedState';
            exactKeys(
                item,
                isTable ? ['id', 'kind', 'name', 'columns', 'initial'] : ['id', 'kind', 'name', 'initial'],
                [],
                pointer,
            );
            assertLocalId(item.id, childPointer(pointer, 'id'));
            if (stateIds.has(item.id)) {
                reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(pointer, 'id'));
            }
            if (!['variable', 'list'].includes(item.kind) && !isTable) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'kind'));
            }
            assertPlainText(item.name, 1, 128, childPointer(pointer, 'name'));
            addPresentation(typed, item.name, childPointer(pointer, 'name'));
            if (isTable) {
                if (typeof item.columns !== 'string' || !/^(?:[1-9]\d?|100)$/.test(item.columns)) {
                    reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'columns'));
                }
                expectArray(item.initial, childPointer(pointer, 'initial'));
                if (item.initial.length) reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'initial'));
            } else if (item.kind === 'variable') {
                assertLiteralNode(item.initial, childPointer(pointer, 'initial'), typed, 'string');
            } else {
                expectArray(item.initial, childPointer(pointer, 'initial'));
                if (item.initial.length > ACTIVE.typed.maxNodesPerFunction) {
                    reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'initial'));
                }
                item.initial.forEach((value, valueIndex) => {
                    assertLiteralNode(
                        value,
                        childPointer(childPointer(pointer, 'initial'), valueIndex),
                        typed,
                        'string',
                    );
                });
            }
            stateIds.add(item.id);
            result.set(item.id, item);
        });
        return result;
    };
    const sharedState = validateState('sharedState', ACTIVE.typed.maxSharedState);
    const objectState = validateState('objectState', ACTIVE.typed.maxObjectState);
    const allState = new Map([...sharedState, ...objectState]);

    const assertCapability = (value, pointer) => {
        expectString(value, pointer);
        if (!CAPABILITY.test(value) || byteLength(value) > 160) {
            reject('ERP_IDENTIFIER_INVALID', pointer);
        }
    };
    const provides = new Map();
    if (document.provides !== undefined) {
        expectArray(document.provides, '/provides');
        if (!document.provides.length || document.provides.length > ACTIVE.typed.maxProvides) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/provides');
        }
        document.provides.forEach((item, index) => {
            const pointer = `/provides/${index}`;
            exactKeys(item, ['capability', 'state'], [], pointer);
            assertCapability(item.capability, childPointer(pointer, 'capability'));
            if (item.capability.startsWith('entryroot.host.')) {
                reject('ERP_IDENTIFIER_INVALID', childPointer(pointer, 'capability'));
            }
            assertLocalId(item.state, childPointer(pointer, 'state'));
            if (provides.has(item.capability)) {
                reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(pointer, 'capability'));
            }
            const target = allState.get(item.state);
            if (!target || target.kind !== 'variable') {
                reject('ERP_NODE_REFERENCE_INVALID', childPointer(pointer, 'state'));
            }
            provides.set(item.capability, {
                target,
                binding: objectState.has(item.state) ? 'object' : 'package',
            });
        });
    }
    const uses = new Map();
    if (document.uses !== undefined) {
        expectArray(document.uses, '/uses');
        if (!document.uses.length || document.uses.length > ACTIVE.typed.maxUses) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/uses');
        }
        document.uses.forEach((item, index) => {
            const pointer = `/uses/${index}`;
            exactKeys(item, ['id', 'capability', 'kind', 'optional'], ['fallback', 'binding'], pointer);
            assertLocalId(item.id, childPointer(pointer, 'id'));
            assertCapability(item.capability, childPointer(pointer, 'capability'));
            if (item.kind !== 'variable' || typeof item.optional !== 'boolean') {
                reject('ERP_FIELD_TYPE_INVALID', pointer);
            }
            if (item.binding !== undefined && !['package', 'object'].includes(item.binding)) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'binding'));
            }
            if (uses.has(item.id)) {
                reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(pointer, 'id'));
            }
            if (item.optional !== Object.hasOwn(item, 'fallback')) {
                reject(
                    item.optional ? 'ERP_REQUIRED_FIELD_MISSING' : 'ERP_UNKNOWN_FIELD',
                    childPointer(pointer, 'fallback'),
                );
            }
            if (item.optional) {
                assertLiteralNode(item.fallback, childPointer(pointer, 'fallback'), typed, 'string');
            }
            uses.set(item.id, item);
        });
    }

    let projectService = null;
    if (document.projectService !== undefined) {
        expectObject(document.projectService, '/projectService');
        exactKeys(
            document.projectService,
            ['labels', 'stepFunction', 'sampleFunction', 'applyFunction', 'cloneFunction'],
            [
                'applyDispatch',
                ...(catalog.formatVersion === '7'
                    ? [
                          'startFunction',
                          'stepDispatch',
                          'targetScope',
                          'bindingScope',
                          'interpolateFunction',
                          'interpolateGate',
                          'signalDelivery',
                          'leadFunction',
                          'sampleShortcut',
                          'sampleShortcutLight',
                          'sampleGate',
                      ]
                    : []),
            ],
            '/projectService',
        );
        assertLocalizedLabels(document.projectService.labels, '/projectService/labels', typed, false);
        if (document.projectService.applyDispatch !== undefined) {
            expectString(document.projectService.applyDispatch, '/projectService/applyDispatch');
            if (!['wait', 'before-sample'].includes(document.projectService.applyDispatch)) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/applyDispatch');
            }
        }
        if (document.projectService.stepDispatch !== undefined) {
            expectString(document.projectService.stepDispatch, '/projectService/stepDispatch');
            if (!['entry-tick', 'presented'].includes(document.projectService.stepDispatch)) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/stepDispatch');
            }

            if (
                document.projectService.stepDispatch === 'presented' &&
                (document.projectService.applyDispatch !== 'before-sample' ||
                    document.projectService.signalDelivery !== 'same-tick' ||
                    document.projectService.interpolateFunction !== undefined)
            ) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/stepDispatch');
            }
        }
        if (document.projectService.targetScope !== undefined) {
            expectString(document.projectService.targetScope, '/projectService/targetScope');
            if (document.projectService.targetScope !== 'all-objects') {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/targetScope');
            }
        }

        if (document.projectService.bindingScope !== undefined) {
            expectString(document.projectService.bindingScope, '/projectService/bindingScope');
            if (
                document.projectService.bindingScope !== 'every-object' ||
                document.projectService.targetScope !== 'all-objects' ||
                !Array.isArray(document.objectState) ||
                !document.objectState.length
            ) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/bindingScope');
            }
        }

        if (
            document.projectService.interpolateFunction !== undefined &&
            (document.projectService.applyDispatch !== 'before-sample' ||
                document.projectService.stepDispatch !== undefined)
        ) {
            reject('ERP_FIELD_TYPE_INVALID', '/projectService/interpolateFunction');
        }

        if (document.projectService.interpolateGate !== undefined) {
            expectString(document.projectService.interpolateGate, '/projectService/interpolateGate');
            if (
                (document.projectService.interpolateFunction === undefined &&
                    document.projectService.stepDispatch !== 'presented') ||
                !Array.isArray(document.sharedState) ||
                !document.sharedState.some(
                    (item) => item?.id === document.projectService.interpolateGate && item.kind === 'list',
                )
            ) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/interpolateGate');
            }
        }

        if (document.projectService.signalDelivery !== undefined) {
            expectString(document.projectService.signalDelivery, '/projectService/signalDelivery');
            const tickSignal =
                (document.projectService.stepDispatch === 'entry-tick' &&
                    document.projectService.targetScope === 'all-objects') ||
                document.projectService.interpolateFunction !== undefined ||
                document.projectService.stepDispatch === 'presented';
            if (document.projectService.signalDelivery !== 'same-tick' || !tickSignal) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/signalDelivery');
            }
        }

        if (
            document.projectService.leadFunction !== undefined &&
            document.projectService.interpolateFunction === undefined
        ) {
            reject('ERP_FIELD_TYPE_INVALID', '/projectService/leadFunction');
        }

        if (document.projectService.sampleGate !== undefined) {
            const gate = document.projectService.sampleGate;
            expectObject(gate, '/projectService/sampleGate');
            exactKeys(gate, ['state', 'version', 'sent', 'lead'], [], '/projectService/sampleGate');
            const list = Array.isArray(document.sharedState)
                ? document.sharedState.find((item) => item?.id === gate.state && item.kind === 'list')
                : null;
            const cells = Array.isArray(list?.initial) ? list.initial.length : 0;
            if (
                !list ||
                ![gate.version, gate.sent].every(
                    (index) =>
                        typeof index === 'string' &&
                        /^[1-9][0-9]{0,3}$/.test(index) &&
                        Number(index) <= cells,
                ) ||
                gate.version === gate.sent ||
                document.projectService.stepDispatch !== 'entry-tick' ||
                document.projectService.targetScope !== 'all-objects' ||
                document.projectService.signalDelivery !== 'same-tick'
            ) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/sampleGate');
            }
            assertLocalId(gate.lead, '/projectService/sampleGate/lead');
        }
        const serviceKeys = [
            'stepFunction',
            'sampleFunction',
            'applyFunction',
            'cloneFunction',
            ...(document.projectService.startFunction === undefined ? [] : ['startFunction']),
            ...(document.projectService.interpolateFunction === undefined ? [] : ['interpolateFunction']),
            ...(document.projectService.leadFunction === undefined ? [] : ['leadFunction']),

            ...(document.projectService.sampleShortcut === undefined ? [] : ['sampleShortcut']),
        ];
        for (const key of serviceKeys) {
            assertLocalId(document.projectService[key], `/projectService/${key}`);
        }
        if (new Set(serviceKeys.map((key) => document.projectService[key])).size !== serviceKeys.length) {
            reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', '/projectService');
        }

        const light = document.projectService.sampleShortcutLight;
        if (light !== undefined) {
            expectObject(light, '/projectService/sampleShortcutLight');
            exactKeys(light, ['function', 'unread'], [], '/projectService/sampleShortcutLight');
            assertLocalId(light.function, '/projectService/sampleShortcutLight/function');
            expectArray(light.unread, '/projectService/sampleShortcutLight/unread');
            const objectStates = new Set((document.objectState || []).map((item) => item?.id));
            if (
                document.projectService.sampleShortcut === undefined ||
                serviceKeys.some((key) => document.projectService[key] === light.function) ||
                !light.unread.length ||
                new Set(light.unread).size !== light.unread.length ||
                light.unread.some(
                    (capability) =>
                        typeof capability !== 'string' ||
                        !(document.provides || []).some(
                            (item) => item?.capability === capability && objectStates.has(item.state),
                        ),
                )
            ) {
                reject('ERP_FIELD_TYPE_INVALID', '/projectService/sampleShortcutLight');
            }
        }
        projectService = document.projectService;
    }

    expectArray(document.functions, '/functions');
    if (
        (!editorOnly && document.functions.length < 1) ||
        document.functions.length > ACTIVE.typed.maxFunctions
    ) {
        reject('ERP_TYPED_DOCUMENT_LIMIT', '/functions');
    }
    const functions = new Map();
    for (let index = 0; index < document.functions.length; index += 1) {
        const item = document.functions[index];
        const pointer = '/functions/' + index;
        exactKeys(
            item,
            ['id', 'kind', 'visibility', 'template', 'inputs', 'locals', 'body'],
            ['binding', 'category', 'result', 'help', 'presentation'],
            pointer,
        );
        assertLocalId(item.id, childPointer(pointer, 'id'));
        if (functions.has(item.id)) {
            reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(pointer, 'id'));
        }
        if (!['normal', 'value'].includes(item.kind) || !['public', 'private'].includes(item.visibility)) {
            reject('ERP_FIELD_TYPE_INVALID', pointer);
        }
        const binding = item.binding || (objectState.size ? 'object' : 'package');
        if (!['package', 'object'].includes(binding)) {
            reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'binding'));
        }
        if (item.visibility === 'public') {
            if (typeof item.category !== 'string' || !categories.has(item.category)) {
                reject('ERP_CATEGORY_REFERENCE_INVALID', childPointer(pointer, 'category'));
            }
        } else if (item.category !== undefined) {
            reject('ERP_UNKNOWN_FIELD', childPointer(pointer, 'category'));
        }
        if ((item.kind === 'value') !== Object.hasOwn(item, 'result')) {
            reject('ERP_REQUIRED_FIELD_MISSING', childPointer(pointer, 'result'));
        }
        if (
            item.presentation !== undefined &&
            (item.presentation !== 'boolean' || item.kind !== 'value' || item.visibility !== 'public')
        ) {
            reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'presentation'));
        }
        if (item.help !== undefined) {
            assertPlainText(
                item.help,
                0,
                ACTIVE.typed.maxSummaryOrHelpCodePoints,
                childPointer(pointer, 'help'),
            );
            addPresentation(typed, item.help, childPointer(pointer, 'help'));
        }
        expectArray(item.inputs, childPointer(pointer, 'inputs'));
        if (item.inputs.length > ACTIVE.typed.maxInputsPerFunction) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'inputs'));
        }
        const inputs = new Map();
        item.inputs.forEach((input, inputIndex) => {
            const inputPointer = pointer + '/inputs/' + inputIndex;
            exactKeys(
                input,
                ['id', 'kind'],
                ['default', ...(catalog.formatVersion === '7' ? ['widget', 'choices'] : [])],
                inputPointer,
            );
            assertLocalId(input.id, childPointer(inputPointer, 'id'));
            const allowedKinds =
                catalog.formatVersion === '7'
                    ? ['string', 'boolean', 'object', 'choice']
                    : ['string', 'boolean'];
            if (inputs.has(input.id) || !allowedKinds.includes(input.kind)) {
                reject(
                    inputs.has(input.id) ? 'ERP_DUPLICATE_LOCAL_IDENTIFIER' : 'ERP_FIELD_TYPE_INVALID',
                    childPointer(inputPointer, 'id'),
                );
            }
            if (input.default !== undefined) {
                assertLiteralNode(
                    input.default,
                    childPointer(inputPointer, 'default'),
                    typed,
                    inputCarrierKind(input.kind),
                );
            }
            const widget = inputWidgetKind(input);
            if (
                input.widget !== undefined &&
                (input.kind !== 'string' ||
                    item.visibility !== 'public' ||
                    !['angle', 'object', 'choice', 'collision', 'hidden'].includes(input.widget))
            ) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(inputPointer, 'widget'));
            }
            if (
                ['object', 'choice'].includes(input.kind) &&
                (item.visibility !== 'public' || input.widget !== undefined)
            ) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(inputPointer, 'kind'));
            }
            if (
                widget === 'choice'
                    ? !Array.isArray(input.choices) ||
                      !input.choices.length ||
                      input.choices.length > 32 ||
                      new Set(input.choices).size !== input.choices.length ||
                      input.choices.some(
                          (v) =>
                              typeof v !== 'string' ||
                              !v.length ||
                              v.length > 64 ||
                              /[\u0000-\u001f\u007f]/u.test(v),
                      )
                    : input.choices !== undefined
            ) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(inputPointer, 'choices'));
            }
            inputs.set(input.id, inputCarrierKind(input.kind));
        });
        expectArray(item.locals, childPointer(pointer, 'locals'));
        if (item.locals.length > ACTIVE.typed.maxLocalsPerFunction) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'locals'));
        }
        const locals = new Set();
        item.locals.forEach((local, localIndex) => {
            const localPointer = pointer + '/locals/' + localIndex;
            exactKeys(local, ['id', 'name', 'initial'], [], localPointer);
            assertLocalId(local.id, childPointer(localPointer, 'id'));
            if (locals.has(local.id)) {
                reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', childPointer(localPointer, 'id'));
            }
            locals.add(local.id);
            assertPlainText(local.name, 1, 128, childPointer(localPointer, 'name'));
            addPresentation(typed, local.name, childPointer(localPointer, 'name'));
            assertLiteralNode(local.initial, childPointer(localPointer, 'initial'), typed);
        });
        expectArray(item.template, childPointer(pointer, 'template'));
        if (item.template.length < 1 || item.template.length > ACTIVE.typed.maxTemplateSegmentsPerFunction) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'template'));
        }
        const templateInputs = new Map([...inputs.keys()].map((id) => [id, 0]));
        item.template.forEach((segment, segmentIndex) => {
            const segmentPointer = pointer + '/template/' + segmentIndex;
            expectObject(segment, segmentPointer);
            const keys = Object.keys(segment);
            if (keys.length !== 1 || !['text', 'input'].includes(keys[0])) {
                reject('ERP_UNKNOWN_FIELD', segmentPointer);
            }
            if (keys[0] === 'text') {
                assertPlainText(
                    segment.text,
                    1,
                    ACTIVE.typed.maxTemplateTextSegmentCodePoints,
                    childPointer(segmentPointer, 'text'),
                );
                addPresentation(typed, segment.text, childPointer(segmentPointer, 'text'));
            } else {
                expectString(segment.input, childPointer(segmentPointer, 'input'));
                if (!templateInputs.has(segment.input)) {
                    reject('ERP_NODE_REFERENCE_INVALID', segmentPointer);
                }
                templateInputs.set(segment.input, templateInputs.get(segment.input) + 1);
            }
        });
        for (const [inputId, count] of templateInputs) {
            if (count !== 1) reject('ERP_NODE_REFERENCE_INVALID', pointer + '/template/' + inputId);
        }
        functions.set(item.id, { item, pointer, inputs, locals, binding });
    }
    if (!editorOnly && ![...functions.values()].some(({ item }) => item.visibility === 'public')) {
        reject('ERP_CATEGORY_REFERENCE_INVALID', '/functions');
    }
    if (projectService) {
        const serviceFunctions = [
            ['stepFunction', 'package'],
            ['sampleFunction', 'object'],
            ['applyFunction', 'object'],
            ['cloneFunction', 'object'],
            ...(projectService.startFunction === undefined ? [] : [['startFunction', 'package']]),
            ...(projectService.interpolateFunction === undefined ? [] : [['interpolateFunction', 'object']]),
            ...(projectService.leadFunction === undefined ? [] : [['leadFunction', 'package']]),
            ...(projectService.sampleGate === undefined ? [] : [['sampleGate', 'object']]),
        ];
        for (const [key, binding] of serviceFunctions) {
            const target = functions.get(
                key === 'sampleGate' ? projectService.sampleGate.lead : projectService[key],
            );
            const item = target?.item;
            if (
                !item ||
                item.kind !== 'normal' ||
                item.visibility !== 'private' ||
                item.inputs.length !== 0 ||
                target.binding !== binding
            ) {
                reject('ERP_FUNCTION_REFERENCE_INVALID', `/projectService/${key}`);
            }
        }
        if (projectService.sampleGate !== undefined) {
            const body = functions.get(projectService.sampleGate.lead)?.item?.body;
            if (
                !Array.isArray(body) ||
                body.length !== 1 ||
                body[0]?.kind !== 'block' ||
                body[0].type !== '_if'
            ) {
                reject('ERP_FUNCTION_REFERENCE_INVALID', '/projectService/sampleGate/lead');
            }
        }
        if (projectService.sampleShortcutLight !== undefined) {
            const target = functions.get(projectService.sampleShortcutLight.function);
            const body = target?.item?.body;
            if (
                !target ||
                target.item.kind !== 'normal' ||
                target.item.visibility !== 'private' ||
                target.item.inputs.length !== 0 ||
                target.binding !== 'object' ||
                !Array.isArray(body) ||
                body.length !== 1 ||
                body[0]?.kind !== 'block' ||
                body[0].type !== '_if'
            ) {
                reject('ERP_FUNCTION_REFERENCE_INVALID', '/projectService/sampleShortcutLight/function');
            }
        }
    }
    if (document.nativeAdapters !== undefined) {
        expectArray(document.nativeAdapters, '/nativeAdapters');
        if (
            !document.nativeAdapters.length ||
            document.nativeAdapters.length > ACTIVE.typed.maxNativeAdapters
        ) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/nativeAdapters');
        }
        const nativeSelectors = new Set();
        const adapterFunctions = new Set();
        document.nativeAdapters.forEach((item, index) => {
            const pointer = `/nativeAdapters/${index}`;
            const byType = Object.hasOwn(item, 'nativeType');
            const bySemantic = Object.hasOwn(item, 'nativeSemantic');
            if (byType === bySemantic) reject('ERP_FIELD_TYPE_INVALID', pointer);
            exactKeys(item, [byType ? 'nativeType' : 'nativeSemantic', 'function', 'inputs'], [], pointer);
            if (byType) assertBlockType(item.nativeType, childPointer(pointer, 'nativeType'));
            else assertNativeSemantic(item.nativeSemantic, childPointer(pointer, 'nativeSemantic'));
            assertLocalId(item.function, childPointer(pointer, 'function'));
            const selector = byType ? `type:${item.nativeType}` : `semantic:${item.nativeSemantic}`;
            if (nativeSelectors.has(selector) || adapterFunctions.has(item.function)) {
                reject('ERP_DUPLICATE_LOCAL_IDENTIFIER', pointer);
            }
            const target = functions.get(item.function);
            if (!target || target.item.visibility !== 'private' || target.binding !== 'object') {
                reject('ERP_FUNCTION_REFERENCE_INVALID', childPointer(pointer, 'function'));
            }
            const targetInputs = [...target.inputs.keys()];
            const mapped = new Set();
            if (byType) {
                expectObject(item.inputs, childPointer(pointer, 'inputs'));
                const sourceSlots = Object.keys(item.inputs);
                if (sourceSlots.length !== targetInputs.length) {
                    reject('ERP_FUNCTION_REFERENCE_INVALID', childPointer(pointer, 'inputs'));
                }
                for (const slot of sourceSlots) {
                    assertSlotName(slot, childPointer(childPointer(pointer, 'inputs'), slot));
                    const targetInput = item.inputs[slot];
                    assertLocalId(targetInput, childPointer(childPointer(pointer, 'inputs'), slot));
                    if (!target.inputs.has(targetInput) || mapped.has(targetInput)) {
                        reject('ERP_FUNCTION_REFERENCE_INVALID', childPointer(pointer, 'inputs'));
                    }
                    mapped.add(targetInput);
                }
            } else {
                expectArray(item.inputs, childPointer(pointer, 'inputs'));
                if (item.inputs.length !== targetInputs.length) {
                    reject('ERP_FUNCTION_REFERENCE_INVALID', childPointer(pointer, 'inputs'));
                }
                item.inputs.forEach((targetInput, inputIndex) => {
                    const inputPointer = `${childPointer(pointer, 'inputs')}/${inputIndex}`;
                    assertLocalId(targetInput, inputPointer);
                    if (!target.inputs.has(targetInput) || mapped.has(targetInput)) {
                        reject('ERP_FUNCTION_REFERENCE_INVALID', inputPointer);
                    }
                    mapped.add(targetInput);
                });
            }
            nativeSelectors.add(selector);
            adapterFunctions.add(item.function);
        });
    }

    if (document.valueChoices !== undefined) {
        expectArray(document.valueChoices, '/valueChoices');
        if (!document.valueChoices.length || document.valueChoices.length > 8) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/valueChoices');
        }
        const VALUE_CHOICE_NATIVE = { coordinate_object: { param: 'COORDINATE', bases: ['x', 'y'] } };
        const nativeBlocks = new Set();
        const optionValues = new Set();
        document.valueChoices.forEach((item, index) => {
            const pointer = `/valueChoices/${index}`;
            exactKeys(item, ['nativeBlock', 'param', 'options'], [], pointer);
            const native = Object.hasOwn(VALUE_CHOICE_NATIVE, item.nativeBlock)
                ? VALUE_CHOICE_NATIVE[item.nativeBlock]
                : null;
            if (!native || item.param !== native.param || nativeBlocks.has(item.nativeBlock)) {
                reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'nativeBlock'));
            }
            nativeBlocks.add(item.nativeBlock);
            expectArray(item.options, childPointer(pointer, 'options'));
            if (!item.options.length || item.options.length > 8)
                reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'options'));
            item.options.forEach((option, optionIndex) => {
                const optionPointer = `${childPointer(pointer, 'options')}/${optionIndex}`;

                exactKeys(
                    option,
                    ['value', 'labels', 'base', 'selfCapability', 'sharedCapability'],
                    ['selfScaleCapability', 'sharedScaleCapability'],
                    optionPointer,
                );
                if (
                    Object.hasOwn(option, 'selfScaleCapability') !==
                    Object.hasOwn(option, 'sharedScaleCapability')
                ) {
                    reject(
                        'ERP_REQUIRED_FIELD_MISSING',
                        childPointer(
                            optionPointer,
                            Object.hasOwn(option, 'selfScaleCapability')
                                ? 'sharedScaleCapability'
                                : 'selfScaleCapability',
                        ),
                    );
                }
                if (
                    Object.hasOwn(option, 'selfScaleCapability') &&
                    provides.get(option.selfScaleCapability)?.binding !== 'object'
                ) {
                    reject('ERP_NODE_REFERENCE_INVALID', childPointer(optionPointer, 'selfScaleCapability'));
                }
                if (
                    Object.hasOwn(option, 'sharedScaleCapability') &&
                    provides.get(option.sharedScaleCapability)?.binding !== 'package'
                ) {
                    reject(
                        'ERP_NODE_REFERENCE_INVALID',
                        childPointer(optionPointer, 'sharedScaleCapability'),
                    );
                }
                expectString(option.value, childPointer(optionPointer, 'value'));
                if (
                    !/^entryroot_[a-z][a-z0-9_]{0,31}$/.test(option.value) ||
                    optionValues.has(option.value)
                ) {
                    reject('ERP_IDENTIFIER_INVALID', childPointer(optionPointer, 'value'));
                }
                optionValues.add(option.value);
                assertLocalizedLabels(option.labels, childPointer(optionPointer, 'labels'), typed, false);
                if (!native.bases.includes(option.base))
                    reject('ERP_FIELD_TYPE_INVALID', childPointer(optionPointer, 'base'));
                if (provides.get(option.selfCapability)?.binding !== 'object') {
                    reject('ERP_NODE_REFERENCE_INVALID', childPointer(optionPointer, 'selfCapability'));
                }
                if (provides.get(option.sharedCapability)?.binding !== 'package') {
                    reject('ERP_NODE_REFERENCE_INVALID', childPointer(optionPointer, 'sharedCapability'));
                }
            });
        });
    }
    const usedBlockTypes = new Set();
    const validateNode = (node, pointer, state, context, depth) => {
        if (depth > ACTIVE.typed.maxNodeDepth) reject('ERP_TYPED_DOCUMENT_LIMIT', pointer);
        expectObject(node, pointer);
        typed.nodes += 1;
        if (
            typed.nodes > ACTIVE.typed.maxNodesPerPackage ||
            state.nodes + 1 > ACTIVE.typed.maxNodesPerFunction
        ) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', pointer);
        }
        state.nodes += 1;
        if (node.kind === 'literal') {
            if (context === 'statement') reject('ERP_NODE_CONTEXT_INVALID', pointer);
            return assertLiteralNode(node, pointer, typed);
        }
        if (node.kind === 'input') {
            exactKeys(node, ['kind', 'input'], [], pointer);
            const kind = state.inputs.get(node.input);
            if (!kind || context === 'statement') reject('ERP_NODE_REFERENCE_INVALID', pointer);
            return kind;
        }
        if (node.kind === 'local') {
            exactKeys(node, ['kind', 'local'], [], pointer);
            if (!state.locals.has(node.local) || context === 'statement') {
                reject('ERP_NODE_REFERENCE_INVALID', pointer);
            }
            return 'string';
        }
        if (node.kind === 'state') {
            exactKeys(node, ['kind', 'state'], [], pointer);
            if (
                !allState.has(node.state) ||
                context !== 'argument' ||
                (state.binding === 'package' && objectState.has(node.state))
            ) {
                reject('ERP_NODE_REFERENCE_INVALID', pointer);
            }
            return 'selection';
        }
        if (node.kind === 'imported') {
            exactKeys(node, ['kind', 'import'], [], pointer);
            const importedUse = uses.get(node.import);
            if (
                !importedUse ||
                context === 'statement' ||
                ((importedUse.binding || 'package') === 'object' && state.binding !== 'object')
            ) {
                reject('ERP_NODE_REFERENCE_INVALID', pointer);
            }
            return 'string';
        }
        if (node.kind === 'self' || node.kind === 'runtimeSelf') {
            exactKeys(node, ['kind'], [], pointer);
            if (state.binding !== 'object' || context !== 'argument') {
                reject('ERP_NODE_CONTEXT_INVALID', pointer);
            }
            return 'selection';
        }
        if (node.kind === 'boundObjectReference') {
            exactKeys(node, ['kind'], [], pointer);
            if (document.formatVersion !== '7' || state.binding !== 'object' || context === 'statement') {
                reject('ERP_NODE_CONTEXT_INVALID', pointer);
            }
            return 'string';
        }
        if (node.kind === 'objectMetric') {
            exactKeys(node, ['kind', 'metric'], [], pointer);
            if (
                state.binding !== 'object' ||
                context === 'statement' ||
                !['renderedWidth', 'renderedHeight', 'pictureIndex', 'pictureCount', 'pictureSizes'].includes(
                    node.metric,
                )
            ) {
                reject('ERP_NODE_CONTEXT_INVALID', pointer);
            }
            return 'string';
        }
        if (node.kind === 'objectPosition') {
            exactKeys(node, ['kind', 'reference', 'xLocal', 'yLocal'], [], pointer);
            assertLocalId(node.xLocal, childPointer(pointer, 'xLocal'));
            assertLocalId(node.yLocal, childPointer(pointer, 'yLocal'));
            if (
                state.binding !== 'object' ||
                context !== 'statement' ||
                node.xLocal === node.yLocal ||
                !state.locals.has(node.xLocal) ||
                !state.locals.has(node.yLocal)
            ) {
                reject('ERP_NODE_CONTEXT_INVALID', pointer);
            }
            const referenceKind = validateNode(
                node.reference,
                childPointer(pointer, 'reference'),
                state,
                'expression',
                depth + 1,
            );
            if (referenceKind !== 'string' && referenceKind !== 'block') {
                reject('ERP_NODE_CONTEXT_INVALID', childPointer(pointer, 'reference'));
            }
            for (const type of [
                '_if',
                'boolean_basic_operator',
                'coordinate_mouse',
                'coordinate_object',
                'set_func_variable',
            ])
                usedBlockTypes.add(type);
            if (usedBlockTypes.size > ACTIVE.typed.maxUsedBlockTypes) {
                reject('ERP_TYPED_DOCUMENT_LIMIT', pointer);
            }
            return 'statement';
        }
        if (node.kind === 'choice') {
            exactKeys(node, ['kind', 'value'], [], pointer);
            assertPlainText(node.value, 1, 256, childPointer(pointer, 'value'));
            if (context !== 'argument') reject('ERP_NODE_CONTEXT_INVALID', pointer);
            return 'selection';
        }
        if (node.kind === 'menu') {
            exactKeys(node, ['kind', 'labels'], [], pointer);
            assertLocalizedLabels(node.labels, childPointer(pointer, 'labels'), typed, false);
            if (context !== 'argument') reject('ERP_NODE_CONTEXT_INVALID', pointer);
            return 'selection';
        }
        if (node.kind === 'call') {
            exactKeys(node, ['kind', 'function', 'args'], [], pointer);
            assertLocalId(node.function, childPointer(pointer, 'function'));
            const target = functions.get(node.function);
            if (!target) reject('ERP_FUNCTION_REFERENCE_INVALID', pointer);
            if (state.binding === 'package' && target.binding === 'object') {
                reject('ERP_FUNCTION_REFERENCE_INVALID', pointer);
            }
            expectObject(node.args, childPointer(pointer, 'args'));
            const keys = Object.keys(node.args);
            if (keys.length !== target.inputs.size || keys.some((key) => !target.inputs.has(key))) {
                reject('ERP_FUNCTION_REFERENCE_INVALID', childPointer(pointer, 'args'));
            }
            for (const [key, expected] of target.inputs) {
                const actual = validateNode(
                    node.args[key],
                    childPointer(childPointer(pointer, 'args'), key),
                    state,
                    'expression',
                    depth + 1,
                );
                if (actual !== expected && actual !== 'block') {
                    reject('ERP_NODE_CONTEXT_INVALID', childPointer(pointer, 'args'));
                }
            }
            if (
                (context === 'statement' && target.item.kind !== 'normal') ||
                (context === 'expression' && target.item.kind !== 'value')
            ) {
                reject('ERP_NODE_CONTEXT_INVALID', pointer);
            }
            return target.item.kind === 'normal' ? 'statement' : 'string';
        }
        if (node.kind !== 'block') reject('ERP_FIELD_TYPE_INVALID', childPointer(pointer, 'kind'));
        exactKeys(node, ['kind', 'type', 'args', 'branches'], [], pointer);
        assertBlockType(node.type, childPointer(pointer, 'type'));
        usedBlockTypes.add(node.type);
        if (usedBlockTypes.size > ACTIVE.typed.maxUsedBlockTypes) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'type'));
        }
        expectObject(node.args, childPointer(pointer, 'args'));
        const argKeys = Object.keys(node.args);
        if (argKeys.length > ACTIVE.typed.maxNodeArguments) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'args'));
        }
        for (const key of argKeys) {
            assertSlotName(key, childPointer(childPointer(pointer, 'args'), key));
            validateNode(
                node.args[key],
                childPointer(childPointer(pointer, 'args'), key),
                state,
                'argument',
                depth + 1,
            );
            typed.arguments += 1;
        }
        expectObject(node.branches, childPointer(pointer, 'branches'));
        const branchKeys = Object.keys(node.branches);
        if (branchKeys.length > ACTIVE.typed.maxBranchSlotsPerNode) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', childPointer(pointer, 'branches'));
        }
        for (const key of branchKeys) {
            const branchPointer = childPointer(childPointer(pointer, 'branches'), key);
            assertSlotName(key, branchPointer);
            expectArray(node.branches[key], branchPointer);
            for (let index = 0; index < node.branches[key].length; index += 1) {
                validateNode(
                    node.branches[key][index],
                    branchPointer + '/' + index,
                    state,
                    'statement',
                    depth + 1,
                );
            }
            typed.branches += 1;
        }
        return 'block';
    };

    for (const { item, pointer, inputs, locals, binding } of functions.values()) {
        const state = { inputs, locals, binding, nodes: 0 };
        expectArray(item.body, childPointer(pointer, 'body'));
        for (let index = 0; index < item.body.length; index += 1) {
            validateNode(item.body[index], pointer + '/body/' + index, state, 'statement', 1);
        }
        if (item.kind === 'value') {
            const resultKind = validateNode(
                item.result,
                childPointer(pointer, 'result'),
                state,
                'expression',
                1,
            );
            if (resultKind === 'boolean') {
                reject('ERP_NODE_CONTEXT_INVALID', childPointer(pointer, 'result'));
            }
        }
    }
    if (projectService) {
        typed.nodes += 7;
        typed.arguments += 3;
        typed.branches += 1;
        if (typed.nodes > ACTIVE.typed.maxNodesPerPackage) {
            reject('ERP_TYPED_DOCUMENT_LIMIT', '/projectService');
        }
    }
    if (document.dropdowns !== undefined) {
        const menu = globalThis[Symbol.for('entryroot.dropdown-options/1')];
        if (!menu.valid(document.dropdowns, (id) => functions.get(id)?.item.visibility === 'public')) {
            reject('ERP_DROPDOWN_INVALID', '/dropdowns');
        }
        document.dropdowns.forEach((row, i) =>
            row.options.forEach((item, j) =>
                assertLocalizedLabels(
                    item.labels,
                    '/dropdowns/' + i + '/options/' + j + '/labels',
                    typed,
                    false,
                ),
            ),
        );
    }
    if (document.presentation !== undefined) {
        try {
            validatePortablePresentation(document, canonicalizeJson);
        } catch (error) {
            reject('ERP_PRESENTATION_INVALID', error.pointer || '/presentation');
        }
    }
    if (document.editor !== undefined) {
        try {
            validateEditor(document);
        } catch (error) {
            reject('ERP_EDITOR_INVALID', error.pointer || '/editor');
        }
    }
    return { typed, usedBlockTypes: [...usedBlockTypes].sort() };
}

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) deepFreeze(item);
    }
    return value;
}

export function canonicalizeJson(value, forbidNumbers = false) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value);
    }
    if (typeof value === 'number') {
        if (forbidNumbers) throw new Error('CANONICAL_NUMBER_FORBIDDEN');
        if (!Number.isFinite(value)) throw new Error('CANONICAL_NONFINITE_NUMBER');
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalizeJson(item, forbidNumbers)).join(',')}]`;
    }
    if (!isObject(value)) throw new Error('CANONICAL_JSON_VALUE_REQUIRED');
    return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalizeJson(value[key], forbidNumbers)}`)
        .join(',')}}`;
}

export async function sha256Hex(input) {
    const bytes = typeof input === 'string' ? encoder.encode(input) : asBytes(input);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, '0')).join('');
}

// 저장된 함수가 참조하는 패키지 식별자와 원본 파일의 무결성 검사는 별개다.
function admittedIdentityDocument(document) {
    if (document?.formatVersion !== '7' || !Array.isArray(document.functions)) return document;
    let changed = false;
    const functions = document.functions.map((model) => {
        const inputs = model.inputs.map((input) => {
            if (!['object', 'choice'].includes(input.kind)) return input;
            changed = true;
            return { ...input, kind: 'string', widget: input.kind };
        });
        return inputs.some((input, index) => input !== model.inputs[index]) ? { ...model, inputs } : model;
    });

    return changed ? { ...document, functions } : document;
}

export async function admitPackage(input, options) {
    const limits = admissionLimits(options?.official);
    const bytes = asBytes(input);
    if (bytes.byteLength > limits.raw.maxRawBytesPerFile) reject('ERP_FILE_BYTES_LIMIT');
    const parsed = withLimits(limits, () => parseStrictJson(bytes));
    const sourceDigest = await sha256Hex(bytes);
    const catalogs =
        Array.isArray(options.catalogs) && options.catalogs.length ? options.catalogs : [options.catalog];
    const catalog =
        catalogs.find((item) => item?.formatVersion === parsed.value?.formatVersion) || options.catalog;
    const validation = withLimits(limits, () => validateFunctionDocument(parsed.value, catalog));
    const canonical = canonicalizeJson(admittedIdentityDocument(parsed.value), true);
    const admittedDigest = await sha256Hex(canonical);
    const summary = options.describe(parsed.value, admittedDigest);
    return deepFreeze({
        state: 'ADMITTED_FOR_REVIEW',
        document: parsed.value,
        sourceDigest,
        admittedDigest,
        catalogDigest: options.catalogDigest,
        summary,
        ledger: {
            rawBytes: bytes.byteLength,
            canonicalBytes: byteLength(canonical),
            ...parsed.ledger,
            ...validation.typed,
        },
        usedBlockTypes: validation.usedBlockTypes,
    });
}

export function boundedDiagnostic(error) {
    if (error instanceof AdmissionError) {
        return Object.freeze({
            code: REQUIRED_CODES.includes(error.code) ? error.code : 'ERP_FIELD_TYPE_INVALID',
            pointer: error.pointer || '',
            offset: error.offset,
        });
    }
    return Object.freeze({ code: 'ERP_FIELD_TYPE_INVALID', pointer: '', offset: null });
}

export function requiredRejectionCodes() {
    return REQUIRED_CODES.slice();
}
