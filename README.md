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
level:debug tag:Retrofit
tag:orderconfig|accountsecurestore
tag~:Activity
-tag:System
-tag~:System|UI
message~:syncListOrder
age:30s
age:5m
level:info tag~:Device age:10m
(tag:OrderConfig | tag:AccountSecureStore) & level:E
thread:safelog-writer
syncListOrder()
```

`key:值` 是精确匹配，`key~:表达式` 是正则。正则不写 `^` `$` 时，相当于包含这段文字。`-` 放在条件前面表示排除，`-tag~:System|UI` 里的竖线属于正则。

Tag 匹配忽略大小写。同一字段、同一种匹配连续写多次是「或」，`tag:aaa|bbb|ccc` 也是多个 Tag。空格和 `&` 是「并且」，`|` 是「或」。`level:debug` 表示 Debug 以及更严重的级别，也可以写 `level:D`。`age:30s`、`age:5m`、`age:2h`、`age:1d` 以文件里最新一条日志的时间为终点，也可以写成 `age:1m30s`。不写字段时按正文包含查找。加密的 `.logcompr` 不能打开。
