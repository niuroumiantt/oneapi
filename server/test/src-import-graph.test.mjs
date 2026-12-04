import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Use Node's parser without linking/evaluating modules: no DB, network or startup side effects.
// Only static dependencies between project src files count (not packages or dynamic import()).
const graphScript = `
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SourceTextModule } from 'node:vm';
const root = fileURLToPath(new URL('../src/', process.argv[1]));
const files = readdirSync(root, { recursive: true }).filter(f => /\\.(?:mjs|js)$/.test(f)).sort();
const paths = new Set(files.map(f => resolve(root, f)));
const graph = {};
for (const file of files) {
  const path = resolve(root, file);
  const module = new SourceTextModule(readFileSync(path, 'utf8'), { identifier: path });
  graph[file] = module.dependencySpecifiers.filter(s => s.startsWith('.'))
    .map(s => resolve(dirname(path), s)).filter(p => paths.has(p)).map(p => relative(root, p)).sort();
}
process.stdout.write(JSON.stringify(graph));
`;

test('project src static import graph is acyclic', t => {
  const graph = JSON.parse(execFileSync(process.execPath,
    ['--experimental-vm-modules', '--input-type=module', '-e', graphScript, import.meta.url],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  const cycles = [];
  // The smallest node starts each simple cycle, so rotations are counted only once.
  for (const start of Object.keys(graph).sort()) {
    const path = [start], visiting = new Set(path);
    function walk(node) {
      for (const next of graph[node]) {
        if (next === start) cycles.push([...path, start].join(' -> '));
        else if (next > start && !visiting.has(next)) {
          visiting.add(next); path.push(next);
          walk(next);
          path.pop(); visiting.delete(next);
        }
      }
    }
    walk(start);
  }
  t.diagnostic(`${Object.keys(graph).length} src modules; ${cycles.length} static import cycles`);
  assert.deepEqual(cycles, [], `Static import cycles (${cycles.length}):\n${cycles.join('\n')}`);
});
