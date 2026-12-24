// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toneFile } from './audio-fixture.mjs';
import { inspectWav } from './inspect.mjs';
import { open, load, waitUntil, exported } from './harness.mjs';

const cors = { 'access-control-allow-origin': '*' };
const meting = 'https://met.liiiu.cn/meting/api?server=netease&type=';
function hit(i) {
  return { title: '<i>title ' + i, author: 'Composer',
    url: meting + 'url&id=' + i, lrc: meting + 'lrc&id=' + i };
}

test('opt-in search sends only the keyword, treats titles as text and paginates locally', async t => {
  const requests = [];
  const p = await open(t, async route => {
    const r = route.request();
    requests.push({ url: r.url(), method: r.method(), referrer: r.headers().referer, body: r.postData() });
    const data = Array.from({ length: 12 }, (_, i) => hit(i + 1));
    data.push({ ...hit(99), url: 'https://example.invalid/file?id=99' });
    if (r.url().includes('type=lrc')) {
      return route.fulfill({ headers: cors, contentType: 'text/plain', body: '[00:00.00]Lyrics' });
    }
    return route.fulfill({ headers: cors, json: data });
  });
  await load(p, toneFile('local-only-name.wav'));
  await p.check('#online');
  assert.deepEqual(requests, []);
  await p.fill('#searchInput', 'A & B');
  await p.click('#searchBtn');
  await p.waitForSelector('.track');
  assert.equal(await p.locator('.track').count(), 10);
  assert.equal(await p.locator('.track i').count(), 0);
  assert.equal(await p.locator('.track a').first().getAttribute('href'), 'https://music.163.com/#/song?id=1');
  await p.click('#nextBtn');
  assert.equal(await p.locator('.track').count(), 2);
  assert.ok(await p.isDisabled('#nextBtn'));
  assert.deepEqual(requests, [{ url: meting + 'search&id=A+%26+B', method: 'GET', referrer: undefined, body: null }]);
  await p.locator('.track button').first().click();
  await p.waitForSelector('.lyric-line');
  assert.equal(await p.textContent('.lyric-line'), 'Lyrics');
  assert.equal(requests[1].url, meting + 'lrc&id=11');
  await p.uncheck('#online');
  assert.equal(await p.inputValue('#searchInput'), '');
  assert.equal(await p.locator('.track').count(), 0);
  assert.equal(await p.textContent('#fileName'), 'local-only-name.wav');
});

test('closing search cancels stale responses; failed requests do not block local work', async t => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let received = false;
  const p = await open(t, async route => {
    if (route.request().url().endsWith('id=slow')) {
      received = true;
      await held;
      return route.fulfill({ headers: cors, json: [hit(1)] }).catch(() => {});
    }
    return route.fulfill({ headers: cors, status: 503, body: 'Unavailable' });
  });
  await p.check('#online');
  await p.fill('#searchInput', 'slow');
  await Promise.all([p.waitForRequest(/id=slow/), p.click('#searchBtn')]);
  await p.uncheck('#online');
  release();
  assert.ok(received);
  await p.check('#online');
  await p.fill('#searchInput', 'next');
  await p.click('#searchBtn');
  await waitUntil(p, () => document.querySelector('#searchStatus').textContent.includes('503'));
  assert.equal(await p.locator('.track').count(), 0);
  await p.click('#demo');
  assert.ok(await p.isEnabled('#exportBtn'));
});

test('Commons loads audio only on demand and rejects non-Wikimedia file URLs', async t => {
  const audioUrl = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/demo.wav';
  const seen = [];
  const p = await open(t, async route => {
    const url = route.request().url();
    seen.push(url);
    if (url === audioUrl) return route.fulfill({ headers: cors, contentType: 'audio/wav', body: toneFile().buffer });
    const file = { title: 'File:demo.wav', pageid: 25, imageinfo: [{ url: audioUrl, size: 1234,
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' },
        Artist: { value: '<a href="https://example.invalid">Test Artist</a>' } } }] };
    const bad = { ...file, pageid: 26, imageinfo: [{ url: 'https://example.invalid/demo.wav' }] };
    return route.fulfill({ headers: cors, json: { query: { pages: [bad, file] } } });
  });
  await p.check('#online');
  await p.selectOption('#engine', 'commons');
  await p.fill('#searchInput', 'Bach');
  await p.press('#searchInput', 'Enter');
  await p.waitForSelector('.track');
  assert.equal(await p.locator('.track').count(), 1);
  assert.equal(seen.length, 1);
  assert.match(await p.textContent('.track'), /Test Artist.*CC BY-SA 4\.0/);
  await p.click('.track button');
  await p.waitForSelector('#player');
  assert.equal(await p.textContent('#fileName'), 'demo.wav');
  assert.equal(seen[1], audioUrl);
  assert.equal(seen.length, 2);
  await p.uncheck('#online');
  assert.match(await p.textContent('#trackOrigin'), /Test Artist.*CC BY-SA 4\.0/);
  assert.equal(await p.locator('#trackOrigin a').getAttribute('href'), 'https://commons.wikimedia.org/?curid=25');
  await p.click('#demo');
  assert.equal(await p.isVisible('#trackOrigin'), false);
});

test('Apple searches only open the encoded official site URL and never load remote scripts', async t => {
  const requests = [];
  const p = await open(t, async route => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/plain', body: 'test' });
  });
  await p.check('#online');
  await p.selectOption('#engine', 'apple');
  await p.fill('#searchInput', 'A+B & C');
  const [popup] = await Promise.all([p.waitForEvent('popup'), p.click('#searchBtn')]);
  const expected = 'https://music.apple.com/cn/search?term=A%2BB+%26+C';
  // Some Chromium versions report the initial empty window before the navigation.
  await popup.waitForURL(expected, { waitUntil: 'domcontentloaded' });
  assert.equal(popup.url(), expected);
  assert.equal(await popup.evaluate(() => window.opener === null), true);
  await popup.close();
  assert.equal(await p.locator('script[src]').count(), 0);
  assert.ok(requests.every(value => new URL(value).origin === 'https://music.apple.com'));
});

const ov = 'https://api.openverse.org/v1/audio/';
const wikiAudio = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/recording.ogg';
const preview = 'https://cdn.freesound.org/previews/123/1234_5678-hq.mp3';
const song = {
  title: 'Open recording', creator: 'A <b>band</b>', source: 'wikimedia_audio',
  foreign_landing_url: 'https://commons.wikimedia.org/wiki/File:recording.ogg',
  license: 'by-sa', license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
  duration: 181500, url: wikiAudio
};
const fsSong = {
  ...song, title: 'Second', source: 'freesound', foreign_landing_url: 'https://freesound.org/people/person/sounds/1234/',
  url: preview, license: 'cc0', license_version: '1.0', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/'
};

async function choose(p, source, mode) {
  await p.check('#online');
  await p.selectOption('#engine', source);
  if (mode) await p.selectOption('#customMode', mode);
}

async function submit(p, value, term) {
  if (value) await p.fill('#customUrl', value);
  if (term) await p.fill('#searchInput', term);
  await p.click('#searchBtn');
  await waitUntil(p, () => !document.querySelector('#searchBtn').disabled);
}

test('Openverse limits, credits, selective fetch and offline export', async t => {
  const calls = [];
  const p = await open(t, route => {
    const u = route.request().url();
    calls.push(u);
    if (u === wikiAudio || u === preview) return route.fulfill({ headers: cors, body: toneFile().buffer });
    return route.fulfill({ headers: cors, json: { results: [song, fsSong] } });
  });
  await load(p, toneFile('personal-file.wav'));
  await choose(p, 'openverse');
  assert.deepEqual(calls, []);
  assert.match(await p.innerText('#engineHint'), /Openverse.*背书/);
  await submit(p, null, '雪 & Music+');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].split('?')[0], ov);
  assert.deepEqual(Object.fromEntries(new URL(calls[0]).searchParams), {
    q: '雪 & Music+', license: 'cc0,by,by-sa', page_size: '20', source: 'wikimedia_audio,freesound', length: 'medium,long'
  });
  assert.equal(await p.locator('.track b').count(), 0);
  assert.match(await p.innerText('#searchList'), /CC BY-SA 4\.0 · 3:01/);
  assert.match(await p.innerText('#searchList'), /Freesound 预览音频 · CC0/);
  await p.locator('.load').last().click();
  await waitUntil(p, () => document.querySelector('#fileName').textContent === 'Second');
  assert.match(await p.innerText('#trackOrigin'), /Freesound/);
  await p.locator('.load').first().click();
  await waitUntil(p, () => document.querySelector('#fileName').textContent === 'Open recording');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'playBtn');
  assert.doesNotMatch(await p.innerText('#trackOrigin'), /3:01/);
  await p.uncheck('#online');
  assert.equal(await p.getAttribute('#trackOrigin a', 'href'), song.foreign_landing_url);
  const credit = await exported(p, '#trackOrigin button');
  assert.equal(credit.name, 'Open recording_vocal.txt');
  for (const text of [song.title, song.creator, song.foreign_landing_url, song.license_url, '相同方式共享']) {
    assert.ok(credit.bytes.toString().includes(text));
  }
  await p.click('#presetKaraoke');
  const wav = inspectWav((await exported(p)).bytes);
  assert.equal(wav.frames, wav.rate);
  assert.deepEqual(calls.slice(1), [preview, wikiAudio]);
  await p.click('#demo');
  assert.equal(await p.isVisible('#trackOrigin'), false);
});

test('unverified downloads are link-only and unsafe search data is ignored', async t => {
  const p = await open(t, route => route.fulfill({ headers: cors, json: { results: [
    null, { ...song, license: 'by-nd' }, { ...song, license: 'by-nc' }, { ...song, mature: true },
    { ...song, foreign_landing_url: 'javascript:void(0)' },
    { ...song, foreign_landing_url: 'https://commons.wikimedia.org.example.invalid/redirect' },
    { ...song, title: 'from outside', url: 'https://example.invalid/recording.ogg' },
    { ...song, title: 'wrong file', url: 'blob:' + wikiAudio },
    { ...song, title: 'huge', filesize: 64 * 1024 * 1024 + 1 },
    { ...song, title: 'different license', license_url: 'https://creativecommons.org/licenses/by-nd/4.0/' },
    { ...fsSong, url: 'https://cdn.freesound.org/other/track.mp3' },
    { ...song, title: 'stream', source: 'jamendo', url: 'https://prod-1.storage.jamendo.com/?trackid=123',
      foreign_landing_url: 'https://www.jamendo.com/track/123' }
  ] } }));
  await choose(p, 'openverse');
  await p.selectOption('#ovScope', 'catalog');
  await submit(p, null, 'recordings');
  assert.equal(await p.locator('.track').count(), 6);
  assert.equal(await p.locator('.track a').count(), 6);
  assert.equal(await p.locator('.load').count(), 0);
  assert.match(await p.innerText('#searchList'), /64 MiB/);
  assert.match(await p.innerText('#searchList'), /Jamendo.*\n.*下载权限/);
  assert.equal(await p.locator('a[href^="javascript:"]').count(), 0);
});

test('Commons exact-name example works independently of keyword search and does not auto-retry', async t => {
  const urls = [];
  const p = await open(t, route => {
    const url = new URL(route.request().url());
    urls.push(url);
    if (url.searchParams.has('generator')) return route.fulfill({ headers: cors, json: { error: { code: 'busy' } } });
    return route.fulfill({ headers: cors, json: { query: { pages: ['CC BY 4.0', 'CC BY-ND 3.0', ''].map((value, i) =>
      ({ title: 'File:Song ' + i, pageid: 20 + i, imageinfo: [{ url: wikiAudio,
        extmetadata: { LicenseShortName: { value } } }] })) } } });
  });
  await choose(p, 'commons');
  await submit(p, null, 'test');
  assert.match(await p.innerText('#searchStatus'), /繁忙/);
  assert.equal(urls.length, 1);
  await p.click('#exampleSearch');
  await p.waitForSelector('.track');
  assert.equal(urls.length, 2);
  assert.match(urls[1].searchParams.get('titles'), /^File:.*Fixing My Brain/);
  assert.equal(await p.locator('.track').count(), 3);
  assert.equal(await p.locator('.load').count(), 1);
});

const library = 'https://music.example.test:8443/album/';

test('direct links require explicit submission, omit credentials, keep query strings out of labels', async t => {
  const seen = [];
  const p = await open(t, route => {
    const request = route.request();
    seen.push([request.url(), request.headers().referer, request.headers().cookie, request.method()]);
    return route.fulfill({ headers: cors, body: toneFile().buffer });
  });
  await p.context().addCookies([{ name: 'private', value: 'not-shared', url: library, sameSite: 'None', secure: true }]);
  await choose(p, 'custom', 'direct');
  const link = library + '%E9%9B%AA%20Song.wav?temporary=example';
  await p.fill('#customUrl', link);
  assert.deepEqual(seen, []);
  await p.press('#customUrl', 'Enter');
  await p.waitForSelector('#player');
  assert.equal(await p.innerText('#fileName'), '雪 Song.wav');
  assert.match(await p.innerText('#trackOrigin'), /music.example.test:8443/);
  assert.equal(await p.locator('#trackOrigin a, #trackOrigin button').count(), 0);
  assert.ok(!(await p.innerText('body')).includes('temporary'));
  assert.deepEqual(seen, [[link, undefined, undefined, 'GET']]);
  await p.uncheck('#online');
  assert.equal(await p.inputValue('#customUrl'), '');
  assert.equal((await exported(p)).name, '雪 Song_vocal.wav');
  await p.reload();
  assert.equal(await p.isChecked('#online'), false);
  assert.equal(await p.inputValue('#customUrl'), '');
});

test('JSON list is filtered locally, keeps relative URLs and rejects off-origin and malformed items', async t => {
  const requests = [];
  const p = await open(t, route => {
    const url = route.request().url();
    requests.push(url);
    if (url.endsWith('.wav')) return route.fulfill({ headers: cors, body: toneFile().buffer });
    const rows = Array.from({ length: 12 }, (_, i) => ({ title: '歌 ' + i, artist: 'Band ' + i, url: 'audio/' + i + '.wav' }));
    return route.fulfill({ headers: cors, json: [
      ...rows, null, {}, '', '//other.example.test/test.wav', 'https://music.example.test/track.wav',
      'http://127.0.0.1/song', 'data:audio/ogg;base64,YWJj', 'https://name@music.example.test:8443/test.wav',
      { url: '/valid.wav', title: '<img src=x>', artist: '歌手' }
    ] });
  });
  await choose(p, 'custom', 'list');
  await submit(p, library + 'list.json');
  assert.equal(await p.locator('.track').count(), 10);
  assert.match(await p.textContent('#searchStatus'), /13 条.*跳过 8/);
  await p.click('#nextBtn');
  assert.equal(await p.locator('.track').count(), 3);
  assert.equal(await p.locator('.track img').count(), 0);
  await p.fill('#filterList', 'bAnd 11');
  assert.equal(await p.locator('.track').count(), 1);
  assert.equal(await p.isVisible('#pager'), false);
  assert.deepEqual(requests, [library + 'list.json']);
  await p.click('.track .load');
  await p.waitForSelector('#player');
  assert.equal(await p.innerText('#fileName'), '歌 11');
  assert.deepEqual(requests, [library + 'list.json', library + 'audio/11.wav']);
  await p.fill('#customUrl', library + 'new.json');
  assert.equal(await p.locator('.track').count(), 0);
  assert.equal(await p.isVisible('#filterList'), false);
  assert.equal(await p.inputValue('#filterList'), '');
  assert.equal(await p.innerText('#fileName'), '歌 11');
});

test('UTF-8 M3U handles EXTINF and comments, rejects HLS manifests', async t => {
  const seen = [];
  const p = await open(t, route => {
    const url = route.request().url();
    seen.push(url);
    if (url.endsWith('.wav')) return route.fulfill({ headers: cors, body: toneFile().buffer });
    const body = url.endsWith('live.m3u8') ? '#EXTM3U\n#EXT-X-TARGETDURATION:10\nsegment.ts' :
      '\uFEFF#EXTM3U\r\n#EXTINF:60,我的歌, 1\r\n# comment\r\n../first song.wav\r\nsecond.wav\nhttps://other.invalid/third.wav';
    return route.fulfill({ headers: cors, contentType: 'text/plain', body });
  });
  await choose(p, 'custom', 'list');
  await submit(p, library + 'music.m3u');
  assert.deepEqual(await p.locator('.track strong').allTextContents(), ['我的歌, 1', 'second.wav']);
  await p.locator('.load').first().click();
  await p.waitForSelector('#player');
  assert.equal(seen[1], 'https://music.example.test:8443/first%20song.wav');
  await submit(p, library + 'live.m3u8');
  assert.match(await p.textContent('#searchStatus'), /HLS/);
  assert.equal(await p.locator('.track').count(), 0);
  assert.equal(await p.innerText('#fileName'), '我的歌, 1');
  assert.equal(seen.length, 3);
});

test('custom search encodes q once, preserves server options and never shares queries with other sources', async t => {
  const seen = [];
  const p = await open(t, route => {
    seen.push(route.request().url());
    return route.fulfill({ headers: cors, json: { tracks: ['../music/test.wav'] } });
  });
  await choose(p, 'custom', 'api');
  await submit(p, library + 'search?type=folk&q=old', 'A+B & 歌');
  assert.deepEqual(seen, [library + 'search?type=folk&q=A%2BB+%26+%E6%AD%8C']);
  assert.equal(await p.innerText('.track strong'), 'test.wav');
  assert.equal(await p.isVisible('#filterList'), false);
  await p.selectOption('#engine', 'openverse');
  assert.equal(await p.inputValue('#searchInput'), '');
  assert.equal(await p.inputValue('#customUrl'), '');
  assert.equal(await p.locator('.track').count(), 0);
  assert.equal(seen.length, 1);
});

test('untrusted protocols and embedded credentials are rejected before any request', async t => {
  const p = await open(t);
  await choose(p, 'custom');
  for (const value of ['file:///audio.wav', 'data:audio/wav,abc', 'javascript:alert(1)', 'blob:https://example.test/id',
    'http://music.example.test/file.wav', 'https://anyone:pw@music.example.test/file.wav', 'http://localhost.example.test/']) {
    await submit(p, value);
    assert.match(await p.textContent('#searchStatus'), /HTTPS/);
  }
});

test('failed and oversized imports keep the last track playable and recover on retry', async t => {
  const p = await open(t, route => {
    const url = route.request().url();
    if (url.endsWith('/busy')) return route.fulfill({ headers: cors, status: 429 });
    if (url.endsWith('/blocked')) return route.abort('failed');
    if (url.endsWith('/large.json')) return route.fulfill({ headers: cors, body: 'x'.repeat(1024 * 1024 + 1) });
    if (url.endsWith('/bad.json')) return route.fulfill({ headers: cors, body: '[ not-json' });
    return route.fulfill({ headers: cors, body: toneFile().buffer });
  });
  await load(p);
  await choose(p, 'custom', 'list');
  for (const [path, message] of [['large.json', /过大/], ['bad.json', /JSON/], ['busy', /频繁/]]) {
    await submit(p, library + path);
    assert.match(await p.innerText('#searchStatus'), message);
  }
  await p.selectOption('#customMode', 'direct');
  await submit(p, library + 'blocked');
  assert.match(await p.innerText('#searchStatus'), /跨域/);
  assert.equal(await p.innerText('#fileName'), 'tone.wav');
  assert.ok(await p.isEnabled('#playBtn'));
  await submit(p, library + 'recovered.wav');
  assert.equal(await p.innerText('#fileName'), 'recovered.wav');
});

test('turning off access aborts an audio import without replacing the current track', async t => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const p = await open(t, async route => {
    await held;
    return route.fulfill({ headers: cors, body: toneFile().buffer }).catch(() => {});
  });
  await load(p);
  await choose(p, 'custom');
  await p.fill('#customUrl', library + 'pending.wav');
  await Promise.all([p.waitForRequest(/pending\.wav/), p.click('#searchBtn')]);
  await p.uncheck('#online');
  release();
  await waitUntil(p, () => !document.querySelector('#exportBtn').disabled);
  assert.equal((await exported(p)).name, 'tone_vocal.wav');
  assert.equal(await p.textContent('#searchStatus'), '');
  assert.equal(await p.inputValue('#customUrl'), '');
  assert.equal(await p.innerText('#fileName'), 'tone.wav');
});

test('bounded lists, malformed responses and phone layouts', async t => {
  const p = await open(t, route => {
    const url = route.request().url();
    if (url.endsWith('bad')) return route.fulfill({ headers: cors, body: 'Login required' });
    if (url.endsWith('long.json')) return route.fulfill({ headers: cors, json: Array(1003).fill('song.wav') });
    return route.fulfill({ headers: cors, body: '#EXTM3U\n' + 'song.wav\n'.repeat(1003) });
  });
  await p.setViewportSize({ width: 320, height: 720 });
  await choose(p, 'custom', 'list');
  await p.click('#customHelp summary');
  for (const file of ['long.json', 'long.m3u']) {
    await submit(p, library + file);
    assert.match(await p.innerText('#searchStatus'), /1000 条.*跳过 3/);
    assert.equal(await p.innerText('#pageInfo'), '1 / 100');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await submit(p, library + 'bad');
  assert.match(await p.innerText('#searchStatus'), /JSON.*M3U/);
  assert.equal(await p.locator('.track').count(), 0);
  for (const source of ['custom', 'openverse', 'commons', 'netease', 'apple']) {
    await choose(p, source, source === 'custom' ? 'api' : undefined);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test('a local selection cancels a pending import and clears the loading message', async t => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const p = await open(t, async route => {
    await held;
    return route.fulfill({ headers: cors, body: toneFile().buffer }).catch(() => {});
  });
  await choose(p, 'custom');
  await p.fill('#customUrl', library + 'waiting.wav');
  await Promise.all([p.waitForRequest(/waiting\.wav/), p.click('#searchBtn')]);
  await load(p, toneFile('local.wav'));
  release();
  assert.match(await p.innerText('#searchStatus'), /已取消/);
  assert.equal(await p.isVisible('#trackOrigin'), false);
  assert.equal((await exported(p)).name, 'local_vocal.wav');
});
