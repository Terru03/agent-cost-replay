import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { readUsage, sources, ReplayError } from '../index.js';
import { examples, exampleCards } from '../docs/example.js';

const codex = (usage = {}, extra = {}) => ({
  type: 'turn.completed',
  usage: { input_tokens: 100, output_tokens: 40, ...usage },
  ...extra,
});
const from = (source, ...records) =>
  readUsage(source, records.map((r) => JSON.stringify(r)).join('\n'));
const invalid = (source, ...records) => assert.throws(() => from(source, ...records), ReplayError);
const result = {
  type: 'result',
  usage: {
    input_tokens: 40,
    cache_read_input_tokens: 20,
    cache_creation_input_tokens: 10,
    output_tokens: 15,
  },
};
const gemini = {
  session_id: 'test-session',
  stats: {
    models: {
      x: {
        tokens: { prompt: 20, input: 15, cached: 5, candidates: 8, thoughts: 2, tool: 3, total: 33 },
      },
    },
  },
};

test('example files and embedded samples agree for all four CLI formats', async () => {
  const fixture = (path) => readFile(new URL('../examples/' + path, import.meta.url), 'utf8');
  for (const source of sources) {
    assert.equal((await fixture(source + '.jsonl')).trim(), examples[source]);
    assert.ok(readUsage(source, examples[source]).stats.used);
  }
  assert.deepEqual(JSON.parse(await fixture('rates.json')), exampleCards);
});

test('Codex cache and reasoning subsets are split exactly once', () => {
  const usage = from(
    'codex',
    { type: 'item.completed' },
    codex({ cached_input_tokens: 30, cache_write_input_tokens: 5, reasoning_output_tokens: 10 }),
  );
  assert.deepEqual(usage.counts, {
    input: 65,
    cacheRead: 30,
    cacheWrite: 5,
    output: 30,
    reasoning: 10,
    toolInput: 0,
  });
  assert.equal(usage.totalTokens, 140);
  assert.deepEqual(usage.stats, { records: 2, used: 1, ignored: 1, duplicates: 0, unkeyed: 1 });
  invalid('codex', codex({ cached_input_tokens: 100, cache_write_input_tokens: 1 }));
  invalid('codex', codex({ reasoning_output_tokens: 41 }));
});

test('Claude uses only the final result, leaving its uncached input intact', () => {
  const aggregate = from(
    'claude',
    { type: 'assistant', message: { usage: result.usage } },
    { ...result, modelUsage: { a: { inputTokens: 40 } } },
  );
  assert.equal(aggregate.counts.input, 40);
  assert.equal(aggregate.totalTokens, 85);
  assert.equal(aggregate.stats.ignored, 1);
  invalid('claude', { type: 'result', modelUsage: { a: { inputTokens: 123 } } });
});

test('Grok splits reasoning out of output, ignores side counters and reconciles reported totals', () => {
  const grok = {
    requestId: 'a',
    usage: { ...result.usage, reasoning_tokens: 5, total_tokens: 85 },
    total_cost_usd: 999,
  };
  const parsed = from('grok', grok, grok);
  assert.equal(parsed.totalTokens, 85);
  assert.equal(parsed.counts.output, 10);
  assert.equal(parsed.counts.reasoning, 5);
  assert.equal(parsed.stats.duplicates, 1);
  invalid('grok', { ...grok, usage: { ...grok.usage, total_tokens: 70 } });
  invalid('grok', { ...grok, usage: { ...grok.usage, reasoning_tokens: 21 } });
});

test('Gemini aggregates models and distinguishes tool prompts from candidates and thoughts', () => {
  const parsed = readUsage('gemini', examples.gemini);
  assert.equal(parsed.totalTokens, 250000);
  assert.deepEqual(parsed.counts, {
    input: 71000,
    cacheRead: 140000,
    cacheWrite: 0,
    output: 26000,
    reasoning: 9000,
    toolInput: 4000,
  });
  assert.equal(from('gemini', gemini).totalTokens, 33);
  const bad = structuredClone(gemini);
  bad.stats.models.x.tokens.input = 20;
  invalid('gemini', bad);
  bad.stats.models.x.tokens.input = 15;
  bad.stats.models.x.tokens.total = 30;
  invalid('gemini', bad);
  invalid('gemini', { type: 'result', stats: { models: { a: { input_tokens: 8 } } } });
});
test('multiple cumulative session snapshots are rejected, distinct sessions are allowed', () => {
  invalid('gemini', gemini, gemini);
  assert.equal(from('gemini', gemini, { ...gemini, session_id: 'b' }).totalTokens, 66);
});
test('manual IDs cannot hide conflicting Gemini sessions or invalid session IDs', () => {
  const event = { ...gemini, replay_id: 'one' };
  const replay = from('gemini', event, event);
  assert.equal(replay.totalTokens, 33);
  assert.equal(replay.stats.duplicates, 1);
  for (const session_id of ['other', '  ', 1, null, undefined]) {
    invalid('gemini', event, { ...event, session_id });
  }
  invalid('gemini', { ...event, session_id: undefined }, event);
  invalid('gemini', { ...event, session_id: '   ' });
  const second = { ...event, session_id: 'private-session' };
  assert.throws(
    () => from('gemini', event, second),
    (e) => e instanceof ReplayError && !e.message.includes('private-session'),
  );
});
test('token-equivalent records without request IDs may be independent', () => {
  const a = { ...result, session_id: 'shared' };
  assert.equal(from('claude', a, a).totalTokens, 170);
  assert.equal(from('claude', { ...a, uuid: 'a' }, { ...a, uuid: 'b' }).totalTokens, 170);
  assert.equal(from('claude', { ...a, uuid: 'a' }, { ...a, uuid: 'a' }).totalTokens, 85);
  assert.equal(from('codex', codex(), codex()).stats.unkeyed, 2);
});
test('manually assigned replay IDs are supported, conflicts are fatal', () => {
  const a = codex({}, { replay_id: 'one' });
  assert.equal(from('codex', a, a).totalTokens, 140);
  invalid('codex', a, codex({ input_tokens: 101 }, { replay_id: 'one' }));
  invalid('codex', codex({}, { replay_id: {} }));
});
test('negative, fractional, unsafe, overflowing and missing counts never become zero', () => {
  for (const input_tokens of [-1, 0.9, Number.MAX_SAFE_INTEGER, 1e17, '5', null, undefined])
    invalid('codex', codex({ input_tokens }));
  const large = codex({ input_tokens: Math.floor(Number.MAX_SAFE_INTEGER / 2) });
  invalid('codex', large, large);
  assert.equal(from('codex', codex({ input_tokens: 0, output_tokens: 0 })).totalTokens, 0);
});
test('BOM, formatted JSON, arrays, CRLF and empty lines are accepted', () => {
  const data = JSON.stringify(codex());
  for (const value of [
    '\uFEFF' + data + '\r\n\r\n' + data,
    JSON.stringify([codex(), codex()], null, 2),
  ])
    assert.equal(readUsage('codex', value).totalTokens, 280);
});
test('invalid, too many or wrong records fail explicitly', () => {
  for (const data of [
    '',
    'null',
    '[]',
    'bad input',
    '[]\n[]',
    '{"type":"turn.failed"}',
    '{}\n'.repeat(50001),
    '🧪'.repeat(2097153),
  ]) {
    assert.throws(() => readUsage('codex', data), ReplayError);
  }
  invalid('grok', result);
  invalid('codex', result);
  invalid('invalid', codex());
});
