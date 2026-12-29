# 人声减弱器 Vocal Reducer

**[在线去人声](https://passerbysea.github.io/vocal-reducer/)**　[试听 12 秒合成示例](https://passerbysea.github.io/vocal-reducer/#try)　[下载离线版](https://github.com/passerbysea/vocal-reducer/releases/latest/download/index.html)　[English](README.en.md)

关掉原唱就找不到第一拍？用「跟唱 20%」留一点提示，唱熟后再试「最大减弱」。这是一款免费开源的练歌伴奏工具，在浏览器本地减弱立体声歌曲里的居中人声，支持实时对比和批量导出 MP3、WAV。

无需注册或上传录音。处理效果取决于混音，和声、混响可能保留，居中的乐器也可能变轻。

## 先听效果，再放自己的歌

1. [打开示例](https://passerbysea.github.io/vocal-reducer/#try)，戴上耳机点 **播放**。切换 **对比原声** 和 **返回调节**，听听中间的旋律和两侧伴奏有什么变化。
2. 拖入自己的立体声音频，点击 **跟唱 20%**。如果原唱仍然明显，把低频保留从 200 Hz 试着降到 100 Hz。鼓和贝斯太轻时，向上调回。
3. 选择 WAV 或 MP3 并导出。多首文件可以拖在一起，点 **沿用单曲设置**，再打包成一个 ZIP。

示例在本机生成，用一段居中的合成旋律模拟主唱。20% 是中置声音的保留设置，实际听到的人声音量会因录音而异。

<a href="https://passerbysea.github.io/vocal-reducer/#try"><img src="docs/preview.png" width="720" alt="打开试听示例。人声减弱器的跟唱预设保留 20% 的中置声音，低频保留 200 Hz，准备导出 MP3"></a>

## 离线使用

在网页版点 **下载离线版**，或从[正式版下载页](https://github.com/passerbysea/vocal-reducer/releases/latest)保存 `index.html`。如果浏览器限制下载网页文件，选择 [离线 ZIP 包](https://github.com/passerbysea/vocal-reducer/releases/latest/download/vocal-reducer-offline.zip) 并解压。双击 `index.html`，建议使用桌面版 Chrome 或 Edge，无需安装软件、搭服务器或下载模型。

## 适合什么录音

| 你听到的情况 | 建议 |
| --- | --- |
| 主唱在正中间，伴奏分布在左右 | 先试跟唱预设。麦克风干声越居中，通常越容易减弱。 |
| 混响、和声或主唱偏向一侧 | 会有残留。需要独立人声轨、鼓轨时，优先考虑专门的分轨工具。 |
| 左右声道完全相同 | 主唱和伴奏会一起变小。页面会给出提醒。 |
| 单声道或多声道文件 | 单声道可试听原声，多声道需先混缩。批量处理会跳过非双声道文件。 |
| 在手机单扬声器上听不到伴奏 | 差分信号合并为单声道后可能相消，建议用立体声耳机试听。 |

**0% 代表尽量减弱中置成分。** 位于中间的乐器也会受到影响。调整后的音频若出现削波提示，请降低整体音量再导出。

## 文件与隐私

- 输入包括浏览器可解码的 MP3、WAV、FLAC、M4A、OGG 等，实际支持取决于浏览器和编解码器。可以加载 UTF-8 的 LRC 歌词。
- 输出为 16 位 PCM WAV 或 192 kbps 双声道 MP3。浏览器解码可能重采样，MP3 还会引入编码延迟。请保留原文件。
- 批量队列逐首处理，同名输出自动加序号。默认打包成一个不压缩的 ZIP，也可逐首下载。普通 ZIP 有 4 GiB 的容量限制，长录音和大批量任务建议分批进行。
- 使用下载到本机的 HTML 时，单曲、批量、示例和本地歌词都可离线运行。程序不上传本地录音、文件名或歌词，不使用统计脚本。访问托管页面时，浏览器会先向托管服务请求网页。
- 只处理有权使用的音频。程序许可不改变音频、歌词和平台内容的使用条件。

### 可选联网搜索

想直接体验在线练歌，可以打开 **开启联网搜索**，点击 **在维基查找示例歌曲 Fixing My Brain**，核对来源后点 **载入**。页面会回到播放器，点 **播放** 和 **跟唱 20%**。也可选择 **Openverse**，点 **试搜 Free Software Song**，在结果中找带有 **载入** 按钮的立体声录音。

| 来源 | 能做什么 | 会访问哪里 |
| --- | --- | --- |
| Openverse | 检索开放录音。默认查中长录音，可切换到不限时长或包含站外曲目的全部来源。 | 搜索访问 `api.openverse.org`。载入时访问 `upload.wikimedia.org` 或 `cdn.freesound.org`。 |
| 维基共享资源 | 搜索音频，或用 `File:` 开头的完整文件名查找。可载入符合条件的录音。 | 搜索访问 `commons.wikimedia.org`，载入访问 `upload.wikimedia.org`。 |
| 自定义音源 | 输入授权音频直链、读取 JSON / M3U 歌单或接入自己的搜索接口。[查看接入示例](docs/custom-source.md)。 | 仅向你指定的服务器请求。筛选已读入的歌单不联网。 |
| 网易云音乐 | 搜歌、为当前单曲匹配歌词，试听在网易云官网进行。 | 第三方 `met.liiiu.cn` 接收关键词或歌曲 ID。 |
| Apple Music | 在官网搜索和试听。 | 点击搜索时打开 `music.apple.com`。 |

每次打开默认关闭。打开开关、选来源和输入文字都不会发请求。提交查询时，所选服务会收到关键词并看到网络地址。点击示例会向标明的服务查询示例曲目。点击外链会访问对应网站。关闭开关会取消未完成的在线请求，清除搜索词、结果和自定义地址。已载入的歌曲、歌词和来源说明保留在当前页面。

**来源与许可。** 联网搜索使用 [Openverse API](https://api.openverse.org/v1/)，未经 Openverse 背书或认证。Openverse 仅查询 CC0、CC BY 和 CC BY-SA 标记的结果。Freesound 提供的是预览音频。Jamendo 的结果缺少下载权限标记，只提供站外链接。维基共享资源还支持有公有领域标记的录音。单个在线音频上限 64 MiB。网络、限流、跨域设置和浏览器解码支持会影响实际可用性。

点击 **来源与许可** 核对录音、词曲和使用场景。**保存署名参考** 可另存曲名、作者、来源和许可等信息，分享前请核对并补充实际修改。[CC BY](https://creativecommons.org/licenses/by/4.0/deed.zh-hans) 要求适当署名、保留许可链接并标明修改。[CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans) 还要求按相同或兼容条款分享改编成果。实际以来源页所列许可版本为准。参见 [Openverse 条款](https://docs.openverse.org/terms_of_service) 和 [Wikimedia Commons 复用说明](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)。

## 工作原理

工具利用立体声的中置与侧向成分（Mid/Side）。预览和导出共用同一套 Web Audio 节点。设 `v` 为人声保留比例，`g` 为输出增益。

```text
mid = (L + R) / 2
side = (L - R) / 2
outMid = v × mid + (1 - v) × lowpass(mid)
outL = g × (outMid + side)
outR = g × (outMid - side)
```

低频保留设为 0 Hz 时关闭低通补偿。100% 保留且整体音量为 100% 时，处理链原样通过解码后的左右声道。实际人声的响度还取决于声像、频率和混响。编码工作在 Web Worker 中执行。

## 开发与测试

直接使用只需 `index.html`。修改源码时使用 Node.js 22 或更新版本。

```sh
npm ci --ignore-scripts
npm run build
npx playwright install chromium
npm test
npm run check
```

- `src/` 存放界面、音频处理、编码线程、歌词、批量导出与搜索逻辑。
- `scripts/build.mjs` 将源码、可读的编码器和许可文本打包为根目录的 `index.html`，同时生成内联脚本的内容安全策略哈希。修改源码后请重新构建，并一起提交生成文件。
- `tests/` 在真实浏览器中导入合成音频、回读导出文件，并检查声道、频率响应、ZIP 校验和、取消操作及联网边界。搜索测试使用本地模拟响应。
- `npm run check` 验证当前单文件与源码一致。要独立验证仓库原本的产物，可在安装依赖后、重新构建前先运行一次。

本项目从 `main` 分支根目录发布 GitHub Pages。网页和离线版共用同一份 `index.html`。自行部署时，请在 `src/index.html` 更新规范网址、分享图地址和项目链接，再重新构建。

## 许可

本项目代码采用 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）。内置 MP3 编码器为 Alex Zhukov 的 [lamejs 1.2.1](https://github.com/zhuker/lamejs)，基于 [LAME](https://lame.sourceforge.net/)，按其 [LGPL-3.0](LICENSES/LGPL-3.0.txt) 和[上游声明](LICENSES/lamejs.txt)提供。详见[第三方说明](THIRD_PARTY_NOTICES.md)。
