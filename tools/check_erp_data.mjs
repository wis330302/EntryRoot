import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { admitPackage, boundedDiagnostic } from '../src/foundation/admission.mjs';
import { CATALOG, SUPPORTED_CATALOGS, describeCommit } from '../src/foundation/catalog.mjs';
import { reviewFeatures } from '../src/foundations/block-data/editor-tools.mjs';

export async function checkData(bytes) {
    const result = await admitPackage(bytes, {
        catalog: CATALOG,
        catalogs: SUPPORTED_CATALOGS,
        describe: describeCommit,
    });
    const doc = result.document;
    return {
        status: result.state,
        id: doc.package.id,
        version: doc.package.version,
        sourceDigest: result.sourceDigest,
        publicBlocks: doc.functions.filter((fn) => fn.visibility === 'public').length,
        privateFunctions: doc.functions.filter((fn) => fn.visibility === 'private').length,
        nativeTypes: result.usedBlockTypes,
        features: reviewFeatures(doc),
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const paths = process.argv.slice(2);
    if (!paths.length) {
        console.error('검사할 일반 ERP 파일 경로를 지정해 주세요.');
        process.exitCode = 2;
    }
    for (const file of paths) {
        try {
            const result = await checkData(await fs.readFile(file));
            console.log(JSON.stringify({ file, ...result }, null, 2));
        } catch (error) {
            const details = error.syscall ? { code: error.code } : boundedDiagnostic(error);
            console.error(JSON.stringify({ file, status: 'REJECTED', ...details }, null, 2));
            process.exitCode = 1;
        }
    }
}
