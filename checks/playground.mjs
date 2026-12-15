import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';

const docs = fileURLToPath(new URL('../docs/', import.meta.url));
const { name } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const origin = 'https://sonnypyo.github.io/' + name + '/';
const live = process.argv.includes('--live');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const types = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', html: 'text/html' };
try {
  for (const width of [1280, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width >= 1000 ? 950 : 860 } });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 150));
    });
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (!url.startsWith(origin) || route.request().method() !== 'GET') {
        errors.push('Unexpected external request');
        return route.abort();
      }
      const path = resolve(docs, url.slice(origin.length) || 'index.html');
      const contentType = types[path.split('.').pop()];
      if (!contentType || !path.startsWith(resolve(docs) + sep)) {
        errors.push('Unexpected asset');
        return route.abort();
      }
      if (live) return route.continue();
      await route.fulfill({ contentType, body: await readFile(path) });
    });
    assert.equal((await page.goto(origin)).status(), 200);
    const overflow = async () =>
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Horizontal overflow at ' + width,
      );
    const screenshot = async () => {
      await overflow();
      if (process.env.SCREENSHOTS)
        await page.screenshot({
          path: resolve(process.env.SCREENSHOTS, name + '-' + width + (live ? '-live' : '') + '.png'),
          fullPage: true,
        });
    };
    const downloadJSON = async (sel) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
      return JSON.parse(await readFile(await download.path(), 'utf8'));
    };

    await page.locator('#baseline-input').waitFor();
    assert.equal(await page.innerText('#tokens'), '265,000 tokens');
    assert.equal(await page.innerText('#alternative'), '$0.4524');
    await screenshot();
    for (const [provider, expected] of Object.entries({
      claude: '$0.5735',
      gemini: '$0.5725',
      grok: '$0.66875',
      codex: '$0.624',
    })) {
      await page.click('[data-source=' + provider + ']');
      assert.equal(await page.innerText('#baseline'), expected);
      await overflow();
    }
    await page.fill('#alternative-input', '');
    assert.equal(await page.innerText('#alternative'), 'Unpriced');
    assert.equal((await downloadJSON('#report')).complete, false);
    await page.fill('#alternative-input', '2e9');
    assert.equal(await page.isDisabled('#report'), true);
    assert.equal(await page.isDisabled('#save'), true);
    await page.fill('#alternative-input', '0');
    const saved = await downloadJSON('#save');
    assert.equal(saved.alternative.input, '0');
    assert.equal(await page.innerText('#rateNote'), 'Edited sample rates');
    await page.click('#reset');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#import')]);
    await picker.setFiles({
      name: 'rates.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(saved)),
    });
    await page.getByText('Loaded rates', { exact: true }).waitFor();
    assert.equal(await page.inputValue('#alternative-input'), '0');
    await page.setInputFiles('#ratesFile', {
      name: 'invalid.json',
      mimeType: 'application/json',
      buffer: Buffer.from('PRIVATE-RATES'),
    });
    await page.getByText(/Rates unchanged/).waitFor();
    assert.doesNotMatch(await page.innerText('#notice'), /PRIVATE/);
    assert.equal(await page.inputValue('#alternative-input'), '0');
    await page.click('#reset');
    await page.click('#open');
    await page.click('#apply');
    assert.match(await page.innerText('#failure'), /export/);
    await page.selectOption('#source', 'gemini');
    const snapshot = {
      replay_id: 'PRIVATE-REPLAY',
      session_id: 'PRIVATE-A',
      stats: { models: { x: { tokens: { prompt: 1, candidates: 2 } } } },
    };
    await page.fill('#paste', JSON.stringify([snapshot, { ...snapshot, session_id: 'PRIVATE-B' }]));
    await page.click('#apply');
    assert.match(await page.innerText('#failure'), /conflicting/);
    assert.doesNotMatch(await page.innerText('#failure'), /PRIVATE/);
    assert.equal(await page.innerText('#tokens'), '265,000 tokens');
    await page.selectOption('#source', 'grok');
    await page.click('#fill');
    await page.click('#apply');
    assert.match(await page.innerText('#figures'), /1 duplicates/);
    await page.click('#open');
    await page.selectOption('#source', 'codex');
    await page.fill('#paste', 'PRIVATE ERROR');
    await page.click('#apply');
    assert.doesNotMatch(await page.innerText('#failure'), /PRIVATE/);
    await page.fill('#paste', '');
    const local = {
      type: 'turn.completed',
      usage: { input_tokens: 1000000, output_tokens: 0 },
      replay_id: 'PRIVATE-ID',
      message: 'PRIVATE-DATA',
    };
    await page.setInputFiles('#file', {
      name: 'PRIVATE.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(local)),
    });
    await page.click('#apply');
    await page.locator('#dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.innerText('#baseline'), '$2.50');
    assert.equal(await page.innerText('#provenance'), 'Local usage');
    const report = await downloadJSON('#report');
    assert.equal(report.sampleData, false);
    assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
    await page.click('#open');
    assert.equal(await page.inputValue('#paste'), '');
    assert.equal(await page.inputValue('#file'), '');
    await page.keyboard.press('Escape');
    await page.fill('#baseline-input', '0');
    assert.equal(await page.innerText('#percent'), 'From zero');
    await page.fill('#alternative-input', '999999999999.999999');
    await overflow();
    await page.click('#reset');
    await page.click('[data-source=codex]');
    assert.equal((await downloadJSON('#report')).sampleData, true);
    await overflow();
    assert.deepEqual(errors, []);
    console.log('PASS', name, width, live ? 'live' : 'local');
    await page.close();
  }
} finally {
  await browser.close();
}
