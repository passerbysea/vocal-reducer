// SPDX-License-Identifier: GPL-3.0-only
// Reproducible test signals only. No microphone, song files or network needed.
export function toneFile(name = 'tone.wav', {
  channels = 2,
  seconds = 1,
  rate = 44100,
  signal = (t, c) => 0.37 * Math.sin(2 * Math.PI * (c ? 880 : 440) * t)
} = {}) {
  const frames = Math.round(seconds * rate);
  const bytes = frames * channels * 2;
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + bytes, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * channels * 2, 28);
  buffer.writeUInt16LE(2 * channels, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(bytes, 40);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const value = Math.max(-1, Math.min(1, signal(i / rate, c)));
      buffer.writeInt16LE(Math.round(value * 32767), 44 + (i * channels + c) * 2);
    }
  }
  return { name, mimeType: 'audio/wav', buffer };
}

// Inspect the steady part of an exported tone. Taking both quadratures makes
// the measured level independent of phase or fixed encoder delay.
export function amplitude(samples, rate, frequency) {
  const begin = Math.round(rate * 0.2);
  const end = begin + Math.round(rate * 0.5);
  let sine = 0;
  let cosine = 0;
  for (let i = begin; i < end; i++) {
    const angle = 2 * Math.PI * frequency * i / rate;
    sine += samples[i] * Math.sin(angle);
    cosine += samples[i] * Math.cos(angle);
  }
  return 2 * Math.hypot(sine, cosine) / (end - begin);
}
