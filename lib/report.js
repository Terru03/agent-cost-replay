import { categoryChange, labels } from '../docs/money.js';

const money = (value) => (value === null ? 'unpriced' : value + ' USD');
export function formatReport(report, format = 'text') {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (!['text', 'markdown'].includes(format)) throw new Error('Unsupported format.');
  const { stats, source, totalTokens, totals, missing, budget } = report;
  const md = format === 'markdown';
  const lines = [
    (md ? '## ' : '') + 'Agent Cost Replay · ' + source + ' · ' + totalTokens + ' tokens',
    '',
    stats.used +
      ' used · ' +
      stats.ignored +
      ' ignored · ' +
      stats.duplicates +
      ' duplicate · ' +
      stats.unkeyed +
      ' without an ID',
    '',
  ];
  if (md)
    lines.push(
      '| Category | Tokens | Baseline (USD) | Alternative (USD) | Change (USD) |',
      '| --- | ---: | ---: | ---: | ---: |',
    );
  for (const row of report.rows) {
    const a = row.baseline ?? 'unpriced',
      b = row.alternative ?? 'unpriced';
    lines.push(
      md
        ? '| ' + [
            labels[row.bucket],
            row.tokens,
            a,
            b,
            categoryChange(row.baseline, row.alternative) ?? 'unpriced',
          ].join(' | ') + ' |'
        : labels[row.bucket].padEnd(12) +
            String(row.tokens).padStart(12) +
            '   ' +
            a.padStart(15) +
            '   ' +
            b.padStart(15),
    );
  }
  if (!md) lines.splice(4, 0, 'Category          Tokens          Baseline       Alternative');
  lines.push(
    '',
    'Baseline ' +
      money(totals.baseline) +
      ' · Alternative ' +
      money(totals.alternative) +
      ' · Change ' +
      money(totals.delta),
  );
  if (missing.length)
    lines.push(
      'Missing rates for ' + missing.map(({ card, bucket }) => card + ' ' + bucket).join(', ') + '.',
    );
  if (budget)
    lines.push(
      'Alternative budget ' +
        money(budget.cap) +
        ' · ' +
        (budget.exceeded === null ? 'unknown' : budget.exceeded ? 'over' : 'within'),
    );
  lines.push(
    '',
    'Scenario estimate using supplied rates. Subscription fees and other charges are excluded.',
  );
  return lines.join('\n');
}
