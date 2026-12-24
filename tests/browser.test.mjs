// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toneFile } from './audio-fixture.mjs';
import { inspectMp3, inspectWav, inspectZip, near } from './inspect.mjs';
import { open, load, waitUntil, slider, exported } from './harness.mjs';

test('cold start, demo and controls are offline and fit a narrow phone', async t => {
  const p = await open(t);
  assert.equal(await p.isChecked('#online'), false);
  assert.equal(await p.isVisible('#player'), false);
  await p.click('#demo');
  assert.equal(await p.inputValue('#vocal'), '25');
  assert.equal(await p.locator('.presets [aria-pressed=true]').count(), 0);
  await p.click('#presetKaraoke');
  assert.equal(await p.inputValue('#vocal'), '20');
  await p.setInputFiles('#batchInput', [toneFile('音乐'.repeat(48) + '.wav')]);
  await p.check('#online');
  for (const width of [320, 375, 768, 1280]) {
    await p.setViewportSize({ width, height: 740 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await p.uncheck('#online');
  await p.click('#licenseBtn');
  assert.match(await p.textContent('#licenseDialog'), /GNU LESSER GENERAL PUBLIC LICENSE/);
  await p.click('#closeLicense');
});

test('playback, seeking, repeated LRC timestamps, compare and natural end', async t => {
  const p = await open(t);
  await p.click('#demo');
  await p.setInputFiles('#lrcInput', { name: 'song.lrc', mimeType: 'text/plain',
    buffer: Buffer.from('[00:00.10][00:04.30]First\n[00:03.0]Second\n[00:05]\n[00:06.15]<b>text') });
  await p.waitForSelector('.lyric-line');
  assert.equal(await p.locator('.lyric-line').count(), 4);
  assert.equal(await p.locator('.lyric-line b').count(), 0);
  await slider(p, '#seek', 3200);
  assert.equal(await p.textContent('.lyric-line.active'), 'Second');
  await slider(p, '#seek', 4800);
  assert.equal(await p.textContent('.lyric-line.active'), 'First');
  await p.click('#playBtn');
  await waitUntil(p, () => document.querySelector('#seek').valueAsNumber > 4900);
  await p.click('#playBtn');
  await p.click('#compare');
  assert.ok(await p.isDisabled('#exportBtn'));
  await p.click('#compare');
  assert.equal(await p.inputValue('#vocal'), '25');
  await slider(p, '#seek', 11700);
  await p.click('#playBtn');
  await waitUntil(p, () => document.querySelector('#seek').valueAsNumber === 0);
  assert.equal(await p.locator('.lyric-line.active').count(), 0);
  await p.click('#clearLrc');
  assert.equal(await p.isVisible('#lyricBox'), false);
});

test('0 Hz removes center and preserves the stereo difference, WAV header and filename', async t => {
  const p = await open(t);
  await load(p, toneFile('左右.练习.wav', {
    signal: (s, c) => 0.3 * Math.sin(2 * Math.PI * 1000 * s) + (c ? -0.1 : 0.1) * Math.sin(2 * Math.PI * 880 * s)
  }));
  await p.click('#presetOff');
  await slider(p, '#bass', 0);
  const { bytes, name } = await exported(p);
  assert.equal(name, '左右.练习_vocal.wav');
  const wav = inspectWav(bytes);
  near(wav.frames / wav.rate, 1, 0.001);
  for (const c of [0, 1]) {
    near(wav.level(1000, c), 0, 0.0002);
    near(wav.level(880, c), 0.1, 0.0003);
  }
  for (let i = 44; i < bytes.length; i += 1000) {
    assert.ok(Math.abs(bytes.readInt16LE(i) + bytes.readInt16LE(i + 2)) <= 1);
  }
});

test('bass preservation has a non-boosting 200 Hz cutoff; 100% restores original and gain', async t => {
  const p = await open(t);
  const freqs = [50, 200, 2000];
  await load(p, toneFile('bass.wav', {
    signal: s => freqs.reduce((sum, f) => sum + 0.25 * Math.sin(2 * Math.PI * f * s), 0)
  }));
  assert.match(await p.textContent('#warn'), /完全相同/);
  await p.click('#presetOff');
  const filtered = inspectWav((await exported(p)).bytes);
  near(filtered.level(50), 0.25, 0.004);
  near(filtered.level(200), 0.25 * Math.SQRT1_2, 0.003);
  near(filtered.level(2000), 0, 0.004);
  await slider(p, '#gain', 180);
  await p.click('#presetOriginal');
  assert.equal(await p.inputValue('#gain'), '100');
  const dry = inspectWav((await exported(p)).bytes);
  for (const f of freqs) near(dry.level(f), 0.25, 0.001);
});

test('MP3 stereo channels, bitrate and duration survive encode and decode', async t => {
  const p = await open(t);
  await load(p, toneFile('stereo.wav', { rate: 48000 }));
  await p.click('#presetOriginal');
  await p.check('#fmtMp3');
  const { name, bytes } = await exported(p);
  assert.equal(name, 'stereo_vocal.mp3');
  await inspectMp3(p, bytes);
  // Transferring the render buffer to a Worker must not detach the input.
  await p.check('input[name=fmt][value=wav]');
  near(inspectWav((await exported(p)).bytes).level(440), 0.37, 0.001);
});

test('gain changes reach the output and warn on silence or clipping', async t => {
  const p = await open(t);
  await load(p, toneFile('levels.wav', { signal: (s, c) => 0.77 * Math.sin(2 * Math.PI * (c ? 880 : 440) * s) }));
  await p.click('#presetOriginal');
  await slider(p, '#gain', 0);
  const muted = await exported(p);
  assert.ok(muted.bytes.subarray(44).every(n => n === 0));
  assert.match(await p.textContent('#exportStatus'), /静音/);
  await slider(p, '#gain', 200);
  await exported(p);
  assert.match(await p.textContent('#exportStatus'), /削波/);
});

test('mono is preview only, bad files are recoverable, labels stay plain text', async t => {
  const p = await open(t);
  await load(p, toneFile('Mono.wav', { channels: 1 }));
  assert.ok(await p.isDisabled('#exportBtn'));
  assert.ok(await p.isEnabled('#playBtn'));
  assert.ok(await p.isDisabled('#vocal'));
  await p.setInputFiles('#fileInput', { name: 'bad.wav', mimeType: 'audio/wav', buffer: Buffer.from('Oops') });
  await waitUntil(p, () => document.querySelector('#loadStatus').classList.contains('error'));
  assert.equal(await p.textContent('#fileName'), 'Mono.wav');
  assert.equal(await p.inputValue('#fileInput'), '');
  await load(p, toneFile('<b>text.wav'));
  assert.equal(await p.locator('#fileName b').count(), 0);
  assert.ok(await p.isEnabled('#exportBtn'));
  assert.equal(await p.isVisible('#warn'), false);
});

test('batch WAV ZIP keeps duplicate names and skips mono or corrupt inputs independently', async t => {
  const p = await open(t);
  await p.setInputFiles('#batchInput', [
    toneFile('音频.wav'), toneFile('音频.wav'), toneFile('mono.wav', { channels: 1 }),
    { name: '<i>bad.wav', mimeType: 'audio/wav', buffer: Buffer.from('bad') }
  ]);
  assert.equal(await p.locator('#batchList i').count(), 0);
  await slider(p, '#batchVocal', 100);
  const { name, bytes } = await exported(p, '#batchExportBtn');
  assert.equal(name, 'vocal-reducer-wav.zip');
  const files = inspectZip(bytes);
  assert.deepEqual([...files.keys()], ['音频_vocal.wav', '音频_vocal_2.wav']);
  for (const wav of files.values()) near(inspectWav(wav).level(440), 0.37, 0.002);
  assert.match(await p.textContent('#batchStatus'), /已处理 2，跳过 1，失败 1/);
  await p.click('#clearBtn');
  assert.equal(await p.isVisible('#batchPanel'), false);
});

test('batch MP3 ZIP and direct downloads use the same settings', async t => {
  const p = await open(t);
  await load(p);
  await p.click('#presetOriginal');
  await p.check('#fmtMp3');
  await p.setInputFiles('#batchInput', [toneFile('batch.wav')]);
  await p.click('#copySettings');
  assert.equal(await p.isChecked('#bfmtMp3'), true);
  const zip = inspectZip((await exported(p, '#batchExportBtn')).bytes);
  const encoded = zip.get('batch_vocal.mp3');
  await inspectMp3(p, encoded);
  await p.uncheck('#packBatch');
  const direct = await exported(p, '#batchExportBtn');
  assert.equal(direct.name, 'batch_vocal.mp3');
  assert.ok(encoded.equals(direct.bytes));
});

test('a delayed previous file cannot replace a later selection', async t => {
  const p = await open(t);
  await p.evaluate(() => {
    const originalRead = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'slow.wav') return originalRead.call(this);
      return new Promise(resolve => { window.releaseFile = () => resolve(originalRead.call(this)); });
    };
  });
  await p.setInputFiles('#fileInput', toneFile('slow.wav'));
  await waitUntil(p, () => Boolean(window.releaseFile));
  await load(p, toneFile('latest.wav'));
  await p.evaluate(() => window.releaseFile());
  await p.click('#presetOriginal');
  assert.equal((await exported(p)).name, 'latest_vocal.wav');
  assert.equal(await p.textContent('#fileName'), 'latest.wav');
});

test('batch locks the queue, cancels pending work and restores the controls', async t => {
  const p = await open(t);
  let downloads = 0;
  p.on('download', () => { downloads++; });
  await p.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      return new Promise(resolve => {
        window.releaseFile = () => {
          File.prototype.arrayBuffer = read;
          resolve(read.call(this));
        };
      });
    };
  });
  await p.setInputFiles('#batchInput', [toneFile('a.wav'), toneFile('b.wav')]);
  await p.click('#batchExportBtn');
  await waitUntil(p, () => Boolean(window.releaseFile));
  for (const selector of ['#pickBtn', '#clearBtn', '#batchVocal', '#batchExportBtn', '#demo']) {
    assert.ok(await p.isDisabled(selector));
  }
  await p.click('#cancelBatch');
  await p.evaluate(() => window.releaseFile());
  await waitUntil(p, () => !document.querySelector('#batchExportBtn').disabled);
  assert.equal(downloads, 0);
  assert.deepEqual(await p.locator('#batchList .state').allTextContents(), ['已取消', '已取消']);
  assert.equal(inspectZip((await exported(p, '#batchExportBtn')).bytes).size, 2);
});

test('single export can be cancelled mid-encoding without a late download', async t => {
  const p = await open(t);
  await load(p);
  let downloads = 0;
  p.on('download', () => { downloads++; });
  await p.evaluate(() => {
    const RealWorker = window.Worker;
    window.Worker = class {
      postMessage() { window.encodingStarted = true; }
      terminate() { window.Worker = RealWorker; window.encodingCancelled = true; }
    };
  });
  await p.click('#exportBtn');
  await waitUntil(p, () => window.encodingStarted);
  await p.click('#cancelSingle');
  await waitUntil(p, () => window.encodingCancelled);
  assert.equal(downloads, 0);
  assert.ok(await p.isEnabled('#demo'));
  await exported(p);
  assert.equal(downloads, 1);
});

test('multi-channel recordings never silently lose channels', async t => {
  const p = await open(t);
  await p.setInputFiles('#fileInput', toneFile('quad.wav', { channels: 4 }));
  await waitUntil(p, () => document.querySelector('#loadStatus').classList.contains('error'));
  assert.equal(await p.isVisible('#player'), false);
  assert.match(await p.textContent('#loadStatus'), /多声道|解码/);
});

test('missing Web Audio is identified on startup, leaving search opt-in', async t => {
  const p = await open(t);
  await p.addInitScript(() => {
    for (const name of ['AudioContext', 'webkitAudioContext', 'OfflineAudioContext']) {
      Object.defineProperty(window, name, { value: undefined, configurable: true });
    }
  });
  await p.reload();
  assert.ok(await p.isVisible('#supportWarning'));
  assert.ok(await p.isDisabled('#demo'));
  assert.ok(await p.isDisabled('#pickBtn'));
  assert.equal(await p.isChecked('#online'), false);
});

test('dragging several files sends them to the batch panel without replacing the preview', async t => {
  const p = await open(t);
  await p.click('#demo');
  await p.locator('#drop').evaluate(el => {
    const data = new DataTransfer();
    for (const name of ['first.wav', 'second.wav']) data.items.add(new File(['test'], name));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  assert.deepEqual(await p.locator('#batchList .name').allTextContents(), ['first.wav', 'second.wav']);
  assert.match(await p.textContent('#fileName'), /示例/);
});

test('unusually large expanded lyrics are rejected without clearing the current song', async t => {
  const p = await open(t);
  await p.click('#demo');
  await p.setInputFiles('#lrcInput', { name: 'large.lrc', mimeType: 'text/plain',
    buffer: Buffer.from('[00:01]'.repeat(1100) + 'A'.repeat(1024)) });
  await waitUntil(p, () => document.querySelector('#lrcStatus').classList.contains('error'));
  assert.equal(await p.locator('.lyric-line').count(), 0);
  assert.ok(await p.isEnabled('#exportBtn'));
});
