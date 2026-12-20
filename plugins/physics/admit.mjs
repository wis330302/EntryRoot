import { readFileSync } from 'node:fs';
import { admitPackage, canonicalizeJson, sha256Hex } from '../../src/foundation/admission.mjs';
import {
    CATALOG,
    SUPPORTED_CATALOGS,
    buildCommitPlan,
    describeCommit,
    resolveCommitPlanImports,
} from '../../src/foundation/catalog.mjs';

const catalogDigest = await sha256Hex(readFileSync(new URL('../../src/sdk/catalog.mjs', import.meta.url)));

export async function admitBlockPlan(erp) {
    const raw = typeof erp === 'string' || erp instanceof URL ? JSON.parse(readFileSync(erp, 'utf8')) : erp;
    const doc =
        raw.resources?.find((r) => r.foundation === 'org.entryroot.foundation.block-data')?.data ?? raw;
    const admission = await admitPackage(new TextEncoder().encode(canonicalizeJson(doc, true)), {
        catalog: CATALOG,
        catalogs: SUPPORTED_CATALOGS,
        catalogDigest,
        describe: describeCommit,
        official: true,
    });
    return { admission, plan: buildCommitPlan(admission.document, admission.admittedDigest) };
}
export async function admitErpBlockData(erp) {
    const { admission, plan } = await admitBlockPlan(erp);
    return { admission, plan: resolveCommitPlanImports([plan])[0] };
}
export async function resolvePackages(files) {
    const rows = await Promise.all(files.map(admitBlockPlan));
    return resolveCommitPlanImports(rows.map((r) => r.plan));
}
