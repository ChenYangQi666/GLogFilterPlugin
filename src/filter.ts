import { LevelLetter, LogEntry, MatchMode, QueryNode } from "./types";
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

export function filterEntries(entries: LogEntry[], query: string): FilterOutcome {
  try {
    const node: QueryNode | null = parseQuery(query);
    const matched: LogEntry[] = node ? entries.filter((entry: LogEntry) => matches(entry, node)) : entries.slice();
    return { entries: matched, error: null };
  } catch (err: unknown) {
    if (err instanceof QuerySyntaxError) {
      return { entries, error: err.message };
    }
    throw err;
  }
}

export function matches(entry: LogEntry, node: QueryNode): boolean {
  switch (node.kind) {
    case "and":
      return node.items.every((item: QueryNode) => matches(entry, item));
    case "or":
      return node.items.some((item: QueryNode) => matches(entry, item));
    case "not":
      return !matches(entry, node.item);
    case "level":
      return LEVEL_RANK[entry.level] >= LEVEL_RANK[node.min];
    case "text":
      return matchText(fieldText(entry, node.key), node.mode, node.value, node.key === "tag");
    default:
      return false;
  }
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
