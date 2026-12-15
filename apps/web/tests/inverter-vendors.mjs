/* The Settings connect form offers every vendor the API accepts and asks each for what it needs. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/lib/integrations/inverter-vendors.ts'), 'utf8');
const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
const exports = {};
vm.runInNewContext(code, {exports});
const {INVERTER_VENDOR_OPTIONS, INVERTER_VENDOR_FORMS, canConnectInverter} = exports;

// Every option must be a vendor the API's connector factory supports.
const factory = fs.readFileSync(path.join(root, '../api/src/telemetry/connectors/connector.factory.ts'), 'utf8');
for (const vendor of INVERTER_VENDOR_OPTIONS) {
  assert.ok(factory.includes(`case "${vendor}":`), `${vendor} is not supported by the API`);
}
assert.ok(INVERTER_VENDOR_OPTIONS.includes('pvoutput'), 'PVOutput can be connected');
assert.equal(INVERTER_VENDOR_FORMS.pvoutput.systemId.label, 'PVOutput system id');

assert.equal(canConnectInverter('pvoutput', 'key', '114291'), true);
assert.equal(canConnectInverter('pvoutput', 'key', ''), false, 'PVOutput needs the system id');
assert.equal(canConnectInverter('pvoutput', 'key', 'abc'), false, 'PVOutput system id is numeric');
assert.equal(canConnectInverter('pvoutput', '  ', '114291'), false, 'a key is required');
assert.equal(canConnectInverter('solaredge', 'key', '1234567'), true);
assert.equal(canConnectInverter('solaredge', 'key', ''), false);
assert.equal(canConnectInverter('mock', 'demo', ''), true, 'the simulated vendor needs no system id');

console.log('inverter-vendors: ok');
