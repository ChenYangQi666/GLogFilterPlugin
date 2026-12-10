/** 文件里的级别字母，和 SafeLog 调用级别一致。 */
export type LevelLetter = "V" | "D" | "I" | "W" | "E" | "A";

export type LogKey = "tag" | "message" | "line" | "thread";

export type MatchMode = "contains" | "exact" | "regex";

export type IsTarget =
  | { kind: "level"; level: LevelLetter }
  | { kind: "crash" }
  | { kind: "stacktrace" };

export type QueryNode =
  | { kind: "and"; items: QueryNode[] }
  | { kind: "or"; items: QueryNode[] }
  | { kind: "not"; item: QueryNode }
  | { kind: "text"; key: LogKey; mode: MatchMode; value: string }
  | { kind: "level"; min: LevelLetter }
  | { kind: "age"; maxAgeMs: number }
  | { kind: "is"; target: IsTarget };

/** 一条日志。续行并进 lines 和 message，过滤时按整条判断。 */
export type LogEntry = {
  lineNumber: number;
  level: LevelLetter;
  tag: string;
  message: string;
  timestampMs: number | null;
  threadId: string;
  threadName: string;
  lines: string[];
};

export type ParseResult = {
  entries: LogEntry[];
  headerCount: number;
};

export type DisplayRow = {
  lineNumber: number;
  level: LevelLetter;
  text: string;
};
