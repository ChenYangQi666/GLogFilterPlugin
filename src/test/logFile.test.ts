import { test } from "node:test";
import assert from "node:assert/strict";
import { isSupportedLogExtension, isSupportedLogFileName } from "../logFile";

test("log 和 logcompr 扩展名忽略大小写", () => {
  assert.equal(isSupportedLogExtension("log"), true);
  assert.equal(isSupportedLogExtension("LOG"), true);
  assert.equal(isSupportedLogExtension(".logcompr"), true);
  assert.equal(isSupportedLogExtension("LogCompr"), true);
  assert.equal(isSupportedLogExtension("txt"), false);
  assert.equal(isSupportedLogExtension(null), false);
  assert.equal(isSupportedLogFileName("govee_1.log"), true);
  assert.equal(isSupportedLogFileName("govee_1.LOGCOMPR"), true);
  assert.equal(isSupportedLogFileName("govee_1.txt"), false);
});
