import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceMatchIndex, searchDisplayRows } from "../resultSearch";
import { DisplayRow } from "../types";

function displayRow(text: string): DisplayRow {
  return { lineNumber: 1, level: "I", text };
}

test("默认忽略大小写并找出每行的全部出现位置", () => {
  const outcome = searchDisplayRows(
    [displayRow("Order order ORDER"), displayRow("other")],
    "order",
    { matchCase: false, wholeWords: false, regex: false },
  );
  assert.equal(outcome.error, null);
  assert.equal(outcome.matches.length, 3);
  assert.deepEqual(outcome.matches.map((item) => item.rowIndex), [0, 0, 0]);
  assert.deepEqual(outcome.matches.map((item) => item.start), [0, 6, 12]);
});

test("支持区分大小写", () => {
  const rows = [displayRow("Order order")];
  const insensitive = searchDisplayRows(rows, "order", { matchCase: false, wholeWords: false, regex: false });
  const sensitive = searchDisplayRows(rows, "order", { matchCase: true, wholeWords: false, regex: false });
  assert.equal(insensitive.matches.length, 2);
  assert.equal(sensitive.matches.length, 1);
  assert.equal(sensitive.matches[0].start, 6);
});

test("全词匹配不把下划线或配置名的一部分算作单词", () => {
  const outcome = searchDisplayRows(
    [displayRow("order OrderConfig order_config order-order")],
    "order",
    { matchCase: false, wholeWords: true, regex: false },
  );
  assert.equal(outcome.error, null);
  assert.deepEqual(outcome.matches.map((item) => item.start), [0, 31, 37]);
});

test("普通查询按字面处理，启用正则后按表达式处理", () => {
  const rows = [displayRow("a.c aXc")];
  const literal = searchDisplayRows(rows, "a.c", { matchCase: false, wholeWords: false, regex: false });
  const regex = searchDisplayRows(rows, "a.c", { matchCase: false, wholeWords: false, regex: true });
  assert.equal(literal.matches.length, 1);
  assert.equal(regex.matches.length, 2);
});

test("支持中文并报告无效正则", () => {
  const rows = [displayRow("写入失败：账号同步失败")];
  const chinese = searchDisplayRows(rows, "失败", { matchCase: false, wholeWords: false, regex: false });
  const invalid = searchDisplayRows(rows, "(", { matchCase: false, wholeWords: false, regex: true });
  assert.equal(chinese.matches.length, 2);
  assert.deepEqual(chinese.matches.map((item) => item.start), [2, 9]);
  assert.equal(invalid.matches.length, 0);
  assert.match(invalid.error ?? "", /正则表达式无效/);
});

test("空查询和零长度正则不会导致死循环", () => {
  const rows = [displayRow("ab")];
  const empty = searchDisplayRows(rows, "", { matchCase: false, wholeWords: false, regex: true });
  const zeroLength = searchDisplayRows(rows, "^|$", { matchCase: false, wholeWords: false, regex: true });
  assert.equal(empty.matches.length, 0);
  assert.equal(zeroLength.error, null);
  assert.ok(zeroLength.matches.length > 0);
  assert.ok(zeroLength.matches.every((item) => item.start <= item.end && item.end <= 2));
});

test("前后导航循环并正确处理空结果", () => {
  assert.equal(advanceMatchIndex(-1, 3, false), 0);
  assert.equal(advanceMatchIndex(-1, 3, true), 2);
  assert.equal(advanceMatchIndex(0, 3, false), 1);
  assert.equal(advanceMatchIndex(0, 3, true), 2);
  assert.equal(advanceMatchIndex(2, 3, false), 0);
  assert.equal(advanceMatchIndex(2, 3, true), 1);
  assert.equal(advanceMatchIndex(0, 0, false), -1);
});
