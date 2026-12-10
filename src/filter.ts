import { IsTarget, LevelLetter, LogEntry, LogKey, MatchMode, QueryNode } from "./types";
import { parseQuery, QuerySyntaxError } from "./query";

const LEVEL_RANK: Readonly<Record<LevelLetter, number>> = {
  V: 0,
  D: 1,
  I: 2,
  W: 3,
  E: 4,
  A: 5,
};

export type FilterOutcome = {
  entries: LogEntry[];
  error: string | null;
};

export type FilterContext = {
  newestTimestampMs: number | null;
};

export function filterEntries(entries: LogEntry[], query: string): FilterOutcome {
  try {
    const node: QueryNode | null = parseQuery(query);
    const context: FilterContext = { newestTimestampMs: findNewestTimestamp(entries) };
    const matched: LogEntry[] = node ? entries.filter((entry: LogEntry) => matches(entry, node, context)) : entries.slice();
    return { entries: matched, error: null };
  } catch (err: unknown) {
    if (err instanceof QuerySyntaxError) {
      return { entries, error: err.message };
    }
    throw err;
  }
}

export function matches(entry: LogEntry, node: QueryNode, context: FilterContext = { newestTimestampMs: null }): boolean {
  switch (node.kind) {
    case "and":
      return node.items.every((item: QueryNode) => matches(entry, item, context));
    case "or":
      return node.items.some((item: QueryNode) => matches(entry, item, context));
    case "not":
      return !matches(entry, node.item, context);
    case "level":
      return LEVEL_RANK[entry.level] >= LEVEL_RANK[node.min];
    case "age":
      return matchesAge(entry, node.maxAgeMs, context.newestTimestampMs);
    case "is":
      return matchesIs(entry, node.target);
    case "text":
      return matchField(entry, node.key, node.mode, node.value);
    default:
      return false;
  }
}

function findNewestTimestamp(entries: readonly LogEntry[]): number | null {
  return entries.reduce((newest: number | null, entry: LogEntry): number | null => {
    if (entry.timestampMs === null) {
      return newest;
    }
    if (newest === null || entry.timestampMs > newest) {
      return entry.timestampMs;
    }
    return newest;
  }, null);
}

function matchesAge(entry: LogEntry, maxAgeMs: number, newestTimestampMs: number | null): boolean {
  if (entry.timestampMs === null || newestTimestampMs === null) {
    return false;
  }
  const ageMs: number = newestTimestampMs - entry.timestampMs;
  return ageMs <= maxAgeMs;
}

function matchesIs(entry: LogEntry, target: IsTarget): boolean {
  switch (target.kind) {
    case "level":
      return entry.level === target.level;
    case "crash":
      return (entry.level === "E" || entry.level === "A") && hasStackTrace(entry);
    case "stacktrace":
      return hasStackTrace(entry);
  }
}

function hasStackTrace(entry: LogEntry): boolean {
  if (entry.lines.length > 1) {
    return true;
  }
  return entry.message.includes("Exception") || entry.message.includes("\tat ");
}

function matchField(entry: LogEntry, key: LogKey, mode: MatchMode, value: string): boolean {
  if (key === "thread" && mode === "exact") {
    return entry.threadId === value || entry.threadName === value;
  }
  const ignoreCase: boolean = key === "tag";
  return matchText(fieldText(entry, key), mode, value, ignoreCase);
}

function fieldText(entry: LogEntry, key: "tag" | "message" | "line" | "thread"): string {
  switch (key) {
    case "tag":
      return entry.tag;
    case "message":
      return entry.message;
    case "line":
      return entry.lines.join("\n");
    case "thread":
      return `${entry.threadId} ${entry.threadName}`;
    default:
      return "";
  }
}

function matchText(haystack: string, mode: MatchMode, value: string, ignoreCase: boolean): boolean {
  const left: string = ignoreCase ? haystack.toLowerCase() : haystack;
  const right: string = ignoreCase ? value.toLowerCase() : value;
  switch (mode) {
    case "contains":
      return left.includes(right);
    case "exact":
      return left === right;
    case "regex":
      return new RegExp(value, ignoreCase ? "i" : "").test(haystack);
    default:
      return false;
  }
}
