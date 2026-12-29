// SPDX-License-Identifier: GPL-3.0-only
let context;
let mix;
let track = null;
let loading = null;
let lyricJob = null;
let exporting = null;
let batch = [];
let comparing = false;
const original = { vocal: 1, bass: 0, gain: 1 };
const audioSupported = Boolean((window.AudioContext || window.webkitAudioContext) && window.OfflineAudioContext);
const workerSupported = typeof Worker === 'function';
const singleSliders = [$('vocal'), $('bass'), $('gain')];
const batchSliders = [$('batchVocal'), $('batchBass'), $('batchGain')];

function audioContext() {
  if (!context) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || !window.OfflineAudioContext) throw new Error('请使用支持 Web Audio 的新版浏览器。');
    context = new Audio();
    mix = createMix(context, original);
    mix.output.connect(context.destination);
  }
  return context;
}

function settings(multiple = false) {
  const [vocal, bass, gain] = multiple ? batchSliders : singleSliders;
  const name = multiple ? 'bfmt' : 'fmt';
  return {
    vocal: Number(vocal.value) / 100,
    bass: Number(bass.value),
    gain: Number(gain.value) / 100,
    format: document.querySelector('input[name="' + name + '"]:checked').value
  };
}

function stereo() { return track?.buffer.numberOfChannels === 2; }

function refreshButtons() {
  const busy = Boolean(exporting);
  const unavailable = !stereo() || Boolean(loading);
  $('drop').disabled = $('demo').disabled = busy || !audioSupported;
  $('fileInput').disabled = busy || !audioSupported;
  $('playBtn').disabled = !track || Boolean(loading);
  $('compare').disabled = unavailable || busy;
  $('singleSettings').disabled = unavailable || busy;
  $('exportBtn').disabled = unavailable || comparing || busy || !workerSupported;
  $('lrcBtn').disabled = !track || Boolean(loading);
  $('batchSettings').disabled = $('batchInput').disabled = busy || !audioSupported || !workerSupported;
  $('pickBtn').disabled = $('batchInput').disabled;
  $('clearBtn').disabled = busy;
  $('batchExportBtn').disabled = $('batchInput').disabled || Boolean(loading) || !batch.length;
  $('cancelSingle').hidden = exporting?.kind !== 'single';
  $('cancelBatch').hidden = exporting?.kind !== 'batch';
  $('exportBtn').textContent = comparing ? '返回调节后可导出' : '导出 ' + settings().format.toUpperCase();
  $('batchExportBtn').textContent = $('packBatch').checked ? '批量导出 ZIP' : '逐首导出';
}

function syncMix(smooth = true) {
  const values = settings();
  const dry = comparing || !stereo();
  mix?.set(dry ? original : values, smooth);
  $('compare').textContent = comparing ? '返回调节' : '对比原声';
  $('compare').setAttribute('aria-pressed', String(comparing));
  $('presetOff').setAttribute('aria-pressed', String(values.vocal === 0));
  $('presetKaraoke').setAttribute('aria-pressed', String(values.vocal === 0.2));
  $('presetOriginal').setAttribute('aria-pressed', String(values.vocal === 1 && values.gain === 1));
  refreshButtons();
}

function displaySlider(input) {
  const suffix = input.id.toLowerCase().endsWith('bass') ? ' Hz' : '%';
  const label = input.value + suffix;
  $(input.id + 'Val').value = label;
  input.setAttribute('aria-valuetext', label);
  input.style.setProperty('--p', 100 * Number(input.value) / Number(input.max) + '%');
}

for (const slider of [...singleSliders, ...batchSliders]) {
  displaySlider(slider);
  slider.addEventListener('input', () => {
    displaySlider(slider);
    if (singleSliders.includes(slider)) {
      comparing = false;
      syncMix();
    }
  });
}
for (const control of document.querySelectorAll('input[type="radio"], #packBatch')) {
  control.addEventListener('change', refreshButtons);
}
for (const [id, vocal] of [['presetOff', 0], ['presetKaraoke', 20], ['presetOriginal', 100]]) {
  $(id).addEventListener('click', () => {
    comparing = false;
    $('vocal').value = vocal;
    if (vocal === 100) $('gain').value = 100;
    singleSliders.forEach(displaySlider);
    syncMix();
  });
}
$('compare').addEventListener('click', () => {
  comparing = !comparing;
  syncMix();
});
$('copySettings').addEventListener('click', () => {
  batchSliders.forEach((slider, i) => {
    slider.value = singleSliders[i].value;
    displaySlider(slider);
  });
  document.querySelector('input[name="bfmt"][value="' + settings().format + '"]').checked = true;
  refreshButtons();
  status($('batchStatus'), '已复制单曲参数和导出格式。');
});

// Lyrics are scoped to a specific track and request, including local file reads.
let lyrics = [];
let activeLine = -1;
function resetLyrics() {
  lyricJob?.abort();
  lyricJob = null;
  lyrics = [];
  activeLine = -1;
  $('lyrics').replaceChildren();
  $('lyricBox').hidden = $('clearLrc').hidden = true;
  status($('lrcStatus'), '');
}

function followLyrics(time) {
  if (!lyrics.length) return;
  let first = 0;
  let last = lyrics.length;
  while (first < last) {
    const mid = (first + last) >>> 1;
    if (lyrics[mid].time <= time) first = mid + 1;
    else last = mid;
  }
  const index = first - 1;
  if (index === activeLine) return;
  const rows = $('lyrics').children;
  rows[activeLine]?.classList.remove('active');
  activeLine = index;
  const row = rows[index];
  const box = $('lyricBox');
  if (!row) { box.scrollTop = 0; return; }
  row.classList.add('active');
  // Scroll only the lyrics panel. scrollIntoView can move the entire page.
  box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top -
    (box.clientHeight - row.offsetHeight) / 2;
}

async function loadLyrics(readText, remote = false) {
  if (!track || loading) {
    status($('searchStatus'), '请先载入单曲，再匹配歌词。', true);
    return;
  }
  lyricJob?.abort();
  const job = new AbortController();
  job.remote = remote;
  lyricJob = job;
  status($('lrcStatus'), '正在读取歌词…');
  try {
    const text = await readText(job.signal);
    job.signal.throwIfAborted();
    const lines = parseLrc(text);
    if (!lines.length) throw new Error('没有识别到带时间标记的 LRC 歌词。');
    lyrics = lines;
    activeLine = -1;
    $('lyrics').replaceChildren(...lines.map(line => textNode('div', line.text, 'lyric-line')));
    $('lyricBox').hidden = $('clearLrc').hidden = false;
    $('lyricBox').scrollTop = 0;
    followLyrics(position());
    status($('lrcStatus'), '已载入 ' + lines.length + ' 行');
    if (remote) status($('searchStatus'), '已把歌词添加到当前单曲。');
  } catch (err) {
    if (lyricJob === job) {
      const message = job.signal.aborted ? '已取消读取歌词。' : err.message;
      status($('lrcStatus'), message, true);
      if (remote && !job.signal.aborted) status($('searchStatus'), message, true);
    }
  } finally {
    if (lyricJob === job) lyricJob = null;
  }
}
$('lrcBtn').onclick = () => $('lrcInput').click();
$('clearLrc').onclick = resetLyrics;
$('lrcInput').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > 1024 * 1024) return status($('lrcStatus'), '请选择小于 1 MiB 的 LRC 文件。', true);
  loadLyrics(() => file.text());
};

// AudioBufferSourceNode is single-use. Each seek or resume owns a fresh node.
let source = null;
let offset = 0;
let started = 0;
let frame = 0;
let seeking = false;
let peaks = [];
const seek = $('seek');
const canvas = $('wave');
const brush = canvas.getContext('2d');

function measureWave(buffer) {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const bars = 256;
  const stride = Math.max(1, Math.floor(left.length / 250000));
  peaks = Array.from({ length: bars }, (_, i) => {
    const end = Math.floor(left.length * (i + 1) / bars);
    let peak = 0;
    for (let j = Math.floor(left.length * i / bars); j < end; j += stride) {
      peak = Math.max(peak, Math.abs(left[j]), Math.abs(right[j]));
    }
    return Math.min(1, peak);
  });
}

function drawWave(fraction) {
  if (!brush || !peaks.length) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(canvas.clientHeight * scale);
  if (!width || !height) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  brush.clearRect(0, 0, width, height);
  const bars = Math.max(1, Math.floor(width / (scale * 4)));
  const step = width / bars;
  for (let i = 0; i < bars; i++) {
    const h = Math.max(2 * scale, peaks[Math.floor(i * peaks.length / bars)] * height * 0.95);
    brush.fillStyle = i / bars < fraction ? '#5741ce' : '#aba2df';
    brush.fillRect(i * step, (height - h) / 2, step * 0.6, h);
  }
  brush.fillStyle = '#4931bd';
  brush.fillRect(Math.min(width - 2, fraction * width), 0, 2, height);
}

function position() {
  if (!source) return offset;
  return Math.min(track.buffer.duration, offset + Math.max(0, context.currentTime - started));
}

function showPosition(time) {
  if (!track) return;
  seek.value = Math.round(time * 1000);
  seek.setAttribute('aria-valuetext', clock(time) + ' / ' + clock(track.buffer.duration));
  $('cur').textContent = clock(time);
  drawWave(time / track.buffer.duration);
  followLyrics(time);
}
window.addEventListener('resize', () => drawWave(Number(seek.value) / Number(seek.max)));

function tick() {
  if (!source) return;
  if (!seeking) showPosition(position());
  frame = requestAnimationFrame(tick);
}

function stopPlayback(next = 0) {
  cancelAnimationFrame(frame);
  if (source) {
    source.onended = null;
    source.stop();
    source.disconnect();
    source = null;
  }
  offset = next;
  seeking = false;
  $('playBtn').textContent = '▶ 播放';
  $('playBtn').setAttribute('aria-label', '播放');
  showPosition(next);
}

function startPlayback(time) {
  if (!track) return;
  stopPlayback(time >= track.buffer.duration ? 0 : time);
  const node = context.createBufferSource();
  node.buffer = track.buffer;
  node.connect(mix.input);
  node.onended = () => { if (source === node) stopPlayback(); };
  source = node;
  started = context.currentTime;
  node.start(0, offset);
  $('playBtn').textContent = 'Ⅱ 暂停';
  $('playBtn').setAttribute('aria-label', '暂停');
  tick();
  context.resume().catch(() => {
    if (source !== node) return;
    stopPlayback();
    status($('loadStatus'), '浏览器暂时不能播放，请检查音频设备后重试。', true);
  });
}
$('playBtn').onclick = () => source ? stopPlayback(position()) : startPlayback(offset);
seek.addEventListener('input', () => {
  seeking = true;
  showPosition(Number(seek.value) / 1000);
});
seek.addEventListener('change', () => {
  seeking = false;
  const next = Math.min(Number(seek.value) / 1000, track.buffer.duration);
  if (source) startPlayback(next);
  else stopPlayback(next);
});
seek.addEventListener('blur', () => { seeking = false; });
seek.addEventListener('pointercancel', () => { seeking = false; showPosition(position()); });

async function decode(bytes) {
  try { return await audioContext().decodeAudioData(bytes); }
  catch (err) {
    if (err.name === 'EncodingError' || err.name === 'NotSupportedError') {
      throw new Error('无法解码，请检查文件是否损坏或尝试其他音频格式。');
    }
    throw err;
  }
}

async function loadTrack(name, getBuffer, { origin = null, demo = false } = {}) {
  const remote = Boolean(origin);
  let focusPlay = false;
  if (exporting) return;
  if (!remote && loading?.remote) status($('searchStatus'), '已取消在线载入。');
  loading?.abort();
  const job = new AbortController();
  job.remote = remote;
  loading = job;
  stopPlayback();
  refreshButtons();
  status($('exportStatus'), '');
  status($('loadStatus'), '正在载入 ' + name + '…');
  try {
    audioContext();
    const buffer = await getBuffer(job.signal);
    job.signal.throwIfAborted();
    if (!buffer.length) throw new Error('音频为空。');
    if (buffer.numberOfChannels > 2) throw new Error('暂不支持多声道，请先混缩为双声道。');
    resetLyrics();
    track = { name, buffer };
    comparing = false;
    $('fileName').textContent = name;
    showOrigin(origin);
    $('fileDetails').textContent = [clock(buffer.duration), buffer.sampleRate + ' Hz',
      buffer.numberOfChannels === 2 ? '立体声' : '单声道'].join(' · ');
    $('player').hidden = false;
    $('drop').classList.add('compact');
    $('dropText').textContent = '更换音频，或拖入新文件';
    let warning = '';
    if (!stereo()) warning = '此文件是单声道，仅可试听原声。减弱人声需要左右声道的差异。';
    else if (hasIdenticalChannels(buffer)) warning = '左右声道完全相同。减弱人声时，伴奏也可能一起消失。';
    $('warn').textContent = warning;
    $('warn').hidden = !warning;
    $('total').textContent = clock(buffer.duration);
    seek.max = Math.max(1, Math.round(buffer.duration * 1000));
    measureWave(buffer);
    syncMix(false);
    showPosition(0);
    status($('loadStatus'), demo ? '示例用居中的合成旋律模拟主唱。播放后切换「对比原声」，听旋律与两侧伴奏的变化。' : '');
    if (remote) {
      status($('searchStatus'), origin.url ? '已载入到上方单曲区，请核对来源许可后使用。' : '已从自定义音源载入到上方单曲区。');
      $('singleTitle').scrollIntoView({ block: 'start' });
      focusPlay = true;
    }
  } catch (err) {
    if (loading !== job) return;
    const message = job.signal.aborted ? '已取消载入。' : '载入失败。' + err.message;
    status($('loadStatus'), message + (track ? ' 仍保留上一首音频。' : ''), !job.signal.aborted);
    if (remote && !job.signal.aborted) status($('searchStatus'), message, true);
  } finally {
    if (loading === job) {
      loading = null;
      refreshButtons();
      if (focusPlay) $('playBtn').focus({ preventScroll: true });
    }
  }
}

function loadFile(file) {
  if (!file) return;
  loadTrack(file.name, async signal => {
    const bytes = await file.arrayBuffer();
    signal.throwIfAborted();
    return decode(bytes);
  });
}

$('demo').onclick = () => loadTrack('合成立体声示例.wav', () => makeDemo(audioContext()), { demo: true });
$('offline').hidden = !['https:', 'http:'].includes(location.protocol);
// Only on initial entry. A later hash change must not replace someone's recording.
if (location.hash === '#try' && audioSupported) {
  $('vocal').value = 20;
  displaySlider($('vocal'));
  $('demo').click();
}
$('drop').onclick = () => $('fileInput').click();
$('fileInput').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  loadFile(file);
};
for (const type of ['dragover', 'dragenter', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, event => {
    event.preventDefault();
    $('drop').classList.toggle('drag', type === 'dragover' || type === 'dragenter');
    if (type !== 'drop' || exporting || !audioSupported) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 1 && workerSupported) {
      addBatch(files);
      $('batchTitle').scrollIntoView({ block: 'nearest' });
    } else loadFile(files[0]);
  });
}
// Dropping a file just outside the target must not navigate away during editing.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, event => {
    if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
  });
}
if (!audioSupported || !workerSupported) {
  $('supportWarning').textContent = !audioSupported
    ? '当前浏览器缺少 Web Audio，不能处理音频。请用新版 Chrome 或 Edge 打开本页。'
    : '当前浏览器无法启动编码线程。可以试听，导出请使用新版 Chrome 或 Edge。';
  $('supportWarning').hidden = false;
}
$('licenseBtn').onclick = () => $('licenseDialog').showModal();
$('closeLicense').onclick = () => $('licenseDialog').close();
