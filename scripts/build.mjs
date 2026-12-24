// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = async path => (await readFile(new URL(path, root), 'utf8')).replace(/\r\n?/g, '\n');
const escape = str => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function controls(prefix) {
  return [
    ['Vocal', '人声保留', 100, 25, '%'],
    ['Bass', '低频保留', 500, 200, ' Hz'],
    ['Gain', '整体音量', 200, 100, '%']
  ].map(([key, title, max, value, unit]) => {
    const id = prefix ? prefix + key : key.toLowerCase();
    return '<label class="slider" for="' + id + '"><span>' + title + '</span>' +
      '<input id="' + id + '" type="range" min="0" max="' + max + '" value="' + value + '">' +
      '<output id="' + id + 'Val" for="' + id + '">' + value + unit + '</output></label>';
  }).join('\n');
}

function format(name) {
  return '<div class="format" role="group" aria-label="导出格式">' +
    '<strong>导出格式</strong><label><input type="radio" name="' + name + '" value="wav" checked>WAV · 16 bit</label>' +
    '<label><input type="radio" name="' + name + '" id="' + name + 'Mp3" value="mp3">MP3 · 192 kbps</label></div>';
}

const scripts = ['audio', 'helpers', 'app', 'export', 'sources', 'search'];
const app = "(() => {\n'use strict';\n" +
  (await Promise.all(scripts.map(path => read('src/' + path + '.js')))).join('\n') + '\n})();\n';
const encoder = await read('src/encoder.js');
const lame = (await read('node_modules/lamejs/lame.all.js')).replace(/[ \t]+$/gm, '');
for (const source of [app, encoder, lame]) {
  if (/<\/script/i.test(source)) throw new Error('Inline script contains an HTML end tag.');
  new Script(source); // Check the actual assembled JavaScript without running it.
}
const values = {
  HASH: createHash('sha256').update(app).digest('base64'),
  STYLE: await read('src/style.css'),
  SINGLE_CONTROLS: controls(''), BATCH_CONTROLS: controls('batch'),
  SINGLE_FORMAT: format('fmt'), BATCH_FORMAT: format('bfmt'),
  GPL: escape(await read('LICENSE')),
  LGPL: escape((await read('LICENSES/lamejs.txt')) + '\n' + (await read('LICENSES/LGPL-3.0.txt'))),
  LAME: lame, ENCODER: encoder, APP: app
};
const output = (await read('src/index.html')).replace(/@@([A-Z_]+)@@/g, (_, key) => {
  if (!Object.hasOwn(values, key)) throw new Error('Unknown template field ' + key);
  return values[key];
});
const path = new URL('index.html', root);
if (process.argv.includes('--check')) {
  if (output !== await read('index.html')) throw new Error('index.html is out of date. Run npm run build.');
  console.log('Verified index.html');
} else {
  await writeFile(path, output);
  console.log('Built ' + fileURLToPath(path) + ' (' + Buffer.byteLength(output) + ' bytes)');
}
