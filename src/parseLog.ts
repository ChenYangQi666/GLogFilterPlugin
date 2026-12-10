import { DisplayRow, LevelLetter, LogEntry, ParseResult } from "./types";

/**
 * 明文 safelog 头：
 * 2026-11-23 15:45:00.455 [tid-478393048640 safelog-writer] [I] OrderConfig syncListOrder()
 * 时间后面可以紧贴 [tid，也可以用空格或 Tab。
 */
const HEADER_PATTERN: RegExp =
  /^\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\s*\[tid-(\d+)\s+([^\]]*)\]\s*\[([VDIWEA])\]\s*(.*)$/;

const TIMESTAMP_PATTERN: RegExp = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})$/;

const LEVELS: ReadonlySet<string> = new Set(["V", "D", "I", "W", "E", "A"]);

export function parseLog(text: string): ParseResult {
  const rawLines: string[] = text.split(/\r?\n/);
  const entries: LogEntry[] = [];
  let headerCount: number = 0;
  let current: LogEntry | null = null;
  rawLines.forEach((rawLine: string, index: number) => {
    const line: string = rawLine.replace(/\r$/, "");
    const header: LogEntry | null = parseHeader(line, index + 1);
    if (header) {
      headerCount += 1;
      current = header;
      entries.push(current);
      return;
    }
    if (current) {
      current.lines.push(line);
      current.message = current.message.length === 0 ? line : `${current.message}\n${line}`;
      return;
    }
    entries.push({
      lineNumber: index + 1,
      level: "I",
      tag: "",
      message: line,
      timestampMs: null,
      threadId: "",
      threadName: "",
      lines: [line],
    });
  });
  return { entries, headerCount };
}

function parseHeader(line: string, lineNumber: number): LogEntry | null {
  const matched: RegExpMatchArray | null = line.match(HEADER_PATTERN);
  if (!matched) {
    return null;
  }
  const levelText: string = matched[4];
  if (!LEVELS.has(levelText)) {
    return null;
  }
  const rest: string = matched[5] ?? "";
  const splitAt: number = rest.search(/\s/);
  const tag: string = splitAt === -1 ? rest : rest.slice(0, splitAt);
  const message: string = splitAt === -1 ? "" : rest.slice(splitAt).trim();
  return {
    lineNumber,
    level: levelText as LevelLetter,
    tag,
    message,
    timestampMs: parseTimestamp(matched[1] ?? ""),
    threadId: matched[2],
    threadName: (matched[3] ?? "").trim(),
    lines: [line],
  };
}

function parseTimestamp(value: string): number | null {
  const matched: RegExpMatchArray | null = value.match(TIMESTAMP_PATTERN);
  if (!matched) {
    return null;
  }
  const year: number = Number(matched[1]);
  const month: number = Number(matched[2]);
  const day: number = Number(matched[3]);
  const hour: number = Number(matched[4]);
  const minute: number = Number(matched[5]);
  const second: number = Number(matched[6]);
  const millisecond: number = Number(matched[7]);
  const date: Date = new Date(year, month - 1, day, hour, minute, second, millisecond);
  if (year >= 0 && year <= 99) {
    date.setFullYear(year);
  }
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second ||
    date.getMilliseconds() !== millisecond
  ) {
    return null;
  }
  return date.getTime();
}

export function toDisplayRows(entries: LogEntry[]): DisplayRow[] {
  const rows: DisplayRow[] = [];
  entries.forEach((entry: LogEntry) => {
    entry.lines.forEach((text: string, index: number) => {
      rows.push({
        lineNumber: entry.lineNumber + index,
        level: entry.level,
        text,
      });
    });
  });
  return rows;
}
