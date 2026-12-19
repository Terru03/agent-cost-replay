export class ReplayError extends Error {}

export const buckets = Object.freeze([
  'input',
  'cacheRead',
  'cacheWrite',
  'output',
  'reasoning',
  'toolInput',
]);
export const labels = Object.freeze({
  input: 'Fresh input',
  cacheRead: 'Cache read',
  cacheWrite: 'Cache write',
  output: 'Output',
  reasoning: 'Reasoning',
  toolInput: 'Tool input',
});
export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function decimal(value, places, label) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,11})(\.\d+)?$/.test(value) || value.length > 25)
    throw new ReplayError(label + ' must be a non-negative decimal string with up to 12 whole digits.');
  return units(value, places, label);
}

function units(value, places, label) {
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > places)
    throw new ReplayError(label + ' allows up to ' + places + ' decimal places.');
  return BigInt(whole + fraction.padEnd(places, '0'));
}

// Rates are millionths of a dollar per million tokens. One unit of cost is 10^-12 USD.
export function usd(units) {
  const sign = units < 0n ? '-' : '';
  const digits = (units < 0n ? -units : units).toString().padStart(13, '0');
  const fraction = digits.slice(-12).replace(/0+$/, '').padEnd(2, '0');
  return sign + digits.slice(0, -12) + '.' + fraction;
}

export function categoryChange(baseline, alternative) {
  if (baseline === null || alternative === null) return null;
  // Report amounts can exceed the 12 whole digits allowed for input rates.
  const delta = units(alternative, 12, 'Alternative') - units(baseline, 12, 'Baseline');
  return (delta > 0n ? '+' : '') + usd(delta);
}

export function parseCards(cards) {
  if (
    !isRecord(cards) ||
    Object.keys(cards).length !== 2 ||
    !Object.hasOwn(cards, 'baseline') ||
    !Object.hasOwn(cards, 'alternative')
  )
    throw new ReplayError('Supply a baseline and an alternative rate card.');
  const parsed = {};
  for (const side of ['baseline', 'alternative']) {
    const map = cards[side];
    if (!isRecord(map) || Object.keys(map).some((key) => !buckets.includes(key)))
      throw new ReplayError('Unknown rate field or malformed ' + side + ' card.');
    parsed[side] = {};
    for (const key of buckets) {
      parsed[side][key] =
        !Object.hasOwn(map, key) || map[key] === null ? null : decimal(map[key], 6, side + ' ' + key);
    }
  }
  return parsed;
}

export function calculate(counts, cards, cap) {
  const parsed = parseCards(cards);
  const limit = cap === undefined ? undefined : decimal(cap, 12, 'Budget');
  const amounts = {};
  const totals = {};
  const missing = [];
  const rows = buckets.map((key) => ({ bucket: key, tokens: counts[key] }));
  for (const side of ['baseline', 'alternative']) {
    let sum = 0n;
    let complete = true;
    for (const row of rows) {
      const price = parsed[side][row.bucket];
      if (price === null && row.tokens > 0) {
        missing.push({ card: side, bucket: row.bucket });
        row[side] = null;
        complete = false;
      } else {
        const amount = BigInt(row.tokens) * (price ?? 0n);
        row[side] = usd(amount);
        sum += amount;
      }
    }
    amounts[side] = sum;
    totals[side] = complete ? usd(sum) : null;
  }
  const complete = missing.length === 0;
  return {
    unit: 'USD',
    complete,
    rows,
    missing,
    totals: { ...totals, delta: complete ? usd(amounts.alternative - amounts.baseline) : null },
    ...(limit === undefined
      ? {}
      : { budget: { cap: usd(limit), exceeded: complete ? amounts.alternative > limit : null } }),
  };
}
