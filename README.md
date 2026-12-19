# Agent Cost Replay

Would cheaper output still save money if cache reads cost more? Price **the same observed token counts** under two rate cards. See exactly which categories changed the estimate and reproduce the comparison in CI.

[Compare sample runs](https://sonnypyo.github.io/agent-cost-replay/) · [한국어](README.ko.md) · [Download](https://github.com/sonnypyo/agent-cost-replay/releases/tag/v0.1.1) · [Contribute](CONTRIBUTING.md)

![Two cost scenarios, category counts, and editable rates in the local playground](https://raw.githubusercontent.com/sonnypyo/agent-cost-replay/main/docs/preview.png)

The sample Codex run has 265,000 tokens. At the **invented** rates in [rates.json](examples/rates.json), baseline cost is $0.624 and alternative cost is $0.4524. Change the alternative cache-read rate from 0.50 to 2.00. The alternative now costs $0.6684, even with cheaper output.

## Install

Node.js 22+ and npm. The package has no runtime dependencies. Use a clean directory and verify the archive before installation.

```sh
base=https://github.com/sonnypyo/agent-cost-replay/releases/download/v0.1.1
curl -fsSLO "$base/agent-cost-replay-0.1.1.tgz"
curl -fsSLO "$base/SHA256SUMS"
shasum -a 256 -c SHA256SUMS
npm install --ignore-scripts ./agent-cost-replay-0.1.1.tgz

replay=./node_modules/.bin/agent-cost-replay
samples=node_modules/agent-cost-replay/examples
"$replay" demo
"$replay" compare --source gemini --rates "$samples/rates.json" "$samples/gemini.jsonl" --format markdown
```

The CLI reads two explicitly named files. It does not scan your home directory, run an agent, call a model or fetch prices. The [browser](https://sonnypyo.github.io/agent-cost-replay/) parses a selected file or pasted text locally. Use **Load rates** to reuse a rate card and **Save rates** to pass one to the CLI. The browser's initial prices are illustrative, even after you load a local export.

On the development branch, run `node cli.js demo --format markdown` to see **Change (USD)**, the alternative cost minus the baseline for each category. In the Codex demo, cache reads cost $0.036 more and fresh input costs $0.0476 less. A used category with a missing rate shows `unpriced`. Unused categories show `0.00`.

## Input formats

Use one source per file. Supply a UTF-8 JSON object, a JSON array of events or one JSON object per line. Limits are 8 MiB and 50,000 records. Prefer one completed run per export. The sample files contain invented data.

| Source | Accepted usage | Accounting |
| --- | --- | --- |
| [codex](examples/codex.jsonl) | [Codex exec JSONL](https://developers.openai.com/codex/noninteractive/), `turn.completed` | Subtract cache reads and writes from input, and reasoning from output, before pricing each separately. |
| [claude](examples/claude.jsonl) | [Claude Code headless](https://code.claude.com/docs/en/headless) `result.usage` | Input is already uncached. Count reads and writes separately. Ignore assistant events, `modelUsage` and reported costs. |
| [gemini](examples/gemini.jsonl) | [Gemini CLI](https://geminicli.com/docs/cli/headless/) full JSON, `stats.models.*.tokens` | Use prompt minus cache, candidates, thoughts and tool counts once per model. Check reported input and total when present. Stream summaries omit the split needed here. |
| [grok](examples/grok.jsonl) | [Grok headless](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md) final `usage` with `requestId` or `stopReason`, or an `end` record | Use uncached input, separate reads and writes, and subtract reasoning from output. Verify total when present. |

**Coverage matters.** The CLI reports inputs used, ignored events, duplicate events and records without a request ID. An absent optional token field contributes zero. A missing required count, inconsistent split, negative count or unsafe integer stops replay. Use a complete export. A partial capture can miss usage outside the supported final events.

- Native event keys are Claude result `uuid` and Grok `requestId`. If unavailable, you may add a distinct `replay_id` string per independent record. Equal key and token vector count once. Conflicting vectors fail. Equal amounts alone do not identify duplicates.
- On the development branch, Gemini records with the same `replay_id` must also agree on `session_id`, including whether it is present. Use a different replay ID for each independent export.
- Anonymous records count independently. Codex events commonly lack an ID. Avoid concatenating overlapping exports. Session IDs are never treated as request IDs. Repeated Gemini session snapshots are rejected to prevent summing cumulative totals.
- See the upstream [Codex events](https://github.com/openai/codex/blob/main/codex-rs/exec/src/exec_events.rs), [OpenAI cache categories](https://developers.openai.com/api/docs/guides/prompt-caching/), [Claude cache accounting](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) and [Gemini token counters](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/telemetry/uiTelemetry.ts) for the underlying conventions.

## Rate cards and CI

Use [the editable example](examples/rates.json) as a template. Supply `baseline` and `alternative`, each with the applicable fields `input`, `cacheRead`, `cacheWrite`, `output`, `reasoning` and `toolInput`. Prices are nonnegative decimal **strings** in USD per million tokens with up to six fractional digits. A literal `"0"` means free. A missing or `null` rate for a used category leaves that scenario unpriced. There is no hidden price fallback.

The two cards apply uniformly to all included models. Use separate exports for different model-specific rates. Cache lifetimes, tier thresholds, tokenization changes, tool-service fees, subscriptions, discounts, taxes and fixed charges are outside the estimate. Supply the rates applicable to your own scenario. This is a sensitivity analysis with usage held fixed, not an invoice or a prediction of another model's token count.

```sh
"$replay" compare --source codex --rates "$samples/rates.json" \
  "$samples/codex.jsonl" --max-usd 0.50 --format json > report.json
```

Costs use integer arithmetic in trillionths of a dollar. Delta is alternative minus baseline. The budget applies to the alternative. Equality passes. Exit **0** means complete and within any limit, **1** means over budget, **2** means invalid input or incomplete pricing. Missing prices leave the budget decision unknown. Use `text`, `json` or `markdown` for output. In CI, pin a reviewed artifact hash and process only approved, sanitized fixtures.

## JavaScript

```js
import { readFile } from 'node:fs/promises';
import { prepareReplay } from 'agent-cost-replay';

const dir = 'node_modules/agent-cost-replay/examples/';
const text = await readFile(dir + 'grok.jsonl', 'utf8');
const rates = JSON.parse(await readFile(dir + 'rates.json', 'utf8'));
const replay = prepareReplay('grok', text);
const report = replay(rates, '0.50');
console.log(report.totals, report.stats);
```

Import `agent-cost-replay/browser` for the same pure functions. `compare({source, text, rates, cap})` runs one calculation. `prepareReplay` keeps aggregates for repeated pricing. Reports omit transcripts, request IDs, filenames and model names. They still disclose token counts and amounts, which can reveal rates. Inspect before sharing. Use the CLI on a trusted machine for private exports.

## Verification

Unit tests exercise all four formats with synthetic events. An optional [compatibility test](https://github.com/sonnypyo/agent-cost-replay/blob/main/checks/gemini-core.mjs) uses Gemini CLI Core 0.73.0 to aggregate three synthetic events across two models, serialize them and check all 2,794 tokens. No model requests or credentials are needed. This is a maintainer-run test. See [Contributing](CONTRIBUTING.md) to reproduce it.

Independent project under the [MIT license](LICENSE). No vendor endorsement is implied.
