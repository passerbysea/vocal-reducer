// SPDX-License-Identifier: GPL-3.0-only
// One graph for playback and export. The explicit mono input has Web Audio's
// "speakers" downmix M=(L+R)/2. Each mono correction is upmixed to both outputs.
// L' = L - (1-v)M + (1-v)LP(M), similarly for R. Side content is untouched.
function createMix(context, settings) {
  const input = context.createGain();
  const output = context.createGain();
  const mid = context.createGain();
  mid.channelCountMode = 'explicit';
  mid.channelCount = 1;
  mid.channelInterpretation = 'speakers';

  const lowpass = context.createBiquadFilter();
  lowpass.type = 'lowpass';
  // Web Audio uses dB for the Q of lowpass/highpass filters. Butterworth Q.
  lowpass.Q.value = 20 * Math.log10(Math.SQRT1_2);
  const correction = context.createGain();
  const preservedBass = context.createGain();
  input.connect(output);
  input.connect(mid);
  mid.connect(correction).connect(output);
  mid.connect(lowpass).connect(preservedBass).connect(output);

  function set({ vocal, bass, gain }, smooth = false) {
    const amount = 1 - vocal;
    const time = context.currentTime;
    function update(param, value) {
      if (smooth) param.setTargetAtTime(value, time, 0.008);
      else {
        param.cancelScheduledValues(time);
        param.value = value;
      }
    }
    update(correction.gain, -amount);
    // Zero means full-band cancellation. Do not depend on the filter's DC state.
    update(lowpass.frequency, Math.max(1, bass));
    update(preservedBass.gain, bass > 0 ? amount : 0);
    update(output.gain, gain);
  }
  set(settings);
  return { input, output, set };
}

async function renderMix(buffer, settings) {
  if (buffer.numberOfChannels !== 2) throw new Error('处理需要双声道音频。');
  // decodeAudioData uses the device rate. Keep it for WAV, adapt uncommon
  // hardware rates for the MPEG-1 Layer III encoder.
  const rate = settings.format === 'mp3' && ![32000, 44100, 48000].includes(buffer.sampleRate)
    ? 48000 : buffer.sampleRate;
  const length = Math.max(1, Math.round(buffer.duration * rate));
  const ctx = new OfflineAudioContext(2, length, rate);
  const mix = createMix(ctx, settings);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(mix.input);
  mix.output.connect(ctx.destination);
  source.start();
  return ctx.startRendering();
}

function hasIdenticalChannels(buffer) {
  if (buffer.numberOfChannels !== 2) return false;
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function makeDemo(ctx) {
  // Original synthesized A/B example. No recordings or network requests.
  const rate = ctx.sampleRate;
  const demo = ctx.createBuffer(2, 12 * rate, rate);
  const left = demo.getChannelData(0);
  const right = demo.getChannelData(1);
  const notes = [659.25, 783.99, 880, 987.77, 880, 783.99, 659.25, 587.33,
    523.25, 659.25, 587.33, 493.88, 523.25, 587.33, 659.25, 392];
  const bass = [65.41, 55, 87.31, 98];
  for (let i = 0; i < left.length; i++) {
    const t = i / rate;
    const step = Math.floor(t * 4);
    const phase = t * 4 - step;
    const env = Math.min(1, phase * 20, (1 - phase) * 15) * Math.exp(-phase * 1.7);
    const pitch = notes[step % notes.length];
    const p = 2 * Math.PI * pitch * t;
    const lead = env * (0.31 * Math.sin(p) + 0.09 * Math.sin(2 * p));
    const low = bass[Math.floor(t) % bass.length];
    const pulse = 0.16 * Math.sin(2 * Math.PI * low * (t % 1)) * Math.sin(Math.PI * (t % 1));
    const bed = 0.155 * Math.sin(Math.PI * ((t * 2) % 1));
    left[i] = lead + pulse + bed * Math.sin(2 * Math.PI * low * 4 * t);
    right[i] = lead + pulse + bed * Math.sin(2 * Math.PI * low * 6 * t);
  }
  return demo;
}

// The worker owns the rendered PCM, never the source buffer used for playback.
function encodeAudio(rendered, format, signal, progress, pack = false) {
  signal.throwIfAborted();
  const source = new Blob([
    format === 'mp3' ? document.getElementById('lame-source').textContent : '',
    '\n', document.getElementById('encoder-source').textContent
  ], { type: 'text/javascript' });
  const url = URL.createObjectURL(source);
  return new Promise((resolve, reject) => {
    let worker;
    function finish(error, result) {
      signal.removeEventListener('abort', abort);
      worker?.terminate();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve(result);
    }
    function abort() { finish(signal.reason); }
    try {
      worker = new Worker(url);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.percent !== undefined) progress(data.percent);
        else if (data.error) finish(new Error(data.error));
        else finish(null, data);
      };
      worker.onerror = event => finish(new Error(event.message || '浏览器未能启动编码线程。'));
      const left = rendered.getChannelData(0);
      const right = rendered.getChannelData(1);
      worker.postMessage({ left, right, rate: rendered.sampleRate, format, pack }, [left.buffer, right.buffer]);
    } catch (err) {
      finish(err);
    }
  });
}
