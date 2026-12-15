import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, prepareReplay, formatReport, ReplayError, buckets } from '../index.js';
import { examples, exampleCards } from '../docs/example.js';

const base = { source: 'codex', text: examples.codex, rates: exampleCards };
const one = { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 0 } };
const price = (input, alternative = input) => ({
  baseline: { input },
  alternative: { input: alternative },
});
const run = (rates, cap) => compare({ ...base, text: JSON.stringify(one), rates, cap });

test('repeated pricing uses the same aggregate even if the first report is mutated', () => {
  const replay = prepareReplay(base.source, base.text);
  const first = replay(base.rates);
  first.counts.input = 1;
  first.stats.used = 1234;
  assert.deepEqual(replay(base.rates), compare(base));
});

test('money uses fixed precision down to one trillionth of a dollar', () => {
  const result = run(price('0.000001', '0.000003'), '0.000000000003');
  assert.deepEqual(result.totals, {
    baseline: '0.000000000001',
    alternative: '0.000000000003',
    delta: '0.000000000002',
  });
  assert.equal(result.budget.exceeded, false);
  assert.equal(run(price('0.000001'), '0').budget.exceeded, true);
  assert.equal(run(price('0')).totals.baseline, '0.00');
});
test('nonzero usage requires prices, and an explicit zero price is free', () => {
  const report = run(price(null, '0'), '0.01');
  assert.equal(report.complete, false);
  assert.equal(report.totals.baseline, null);
  assert.equal(report.totals.alternative, '0.00');
  assert.equal(report.totals.delta, null);
  assert.equal(report.budget.exceeded, null);
  assert.deepEqual(report.missing, [{ card: 'baseline', bucket: 'input' }]);
  assert.equal(run(price('0')).complete, true);
});
test('magnitude and order agree with hand-calculated synthetic runs', () => {
  const expected = {
    codex: ['0.624', '0.4524', '-0.1716'],
    claude: ['0.5735', '0.4284', '-0.1451'],
    gemini: ['0.5725', '0.415', '-0.1575'],
    grok: ['0.66875', '0.4843', '-0.18445'],
  };
  for (const [source, amounts] of Object.entries(expected)) {
    const report = compare({ ...base, source, text: examples[source] });
    assert.deepEqual(Object.values(report.totals), amounts);
    assert.equal(report.rows.length, buckets.length);
    assert.doesNotThrow(() => JSON.stringify(report));
  }
});
test('large values stay exact without floating point multiplication', () => {
  const text = JSON.stringify({ ...one, usage: { input_tokens: 9000000000000001, output_tokens: 0 } });
  const report = compare({ ...base, text, rates: price('111111111111.111111') });
  const raw = 9000000000000001n * 111111111111111111n;
  assert.equal(
    report.totals.baseline,
    raw / 1000000000000n + '.' + String(raw % 1000000000000n).padStart(12, '0'),
  );
});
test('bad rates, ambiguous precision and misspelled fields are rejected', () => {
  for (const value of [
    -1,
    0,
    1,
    '-0.01',
    '0.0000001',
    '01',
    '1.',
    '1e2',
    'NaN',
    ' $5',
    '1000000000000',
    {},
    [],
  ])
    assert.throws(() => run(price(value)), ReplayError);
  for (const rates of [
    null,
    [],
    {},
    { ...exampleCards, other: {} },
    { ...exampleCards, baseline: { cachewrite: '1' } },
  ])
    assert.throws(() => run(rates), ReplayError);
  assert.throws(() => run(price('1'), '1.1234567890123'), ReplayError);
});
test('reports and parse errors exclude private input and user-defined IDs', () => {
  const payload = {
    ...one,
    replay_id: 'PRIVATE-ID',
    message: 'PRIVATE-BODY',
    model: 'PRIVATE-MODEL',
    thread_id: 'PRIVATE-THREAD',
  };
  const report = compare({ ...base, text: JSON.stringify(payload) });
  for (const format of ['text', 'markdown', 'json'])
    assert.doesNotMatch(formatReport(report, format), /PRIVATE/);
  assert.match(formatReport(report, 'markdown'), /Baseline \(USD\)/);
  assert.throws(
    () => compare({ ...base, text: 'PRIVATE-INVALID' }),
    (e) => e instanceof ReplayError && !e.message.includes('PRIVATE'),
  );
  assert.throws(
    () => run({ ...exampleCards, baseline: { 'PRIVATE-KEY': '1' } }),
    (e) => e instanceof ReplayError && !e.message.includes('PRIVATE'),
  );
});
