# GLog Filter

在 VS Code 里按 Android Studio Logcat 的写法过滤 Govee `.log` / `.logcompr` safelog。过滤视图直接替换当前文件标签页，不再额外打开一个 `GLog ...` 日志副本，也不会改写原文件。

## 安装与调试

```bash
npm install
npm run compile
```

VS Code 命令面板执行 **Extensions: Install Extension from Location...**，选择本文件夹后重新加载窗口。开发调试可用 VS Code 打开本文件夹并按 F5。

打包：

```bash
npm run package
```

## 使用

1. 用原生文本编辑器打开 `.log` 或 `.logcompr`。
2. 点击编辑器标题栏的过滤图标，或按 `Alt+Shift+G`，也可以从编辑器右键菜单执行 **GLog：过滤当前日志**。
3. 当前标签页会切换为 GLog 视图。输入条件后按 Enter 或点「更新」，结果只保留匹配的完整日志条目及其续行。
4. 单击结果行选中；双击或选中后按 Enter，会在同一个标签页切回原生文本编辑器并定位到原始行号。点「查看原文」可达到同样效果。
5. 再次点击过滤图标返回 GLog，本次会话会恢复该文件上次的查询和滚动位置。也可以右键文件，通过 **Open With... / 打开方式** 在文本编辑器和 GLog 之间切换。

在过滤结果中按 `Command+F`（macOS）或 `Ctrl+F`（Windows/Linux）可再次查找正文。支持区分大小写、全词和正则，显示当前匹配/总匹配数；Enter、Shift+Enter、上下按钮可循环定位，Esc 关闭查找栏。查找只高亮和跳转，不会再次过滤结果。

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

## 过滤规则

支持字段：`tag`、`message`、`line`、`thread`、`level`、`age`、`is`。

`key:值` 是精确匹配，`key=:值` 同义，`key~:表达式` 是正则；正则不写 `^`、`$` 时相当于包含这段文字。条件前加 `-` 表示排除，例如 `-tag~:System|UI` 中的竖线属于正则。

- Tag 匹配忽略大小写；同一字段、同一种匹配连续写多次是「或」，`tag:aaa|bbb|ccc` 也表示多个 Tag。
- 空格和 `&` 表示「并且」，`|` 表示「或」，括号可用于分组。
- `level:debug` 表示 Debug 及更严重级别，也可写 `level:D`、`level:WARN`。
- `is:debug` 只保留恰好 Debug 的日志，也支持 `is:D`、`is:debug|info`；`is:crash` 保留带异常堆栈的 Error/Assert，`is:stacktrace` 保留带堆栈的日志。
- `age:30s`、`age:5m`、`age:2h`、`age:1d` 以文件中最新一条日志的时间为终点，也支持 `age:1m30s`。
- `thread:safelog-writer` 或 `thread:478393048640` 精确匹配线程名或线程 ID；`line` 匹配包括日志头和续行的完整原文。
- 不写字段时按正文包含查找。引号可包裹含空格的完整值，括号在值内部时按普通字符处理。

每次执行过滤都会重新读取当前文档或文件，因此外部追加的新内容点一次「更新」即可看到。查询历史最多保留 20 条，空查询不会记入历史。

`.logcompr` 与 Android Studio 当前版本一样按 UTF-8 文本尝试解析；如果它实际是压缩或加密二进制，界面会提示未识别到 Govee 日志头，不会自动解压或解密。
