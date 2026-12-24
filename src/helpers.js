// SPDX-License-Identifier: GPL-3.0-only
const $ = id => document.getElementById(id);

function textNode(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

function status(el, message, error = false) {
  el.textContent = message;
  el.classList.toggle('error', error);
}

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function sizeLabel(bytes) {
  return bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
}

function resultName(filename, format, taken = new Set()) {
  const base = filename.normalize('NFC').replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '') || 'audio';
  // Stay below common 255-byte limits even with four-byte UTF-8 characters.
  const prefix = Array.from(base).slice(0, 58).join('') + '_vocal';
  let name = prefix + '.' + format;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = prefix + '_' + i + '.' + format;
  taken.add(name.toLowerCase());
  return name;
}

function download(blob, name) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    // Keep the object alive while the browser hands it to the download manager.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

// Store already-encoded audio in a standard, uncompressed, UTF-8 ZIP.
// Header and directory are tiny. File bodies remain Blobs without a second
// full-size JavaScript buffer. Refuse ZIP64 sizes instead of wrapping offsets.
function zipAudio(entries) {
  const tooLarge = () => new Error('超出普通 ZIP 容量，请分批处理或取消打包。');
  if (entries.length >= 0xffff) throw tooLarge();
  const body = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  const utf8 = new TextEncoder();
  const now = new Date();
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  for (const { name, blob, crc } of entries) {
    const filename = utf8.encode(name);
    if (filename.length > 65535 || blob.size >= 0xffffffff || !Number.isInteger(crc)) throw tooLarge();
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, filename.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    central.setUint32(42, offset, true);
    body.push(local, filename, blob);
    directory.push(central, filename);
    offset += 30 + filename.length + blob.size;
    directorySize += 46 + filename.length;
    if (offset + directorySize + 22 >= 0xffffffff) throw tooLarge();
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob(body.concat(directory, end), { type: 'application/zip' });
}

function parseLrc(text) {
  const offset = Number(text.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] || 0) / 1000;
  const lines = [];
  let expandedSize = 0;
  for (const row of text.split(/\r\n?|\n/)) {
    const tags = [...row.matchAll(/\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const last = tags.at(-1);
    const value = row.slice(last.index + last[0].length).trim();
    if (!value) continue;
    // One lyric may be repeated at multiple timestamps. Limit expanded DOM work.
    expandedSize += tags.length * value.length;
    if (expandedSize > 1024 * 1024 || tags.length + lines.length > 10000) {
      throw new Error('歌词过长，请缩短后再导入。');
    }
    for (const [, minutes, seconds, decimals] of tags) {
      const time = Number(minutes) * 60 + Number(seconds) + Number('0.' + (decimals || '0')) - offset;
      lines.push({ time: Math.max(0, time), text: value });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}
