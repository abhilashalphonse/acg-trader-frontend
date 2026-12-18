import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import process from 'node:process';
import { mkdirSync } from 'node:fs';
import { STUDIES } from '../../src/utils/studyCatalog.js';

const output = process.env.CHART_QA_OUTPUT || 'tests/ui/artifacts';
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const click = name => page.getByRole('button', { name, exact: true }).click();
  await page.goto((process.env.CHART_QA_URL || 'http://127.0.0.1:5174/tests/fixtures/chart-tools.html') + '?studies');
  await page.waitForSelector('.fixture-chart canvas');
  assert.equal(await page.locator('.acg-indicator-row').count(), 31);
  await click('ICT / SMC');
  assert.equal(await page.locator('.acg-indicator-row').count(), 7);
  for (const name of ['Market Structure', 'Fair Value Gaps', 'Order Blocks']) await click('Add ' + name);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => window.chartToolsQA.indicators.length === 5);
  await page.waitForTimeout(450);
  await page.screenshot({ path: output + '/structure.png' });
  await click('On chart');
  await click('Edit FVG');
  await page.getByLabel('Minimum gap in ticks').fill('0');
  await click('Apply');
  await page.getByRole('alert').waitFor();
  await page.getByLabel('Minimum gap in ticks').fill('4');
  await page.getByLabel('Show zones').selectOption('all');
  await click('Apply');
  assert.equal(await page.evaluate(() => window.chartToolsQA.indicators.find(x => x.id === 'fvg').settings.minTicks), 4);
  for (const label of ['BOS / CHoCH', 'FVG', 'OB', 'EMA', 'RSI']) await click('Remove ' + label);
  await click('Library');
  await click('All');
  const search = page.getByLabel('Search indicators');
  for (const study of STUDIES) {
    await search.fill(study.title);
    await click('Add ' + study.title);
    await click('On chart');
    await click('Edit ' + study.name);
    await click('Style');
    await click('Inputs');
    await click('Apply');
    await click('Hide ' + study.name);
    await click('Show ' + study.name);
    await click('Remove ' + study.name);
    await click('Library');
    assert.deepEqual(errors, [], study.name);
  }
  for (const name of ['Supertrend', 'EMA Ribbon', 'Directional Movement Index', 'Stochastic RSI']) {
    await search.fill(name);
    await click('Add ' + name);
  }
  await search.fill('');
  await click('On chart');
  await page.evaluate(() => {
    const { lastCandle, pushCandle } = window.chartToolsQA;
    pushCandle({ ...lastCandle, time: lastCandle.time + 60 });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: output + '/trend.png' });
  await page.setViewportSize({ width: 360, height: 820 });
  await click('Library');
  await click('ICT / SMC');
  await page.evaluate(() => window.scrollTo(0, 0));
  const legend = page.getByRole('button', { name: 'Toggle indicator legend' });
  assert.equal(await legend.getAttribute('aria-expanded'), 'false');
  await legend.click();
  assert.equal(await legend.getAttribute('aria-expanded'), 'true');
  await legend.click();
  await page.screenshot({ path: output + '/mobile.png' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  console.log('All 22 additions passed desktop controls and narrow layout checks.');
} finally {
  await browser.close();
}
