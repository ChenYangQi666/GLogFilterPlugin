# GLog Filter

在 Android Studio 里按 Logcat 语法过滤 Govee `.log` 和 `.logcompr` safelog。

当前安装包面向 Android Studio 2026.2（平台号 262）和 2026.3。本机已安装的 Android Studio 2026.2 可以直接装。

## 构建

用 Android Studio 自带的 JDK 25 跑 Gradle：

```bash
cd /Users/chenyangqi/workspace3/GLogFilterPlugin
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
./gradlew test buildPlugin
```

如果 Android Studio 不在默认位置，改 `gradle.properties` 里的 `androidStudioPath`。

安装包在 `build/distributions/glogfilter-0.3.0.zip`。

## 安装

1. Android Studio → Settings → Plugins。
2. 齿轮菜单 → Install Plugin from Disk...
3. 选中上面的 zip，重启 IDE。

## 使用

打开 `.log` 或 `.logcompr`，菜单 **Tools → GLog：过滤当前日志**，或按 `Alt+Shift+G`。底部出现 GLog 窗口。输入条件后回车，或点「更新」。点某一行会打开原文件并定位到该行。

在过滤结果中按 `Command+F`（macOS）或 `Ctrl+F`（Windows/Linux）可再次查找正文。支持区分大小写、全词和正则，显示当前匹配/总匹配数；Enter、上下按钮或 Shift+Enter 可循环定位，Esc 关闭查找栏。查找只高亮和跳转，不会再次过滤结果。

```text
level:debug tag:Retrofit
is:debug
is:crash
is:stacktrace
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

Tag 匹配忽略大小写。同一字段、同一种匹配连续写多次是「或」，`tag:aaa|bbb|ccc` 也是多个 Tag。空格和 `&` 是「并且」，`|` 是「或」。`level:debug` 表示 Debug 以及更严重的级别，也可以写 `level:D`。`is:debug` 只保留正好是 Debug 的日志，也可以写 `is:D` 或 `is:debug|info`。`is:crash` 保留带异常堆栈的 Error、Assert。`is:stacktrace` 保留带堆栈的日志。`age:30s`、`age:5m`、`age:2h`、`age:1d` 以文件里最新一条日志的时间为终点，也可以写成 `age:1m30s`。不写字段时按正文包含查找。
