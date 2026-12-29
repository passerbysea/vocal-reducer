// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { open, exported, load, waitUntil } from './harness.mjs';
import { toneFile } from './audio-fixture.mjs';

const site = 'https://passerbysea.github.io/vocal-reducer/';
const file = new URL('../index.html', import.meta.url);

test('hosted app offers the exact standalone HTML and never sends local audio', async t => {
  const html = await readFile(file);
  const requests = [];
  // Downloads may bypass page-level route interception. Serve the actual
  // HTML from a loopback-only project path, including the download request.
  const server = createServer((req, res) => {
    requests.push([req.method, req.url]);
    if (!['/vocal-reducer/', '/vocal-reducer/index.html'].includes(req.url)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const local = 'http://127.0.0.1:' + server.address().port + '/vocal-reducer/';
  const blocked = [];
  const p = await open(t, route => {
    if (route.request().url().startsWith(local)) return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  assert.equal(await p.isVisible('#offline'), false);
  await p.goto(local);
  assert.equal(await p.isVisible('#offline'), true);
  assert.equal(await p.isVisible('#player'), false);
  assert.equal(await p.isChecked('#online'), false);
  assert.equal(await p.getAttribute('link[rel=canonical]', 'href'), site);
  assert.equal(await p.getAttribute('meta[property="og:url"]', 'content'), site);
  await load(p, toneFile('local-stereo.wav'));
  await p.evaluate(() => { location.hash = 'try'; });
  assert.equal(await p.textContent('#fileName'), 'local-stereo.wav');
  assert.deepEqual(requests, [['GET', '/vocal-reducer/']]);
  const saved = await exported(p, '#offline');
  assert.equal(saved.name, 'index.html');
  assert.ok(saved.bytes.equals(html));
  assert.equal(await p.textContent('#fileName'), 'local-stereo.wav');
  assert.deepEqual(blocked, []);
  assert.deepEqual(requests, [['GET', '/vocal-reducer/'], ['GET', '/vocal-reducer/index.html']]);
});

test('the try link prepares a 12-second example without autoplay or network access', async t => {
  const p = await open(t);
  await p.goto(file.href + '#try');
  await p.reload();
  await p.waitForSelector('#player');
  assert.equal(await p.isChecked('#online'), false);
  assert.equal(await p.getAttribute('#playBtn', 'aria-label'), '播放');
  assert.equal(await p.inputValue('#seek'), '0');
  assert.equal(await p.textContent('#total'), '0:12');
  assert.equal(await p.inputValue('#vocal'), '20');
  assert.equal(await p.getAttribute('#presetKaraoke', 'aria-pressed'), 'true');
  await p.click('#playBtn');
  await waitUntil(p, () => document.querySelector('#seek').valueAsNumber > 100);
  await p.click('#compare');
  assert.equal(await p.getAttribute('#compare', 'aria-pressed'), 'true');
  await p.click('#compare');
  assert.equal(await p.inputValue('#vocal'), '20');
  await p.click('#playBtn');
});
