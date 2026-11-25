import { test } from "node:test";
import assert from "node:assert/strict";
import { filterEntries, matches } from "../filter";
import { parseQuery, QuerySyntaxError } from "../query";
import { LogEntry } from "../types";

function entry(overrides: Partial<LogEntry>): LogEntry {
  return {
    lineNumber: 1,
    level: "I",
    tag: "OrderConfig",
    message: "syncListOrder() 已登",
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
  const both = filterEntries(ALL, "message:写入 & message:IllegalStateException");
  assert.equal(both.entries.length, 1);
  const either = filterEntries(ALL, "message:写入 message:命中");
  assert.equal(either.entries.length, 2);
});

test("thread 匹配线程名", () => {
  const outcome = filterEntries(ALL, "thread:safelog-writer");
  assert.equal(outcome.entries.length, 2);
  assert.equal(outcome.entries.every((item: LogEntry) => item.threadName === "safelog-writer"), true);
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
