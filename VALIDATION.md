# 验证记录

日期：2026-10-08。环境：Windows 11 x64、Node.js 22.22.0、Electron 44.7.0。

## 转换引擎

`npm test`：10 项全部通过。

- H.264 MOV → MP4：视频与两条 AAC 音轨的逐流 SHA-256 均一致；轨道数量、分辨率、标题元数据保持。
- H.265 MOV → MP4：编码流 SHA-256 一致，正确设置 `hvc1` 标记。
- MP4 → MOV 往返转换：编码流 SHA-256 一致。
- MKV、MOV、AVI、TS 输出均可探测，保留视频与两条音轨。
- VP9 / Opus → WebM：编码流 SHA-256 一致。
- H.264 / AAC → WebM：明确报错，清理临时文件。
- 中文与空格路径、无音频视频、`.mvo` 扩展名按内容识别均正常。
- 同名结果自动编号，原文件和已有结果保持。
- 字幕按选项保留；不兼容的 SRT → MP4 在勾选保留时明确失败。
- 运行中取消、损坏输入、无效格式均按预期处理。

## 桌面程序

分别运行了源码桌面程序和最终 `release/win-unpacked/帧存 FrameKeep.exe`，以下检查均通过，未发现渲染脚本错误：

- 启动、初始按钮状态和默认保存位置。
- 文件选择、保存目录切换、MOV → MP4、完成提示。
- WebM 不兼容提示，保留文件并改选 MKV 重试成功。
- File 对象跨 preload 隔离桥接，拖入文件路径正确读取。
- renderer 的 `sandbox=true`、`contextIsolation=true`、`nodeIntegration=false`。
- 普通界面无法调用 Node.js `require`。

桌面截图已检查，见 `test-output/desktop-empty.png`、`desktop-done.png`、`packaged-empty.png`、`packaged-done.png`。

## 安装包

`npm run build` 成功生成 Windows x64 NSIS 安装器：

文件：`release/FrameKeep-Setup-1.0.0-x64.exe`

大小：148,530,410 字节，约 141.65 MiB。

SHA-256：`0B5BA310182E700EE12FBC36F5785D33042E4AD635E9FC96D6E683B483C8D310`

7-Zip 的安装包内嵌归档完整性测试返回 `Everything is Ok`。NSIS 尾部数据引起归档尾部提示，归档数据校验通过。打包后的 FFmpeg SHA-256 与下载的原始二进制一致，程序已实际调用其完成转换。

已验证打包后的程序运行及安装包归档完整性；没有在用户 Windows 中实际执行安装／卸载。安装器和可执行文件均未使用商业代码签名证书。

## 1.0.1：飞书 QT 导入修复

同日新增验证，使用一份实际 QuickTime `.qt` 样本。原始媒体、私人文件名与本地路径不随源码发布：

- 文件确认为 QuickTime 封装，H.264 High 视频、960×540、30 fps、603 帧，以及 AAC LC 双声道音频，时长约 20.13 秒。
- 旧版视频文件选择器未列入 `.qt`；1.0.1 已将其加入默认筛选，并在界面标注 QT。
- 无损转换生成独立 MP4 文件；原文件完整 SHA-256 在转换前后保持一致。
- 原 QT 与输出 MP4 的音频、视频流 SHA-256 分别完全一致。
- 源码程序和最终打包的 1.0.1 程序均用该真实文件验证选择导入、QT→MP4、WebM 不兼容报错和改选 MKV 重试。最终打包程序还验证了完整 DOM 拖入事件、File/preload 桥接及队列加载；全部通过，无渲染脚本错误。
- 测试截图使用软件渲染，避免隐藏测试窗口截图偶发的 GPU 捕获错误；正常应用渲染配置保持不变。

新版安装包：`release/FrameKeep-Setup-1.0.1-x64.exe`，148,530,480 字节。

SHA-256：`86FD5A0D17BF37E5B2CFF702464D63FD9549AC426B1905B6706048DC3A5FB7D8`。

打包版本确认为 1.0.1；安装包内嵌归档完整性校验通过。没有在用户 Windows 中执行安装／卸载。
