# Third-party notices

## MP3 encoding

Vocal Reducer uses [lamejs 1.2.1](https://www.npmjs.com/package/lamejs/v/1.2.1) by Alex Zhukov, derived from jump3r and [LAME](https://lame.sourceforge.net/). The package declares LGPL-3.0. Its license notice is reproduced in [LICENSES/lamejs.txt](LICENSES/lamejs.txt). The full texts of the [GNU Lesser General Public License version 3](LICENSES/LGPL-3.0.txt) and [GNU General Public License version 3](LICENSE) accompany this distribution.

The build embeds the readable upstream `lame.all.js` as a separate, non-executable text block with the ID `lame-source` in `index.html`. It is passed to a dedicated Worker for MP3 export. No changes were made to the codec logic. The build normalizes line endings and trailing spaces and includes the license texts in the HTML.

- [Upstream source repository](https://github.com/zhuker/lamejs)
- [Exact package with JavaScript source and build scripts](https://registry.npmjs.org/lamejs/-/lamejs-1.2.1.tgz)
- [LAME project](https://lame.sourceforge.net/)

To rebuild with a compatible modified encoder, install the pinned dependencies, replace `node_modules/lamejs/lame.all.js` with your readable build, then run `npm run build` and the browser tests. Keep the applicable notices with redistributions.

Playwright and its dependencies are development tools. They are not embedded in the distributed HTML. Audio, lyrics and third-party search results are not included in this repository. The built-in example is synthesized by `src/audio.js`.
