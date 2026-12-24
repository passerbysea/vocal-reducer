// SPDX-License-Identifier: GPL-3.0-only
function renderBatch() {
  $('batchPanel').hidden = $('clearBtn').hidden = batch.length === 0;
  $('batchSummary').textContent = batch.length
    ? '共 ' + batch.length + ' 个文件'
    : '按相同参数逐首处理，可以打包下载。';
  $('batchList').replaceChildren(...batch.map(({ file, state }) => {
    const row = document.createElement('li');
    const name = textNode('span', file.name, 'name');
    name.dir = 'auto';
    row.append(name, state);
    return row;
  }));
  status($('batchStatus'), '');
  refreshButtons();
}

function addBatch(files) {
  if (exporting || !files.length || !workerSupported || !audioSupported) return;
  for (const file of files) {
    // Two folders can contain files with the same name and size.
    batch.push({ file, state: textNode('span', sizeLabel(file.size), 'state') });
  }
  renderBatch();
}

$('pickBtn').onclick = () => $('batchInput').click();
$('batchInput').onchange = event => {
  addBatch(Array.from(event.target.files));
  event.target.value = '';
};
$('clearBtn').onclick = () => {
  if (exporting) return;
  batch = [];
  renderBatch();
};

async function runExport(kind, action) {
  if (loading || exporting) return;
  const label = kind === 'batch' ? $('batchStatus') : $('exportStatus');
  const controller = new AbortController();
  exporting = { kind, controller };
  refreshButtons();
  try {
    await action(controller.signal, label);
  } catch (err) {
    status(label, controller.signal.aborted
      ? '已取消。此前已下载的文件不受影响。'
      : '导出失败。' + err.message, !controller.signal.aborted);
  } finally {
    exporting = null;
    refreshButtons();
  }
}

function cancelExport() {
  if (!exporting) return;
  const label = exporting.kind === 'batch' ? $('batchStatus') : $('exportStatus');
  status(label, '正在取消…');
  // decodeAudioData and offline rendering are not interruptible. Their pending
  // results are checked before starting the next step or triggering a download.
  exporting.controller.abort();
}
$('cancelSingle').onclick = $('cancelBatch').onclick = cancelExport;

async function processAudio(buffer, values, signal, update, pack = false) {
  signal.throwIfAborted();
  update('正在渲染…');
  const rendered = await renderMix(buffer, values);
  signal.throwIfAborted();
  update('正在编码…');
  const result = await encodeAudio(rendered, values.format, signal, percent =>
    update('正在编码 ' + percent + '%'), pack);
  signal.throwIfAborted();
  return result;
}

function levelWarning(peak, gain) {
  if (peak > 1.00001) {
    return '电平超出范围，可能有削波。建议把整体音量降至 ' +
      Math.floor(99 * gain / peak) + '% 后重新导出。';
  }
  if (peak < 1 / 65536) return '输出接近静音，请检查音量和声道。';
  return '';
}

$('exportBtn').onclick = () => {
  if (!stereo() || comparing) return;
  const { buffer, name } = track;
  const values = settings();
  runExport('single', async (signal, label) => {
    const { blob, peak } = await processAudio(buffer, values, signal, text => status(label, text));
    const filename = resultName(name, values.format);
    download(blob, filename);
    const warning = levelWarning(peak, values.gain);
    status(label, '已发起下载 ' + filename + '（' + sizeLabel(blob.size) + '）。' + warning, Boolean(warning));
  });
};

async function batchItem(file, values, signal, update, pack) {
  update('正在解码…');
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const buffer = await decode(bytes);
  signal.throwIfAborted();
  if (buffer.numberOfChannels !== 2) return buffer.numberOfChannels === 1 ? '单声道' : '多声道';
  return processAudio(buffer, values, signal, update, pack);
}

$('batchExportBtn').onclick = () => {
  if (!batch.length) return;
  const queue = batch.slice();
  const values = settings(true);
  const pack = $('packBatch').checked;
  runExport('batch', async (signal, label) => {
    const entries = [];
    const names = new Set();
    let success = 0;
    let skipped = 0;
    let failed = 0;
    let warnings = 0;
    for (const { state } of queue) {
      state.textContent = '等待中';
      state.className = 'state';
      state.removeAttribute('title');
    }
    try {
      for (const [index, { file, state }] of queue.entries()) {
        signal.throwIfAborted();
        status(label, '正在处理 ' + (index + 1) + ' / ' + queue.length);
        const update = text => { state.textContent = text; };
        try {
          const result = await batchItem(file, values, signal, update, pack);
          signal.throwIfAborted();
          if (typeof result === 'string') {
            skipped++;
            update('已跳过 · ' + result);
            state.classList.add('skipped');
            continue;
          }
          const name = resultName(file.name, values.format, names);
          if (pack) entries.push({ name, blob: result.blob, crc: result.crc });
          else download(result.blob, name);
          success++;
          const warning = levelWarning(result.peak, values.gain);
          if (warning) warnings++;
          update((pack ? '已处理' : '已发起下载') + (warning ? ' · ' + warning : ''));
          state.title = name;
          state.classList.add(warning ? 'error' : 'done');
        } catch (err) {
          if (signal.aborted) throw err;
          failed++;
          update('失败 · ' + err.message);
          state.classList.add('error');
        }
        // Yield to the UI between files, especially during multiple downloads.
        if (index + 1 < queue.length) await new Promise(resolve => setTimeout(resolve, pack ? 0 : 350));
      }
      signal.throwIfAborted();
      if (entries.length) download(zipAudio(entries), 'vocal-reducer-' + values.format + '.zip');
      const summary = '已处理 ' + success + '，跳过 ' + skipped + '，失败 ' + failed + '。';
      const delivery = !success ? '没有可下载的音频。' : pack
        ? '已发起 ZIP 下载。' : '已请求逐首下载，请检查浏览器是否允许多文件下载。';
      status(label, summary + delivery + (warnings ? '有 ' + warnings + ' 首需要检查音量。' : ''),
        Boolean(failed || warnings || !success));
    } finally {
      if (signal.aborted) {
        for (const { state } of queue) {
          if (state.classList.length === 1 || (pack && state.title)) {
            state.className = 'state';
            state.textContent = '已取消';
            state.removeAttribute('title');
          }
        }
      }
    }
  });
};
