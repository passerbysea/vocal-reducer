// SPDX-License-Identifier: GPL-3.0-only
// Runs in a dedicated, short-lived Web Worker.
function pcm16(value) {
  value = Math.max(-1, Math.min(1, value));
  return Math.round(value * (value < 0 ? 32768 : 32767));
}

function wavHeader(rate, frames) {
  const bytes = frames * 4;
  if (bytes > 0xffffffff - 36) throw new Error('WAV 超过 4 GiB，请缩短音频。');
  const header = new DataView(new ArrayBuffer(44));
  function text(offset, value) {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i));
  }
  text(0, 'RIFF');
  header.setUint32(4, bytes + 36, true);
  text(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 2, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 16, true);
  text(36, 'data');
  header.setUint32(40, bytes, true);
  return header;
}

// Compute the ZIP checksum in this worker, before the audio parts become a Blob.
function zipChecksum(parts) {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    table[i] = value;
  }
  let crc = 0xffffffff;
  for (const part of parts) {
    const bytes = new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encode({ left, right, rate, format, pack }) {
  const frames = left.length;
  if (!frames || frames !== right.length) throw new Error('音频声道长度异常。');
  const mp3 = format === 'mp3';
  const encoder = mp3 ? new lamejs.Mp3Encoder(2, rate, 192) : null;
  const parts = mp3 ? [] : [wavHeader(rate, frames)];
  const block = mp3 ? 1152 : 65536;
  const l = mp3 && new Int16Array(block);
  const r = mp3 && new Int16Array(block);
  let peak = 0;
  let reported = 0;
  for (let start = 0; start < frames; start += block) {
    const n = Math.min(block, frames - start);
    const wav = mp3 ? null : new DataView(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const a = left[start + i];
      const b = right[start + i];
      peak = Math.max(peak, Math.abs(a), Math.abs(b));
      if (mp3) {
        l[i] = pcm16(a);
        r[i] = pcm16(b);
      } else {
        wav.setInt16(i * 4, pcm16(a), true);
        wav.setInt16(i * 4 + 2, pcm16(b), true);
      }
    }
    // Stereo lamejs takes two planar Int16Arrays, including the short final block.
    const bytes = mp3 ? encoder.encodeBuffer(l.subarray(0, n), r.subarray(0, n)) : wav;
    if (bytes.byteLength) parts.push(bytes);
    const percent = Math.floor((start + n) * 100 / frames);
    if (percent >= reported + 2) {
      self.postMessage({ percent });
      reported = percent;
    }
  }
  if (mp3) {
    const tail = encoder.flush();
    if (tail.byteLength) parts.push(tail);
  }
  if (!parts.length) throw new Error('编码器未返回音频。');
  const crc = pack ? zipChecksum(parts) : undefined;
  return { blob: new Blob(parts, { type: mp3 ? 'audio/mpeg' : 'audio/wav' }), peak, crc };
}

self.onmessage = event => {
  try { self.postMessage(encode(event.data)); }
  catch (err) { self.postMessage({ error: err.message || '音频编码失败。' }); }
};
