# 帧存 FrameKeep

Windows 桌面视频无损转封装工具。HTML / CSS / JavaScript 界面，Electron 桌面外壳，内置本地 FFmpeg 与 FFprobe。安装后可完全离线使用。

An offline Windows video remuxing tool with an HTML interface. Preserve original audio/video streams while converting QuickTime QT / MOV to MP4 and other supported containers.

源码采用 [MIT 许可证](LICENSE)。本仓库提供源码，安装包可按照下方构建步骤在 Windows 本地生成。第三方引擎的许可见 [第三方声明](THIRD_PARTY_NOTICES.txt)。

## 使用

1. 运行 `release/FrameKeep-Setup-1.0.1-x64.exe`，按安装向导选择目录。
2. 打开「帧存 FrameKeep」，拖入 QT / MOV 等视频，或点击选择多个文件。
3. 选择 MP4 / MOV / MKV / WebM / AVI / TS 和保存文件夹。
4. 点击「开始无损转换」。完成后点击「在文件夹中查看」。

默认保存到 Windows 下载文件夹。输出命名为 `原名_无损.mp4`，同名自动编号。原文件和已有结果不会覆盖。可取消当前转换和剩余队列，失败与取消时自动清理临时输出。

## 无损的含义

转换始终使用 FFmpeg `-c copy`，复制全部音视频轨道，不改变分辨率、帧率或重新编码。输出会校验音视频轨道数量及编码名称。容器、时间戳、索引和部分元数据可能改变，文件体积不一定更小，目标播放器还需支持原始编码。参见 [FFmpeg streamcopy 文档](https://ffmpeg.org/ffmpeg.html#Streamcopy)。

- MP4：常见 H.264 / H.265 + AAC 等；部分专业 MOV 编码无法装入 MP4。
- MOV：适合剪辑、ProRes / PCM 等。
- MKV：支持较多编码及多轨道，不兼容 MP4 时可尝试。
- WebM：VP8 / VP9 / AV1 + Vorbis / Opus 等；H.264 不能直接无损换入。
- AVI / TS：依实际编码、轨道和播放器支持决定。

默认复制全部视频与音频，并尝试保留元数据和章节。字幕、附件、时间码等数据轨道默认不包含，可勾选「同时保留字幕、附件与数据轨道」。如目标封装不能容纳所选轨道，转换明确失败，不会自动丢弃音视频或改为有损编码。损坏文件、无视频文件、无权限、磁盘空间不足也会报告错误。

「mvo」若指 MOV 的拼写错误，可直接拖入实际 MOV 文件；程序按文件内容识别，而非仅按扩展名识别。文件选择器也允许 `.mvo` 和所有文件。

1.0.1 修复了文件选择器遗漏 `.qt` 的问题。飞书导出的 `.qt` 属于 QuickTime 封装，可直接添加，无需先改名。已用实际飞书 QT 文件验证 MP4 转换及音视频流哈希一致性。

## 开发与构建

需要 Windows x64、Node.js 22.12 或更新版本，以及 npm。首次安装依赖需要联网下载 Electron / FFmpeg；运行程序不需要联网。

```powershell
git clone https://github.com/kcon0305/framekeep.git
cd framekeep
npm ci --registry=https://registry.npmjs.org
npm start
npm test
npm run build
```

`src/index.html` 是桌面程序的界面源码，直接在普通浏览器打开仅能预览界面；实际转换需要桌面程序提供本地文件及 FFmpeg 能力。此实现不依赖浏览器内存加载整个视频，适合较大的素材。

`npm run build` 生成 Windows x64 NSIS 安装器。当前构建没有代码签名证书，Windows 可能显示未知发布者提示。发布到其他用户前，可按 [electron-builder 文档](https://www.electron.build/code-signing-win)配置代码签名。

## 验证

自动测试创建真实 MOV 视频与两条 AAC 音轨，验证 MOV→MP4→MOV 的逐流 SHA-256 数据一致性、多音轨保留、WebM 兼容/不兼容行为、同名保护、取消清理和损坏文件处理。另有桌面 UI 与打包程序验证，结果见 `VALIDATION.md`。

UI 自动化脚本为 `tests/ui.cjs`，需要额外提供 Playwright 依赖。测试媒体在本地生成，不随仓库发布。可通过 `FRAMEKEEP_INPUT` 环境变量指定自己的测试文件。

## 参与贡献

欢迎通过 [Issues](https://github.com/kcon0305/framekeep/issues) 报告问题或提交 Pull Request。报告转换问题时，请提供输入封装、音视频编码、目标格式和错误日志；视频包含私人内容时请勿公开上传原文件。

程序源码采用 MIT；捆绑的第三方二进制具有各自许可，见 `THIRD_PARTY_NOTICES.txt` 和 `third-party/`。
