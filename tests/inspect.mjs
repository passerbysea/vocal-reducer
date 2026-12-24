// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { amplitude } from './audio-fixture.mjs';

export function inspectWav(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 2);
  const rate = bytes.readUInt32LE(24);
  assert.equal(bytes.readUInt32LE(28), rate * 4);
  assert.equal(bytes.readUInt16LE(32), 4);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.toString('ascii', 36, 40), 'data');
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
  const frames = (bytes.length - 44) / 4;
  const samples = [0, 1].map(c =>
    Float32Array.from({ length: frames }, (_, i) => bytes.readInt16LE(44 + 4 * i + 2 * c) / 32768));
  return { rate, frames, level: (hz, channel = 0) => amplitude(samples[channel], rate, hz) };
}

export function inspectZip(bytes) {
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const count = bytes.readUInt16LE(end + 10);
  const files = new Map();
  let directory = bytes.readUInt32LE(end + 16);
  assert.equal(directory + bytes.readUInt32LE(end + 12), end);
  let nextFile = 0;
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(directory), 0x02014b50);
    const p = bytes.readUInt32LE(directory + 42);
    assert.equal(p, nextFile);
    assert.equal(bytes.readUInt32LE(p), 0x04034b50);
    assert.equal(bytes.readUInt16LE(p + 6), 0x0800);
    assert.equal(bytes.readUInt16LE(p + 8), 0);
    const size = bytes.readUInt32LE(p + 18);
    const n = bytes.readUInt16LE(p + 26);
    assert.equal(bytes.readUInt32LE(directory + 24), size);
    const name = bytes.toString('utf8', p + 30, p + 30 + n);
    assert.equal(bytes.toString('utf8', directory + 46, directory + 46 + n), name);
    assert.ok(!files.has(name));
    const content = bytes.subarray(p + 30 + n, p + 30 + n + size);
    assert.equal(crc32(content), bytes.readUInt32LE(p + 14));
    assert.equal(crc32(content), bytes.readUInt32LE(directory + 16));
    files.set(name, content);
    nextFile = p + 30 + n + size;
    directory += 46 + n;
  }
  assert.equal(nextFile, bytes.readUInt32LE(end + 16));
  assert.equal(directory, end);
  return files;
}

export function near(actual, target, tolerance) {
  assert.ok(Math.abs(actual - target) < tolerance,
    'expected ' + target + ' ± ' + tolerance + ', got ' + actual);
}

// Decode the file the browser actually downloaded, not the pre-encoding buffer.
export async function inspectMp3(page, bytes) {
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1] & 0xfe, 0xfa);
  assert.equal(bytes[2] >>> 4, 11); // MPEG-1 Layer III, 192 kbps
  assert.notEqual(bytes[3] >>> 6, 3);
  const data = await page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buf = await ctx.decodeAudioData(bytes.buffer);
    return { channels: buf.numberOfChannels, duration: buf.duration, rate: buf.sampleRate,
      pcm: [0, 1].map(i => Array.from(buf.getChannelData(i))) };
  }, bytes.toString('base64'));
  assert.equal(data.channels, 2);
  near(data.duration, 1, 0.085);
  for (const channel of [0, 1]) {
    near(amplitude(data.pcm[channel], data.rate, channel ? 880 : 440), 0.36, 0.035);
    near(amplitude(data.pcm[channel], data.rate, channel ? 440 : 880), 0, 0.015);
  }
}
