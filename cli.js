#!/usr/bin/env node
import { open } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { compare, formatReport, maxBytes, ReplayError } from './index.js';
import { exampleCards, examples } from './docs/example.js';

const usage = `Agent Cost Replay
  agent-cost-replay demo [--source codex|claude|gemini|grok]
  agent-cost-replay compare --source codex|claude|gemini|grok --rates rates.json export.jsonl
  Options: --format text|json|markdown   --max-usd 0.50

Use an explicit, trusted local export in JSON or JSONL. Only demo uses synthetic rates.
The alternative scenario is checked against --max-usd when all used categories are priced.`;

async function readFile(file, limit, name) {
  let handle;
  try {
    handle = await open(file, 'r');
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error();
    return new TextDecoder('utf-8', { fatal: true }).decode(await handle.readFile());
  } catch {
    throw new ReplayError(
      'Expected a readable UTF-8 ' + name + ' file up to ' + limit / 1024 + ' KiB.',
    );
  } finally {
    await handle?.close();
  }
}

async function main(args) {
  if (!args.length || args[0] === '-h' || args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        source: { type: 'string' },
        format: { type: 'string', default: 'text' },
        rates: { type: 'string' },
        'max-usd': { type: 'string' },
      },
    });
  } catch {
    throw new ReplayError(usage);
  }
  const { values, positionals } = parsed;
  const [action, file] = positionals;
  const demo = action === 'demo';
  if (
    !['text', 'json', 'markdown'].includes(values.format) ||
    (demo
      ? positionals.length !== 1 || values.rates !== undefined
      : action !== 'compare' || !values.rates || !values.source || positionals.length !== 2)
  )
    throw new ReplayError(usage);
  const source = values.source ?? 'codex';
  let rates;
  let text;
  if (demo) {
    rates = exampleCards;
    text = examples[source];
    console.error('Synthetic data and invented USD rates.');
  } else {
    const rateText = await readFile(values.rates, 65536, 'rate card');
    try {
      rates = JSON.parse(rateText);
    } catch {
      throw new ReplayError('Invalid rate card JSON.');
    }
    text = await readFile(file, maxBytes, 'usage');
  }
  const report = compare({ source, text, rates, cap: values['max-usd'] });
  report.sampleData = demo;
  report.rateSource = demo ? 'example' : 'file';
  console.log(formatReport(report, values.format));
  return !report.complete ? 2 : report.budget?.exceeded ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof ReplayError ? error.message : 'Unable to read this export.');
  process.exitCode = 2;
}
