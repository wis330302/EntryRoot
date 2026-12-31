import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializePackage } from '../../src/sdk/builder.mjs';
import { checkData } from '../../tools/check_erp_data.mjs';
import * as examples from './plugins.mjs';

const check = process.argv.includes('--check');
const dir = path.dirname(fileURLToPath(import.meta.url));
for (const [name, create] of Object.entries(examples)) {
    const file = path.join(dir, name + '.erp');
    const bytes = Buffer.from(serializePackage(create()));
    assert.deepEqual(bytes, Buffer.from(serializePackage(create())));
    await checkData(bytes);
    if (!check) await fs.writeFile(file, bytes);
    assert.deepEqual(await fs.readFile(file), bytes, name + '.erp');
    console.log(name + '.erp', bytes.length);
}
