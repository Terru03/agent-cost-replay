import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const run = (...args) =>
  spawnSync(process.execPath, ['cli.js', ...args], { cwd, encoding: 'utf8', timeout: 8000 });
const opts = [
  'compare',
  '--source',
  'codex',
  'examples/codex.jsonl',
  '--rates',
  'examples/rates.json',
  '--format',
  'json',
];

test('CLI exits cleanly on equality and reports over-budget separately', () => {
  const ok = run(...opts, '--max-usd', '0.4524');
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).budget.exceeded, false);
  assert.equal(ok.stderr, '');
  const over = run(...opts, '--max-usd', '0.45239');
  assert.equal(over.status, 1);
  assert.equal(JSON.parse(over.stdout).budget.exceeded, true);
});
test('the demo identifies synthetic rates and emits parseable JSON', () => {
  const output = run('demo', '--source', 'grok', '--format', 'json');
  assert.equal(output.status, 0);
  assert.match(output.stderr, /Synthetic/);
  assert.equal(JSON.parse(output.stdout).stats.duplicates, 1);
});
test('the CLI fails closed without echoing paths or fallbacks', () => {
  for (const args of [
    ['compare'],
    ['compare', '--source', 'grok', '--rates', 'PRIVATE', 'PRIVATE'],
    [...opts, '--unknown'],
    ['demo', '--rates', 'PRIVATE'],
    ['demo', '--source', 'PRIVATE'],
    [...opts, '--max-usd', '-1'],
  ]) {
    const proc = run(...args);
    assert.equal(proc.status, 2);
    assert.doesNotMatch(proc.stdout + proc.stderr, /PRIVATE/);
  }
});
