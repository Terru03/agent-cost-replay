import { calculate, parseCards } from './money.js';
import { readUsage } from './sources.js';
export { ReplayError, labels, buckets } from './money.js';
export { sources, readUsage, maxBytes } from './sources.js';

export function validateRates(rates) {
  parseCards(rates);
  return rates;
}

export function prepareReplay(source, text) {
  const usage = readUsage(source, text);
  // Retain aggregate counters only. Repricing never parses the original file again.
  return (rates, cap) => ({
    version: 1,
    estimate: true,
    ...structuredClone(usage),
    ...calculate(usage.counts, rates, cap),
  });
}

export function compare({ source, text, rates, cap }) {
  return prepareReplay(source, text)(rates, cap);
}
