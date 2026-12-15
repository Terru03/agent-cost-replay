import { ReplayError, buckets, isRecord } from './money.js';

export const sources = Object.freeze(['codex', 'claude', 'gemini', 'grok']);
export const maxBytes = 8 * 1024 * 1024;
const maxRecords = 50000;
const zero = () => Object.fromEntries(buckets.map((k) => [k, 0]));

function fail(reason) {
  throw new ReplayError(reason);
}
function count(object, key, optional = false) {
  if (!isRecord(object)) fail('Expected a usage object.');
  if (!Object.hasOwn(object, key) && optional) return 0;
  const n = object[key];
  if (!Number.isSafeInteger(n) || n < 0) fail('Missing or invalid ' + key + ' token count.');
  return n;
}
function safe(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    fail('Inconsistent token counts or a total beyond the safe integer range.');
  return n;
}
function add(total, counts) {
  for (const key of buckets) total[key] = safe(total[key] + counts[key]);
}
function sum(counts) {
  return safe(buckets.reduce((total, k) => total + counts[k], 0));
}

function codex(record) {
  if (record.type !== 'turn.completed') return null;
  const u = record.usage;
  const tokens = zero();
  tokens.cacheRead = count(u, 'cached_input_tokens', true);
  tokens.cacheWrite = count(u, 'cache_write_input_tokens', true);
  tokens.input = safe(count(u, 'input_tokens') - tokens.cacheRead - tokens.cacheWrite);
  tokens.reasoning = count(u, 'reasoning_output_tokens', true);
  tokens.output = safe(count(u, 'output_tokens') - tokens.reasoning);
  return tokens;
}

function headless(record, source) {
  const grok = source === 'grok';
  if (grok) {
    if (record.type !== undefined && record.type !== 'end') return null;
    if (!('requestId' in record || 'stopReason' in record || record.type === 'end')) return null;
  } else if (record.type !== 'result') return null;
  const u = record.usage;
  const tokens = zero();
  tokens.input = count(u, 'input_tokens');
  tokens.cacheRead = count(u, 'cache_read_input_tokens', true);
  tokens.cacheWrite = count(u, 'cache_creation_input_tokens', true);
  if (grok) tokens.reasoning = count(u, 'reasoning_tokens', true);
  tokens.output = safe(count(u, 'output_tokens') - tokens.reasoning);
  if (grok && Object.hasOwn(u, 'total_tokens') && count(u, 'total_tokens') !== sum(tokens))
    fail('The Grok usage total does not match its components.');
  return tokens;
}

function gemini(record) {
  if (record.type !== undefined && record.type !== 'result') return null;
  const models = record.stats?.models;
  if (!isRecord(models) || !Object.keys(models).length)
    fail('Expected Gemini CLI JSON with stats.models. Use --output-format json.');
  const total = zero();
  for (const entry of Object.values(models)) {
    const t = entry?.tokens;
    if (!isRecord(t))
      fail('Use full Gemini CLI JSON. Stream summaries omit the thought and tool split.');
    const tokens = zero();
    tokens.cacheRead = count(t, 'cached', true);
    tokens.input = safe(count(t, 'prompt') - tokens.cacheRead);
    if (Object.hasOwn(t, 'input') && count(t, 'input') !== tokens.input)
      fail('Gemini input must equal prompt minus cached tokens.');
    tokens.output = count(t, 'candidates');
    tokens.reasoning = count(t, 'thoughts', true);
    tokens.toolInput = count(t, 'tool', true);
    if (Object.hasOwn(t, 'total') && count(t, 'total') !== sum(tokens))
      fail('The Gemini token total does not match the reported components.');
    add(total, tokens);
  }
  return total;
}

function extract(record, source) {
  if (!isRecord(record)) fail('Expected an event object.');
  if (source === 'codex') return codex(record);
  if (source === 'gemini') return gemini(record);
  return headless(record, source);
}

function events(text) {
  if (
    typeof text !== 'string' ||
    text.length > maxBytes ||
    new TextEncoder().encode(text).length > maxBytes
  )
    fail('Use a UTF-8 export no larger than 8 MiB.');
  const raw = text.trim();
  if (!raw) fail('Choose an export or paste a JSON example.');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    const lines = raw.split('\n', maxRecords + 1);
    if (lines.length > maxRecords) fail('Use at most 50,000 lines per JSONL file.');
    data = [];
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      try {
        data.push(JSON.parse(line));
      } catch {
        fail('Invalid JSON or JSONL at line ' + (index + 1) + '.');
      }
    }
  }
  if (!Array.isArray(data)) return [data];
  if (data.length > maxRecords) fail('Use at most 50,000 records.');
  return data;
}

function identifier(record, source) {
  const key = source === 'claude' ? 'uuid' : source === 'grok' ? 'requestId' : null;
  const native = key && record[key];
  const id = native ?? record.replay_id;
  if (id === undefined || id === null) return null;
  if (typeof id !== 'string' || !id.trim() || id.length > 512)
    fail('Expected a nonempty record ID up to 512 characters.');
  return (native != null ? 'event:' : 'manual:') + id;
}

// Never use a session, prompt or token count as a request identifier.
export function readUsage(source, text) {
  if (!sources.includes(source)) fail('Choose codex, claude, gemini or grok.');
  const data = events(text);
  const counts = zero();
  const stats = { records: data.length, used: 0, ignored: 0, duplicates: 0, unkeyed: 0 };
  const seen = new Map();
  const sessions = new Set();
  for (const [index, record] of data.entries()) {
    try {
      const tokens = extract(record, source);
      if (!tokens) {
        stats.ignored++;
        continue;
      }
      const session = source === 'gemini' ? record.session_id ?? null : null;
      if (session !== null && (typeof session !== 'string' || !session.trim()))
        fail('Invalid session ID.');
      const id = identifier(record, source);
      if (id === null) stats.unkeyed++;
      else {
        const vector = JSON.stringify([session, tokens]);
        if (seen.has(id)) {
          if (seen.get(id) !== vector)
            fail('Repeated event ID with conflicting token counts or session identity.');
          stats.duplicates++;
          continue;
        }
        seen.set(id, vector);
      }
      // Resumed Gemini runs can each contain cumulative session totals.
      if (session !== null) {
        if (sessions.has(session))
          fail('Overlapping Gemini session snapshots. Keep only one final export per session.');
        sessions.add(session);
      }
      add(counts, tokens);
      stats.used++;
    } catch (error) {
      if (error instanceof ReplayError)
        throw new ReplayError('Record ' + (index + 1) + '. ' + error.message);
      throw error;
    }
  }
  if (!stats.used) fail('No matching final usage records. Check the selected export format.');
  return { source, stats, counts, totalTokens: sum(counts) };
}
