'use strict';

((root, factory) => {
    const value = factory();
    if (typeof module === 'object' && module?.exports) module.exports = value;
    if (root?.document) root.__entryRootAssetDocumentCodecV2 = value;
})(typeof globalThis === 'object' ? globalThis : this, () => {
    const MAX_BLOB_BYTES = 3145728;
    const SOURCE_CHUNK_BYTES = 1048576;
    const HIDDEN_PART_BYTES = 1048576;
    const HIDDEN_METADATA_OPEN = '<metadata id="entryroot-source-v2">';
    const HIDDEN_METADATA_CLOSE = '</metadata>';
    const PNG_SIGNATURE = Object.freeze([137, 80, 78, 71, 13, 10, 26, 10]);
    const SOURCE_CHUNK_TYPE = 'erPs';
    const BASE_PNG =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });

    function fail(code) {
        const error = new Error(code);
        error.code = code;
        throw error;
    }

    function canonicalize(value, seen = new Set()) {
        if (value === null || typeof value === 'boolean' || typeof value === 'string') {
            return JSON.stringify(value);
        }
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
            return JSON.stringify(value);
        }
        if (!value || typeof value !== 'object' || seen.has(value)) {
            fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
        }
        seen.add(value);
        let result;
        if (Array.isArray(value)) {
            result = `[${value.map((item) => canonicalize(item, seen)).join(',')}]`;
        } else {
            const prototype = Object.getPrototypeOf(value);
            if (prototype !== Object.prototype && prototype !== null) {
                fail('ASSET_DOCUMENT_DOCUMENT_INVALID');
            }
            result = `{${Object.keys(value)
                .sort()
                .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key], seen)}`)
                .join(',')}}`;
        }
        seen.delete(value);
        return result;
    }

    function validBase64(value) {
        if (typeof value !== 'string' || value.length < 4 || value.length % 4 !== 0) return false;
        const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
        const contentLength = value.length - padding;
        for (let index = 0; index < contentLength; index += 1) {
            const code = value.charCodeAt(index);
            const allowed =
                (code >= 65 && code <= 90) ||
                (code >= 97 && code <= 122) ||
                (code >= 48 && code <= 57) ||
                code === 43 ||
                code === 47;
            if (!allowed) return false;
        }
        for (let index = contentLength; index < value.length; index += 1) {
            if (value.charCodeAt(index) !== 61) return false;
        }
        return true;
    }

    function decodeBase64(value, maximum = MAX_BLOB_BYTES) {
        if (
            typeof value !== 'string' ||
            value.length < 4 ||
            value.length > Math.ceil(maximum / 3) * 4 + 8 ||
            !validBase64(value)
        ) {
            fail('ASSET_DOCUMENT_BLOB_INVALID');
        }
        let binary;
        try {
            binary = atob(value);
        } catch {
            fail('ASSET_DOCUMENT_BLOB_INVALID');
        }
        if (!binary.length || binary.length > maximum) fail('ASSET_DOCUMENT_BLOB_LIMIT');
        return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    }

    function encodeBase64(bytes) {
        const chunks = [];
        for (let offset = 0; offset < bytes.length; offset += 32768) {
            chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
        }
        return btoa(chunks.join(''));
    }

    function packSvgBlob(source) {
        if (!(source instanceof Uint8Array) || !source.length || source.length > HIDDEN_PART_BYTES) {
            fail('ASSET_DOCUMENT_BLOB_LIMIT');
        }
        return encoder.encode(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">' +
                HIDDEN_METADATA_OPEN +
                encodeBase64(source) +
                HIDDEN_METADATA_CLOSE +
                '<rect width="1" height="1" fill="#ffffff"/></svg>',
        );
    }

    function unpackSvgBlob(source) {
        if (
            !(source instanceof Uint8Array) ||
            !source.length ||
            source.length > Math.ceil(HIDDEN_PART_BYTES / 3) * 4 + 4096
        ) {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        let text;
        try {
            text = decoder.decode(source);
        } catch {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        const start = text.indexOf(HIDDEN_METADATA_OPEN);
        const contentStart = start + HIDDEN_METADATA_OPEN.length;
        const end = start < 0 ? -1 : text.indexOf(HIDDEN_METADATA_CLOSE, contentStart);
        if (
            start < 0 ||
            end < contentStart ||
            text.indexOf(HIDDEN_METADATA_OPEN, contentStart) >= 0 ||
            text.indexOf(HIDDEN_METADATA_CLOSE, end + HIDDEN_METADATA_CLOSE.length) >= 0
        ) {
            fail('ASSET_DOCUMENT_BLOB_MISSING');
        }
        let restored;
        try {
            restored = decodeBase64(text.slice(contentStart, end), HIDDEN_PART_BYTES);
        } catch {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        return restored;
    }

    function utf8ToBase64Url(value) {
        return encodeBase64(encoder.encode(value))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, '');
    }

    function base64UrlToUtf8(value, maximum = 6144) {
        if (
            typeof value !== 'string' ||
            !/^[A-Za-z0-9_-]+$/.test(value) ||
            value.length > Math.ceil(maximum / 3) * 4 + 8
        ) {
            fail('ASSET_DOCUMENT_METADATA_INVALID');
        }
        const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
        try {
            return decoder.decode(decodeBase64(padded, maximum));
        } catch {
            fail('ASSET_DOCUMENT_METADATA_INVALID');
        }
    }

    function readU32(bytes, offset) {
        return (
            (bytes[offset] * 0x1000000 +
                (bytes[offset + 1] << 16) +
                (bytes[offset + 2] << 8) +
                bytes[offset + 3]) >>>
            0
        );
    }

    function writeU32(bytes, offset, value) {
        bytes[offset] = (value >>> 24) & 255;
        bytes[offset + 1] = (value >>> 16) & 255;
        bytes[offset + 2] = (value >>> 8) & 255;
        bytes[offset + 3] = value & 255;
    }

    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let index = 0; index < 256; index += 1) {
            let value = index;
            for (let bit = 0; bit < 8; bit += 1) {
                value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
            }
            table[index] = value >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let value = 0xffffffff;
        for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 255] ^ (value >>> 8);
        return (value ^ 0xffffffff) >>> 0;
    }

    function pngChunk(type, data) {
        const typeBytes = encoder.encode(type);
        const result = new Uint8Array(12 + data.length);
        writeU32(result, 0, data.length);
        result.set(typeBytes, 4);
        result.set(data, 8);
        const checked = new Uint8Array(typeBytes.length + data.length);
        checked.set(typeBytes);
        checked.set(data, typeBytes.length);
        writeU32(result, result.length - 4, crc32(checked));
        return result;
    }

    function packBlob(source) {
        if (!(source instanceof Uint8Array) || !source.length || source.length > MAX_BLOB_BYTES) {
            fail('ASSET_DOCUMENT_BLOB_LIMIT');
        }
        const base = decodeBase64(BASE_PNG, 1024);
        let iend = -1;
        for (let offset = 8; offset + 12 <= base.length;) {
            const length = readU32(base, offset);
            const type = decoder.decode(base.subarray(offset + 4, offset + 8));
            if (type === 'IEND') {
                iend = offset;
                break;
            }
            offset += 12 + length;
        }
        if (iend < 0) fail('ASSET_DOCUMENT_BLOB_PACK_FAILED');
        const count = Math.ceil(source.length / SOURCE_CHUNK_BYTES);
        const chunks = [];
        for (let index = 0; index < count; index += 1) {
            const part = source.subarray(
                index * SOURCE_CHUNK_BYTES,
                Math.min(source.length, (index + 1) * SOURCE_CHUNK_BYTES),
            );
            const data = new Uint8Array(8 + part.length);
            writeU32(data, 0, index);
            writeU32(data, 4, count);
            data.set(part, 8);
            chunks.push(pngChunk(SOURCE_CHUNK_TYPE, data));
        }
        const output = new Uint8Array(
            iend + chunks.reduce((sum, chunk) => sum + chunk.length, 0) + (base.length - iend),
        );
        output.set(base.subarray(0, iend));
        let cursor = iend;
        for (const chunk of chunks) {
            output.set(chunk, cursor);
            cursor += chunk.length;
        }
        output.set(base.subarray(iend), cursor);
        return output;
    }

    function unpackBlob(png) {
        if (
            !(png instanceof Uint8Array) ||
            png.length < 20 ||
            !PNG_SIGNATURE.every((value, index) => png[index] === value)
        ) {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        const parts = new Map();
        let expected = null;
        let sawIend = false;
        for (let offset = 8; offset + 12 <= png.length;) {
            const length = readU32(png, offset);
            const end = offset + 12 + length;
            if (end > png.length) fail('ASSET_DOCUMENT_BLOB_CORRUPT');
            const type = decoder.decode(png.subarray(offset + 4, offset + 8));
            if (type === SOURCE_CHUNK_TYPE) {
                if (length < 9) fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                if (
                    crc32(png.subarray(offset + 4, offset + 8 + length)) !== readU32(png, offset + 8 + length)
                ) {
                    fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                const index = readU32(png, offset + 8);
                const count = readU32(png, offset + 12);
                if (
                    !count ||
                    count > 4 ||
                    index >= count ||
                    parts.has(index) ||
                    (expected !== null && expected !== count)
                ) {
                    fail('ASSET_DOCUMENT_BLOB_CORRUPT');
                }
                expected = count;
                parts.set(index, png.slice(offset + 16, offset + 8 + length));
            }
            if (type === 'IEND') {
                sawIend = true;
                break;
            }
            offset = end;
        }
        if (!sawIend || expected === null || parts.size !== expected) {
            fail('ASSET_DOCUMENT_BLOB_MISSING');
        }
        const ordered = Array.from({ length: expected }, (_, index) => parts.get(index));
        if (ordered.some((item) => !(item instanceof Uint8Array))) {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        const output = new Uint8Array(ordered.reduce((sum, item) => sum + item.length, 0));
        let cursor = 0;
        for (const part of ordered) {
            output.set(part, cursor);
            cursor += part.length;
        }
        if (!output.length || output.length > MAX_BLOB_BYTES) {
            fail('ASSET_DOCUMENT_BLOB_CORRUPT');
        }
        return output;
    }

    return Object.freeze({
        MAX_BLOB_BYTES,
        HIDDEN_PART_BYTES,
        PNG_SIGNATURE,
        canonicalize,
        decodeBase64,
        encodeBase64,
        utf8ToBase64Url,
        base64UrlToUtf8,
        packBlob,
        packSvgBlob,
        unpackBlob,
        unpackSvgBlob,
    });
});
