// SPDX-License-Identifier: GPL-3.0-only
// A server address comes only from the user's input. Service responses never
// choose the server for a second request. Return links and labels, not HTML.
const maxAudioBytes = 64 * 1024 * 1024;
const mediaApi = 'https://commons.wikimedia.org/w/api.php';
const openverseApi = 'https://api.openverse.org/v1/audio/';
const meting = 'https://met.liiiu.cn/meting/api';

function plain(value, limit = 250) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim().slice(0, limit) : '';
}

function webAddress(value, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\u0000-\u001f\\]/.test(value)) return null;
  try {
    const url = new URL(value.trim(), base);
    const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null;
    if (url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

function commonsFile(raw) {
  const url = webAddress(raw);
  if (url?.origin === 'https://upload.wikimedia.org' &&
      url.pathname.startsWith('/wikipedia/commons/') &&
      /\.(ogg|opus|oga|wav|mp3|flac|m4a)$/i.test(url.pathname)) return url.href;
  return null;
}

function freesoundFile(raw) {
  const url = webAddress(raw);
  if (url?.origin === 'https://cdn.freesound.org' &&
      /^\/previews\/\d+\/[\w.-]+\.(mp3|ogg)$/i.test(url.pathname)) return url.href;
  return null;
}

// Keep the fixed providers on a short allowlist even though CSP must also
// permit users to supply an HTTPS origin at runtime for their own music.
function requestAllowed(raw) {
  const url = webAddress(raw);
  if (!url) return false;
  const endpoint = url.origin + url.pathname;
  switch (engine.value) {
    case 'netease': return endpoint === meting && url.searchParams.get('server') === 'netease' &&
      ['search', 'lrc'].includes(url.searchParams.get('type'));
    case 'commons': return endpoint === mediaApi || Boolean(commonsFile(raw));
    case 'openverse': return endpoint === openverseApi || Boolean(commonsFile(raw) || freesoundFile(raw));
    case 'custom': return url.origin === webAddress(customUrl.value)?.origin;
    default: return false;
  }
}

function ccLicense(code, version) {
  if (code === 'cc0' && version === '1.0') {
    return { license: 'CC0 1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' };
  }
  if ((code === 'by' || code === 'by-sa') && typeof version === 'string' &&
      /^(1\.0|2\.0|2\.5|3\.0|4\.0)$/.test(version)) {
    return {
      license: 'CC ' + code.toUpperCase() + ' ' + version,
      licenseUrl: 'https://creativecommons.org/licenses/' + code + '/' + version + '/'
    };
  }
  return null;
}

function licenseMatches(license, raw) {
  if (!raw || !license?.licenseUrl) return true;
  if (typeof raw !== 'string') return false;
  const page = webAddress(raw.replace(/^http:\/\/creativecommons\.org\//, 'https://creativecommons.org/'));
  return Boolean(page && (page.origin + page.pathname).replace(/\/$/, '') === license.licenseUrl.slice(0, -1));
}

function sourceItem(item, size, duration) {
  const details = [item.creator, item.provider, item.license];
  if (Number.isFinite(duration) && duration > 0) details.push(clock(duration / 1000));
  if (Number.isSafeInteger(size) && size > 0) {
    details.push(sizeLabel(size));
    if (size > maxAudioBytes && item.audioUrl) {
      item.audioUrl = null;
      item.note = '超过 64 MiB，仅提供来源页。';
    }
  }
  item.info = details.filter(Boolean).join(' · ');
  return item;
}

function neteaseId(raw) {
  const url = webAddress(raw);
  if (!url || url.origin + url.pathname !== meting || url.searchParams.get('server') !== 'netease') return null;
  const id = url.searchParams.get('id');
  return /^\d{1,18}$/.test(id) ? id : null;
}

async function neteaseTracks(term, signal) {
  const params = new URLSearchParams({ server: 'netease', type: 'search', id: term });
  const data = await requestJson(meting + '?' + params, signal);
  if (!Array.isArray(data)) throw new Error('曲目服务暂时不可用。');
  const items = [];
  for (const song of data.slice(0, 100)) {
    const id = neteaseId(song?.url);
    if (!id || typeof song.title !== 'string') continue;
    items.push({
      title: song.title.slice(0, 250),
      info: String(song.author || '未知歌手').slice(0, 250),
      url: 'https://music.163.com/#/song?id=' + id,
      lyricId: neteaseId(song.lrc) === id ? id : null
    });
  }
  return items;
}

// Commons returns a small HTML fragment for the author. Never parse it in
// the document or resolve embedded images. The file page remains authoritative.
function commonsArtist(raw) {
  if (typeof raw !== 'string') return '';
  return plain(raw.slice(0, 4096).replace(/<[^<>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' '), 160);
}

function commonsLicense(label) {
  if (/^CC0(?: 1\.0)?$/i.test(label)) return ccLicense('cc0', '1.0');
  if (/^(Public domain|PD)$/i.test(label)) return { license: '公有领域 · 请核对适用地区' };
  const match = /^CC (BY(?:-SA)?) (\d\.\d)$/i.exec(label);
  return match && ccLicense(match[1].toLowerCase(), match[2]);
}

async function commonsTracks(term, signal) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*',
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist'
  });
  // An exact file name needs only the metadata API, not the full-text index.
  if (/^File:[^|]+$/i.test(term)) params.set('titles', term);
  else {
    params.set('generator', 'search');
    params.set('gsrnamespace', '6');
    params.set('gsrsearch', term + ' filetype:audio');
    params.set('gsrlimit', '30');
  }
  const data = await requestJson(mediaApi + '?' + params, signal);
  if (data?.error) throw new Error('维基共享资源暂时繁忙，请稍后重试。');
  const pages = data?.query?.pages;
  if (!Array.isArray(pages)) return [];
  const items = [];
  for (const file of pages.slice(0, 30).sort((a, b) => a?.index - b?.index)) {
    const info = file?.imageinfo?.[0];
    const audioUrl = commonsFile(info?.url);
    if (!audioUrl || !Number.isSafeInteger(file.pageid) || file.pageid <= 0 || !plain(file.title)) continue;
    const label = plain(info.extmetadata?.LicenseShortName?.value, 80);
    const parsed = commonsLicense(label);
    const license = licenseMatches(parsed, info.extmetadata?.LicenseUrl?.value) ? parsed : null;
    items.push(sourceItem({
      title: plain(file.title).replace(/^File:/, ''), provider: '维基共享资源',
      creator: commonsArtist(info.extmetadata?.Artist?.value),
      url: 'https://commons.wikimedia.org/?curid=' + file.pageid,
      ...(license || { license: label || '许可未标明', note: '请在来源页确认使用条件。' }),
      audioUrl: license ? audioUrl : null
    }, info.size, info.duration * 1000));
  }
  return items;
}

// A CC label describes the work, not the host's download policy. Jamendo
// stream URLs lack its download permission flag, so only link to the artist page.
function openverseItem(hit) {
  const title = plain(hit?.title);
  const landing = webAddress(hit?.foreign_landing_url);
  const license = ccLicense(hit?.license, hit?.license_version);
  if (!title || !landing || !license || hit.mature === true) return null;
  let provider, audioUrl, note;
  if (hit.source === 'wikimedia_audio' && landing.origin === 'https://commons.wikimedia.org') {
    provider = 'Openverse · 维基共享资源';
    audioUrl = commonsFile(hit.url);
  } else if (hit.source === 'freesound' && landing.origin === 'https://freesound.org') {
    provider = 'Openverse · Freesound 预览音频';
    audioUrl = freesoundFile(hit.url);
  } else if (hit.source === 'jamendo' && landing.origin === 'https://www.jamendo.com') {
    provider = 'Openverse · Jamendo';
    note = '无法确认下载权限，请前往来源页。';
  } else return null;

  if (!licenseMatches(license, hit.license_url)) {
    audioUrl = null;
    note = '请在来源页核对具体许可版本。';
  }
  return sourceItem({
    title, creator: plain(hit.creator, 160), provider, url: landing.href,
    ...license, audioUrl, note: audioUrl ? '' : (note || '没有合适的音频直链，请查看来源页。')
  }, hit.filesize, hit.duration);
}

async function openverseTracks(term, signal) {
  const scope = $('ovScope').value;
  const params = new URLSearchParams({ q: term, license: 'cc0,by,by-sa', page_size: 20 });
  if (scope !== 'catalog') params.set('source', 'wikimedia_audio,freesound');
  if (scope === 'long') params.set('length', 'medium,long');
  const data = await requestJson(openverseApi + '?' + params, signal);
  if (!Array.isArray(data?.results)) throw new Error('Openverse 暂时无法提供搜索结果。');
  return data.results.slice(0, 20).map(openverseItem).filter(Boolean)
    .sort((a, b) => Number(Boolean(b.audioUrl)) - Number(Boolean(a.audioUrl)));
}

// Custom playlists reference files on their own origin only. Resolve relative
// paths against the list URL, never against file:// or the running application.
function userServer() {
  const url = webAddress(customUrl.value);
  if (!url) throw new Error('请用不含账号密码的 HTTPS 地址。本机也可用 http://localhost 或 http://127.0.0.1。');
  return url;
}

function customItem(entry, server) {
  const raw = typeof entry === 'string' ? entry : entry?.url;
  const url = webAddress(raw, server);
  if (!url || url.origin !== server.origin) return null;
  let basename = url.pathname.split('/').pop();
  try { basename = decodeURIComponent(basename); } catch { /* Keep the escaped name. */ }
  return sourceItem({
    title: plain(entry?.title) || plain(basename) || '自定义音频',
    creator: plain(entry?.artist, 160),
    provider: '自定义音源 · ' + server.host,
    audioUrl: url.href
  });
}

function playlistEntries(text, api) {
  const input = text.trim();
  if (api || /^[\[{]/.test(input)) {
    let data;
    try { data = JSON.parse(input); } catch { throw new Error('歌单不是有效的 JSON。'); }
    const entries = Array.isArray(data) ? data : data?.tracks;
    if (!Array.isArray(entries)) throw new Error('请返回曲目数组，或包含 tracks 数组的 JSON。');
    return { entries: entries.slice(0, 1000), skipped: Math.max(0, entries.length - 1000) };
  }
  if (/^#EXT-X-/im.test(input)) throw new Error('暂不支持 HLS 流媒体，请使用音频文件歌单。');
  if (!input || input.startsWith('<') || /[\u0000-\u0008\u000e-\u001f]/.test(input)) {
    throw new Error('没有读到文本歌单，请核对地址和访问权限。');
  }
  const entries = [];
  const extended = /^#EXTM3U\b/i.test(input);
  let skipped = 0;
  let title;
  for (const row of input.split(/\r\n?|\n/)) {
    const line = row.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) title = line.split(',').slice(1).join(',');
    if (line.startsWith('#')) continue;
    if (entries.length >= 1000) { skipped++; continue; }
    if (!extended && !/^(?:https?:\/\/|\/|\.\.?\/)/i.test(line) &&
        !/\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|mp4)(?:[?#]|$)/i.test(line)) {
      throw new Error('请提供 JSON 或 M3U 歌单。无扩展名的相对地址请放在带 #EXTM3U 标头的歌单里。');
    }
    entries.push({ title, url: line });
    title = '';
  }
  return { entries, skipped };
}

async function customTracks(term, signal) {
  const server = userServer();
  const api = customMode.value === 'api';
  if (api) server.searchParams.set('q', term);
  const { entries, skipped } = playlistEntries(await requestText(server.href, signal), api);
  const items = entries.map(entry => customItem(entry, server)).filter(Boolean);
  if (entries.length && !items.length) throw new Error('没有有效的同源音频地址，请检查协议、主机和端口。');
  return { items, skipped: skipped + entries.length - items.length };
}
