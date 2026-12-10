import { test } from "node:test";
import assert from "node:assert/strict";
import { filterEntries, matches } from "../filter";
import { parseLog } from "../parseLog";
import { parseQuery, QuerySyntaxError } from "../query";
import { LogEntry } from "../types";

const SAMPLE_TIME_MS: number = new Date(2026, 10, 23, 15, 45, 0, 455).getTime();

function entry(overrides: Partial<LogEntry>): LogEntry {
  return {
    lineNumber: 1,
    level: "I",
    tag: "OrderConfig",
    message: "syncListOrder() 已登",
    timestampMs: SAMPLE_TIME_MS,
    threadId: "478393048640",
    threadName: "safelog-writer",
    lines: ["2026-11-23 15:45:00.455 [tid-478393048640 safelog-writer] [I] OrderConfig syncListOrder() 已登"],
    ...overrides,
  };
}

const ORDER_I: LogEntry = entry({});
const ACCOUNT_W: LogEntry = entry({
  level: "W",
  tag: "AccountSecureStore",
  message: "loadAccount 命中",
  threadName: "com.govee.home",
  threadId: "482215575632",
});
const ORDER_E: LogEntry = entry({
  level: "E",
  message: "写入失败\njava.lang.IllegalStateException",
});
const CACHE_I: LogEntry = entry({
  tag: "GlobalCache",
  message: "取出 key=account",
  threadName: "main",
  threadId: "1",
});

const ALL: LogEntry[] = [ORDER_I, ACCOUNT_W, ORDER_E, CACHE_I];

test("多个 tag 是或者", () => {
  const outcome = filterEntries(ALL, "tag:OrderConfig tag:AccountSecureStore");
  assert.equal(outcome.error, null);
  assert.deepEqual(
    outcome.entries.map((item: LogEntry) => item.tag),
    ["OrderConfig", "AccountSecureStore", "OrderConfig"],
  );
});

test("tag 与 level 同时写是并且，level 含更严重的级别", () => {
  const outcome = filterEntries(ALL, "tag:OrderConfig level:W");
  assert.equal(outcome.error, null);
  assert.equal(outcome.entries.length, 1);
  assert.equal(outcome.entries[0].level, "E");
});

test("level:I 保留 I、W、E", () => {
  const outcome = filterEntries(ALL, "level:I");
  assert.equal(outcome.entries.length, 4);
  const warnings = filterEntries(ALL, "level:WARN");
  assert.deepEqual(
    warnings.entries.map((item: LogEntry) => item.level),
    ["W", "E"],
  );
});

test("排除 tag，括号和显式或与并且", () => {
  const excluded = filterEntries(ALL, "-tag:GlobalCache");
  assert.equal(excluded.entries.some((item: LogEntry) => item.tag === "GlobalCache"), false);
  const grouped = filterEntries(ALL, "(tag:OrderConfig | tag:AccountSecureStore) & level:E");
  assert.equal(grouped.entries.length, 1);
  assert.equal(grouped.entries[0].level, "E");
});

test("tag:syncListOrder() 的括号属于值，不写字段时搜正文", () => {
  const byTag = filterEntries(ALL, "tag:syncListOrder()");
  assert.equal(byTag.entries.length, 0);
  const byMessage = filterEntries(ALL, "syncListOrder()");
  assert.equal(byMessage.entries.length, 1);
  assert.equal(byMessage.entries[0].tag, "OrderConfig");
});

test("显式 & 要求正文同时包含两个词", () => {
  const both = filterEntries(ALL, "message~:写入 & message~:IllegalStateException");
  assert.equal(both.entries.length, 1);
  const either = filterEntries(ALL, "message~:写入 message~:命中");
  assert.equal(either.entries.length, 2);
});

test("thread 精确匹配线程名或线程号", () => {
  const outcome = filterEntries(ALL, "thread:safelog-writer");
  assert.equal(outcome.entries.length, 2);
  assert.equal(outcome.entries.every((item: LogEntry) => item.threadName === "safelog-writer"), true);
  const byId = filterEntries(ALL, "thread:478393048640");
  assert.equal(byId.entries.length, 2);
  assert.equal(filterEntries(ALL, "thread:Safelog-writer").entries.length, 0);
});

test("空条件、非法级别和不支持的字段", () => {
  assert.equal(parseQuery("   "), null);
  assert.equal(filterEntries(ALL, "  ").entries.length, 4);
  assert.throws(() => parseQuery("level:verbosee"), QuerySyntaxError);
  const bad = filterEntries(ALL, "level:verbosee");
  assert.match(bad.error ?? "", /无法识别的级别/);
  assert.throws(() => parseQuery("package:mine"), /不支持的字段 package/);
});

test("tag 忽略大小写，竖线可以一次写多个 tag", () => {
  const outcome = filterEntries(ALL, "tag:orderconfig|accountsecurestore");
  assert.equal(outcome.error, null);
  assert.deepEqual(
    outcome.entries.map((item: LogEntry) => item.tag),
    ["OrderConfig", "AccountSecureStore", "OrderConfig"],
  );
  const exact = filterEntries(ALL, "tag=:orderconfig");
  assert.equal(exact.entries.length, 2);
  assert.equal(exact.entries.every((item: LogEntry) => item.tag === "OrderConfig"), true);
});

test("精确 tag 不匹配前缀", () => {
  const node = parseQuery("tag=:Order");
  assert.ok(node);
  assert.equal(matches(ORDER_I, node), false);
  const exact = parseQuery("tag=:OrderConfig");
  assert.ok(exact);
  assert.equal(matches(ORDER_I, exact), true);
});

test("冒号是精确匹配，波浪冒号是模糊或正则", () => {
  const exact = parseQuery("tag:Order");
  assert.ok(exact);
  assert.equal(matches(ORDER_I, exact), false);
  const fuzzy = parseQuery("tag~:Order");
  assert.ok(fuzzy);
  assert.equal(matches(ORDER_I, fuzzy), true);
  const pattern = parseQuery("tag~:^order.*");
  assert.ok(pattern);
  assert.equal(matches(ORDER_I, pattern), true);
});

test("message 冒号是整句相等，波浪冒号按正则", () => {
  const partial = filterEntries(ALL, "message:syncListOrder()");
  assert.equal(partial.entries.length, 0);
  const exact = filterEntries(ALL, 'message:"syncListOrder() 已登"');
  assert.equal(exact.entries.length, 1);
  const fuzzy = filterEntries(ALL, "message~:syncListOrder");
  assert.equal(fuzzy.entries.length, 1);
  const wrongCase = filterEntries([entry({ message: "OK" })], "message:ok");
  assert.equal(wrongCase.entries.length, 0);
});

test("正则排除把竖线留在表达式里", () => {
  const system: LogEntry = entry({ tag: "System", message: "boot" });
  const ui: LogEntry = entry({ tag: "UI", message: "draw" });
  const mine: LogEntry = entry({ tag: "MyActivity", message: "open" });
  const outcome = filterEntries([system, ui, mine], "-tag~:System|UI");
  assert.equal(outcome.error, null);
  assert.deepEqual(
    outcome.entries.map((item: LogEntry) => item.tag),
    ["MyActivity"],
  );
});

test("level:debug 和 tag 要同时满足", () => {
  const retrofitDebug: LogEntry = entry({ level: "D", tag: "Retrofit", message: "okhttp" });
  const retrofitInfo: LogEntry = entry({ level: "I", tag: "Retrofit", message: "other" });
  const otherDebug: LogEntry = entry({ level: "D", tag: "OkHttp", message: "retrofit call" });
  const verbose: LogEntry = entry({ level: "V", tag: "Retrofit", message: "body" });
  const outcome = filterEntries(
    [retrofitDebug, retrofitInfo, otherDebug, verbose],
    "level:debug tag:retrofit",
  );
  assert.equal(outcome.error, null);
  assert.deepEqual(
    outcome.entries.map((item: LogEntry) => item.level),
    ["D", "I"],
  );
  const named = filterEntries([retrofitDebug, verbose], "Level:DEBUG");
  assert.deepEqual(
    named.entries.map((item: LogEntry) => item.level),
    ["D"],
  );
});

test("age 以文件里最新日志为终点", () => {
  const newestMs: number = new Date(2026, 10, 25, 11, 3, 0, 0).getTime();
  const secondMs: number = 1000;
  const older: LogEntry = entry({ timestampMs: newestMs - 90 * secondMs, tag: "Retrofit", message: "old" });
  const recent: LogEntry = entry({ timestampMs: newestMs - 20 * secondMs, tag: "Retrofit", level: "W", message: "recent" });
  const newest: LogEntry = entry({ timestampMs: newestMs, tag: "Other", level: "D", message: "now" });
  const undated: LogEntry = entry({ timestampMs: null, tag: "Retrofit", message: "no time" });
  const rows: LogEntry[] = [older, recent, newest, undated];
  const withinMinute = filterEntries(rows, "age:1m");
  assert.equal(withinMinute.error, null);
  assert.deepEqual(
    withinMinute.entries.map((item: LogEntry) => item.message),
    ["recent", "now"],
  );
  const withinNinety = filterEntries(rows, "age:1m30s");
  assert.deepEqual(
    withinNinety.entries.map((item: LogEntry) => item.message),
    ["old", "recent", "now"],
  );
  const olderThanHalfMinute = filterEntries(rows, "-age:30s");
  assert.deepEqual(
    olderThanHalfMinute.entries.map((item: LogEntry) => item.message),
    ["old", "no time"],
  );
});

test("级别、标签、正文排除和时间范围可以叠在一起", () => {
  const text: string = [
    "2026-11-25 11:00:00.000[tid-1 main]\t[D]\tRetrofit heartbeat",
    "2026-11-25 11:02:10.000[tid-1 main]\t[D]\tRetrofitClient <-- 200",
    "2026-11-25 11:02:40.000[tid-1 main]\t[I]\tOkHttp skip retrofit",
    "2026-11-25 11:03:00.000[tid-1 main]\t[V]\tRetrofit verbose",
  ].join("\n");
  const parsed = parseLog(text);
  const outcome = filterEntries(parsed.entries, "level:debug tag~:retrofit -message~:heartbeat age:1m");
  assert.equal(outcome.error, null);
  assert.equal(outcome.entries.length, 1);
  assert.equal(outcome.entries[0].tag, "RetrofitClient");
  assert.equal(outcome.entries[0].message, "<-- 200");
});

test("非法时间和 level 正则会被拒绝", () => {
  assert.throws(() => parseQuery("age:10"), /无法识别的时间范围/);
  assert.throws(() => parseQuery("age~:1m"), /age 只支持/);
  assert.throws(() => parseQuery("level~:debug"), /level 只支持/);
  assert.throws(() => parseQuery("is:verbosee"), /无法识别的 is 条件/);
  assert.throws(() => parseQuery("is~:debug"), /is 只支持/);
  const bad = filterEntries(ALL, "age:10x");
  assert.match(bad.error ?? "", /无法识别的时间范围/);
});

test("is 只保留精确级别，而 level 保留更严重级别", () => {
  const debug = entry({ level: "D", tag: "Retrofit", message: "ok" });
  const info = entry({ level: "I", tag: "Retrofit", message: "ok" });
  const error = entry({ level: "E", tag: "Other", message: "ok" });
  const rows = [debug, info, error];

  const exact = filterEntries(rows, "is:Debug");
  assert.equal(exact.error, null);
  assert.deepEqual(exact.entries.map((item: LogEntry) => item.level), ["D"]);

  const combined = filterEntries(rows, "is:debug tag:Retrofit");
  assert.deepEqual(combined.entries, [debug]);

  const either = filterEntries(rows, "is:debug|info");
  assert.deepEqual(either.entries.map((item: LogEntry) => item.level), ["D", "I"]);
});

test("is:crash 和 is:stacktrace 按级别及续行内容判断", () => {
  const crash = entry({
    level: "E",
    message: "写入失败\njava.lang.IllegalStateException",
    lines: ["header", "java.lang.IllegalStateException"],
  });
  const plainError = entry({ level: "E", message: "写入失败", lines: ["header"] });
  const stackInfo = entry({
    level: "I",
    message: "调用栈",
    lines: ["header", "\tat com.govee.OrderConfig.write"],
  });

  assert.deepEqual(filterEntries([crash, plainError, stackInfo], "is:crash").entries, [crash]);
  assert.deepEqual(filterEntries([crash, plainError, stackInfo], "is:stacktrace").entries, [crash, stackInfo]);
});

test("line 和 thread 正则可以匹配完整日志", () => {
  const withLines = {
    ...ORDER_E,
    lines: ["header", "java.lang.IllegalStateException: boom"],
  };
  const outcome = filterEntries([withLines], "line~:IllegalStateException thread:safelog-writer");
  assert.equal(outcome.error, null);
  assert.deepEqual(outcome.entries, [withLines]);
});
