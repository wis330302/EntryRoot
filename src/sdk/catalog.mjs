'use strict';

function frozen(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const item of Object.values(value)) frozen(item);
    }
    return value;
}

function catalog(version) {
    return frozen({
        id: 'entryroot.s0-function-sdk',
        version,
        format: 'entryroot.erp-data',
        formatVersion: version,
        sdkVersion: version,
        resourceProfile: `entryroot.s0-facade-data/${version}`,
    });
}

export const CATALOG_V5 = catalog('5');

export const CATALOG_V6 = catalog('6');

export const CATALOG = catalog('7');

export const SUPPORTED_CATALOGS = frozen([CATALOG_V5, CATALOG_V6, CATALOG]);
