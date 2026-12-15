// Optional compatibility check against @google/gemini-cli-core 0.73.0.
// Use a throwaway checkout. The internal module paths are version-specific.
import assert from 'node:assert/strict';
import { JsonFormatter } from '@google/gemini-cli-core/dist/src/output/json-formatter.js';
import { UiTelemetryService } from '@google/gemini-cli-core/dist/src/telemetry/uiTelemetry.js';
import { EVENT_API_RESPONSE } from '@google/gemini-cli-core/dist/src/telemetry/types.js';
import { compare } from '../index.js';
import { exampleCards } from '../docs/example.js';

const metrics = new UiTelemetryService();
for (const [model, prompt, cached, candidates, thoughts, tool] of [
  ['fixture-one', 1000, 700, 22, 14, 9],
  ['fixture-one', 1200, 800, 27, 10, 0],
  ['fixture-two', 500, 0, 10, 0, 2],
]) {
  metrics.addEvent({
    'event.name': EVENT_API_RESPONSE,
    model,
    duration_ms: 1,
    usage: {
      input_token_count: prompt,
      cached_content_token_count: cached,
      output_token_count: candidates,
      thoughts_token_count: thoughts,
      tool_token_count: tool,
      total_token_count: prompt + candidates + thoughts + tool,
    },
  });
}
const text = new JsonFormatter().format('fixture-session', 'fixture-response', metrics.getMetrics());
const report = compare({ source: 'gemini', text, rates: exampleCards });
assert.equal(report.totalTokens, 2794);
assert.deepEqual(report.counts, {
  input: 1200,
  cacheRead: 1500,
  cacheWrite: 0,
  output: 59,
  reasoning: 24,
  toolInput: 11,
});
assert.doesNotMatch(JSON.stringify(report), /fixture/);
console.log('PASS · Gemini CLI Core · 3 synthetic events · 2 models ·', report.totalTokens, 'tokens');
