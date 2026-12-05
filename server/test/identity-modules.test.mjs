import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const partsDir = new URL('web/identity/', root);
const names = readdirSync(partsDir).filter(n => n.endsWith('.js')).sort();

test('identity bundle is generated from ordered domain parts', () => {
  assert.ok(names.length >= 15, 'expected the monolith to be split into domain parts');
  assert.deepEqual(names, [...names].sort((a, b) => parseInt(a) - parseInt(b)), 'numeric prefix order must match filename order');
  for (const name of names) {
    const text = readFileSync(new URL(name, partsDir), 'utf8');
    assert.ok(text.trim(), `${name} is empty`);
    assert.ok(!text.includes('(() => {'), `${name} must not re-open the shared closure`);
  }
  const expected = execFileSync('python3', ['-c', 'import sys;sys.path.insert(0,"scripts");from build_identity import assemble;sys.stdout.write(assemble())'], {cwd: root}).toString();
  const bundle = readFileSync(new URL('web/identity.js', root), 'utf8');
  assert.equal(bundle, expected, 'web/identity.js is stale; run npm run build:identity');
  new vm.Script(bundle, {filename: 'identity.js'});
});