// SPDX-License-Identifier: GPL-3.0-only
// Only an explicit search or result action issues a request. Do not load
// covers, probe tracks or evaluate returned JavaScript/HTML.
const online = $('online');
const engine = $('engine');
const queryInput = $('searchInput');
const results = $('searchList');
const searchStatus = $('searchStatus');
const customUrl = $('customUrl');
const customMode = $('customMode');
const listFilter = $('filterList');
const scope = $('ovScope');
const searchButton = $('searchBtn');
let playlist = [];
let listNotice = '';
const pageSize = 10;
let searchJob = null;
let tracks = [];
let page = 0;

function externalLink(text, url) {
  const link = textNode('a', text, 'action-link');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function resetSearch() {
  searchJob?.abort();
  searchJob = null;
  if (loading?.remote) loading.abort();
  if (lyricJob?.remote) lyricJob.abort();
  searchButton.disabled = false;
  playlist = [];
  listNotice = '';
  listFilter.hidden = true;
  listFilter.value = '';
  tracks = [];
  page = 0;
  results.replaceChildren();
  $('pager').hidden = true;
  status(searchStatus, '');
}

function chooseEngine() {
  resetSearch();
  const source = engine.value;
  const custom = source === 'custom';
  const api = custom && customMode.value === 'api';
  const direct = custom && customMode.value === 'direct';
  $('onlinePanel').hidden = !online.checked;
  $('searchForm').classList.toggle('custom', custom);
  $('searchForm').classList.toggle('api', api);
  customUrl.hidden = customMode.hidden = customUrl.disabled = customMode.disabled = !custom;
  customUrl.placeholder = direct ? 'https://…/song.mp3' : api ? 'https://…/search' : 'https://…/playlist.json';
  $('customHelp').hidden = !custom;
  queryInput.hidden = queryInput.disabled = custom && !api;
  queryInput.placeholder = source === 'openverse' ? '歌名或关键词，如 guitar' :
    source === 'commons' ? '音频关键词，如 Fixing My Brain' : '歌名或歌手';
  searchButton.textContent = source === 'apple' ? '前往搜索 ↗' : direct ? '载入' :
    custom && !api ? '读取歌单' : '搜索';
  scope.hidden = source !== 'openverse';
  $('searchOptions').hidden = custom || source === 'apple';
  $('exampleSearch').textContent = source === 'openverse'
    ? '试搜 Free Software Song' : '在维基查找示例歌曲 Fixing My Brain';
  $('engineHint').textContent = {
    netease: '通过第三方 met.liiiu.cn 搜歌和匹配歌词。要在本页调人声，请选择 Openverse、维基共享资源或自定义音源。',
    apple: '将带着关键词前往 Apple Music 官网，平台试听内容不会导入或导出。',
    commons: '搜索访问 commons.wikimedia.org，载入访问 upload.wikimedia.org。使用前请核对每首录音的许可和署名要求。',
    openverse: '本功能使用 Openverse API，未经 Openverse 背书或认证。搜索访问 api.openverse.org，载入时访问维基共享资源或 Freesound。仅筛选 CC0、CC BY 和 CC BY-SA，使用前请核对来源页。',
    custom: (direct ? '点击「载入」会读取该音频。' : api ? '点击「搜索」会把关键词作为 q 参数发给该服务器。' :
      '只读取歌单，点击曲目后才读取音频。歌单内筛选在本机完成。') +
      '仅使用可信且有权处理的音源。工具不保存地址。'
  }[source];
}

// The response budget is enforced while reading even when Content-Length
// is absent. Never follow redirects or send browser credentials.
async function requestBytes(url, signal, maxBytes, timeout = 12000) {
  if (!online.checked) throw new Error('联网搜索已关闭。');
  if (!requestAllowed(url)) throw new Error('音频地址与选择的来源不符。');
  signal.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeout);
  try {
    const response = await fetch(url, {
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      redirect: 'error', signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) throw new Error('请求过于频繁，请稍后重试。');
      throw new Error('服务返回 HTTP ' + response.status + '。');
    }
    if (!response.body) throw new Error('没有返回内容。');
    if (Number(response.headers.get('Content-Length')) > maxBytes) {
      await response.body.cancel();
      throw new Error('在线文件过大，请改用本地文件。');
    }
    const reader = response.body.getReader();
    let size = 0;
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('在线文件过大，请改用本地文件。');
      }
      chunks.push(value);
    }
    return await new Blob(chunks).arrayBuffer();
  } catch (err) {
    signal.throwIfAborted();
    if (controller.signal.aborted) throw new Error('请求超时，请稍后重试。');
    if (err instanceof TypeError) {
      throw new Error(engine.value === 'custom'
        ? '无法读取自定义音源。请检查地址、跨域设置和网络，使用无需登录且不跳转的链接。'
        : '第三方服务无法连接，可能存在网络或跨域限制。');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

async function requestText(url, signal) {
  const bytes = await requestBytes(url, signal, 1024 * 1024);
  return new TextDecoder().decode(bytes);
}

async function requestJson(url, signal) {
  const text = await requestText(url, signal);
  try { return JSON.parse(text); }
  catch { throw new Error('第三方没有返回有效的曲目数据。'); }
}

function showOrigin(item) {
  const label = $('trackOrigin');
  label.replaceChildren();
  label.hidden = !item;
  if (!item) return;
  // After decoding, the player displays the actual duration. The catalog's
  // estimate may refer to a different encoding or an uncut original.
  label.append(textNode('span', [item.creator, item.provider, item.license].filter(Boolean).join(' · ')));
  if (!item.url) return;
  label.append(externalLink('来源与许可 ↗', item.url));
  const credit = textNode('button', '保存署名参考', 'link');
  credit.type = 'button';
  credit.onclick = () => {
    const lines = [
      item.title,
      '作者  ' + (item.creator || '请在来源页核对并补充作者'),
      '来源  ' + item.provider,
      item.url,
      '许可  ' + item.license,
      item.licenseUrl,
      '修改说明（如已导出）  使用 Vocal Reducer 调整音频并重新编码。',
      '分享前请核对作者、许可、其他署名要求及实际修改。' +
        (item.license.includes('BY-SA') ? '分享改编版时须遵守相同方式共享条款。' : '')
    ];
    const blob = new Blob(['\uFEFF' + lines.filter(Boolean).join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
    download(blob, resultName(item.title, 'txt'));
  };
  label.append(credit);
}

function loadOnline(item) {
  if (!online.checked || !item?.audioUrl || !audioSupported) return;
  if (exporting) return status(searchStatus, '请等当前导出完成。', true);
  status(searchStatus, '正在载入 ' + item.title + '…');
  return loadTrack(item.title, async signal => {
    const bytes = await requestBytes(item.audioUrl, signal, maxAudioBytes, 45000);
    signal.throwIfAborted();
    return decode(bytes);
  }, { origin: item });
}

function trackRow(item) {
  const row = document.createElement('div');
  row.className = 'track';
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.append(textNode('strong', item.title), textNode('small', item.info));
  if (item.note) meta.append(textNode('small', item.note, 'note'));
  row.append(meta);
  if (item.url) row.append(externalLink(item.provider ? '来源与许可 ↗' : '官网试听 ↗', item.url));
  if (item.lyricId) {
    const lyricBtn = textNode('button', '匹配歌词');
    lyricBtn.type = 'button';
    lyricBtn.onclick = () => loadLyrics(signal =>
      requestText(meting + '?server=netease&type=lrc&id=' + item.lyricId, signal), true);
    row.append(lyricBtn);
  }
  if (item.audioUrl) {
    const loadBtn = textNode('button', '载入', 'load');
    loadBtn.type = 'button';
    loadBtn.disabled = !audioSupported;
    loadBtn.onclick = () => loadOnline(item);
    row.append(loadBtn);
  }
  return row;
}

function renderPage(index) {
  const pages = Math.ceil(tracks.length / pageSize);
  page = Math.max(0, Math.min(index, pages - 1));
  const start = page * pageSize;
  results.replaceChildren(...tracks.slice(start, start + pageSize).map(trackRow));
  $('pager').hidden = pages <= 1;
  $('prevBtn').disabled = page === 0;
  $('nextBtn').disabled = page + 1 >= pages;
  $('pageInfo').textContent = (page + 1) + ' / ' + pages;
}

function showResults(items) {
  tracks = items;
  const available = items.filter(item => item.audioUrl).length;
  const canImport = engine.value !== 'netease';
  let summary = '找到 ' + items.length + ' 条结果。';
  if (!items.length) {
    summary = engine.value === 'openverse' && scope.value === 'long'
      ? '没有找到匹配的中长录音，可改为「不限时长」或换个关键词。' : '未找到曲目，请换个关键词。';
  } else if (canImport && available !== items.length) {
    summary += available ? '其中 ' + available + ' 条提供音频直链。' : '请在来源页查看使用条件。';
  }
  status(searchStatus, summary + listNotice);
  renderPage(0);
}

$('searchForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!online.checked) return;
  resetSearch();
  const term = queryInput.disabled ? '' : queryInput.value.trim();
  if (!term && !queryInput.disabled) return status(searchStatus, '请先输入关键词。', true);
  const source = engine.value;
  if (source === 'apple') {
    const link = externalLink('在 Apple Music 打开搜索结果 ↗',
      'https://music.apple.com/cn/search?' + new URLSearchParams({ term }));
    results.append(link);
    link.click();
    return;
  }
  const job = new AbortController();
  searchJob = job;
  searchButton.disabled = true;
  const isList = source === 'custom' && customMode.value === 'list';
  status(searchStatus, isList ? '正在读取歌单…' : '正在搜索…');
  try {
    if (source === 'custom' && customMode.value === 'direct') {
      const server = userServer();
      const item = customItem(server.href, server);
      if (!item || !audioSupported) throw new Error('无法载入这个地址，请检查链接和浏览器支持。');
      await loadOnline(item);
      return;
    }
    if (source === 'custom') {
      const { items, skipped } = await customTracks(term, job.signal);
      if (job !== searchJob) return;
      if (skipped) listNotice = '已跳过 ' + skipped + ' 条无效、跨域或超出上限的记录。';
      if (isList) {
        playlist = items;
        listFilter.hidden = !items.length;
      }
      showResults(items);
    } else {
      const search = { netease: neteaseTracks, openverse: openverseTracks, commons: commonsTracks }[source];
      const items = await search(term, job.signal);
      if (job === searchJob) showResults(items);
    }
  } catch (err) {
    if (job !== searchJob) return;
    const prefix = source === 'custom' ? '读取失败。' : '搜索失败。';
    status(searchStatus, prefix + err.message + ' 本地处理不受影响。', true);
    if (source === 'netease') {
      results.append(externalLink('前往网易云搜索 ↗',
        'https://music.163.com/#/search/m/?s=' + encodeURIComponent(term) + '&type=1'));
    } else if (source === 'commons' || source === 'openverse') {
      const next = source === 'commons' ? 'openverse' : 'commons';
      const other = textNode('button', '用' + (next === 'commons' ? '维基共享资源' : ' Openverse ') + '搜索相同关键词');
      other.type = 'button';
      other.onclick = () => {
        engine.value = next;
        chooseEngine();
        $('searchForm').requestSubmit();
      };
      results.append(other);
    }
  } finally {
    if (job === searchJob) {
      searchButton.disabled = false;
      searchJob = null;
    }
  }
});
listFilter.oninput = () => {
  const term = listFilter.value.trim().toLowerCase();
  showResults(playlist.filter(item => (item.title + ' ' + item.creator).toLowerCase().includes(term)));
};
$('exampleSearch').onclick = () => {
  if (!online.checked) return;
  const ov = engine.value === 'openverse';
  if (!ov) engine.value = 'commons';
  scope.value = 'long';
  chooseEngine();
  queryInput.value = ov ? 'Free Software Song' : 'File:03 - Brad Sucks - Fixing My Brain.ogg';
  $('searchForm').requestSubmit();
};
$('prevBtn').onclick = () => renderPage(page - 1);
$('nextBtn').onclick = () => renderPage(page + 1);
queryInput.oninput = customUrl.oninput = resetSearch;
scope.onchange = resetSearch;
customMode.onchange = () => {
  customUrl.value = queryInput.value = '';
  chooseEngine();
};
engine.onchange = () => {
  // Do not carry custom server queries or addresses over to a public service.
  if (engine.value === 'custom' || !customUrl.disabled) queryInput.value = '';
  customUrl.value = '';
  chooseEngine();
};
online.onchange = () => {
  if (!online.checked) {
    queryInput.value = customUrl.value = '';
    $('customHelp').open = false;
  }
  chooseEngine();
};
online.checked = false;
customUrl.value = '';
chooseEngine();
syncMix(false);
