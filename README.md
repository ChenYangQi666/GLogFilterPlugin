# GLog Filter

在 VS Code 里按 Android Studio Logcat 的写法过滤 Govee 明文 safelog。

## 安装

```bash
cd /Users/chenyangqi/workspace3/GLogFilterPlugin
npm install
npm run compile
```

VS Code 命令面板执行 **Extensions: Install Extension from Location...**，选中这个文件夹，然后重新加载窗口。

开发调试：用 VS Code 打开本文件夹，按 F5。

## 使用

打开 `.log` 文件，点编辑器标签栏右侧的过滤图标。顶部中间输入条件，回车或点「更新」。点某一行会在旁边打开原文件并定位到该行。

```text
tag:OrderConfig tag:AccountSecureStore
tag:orderconfig|accountsecurestore
tag:OrderConfig level:W
-tag:GlobalCache
(tag:OrderConfig | tag:AccountSecureStore) & level:E
thread:safelog-writer
syncListOrder()
```

Tag 匹配忽略大小写。同一字段写多次是「或」，`tag:aaa|bbb|ccc` 也是多个 Tag。空格是「并且」。`level:W` 表示 W 以及更严重的 E。`level:D` 匹配文件里的 `[D]`。加密的 `.logcompr` 不能打开。
