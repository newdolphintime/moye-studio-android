# 墨页 · 安卓端（Moye Android）

安卓端完整复用墨页 Studio 的核心引擎，并通过原生 Kotlin 桥接实现 **系统图库直连（MediaStore）** 与 **原生 EPUB 3.0 打包导出**。

## 核心特性

1. **直接访问系统图库**：
   - 自动读取手机系统相册（`全部照片`、相机、微信、截屏及所有自定义相册），无需手工指定路径；
   - 适配 Android 14+ 部分照片授权、Android 13 `READ_MEDIA_IMAGES` 与 Android ≤12 存储权限；
   - 原生 `ContentResolver.loadThumbnail` 硬件加速缩略图 + 24MB 内存 LRU 缓存 + 内容 SHA-256 去重。
2. **移动端专属交互**：
   - 底部 5 栏导航（目录 / 源码 / 预览 / 图库 / 封面），图库支持单击多选 + 一键「插入选中到光标处」；
   - 完整保留分卷管理、侧栏多选合并/标卷、全书搜索替换、字词桃花、标签高亮、全书段落缩进、CSS 模板与独立封面设计工作台。
3. **原生 EPUB 3.0 导出与阅读器分享**：
   - 使用 Kotlin `ZipOutputStream` + Android `Bitmap` 原生完成 EPUB 3.0 打包与长边 1600px 图片压缩（无需 Node.js / JRE）；
   - 导出后一键调用系统分享面板，直接发送到微信读书、静读天下、Kindle 等阅读器打开。

## 本地编译 APK

1. 同步最新桌面端核心脚本到安卓资源目录：
   ```bash
   node android/sync-web-assets.mjs
   ```
2. 使用 Android Studio 打开 `android/` 目录直接运行或构建 APK，或在已安装 JDK 17 与 Android SDK 的命令行执行：
   ```bash
   cd android
   gradle assembleDebug
   ```
   生成的安装包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

也可以直接在 GitHub Actions 中手动触发 `Build Android APK` 工作流云端出包。
