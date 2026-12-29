# Vocal Reducer — a browser-based vocal remover for karaoke

**[Open the app](https://passerbysea.github.io/vocal-reducer/)**　[Try a 12-second demo](https://passerbysea.github.io/vocal-reducer/#try)　[Download the offline HTML](https://github.com/passerbysea/vocal-reducer/releases/latest/download/index.html)　[简体中文](README.md)

Reduce center-panned vocals in stereo recordings directly in your browser. The interface is in Simplified Chinese. The complete local tool fits in one HTML file and runs offline without a server, an account or a model download.

## Try it

1. [Open the demo](https://passerbysea.github.io/vocal-reducer/#try). Press **播放** to listen, **对比原声** to compare with the original and **返回调节** to switch back. The example synthesizes a centered melody locally to simulate a singer.
2. Drop a stereo recording and try **跟唱 20%**. The sliders control the remaining center signal, bass cutoff in Hz and output volume. Start at 200 Hz and lower the cutoff if the lead remains too loud.
3. Select 16-bit PCM WAV or 192 kbps stereo MP3. For several files, use **批量处理** and select **沿用单曲设置** to reuse your settings. Export one uncompressed ZIP or download individual files.

<a href="https://passerbysea.github.io/vocal-reducer/#try"><img src="docs/preview.png" width="720" alt="Try the stereo audio preview with the karaoke preset, bass cutoff, volume and MP3 export"></a>

## Offline use

Choose **下载离线版** in the web app or download `index.html` from the [latest release](https://github.com/passerbysea/vocal-reducer/releases/latest). You can also [download and extract the offline ZIP](https://github.com/passerbysea/vocal-reducer/releases/latest/download/vocal-reducer-offline.zip). Open `index.html` in a recent desktop version of Chrome or Edge.

## What to expect

The Web Audio graph attenuates the mid signal and mixes back a low-pass filtered copy. The side signal is retained. Turning the cutoff down to 0 Hz disables bass compensation. Centered instruments can fade along with the voice. Reverb, harmonies and off-center vocals may remain. Monitor in stereo because summing the output to mono can cancel the side signal.

The tool does not generate independent stems. Mono input is for preview only. Batch export skips files with other than two channels and reports decoding errors individually. Browser decoding can resample the input. Keep your originals. Split large batches to manage memory and stay below the classic ZIP size limit of 4 GiB.

## Privacy and optional services

Local processing, the demo and UTF-8 LRC lyrics work offline. The app does not upload local file names, audio or lyrics. Opening a hosted copy requires fetching the page from its host.

Online access is off on each launch. The switch and source selector send no requests. Only submitting a search or selecting a sample sends a query. The service sees the search text and network address. Audio is fetched only on request, up to 64 MiB per file. Turning online access off aborts pending requests and clears the query, server address and results. The loaded recording and its source information remain available.

- **Openverse** uses the [Openverse API](https://api.openverse.org/v1/) and is not endorsed or certified by Openverse. Try **试搜 Free Software Song**. The search filters for CC0, CC BY and CC BY-SA. Medium and long recordings are selected by default. Results can include Wikimedia Commons audio, Freesound previews and, in the full catalog, links to Jamendo pages. Jamendo streams without confirmed download permission are never imported.
- **维基共享资源** searches `commons.wikimedia.org`. Use keywords or a complete `File:` title. The **Fixing My Brain** example uses an exact filename. Click **载入** to import an eligible recording. The two public search options fetch audio from `upload.wikimedia.org` or `cdn.freesound.org`.
- **自定义音源** accepts a trusted direct URL, a UTF-8 JSON or M3U playlist, or a GET search endpoint using the `q` parameter. Return an array of objects with `title`, `artist` and `url`. All tracks must share the server’s origin. Use HTTPS or loopback HTTP. Requests omit credentials and reject redirects. See [examples and limits](docs/custom-source.md).
- **网易云音乐** searches and matches lyrics via the third-party service `met.liiiu.cn`. Listening opens the official NetEase site. **Apple Music** searches open `music.apple.com`.

Verify the rights and license on each source page, including any attribution and share-alike requirements. **保存署名参考** downloads a separate credit note to check and complete before sharing. See the [Openverse terms](https://docs.openverse.org/terms_of_service).

## Development

Use Node.js 22 or later. Run `npm ci --ignore-scripts`, then `npm run check` to verify the committed HTML. Edit `src/` and run `npm run build` to regenerate `index.html`. Install the test browser with `npx playwright install chromium`, then run `npm test`. The tests use synthesized audio and mocked search responses.

## License

The application is licensed under [GPL-3.0-only](LICENSE). The bundled [lamejs](https://github.com/zhuker/lamejs) encoder is distributed under its own [LGPL-3.0 terms](LICENSES/LGPL-3.0.txt). See [third-party notices](THIRD_PARTY_NOTICES.md).
