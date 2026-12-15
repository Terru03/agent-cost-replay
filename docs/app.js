import { prepareReplay, ReplayError, buckets, labels, maxBytes, validateRates } from './replay.js';
import { examples, exampleCards } from './example.js';

const $ = (selector) => document.querySelector(selector);
const names = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI', grok: 'Grok' };
const notes = {
  codex: 'Cache reads and writes are split out of input. Reasoning is split out of output.',
  claude: 'Only final result usage is priced. Cache reads and writes are separate from fresh input.',
  gemini: 'Each model contributes one token breakdown. The same unit rates apply across models.',
  grok: 'Headless input excludes cache reads. Reasoning is split out of output.',
};
const sides = ['baseline', 'alternative'];
const fmt = (n) => n.toLocaleString('en-US');
const money = (v) => (v === null ? 'Unpriced' : v.startsWith('-') ? '−$' + v.slice(1) : '$' + v);
const dialog = $('#dialog');
const fields = {};
let reprice, report, cards;
let active = 'codex',
  sampleData = true,
  rateSource = 'example';
let priceRevision = 0;
const rateLabels = {
  example: 'Illustrative rates',
  file: 'Loaded rates',
  'edited-example': 'Edited sample rates',
  'edited-file': 'Edited file rates',
};
let pending = 0;
let filled = false;

function makeTable() {
  for (const key of buckets) {
    const tr = document.createElement('tr');
    const category = document.createElement('th');
    category.scope = 'row';
    category.textContent = labels[key];
    tr.append(category);
    const count = tr.insertCell();
    count.id = 'tokens-' + key;
    fields[key] = {};
    for (const side of sides) {
      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.id = side + '-' + key;
      input.setAttribute('aria-label', labels[key] + ' ' + side + ' rate');
      input.maxLength = 19;
      input.placeholder = '—';
      input.oninput = () => {
        priceRevision++;
        rateSource = rateSource.endsWith('example') ? 'edited-example' : 'edited-file';
        render();
      };
      tr.insertCell().append(input);
      fields[key][side] = input;
    }
    $('#rows').append(tr);
  }
}

function setRates(data, origin) {
  priceRevision++;
  for (const key of buckets) for (const side of sides) fields[key][side].value = data[side][key] ?? '';
  rateSource = origin;
  render();
}

async function importRates() {
  const file = $('#ratesFile').files[0];
  if (!file) return;
  const id = ++priceRevision;
  $('#ratesFile').value = '';
  try {
    if (file.size > 65536) throw new ReplayError('Rate cards must be 64 KiB or smaller.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (id !== priceRevision) return;
    setRates(validateRates(JSON.parse(text)), 'file');
  } catch (error) {
    if (id === priceRevision)
      notice(
        'Rates unchanged. ' +
          (error instanceof ReplayError ? error.message : 'Choose a UTF-8 rate card JSON file.'),
        true,
      );
  }
}

function rates() {
  const inputs = { baseline: {}, alternative: {} };
  for (const key of buckets)
    for (const side of sides) {
      const input = fields[key][side];
      const value = input.value.trim();
      input.removeAttribute('aria-invalid');
      inputs[side][key] = value || null;
    }
  return inputs;
}

function notice(text, warning) {
  $('#notice').className = warning ? 'warn' : '';
  $('#notice').textContent = text;
}

function totals(data) {
  const { baseline, alternative, delta } = data ?? { baseline: null, alternative: null, delta: null };
  $('#baseline').textContent = money(baseline);
  $('#alternative').textContent = money(alternative);
  $('#delta').textContent = delta === null ? '—' : money(delta);
  const scale = Math.max(Number(baseline), Number(alternative));
  $('#barA').value = scale ? Number(baseline) / scale : 0;
  $('#barB').value = scale ? Number(alternative) / scale : 0;
  const percentage = $('#percent');
  percentage.textContent = '';
  if (delta !== null) {
    const change = Number(delta);
    percentage.dataset.up = String(change > 0);
    if (!change) percentage.textContent = 'No change';
    else if (Number(baseline) > 0) {
      const amount = (Math.abs(change) * 100) / Number(baseline);
      const label =
        amount < 0.1 ? '<0.1' : amount.toLocaleString('en-US', { maximumFractionDigits: 1 });
      percentage.textContent = label + '% ' + (change < 0 ? 'lower' : 'higher');
    } else percentage.textContent = 'From zero';
  }
}

function usage() {
  const { stats, totalTokens, counts } = reprice(exampleCards);
  $('#provenance').textContent = sampleData ? 'Synthetic usage' : 'Local usage';
  $('#sourceName').textContent = names[active] + ' usage';
  $('#tokens').textContent = fmt(totalTokens) + ' tokens';
  $('#figures').textContent = [
    fmt(stats.used) + ' used',
    fmt(stats.ignored) + ' ignored',
    fmt(stats.duplicates) + ' duplicates',
    fmt(stats.unkeyed) + ' without ID',
  ].join(' · ');
  $('#note').textContent = notes[active];
  for (const key of buckets) $('#tokens-' + key).textContent = fmt(counts[key]);
  document
    .querySelectorAll('[data-source]')
    .forEach((el) =>
      el.setAttribute('aria-pressed', String(sampleData && el.dataset.source === active)),
    );
}

function render() {
  if (!reprice) return;
  report = null;
  cards = rates();
  $('#rateNote').textContent = rateLabels[rateSource];
  $('#report').disabled = true;
  $('#save').disabled = true;
  try {
    report = { ...reprice(cards), sampleData, rateSource };
    totals(report.totals);
    for (const { card, bucket } of report.missing)
      fields[bucket][card].setAttribute('aria-invalid', 'true');
    if (report.complete) notice('A blank rate means unknown. Enter 0 for a free category.', false);
    else
      notice(
        'Missing rates for ' +
          report.missing.map((m) => labels[m.bucket] + ' (' + m.card + ')').join(', ') +
          '.',
        true,
      );
    $('#report').disabled = false;
    $('#save').disabled = false;
  } catch (error) {
    totals();
    notice(error instanceof ReplayError ? error.message : 'Check the rate cards.', true);
  }
}

function load(source, text, synthetic) {
  const replay = prepareReplay(source, text);
  active = source;
  reprice = replay;
  sampleData = synthetic;
  usage();
  render();
}

function clearDialog() {
  pending++;
  $('#paste').value = '';
  $('#file').value = '';
  $('#failure').textContent = '';
  $('#apply').disabled = false;
  $('#apply').textContent = 'Compare usage';
  filled = false;
}

async function apply() {
  const id = ++pending;
  const file = $('#file').files[0];
  const source = $('#source').value;
  const synthetic = filled;
  $('#failure').textContent = '';
  $('#apply').disabled = true;
  $('#apply').textContent = 'Reading…';
  try {
    if (file && $('#paste').value.trim())
      throw new ReplayError('Use one input at a time. Clear the file or the text field.');
    if (file && file.size > maxBytes) throw new ReplayError('File exceeds the 8 MiB limit.');
    const text = file
      ? new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      : $('#paste').value;
    if (id !== pending || !dialog.open) return;
    load(source, text, synthetic);
    dialog.close();
    clearDialog();
  } catch (error) {
    if (id === pending)
      $('#failure').textContent =
        error instanceof ReplayError ? error.message : 'Unable to read the export. Use a UTF-8 file.';
  } finally {
    if (id === pending) {
      $('#apply').disabled = false;
      $('#apply').textContent = 'Compare usage';
    }
  }
}

function download(name, object) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(object, null, 2) + '\n'], { type: 'application/json' }),
  );
  a.download = name + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.querySelectorAll('[data-source]').forEach(
  (button) =>
    (button.onclick = () => {
      const source = button.dataset.source;
      load(source, examples[source], true);
    }),
);
$('#open').onclick = () => {
  clearDialog();
  $('#source').value = active;
  dialog.showModal();
};
dialog.onclose = clearDialog;
$('#cancel').onclick = () => dialog.close();
$('#apply').onclick = apply;
$('#fill').onclick = () => {
  clearDialog();
  $('#paste').value = examples[$('#source').value];
  filled = true;
};
for (const sel of ['#source', '#file', '#paste'])
  $(sel).oninput = () => {
    pending++;
    filled = false;
    $('#failure').textContent = '';
    $('#apply').disabled = false;
    $('#apply').textContent = 'Compare usage';
  };
$('#reset').onclick = () => setRates(exampleCards, 'example');
$('#import').onclick = () => $('#ratesFile').click();
$('#ratesFile').onchange = importRates;
$('#save').onclick = () => {
  if (report) download('rates', cards);
};
$('#report').onclick = () => {
  if (report) download('cost-replay', report);
};
makeTable();
setRates(exampleCards, 'example');
load('codex', examples.codex, true);
