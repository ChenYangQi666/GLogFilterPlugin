import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLog, toDisplayRows } from "../parseLog";

const SPACE_LOG: string = [
  "2026-11-23 15:45:00.455 [tid-478393048640 safelog-writer] [I] OrderConfig syncListOrder() 已登",
  "2026-11-23 15:45:00.456 [tid-482215575632 com.govee.home] [W] AccountSecureStore loadAccount 命中",
  "2026-11-23 15:45:00.457 [tid-1 main] [E] OrderConfig 写入失败",
  "java.lang.IllegalStateException: boom",
  "\tat com.govee.OrderConfig.write(OrderConfig.kt:1)",
].join("\n");

test("空格分隔的日志头能拆出 tag、级别和线程", () => {
  const parsed = parseLog(SPACE_LOG);
  assert.equal(parsed.headerCount, 3);
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries[0].tag, "OrderConfig");
  assert.equal(parsed.entries[0].level, "I");
  assert.equal(parsed.entries[0].threadName, "safelog-writer");
  assert.equal(parsed.entries[0].message, "syncListOrder() 已登");
  assert.equal(parsed.entries[0].timestampMs, new Date(2026, 10, 23, 15, 45, 0, 455).getTime());
  assert.equal(parsed.entries[1].tag, "AccountSecureStore");
  assert.equal(parsed.entries[1].level, "W");
});

test("异常栈并进上一条，过滤时不会丢掉", () => {
  const parsed = parseLog(SPACE_LOG);
  const errorEntry = parsed.entries[2];
  assert.equal(errorEntry.tag, "OrderConfig");
  assert.equal(errorEntry.level, "E");
  assert.equal(errorEntry.timestampMs, new Date(2026, 10, 23, 15, 45, 0, 457).getTime());
  assert.equal(errorEntry.lines.length, 3);
  assert.match(errorEntry.message, /IllegalStateException/);
  assert.equal(toDisplayRows([errorEntry]).length, 3);
  assert.equal(toDisplayRows([errorEntry])[1].lineNumber, 4);
});

test("Tab 紧贴时间戳的旧格式也能解析", () => {
  const line: string = " 2026-11-23 15:45:00.458[tid-9 worker]\t[I]\tDeviceInfoManager updateCache";
  const parsed = parseLog(line);
  assert.equal(parsed.headerCount, 1);
  assert.equal(parsed.entries[0].tag, "DeviceInfoManager");
  assert.equal(parsed.entries[0].message, "updateCache");
  assert.equal(parsed.entries[0].threadId, "9");
  assert.equal(parsed.entries[0].threadName, "worker");
});

test("非法日历时间不会被 JS 自动进位成有效时间", () => {
  const line = "2026-02-30 15:45:00.455 [tid-1 main] [I] OrderConfig message";
  const parsed = parseLog(line);
  assert.equal(parsed.entries[0].timestampMs, null);
});
