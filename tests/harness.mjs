// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before } from 'node:test';
import { chromium, firefox, webkit } from 'playwright';
import { toneFile } from './audio-fixture.mjs';

let browser;
const engine = process.env.BROWSER || 'chromium';
const url = new URL('../index.html', import.meta.url).href;
before(async () => {
  browser = await ({ chromium, firefox, webkit })[engine].launch({
    channel: process.env.BROWSER_CHANNEL || undefined
  });
  console.log(engine, browser.version());
});
after(() => browser?.close());

export async function open(t, respond) {
  const page = await browser.newPage({ acceptDownloads: true });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', async dialog => { errors.push(dialog.message()); await dialog.dismiss(); });
  // Even online tests must work offline and never send a real query.
  await page.context().route(/^https?:/, async route => {
    if (respond) return respond(route);
    errors.push('Unexpected network request ' + route.request().url());
    await route.abort();
  });
  t.after(async () => {
    await page.context().close();
    assert.deepEqual(errors, []);
  });
  await page.goto(url);
  return page;
}

// Older Firefox drivers implement waitForFunction with a new page-side eval
// on each retry. Poll from the test runner without changing the app's CSP.
export async function waitUntil(page, check, arg) {
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    if (await page.evaluate(check, arg)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.fail('Timeout waiting for ' + check.toString());
}

export async function load(page, file = toneFile()) {
  await page.setInputFiles('#fileInput', file);
  await waitUntil(page, name => document.querySelector('#fileName').textContent === name &&
    !document.querySelector('#playBtn').disabled, file.name);
}

export async function slider(page, selector, value) {
  await page.locator(selector).evaluate((node, n) => {
    node.value = n;
    for (const type of ['input', 'change']) node.dispatchEvent(new Event(type, { bubbles: true }));
  }, value);
}

export async function exported(page, selector = '#exportBtn') {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  assert.equal(await download.failure(), null);
  const bytes = await readFile(await download.path());
  return { name: download.suggestedFilename(), bytes };
}
