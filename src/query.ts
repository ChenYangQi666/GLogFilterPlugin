import { IsTarget, LevelLetter, LogKey, MatchMode, QueryNode } from "./types";

const KEYS: ReadonlySet<string> = new Set(["tag", "message", "line", "thread", "level", "age", "is"]);

const MILLISECONDS_PER_SECOND: number = 1000;
const SECONDS_PER_MINUTE: number = 60;
const MINUTES_PER_HOUR: number = 60;
const HOURS_PER_DAY: number = 24;

const AGE_UNIT_MS: Readonly<Record<string, number>> = {
  s: MILLISECONDS_PER_SECOND,
  m: SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
  h: MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
  d: HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND,
};

const AGE_PATTERN: RegExp = /^(?:\d+[smhd])+$/;

const LEVEL_ALIASES: Readonly<Record<string, LevelLetter>> = {
  V: "V",
  VERBOSE: "V",
  D: "D",
  DEBUG: "D",
  I: "I",
  INFO: "I",
  W: "W",
  WARN: "W",
  WARNING: "W",
  E: "E",
  ERROR: "E",
  A: "A",
  ASSERT: "A",
};

export class QuerySyntaxError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "QuerySyntaxError";
  }
}

/**
 * 空条件表示全部保留。
 * 空格是并且；同一个字段、同一种匹配连续写多次是或者：tag:A tag:B。
 * 显式 & 不把相同字段折成或者。| 的优先级低于并且。
 * key:value 精确匹配，key~:value 是正则（不写锚点时相当于包含）。
 * -key:value 排除精确项，-key~:pattern 排除正则。
 * age 以文件中最新一条日志的时间为终点。
 */
export function parseQuery(source: string): QueryNode | null {
  const parser: Parser = new Parser(source);
  return parser.parse();
}

class Parser {
  private readonly source: string;
  private index: number;

  public constructor(source: string) {
    this.source = source;
    this.index = 0;
  }

  public parse(): QueryNode | null {
    this.skipWhitespace();
    if (this.isAtEnd()) {
      return null;
    }
    const node: QueryNode = this.parseOr();
    this.skipWhitespace();
    if (!this.isAtEnd()) {
      throw new QuerySyntaxError("过滤条件有无法识别的内容");
    }
    return node;
  }

  private parseOr(): QueryNode {
    let left: QueryNode = this.parseAnd();
    while (this.consumeSymbol("|")) {
      const right: QueryNode = this.parseAnd();
      left = { kind: "or", items: [left, right] };
    }
    return left;
  }

  private parseAnd(): QueryNode {
    let left: QueryNode = this.parseJuxtaposition();
    while (this.consumeSymbol("&")) {
      const right: QueryNode = this.parseJuxtaposition();
      left = { kind: "and", items: [left, right] };
    }
    return left;
  }

  /** 仅用空格隔开的一组条件。相同字段折成或者。 */
  private parseJuxtaposition(): QueryNode {
    const items: QueryNode[] = [this.parseUnary()];
    while (this.hasJuxtaposedTerm()) {
      items.push(this.parseUnary());
    }
    return foldSameKey(items);
  }

  private parseUnary(): QueryNode {
    this.skipWhitespace();
    if (this.consumeSymbol("(")) {
      const inner: QueryNode = this.parseOr();
      if (!this.consumeSymbol(")")) {
        throw new QuerySyntaxError("缺少右括号");
      }
      return inner;
    }
    if (this.peek() === "-") {
      this.index += 1;
      return { kind: "not", item: this.parseTerm() };
    }
    return this.parseTerm();
  }

  private parseTerm(): QueryNode {
    this.skipWhitespace();
    const keyed: QueryNode | null = this.tryParseKeyed();
    if (keyed) {
      return keyed;
    }
    const unknownKey: string | null = this.peekUnknownKey();
    if (unknownKey) {
      throw new QuerySyntaxError(`不支持的字段 ${unknownKey}`);
    }
    const value: string = this.readValue();
    if (value.length === 0) {
      throw new QuerySyntaxError("过滤条件不完整");
    }
    return { kind: "text", key: "message", mode: "contains", value };
  }

  private peekUnknownKey(): string | null {
    const start: number = this.index;
    const ident: string = this.readIdent();
    if (ident.length === 0 || KEYS.has(ident)) {
      this.index = start;
      return null;
    }
    if (this.peek() === "~" || this.peek() === "=") {
      this.index += 1;
    }
    const isKeySyntax: boolean = this.peek() === ":";
    this.index = start;
    if (!isKeySyntax) {
      return null;
    }
    return ident;
  }

  private tryParseKeyed(): QueryNode | null {
    const start: number = this.index;
    const ident: string = this.readIdent();
    if (!KEYS.has(ident)) {
      this.index = start;
      return null;
    }
    let mode: MatchMode = "exact";
    if (this.peek() === "~") {
      mode = "regex";
      this.index += 1;
    } else if (this.peek() === "=") {
      mode = "exact";
      this.index += 1;
    }
    if (this.peek() !== ":") {
      this.index = start;
      return null;
    }
    this.index += 1;
    let value: string = this.readValue();
    if (value.length === 0) {
      throw new QuerySyntaxError("过滤条件缺少内容");
    }
    if (ident === "level") {
      if (mode === "regex") {
        throw new QuerySyntaxError("level 只支持 level:debug 这种写法");
      }
      return { kind: "level", min: parseLevel(value) };
    }
    if (ident === "age") {
      if (mode === "regex") {
        throw new QuerySyntaxError("age 只支持 age:30s、age:5m、age:2h、age:1d 这种写法");
      }
      return { kind: "age", maxAgeMs: parseAge(value) };
    }
    if (ident === "is") {
      if (mode === "regex") {
        throw new QuerySyntaxError("is 只支持 is:debug、is:crash、is:stacktrace 这种写法");
      }
      return this.finishIsTerm(value);
    }
    if (mode === "regex") {
      value = this.joinPipeValue(value);
    }
    this.validateRegex(mode, value);
    if (ident === "tag" && mode !== "regex") {
      return this.finishTagTerm(mode, value);
    }
    return { kind: "text", key: ident as LogKey, mode, value };
  }

  /** is:debug|info 是多个精确条件。右边如果是另一个字段，则交给外层或运算。 */
  private finishIsTerm(first: string): QueryNode {
    const values: string[] = [first];
    while (this.consumeTagAlternative()) {
      const next: string = this.readValue();
      if (next.length === 0) {
        throw new QuerySyntaxError("过滤条件缺少内容");
      }
      values.push(next);
    }
    const nodes: QueryNode[] = values.map((item: string): QueryNode => {
      return { kind: "is", target: parseIs(item) };
    });
    if (nodes.length === 1) {
      return nodes[0];
    }
    return { kind: "or", items: nodes };
  }

  /** 正则里的竖线属于表达式，除非竖线右边又是一个新的条件。 */
  private joinPipeValue(first: string): string {
    const parts: string[] = [first];
    while (this.consumeTagAlternative()) {
      const next: string = this.readValue();
      if (next.length === 0) {
        throw new QuerySyntaxError("过滤条件缺少内容");
      }
      parts.push(next);
    }
    return parts.join("|");
  }

  /**
   * tag:aaa|bbb|ccc 里的竖线是多个 Tag，不是两个表达式。
   * tag:aaa | tag:bbb 这种右边又是字段的，仍交给外层的或运算。
   */
  private finishTagTerm(mode: MatchMode, first: string): QueryNode {
    const values: string[] = [first];
    while (this.consumeTagAlternative()) {
      const next: string = this.readValue();
      if (next.length === 0) {
        throw new QuerySyntaxError("过滤条件缺少内容");
      }
      this.validateRegex(mode, next);
      values.push(next);
    }
    const nodes: QueryNode[] = values.map((item: string): QueryNode => {
      return { kind: "text", key: "tag", mode, value: item };
    });
    if (nodes.length === 1) {
      return nodes[0];
    }
    return { kind: "or", items: nodes };
  }

  private consumeTagAlternative(): boolean {
    const start: number = this.index;
    this.skipWhitespace();
    if (this.peek() !== "|") {
      this.index = start;
      return false;
    }
    this.index += 1;
    this.skipWhitespace();
    if (this.lookaheadIsKeyedTerm() || this.peek() === "(" || this.peek() === "-" || this.peek() === "&" || this.peek() === ")" || this.isAtEnd()) {
      this.index = start;
      return false;
    }
    if (this.peek() === "|") {
      throw new QuerySyntaxError("过滤条件缺少内容");
    }
    return true;
  }

  private lookaheadIsKeyedTerm(): boolean {
    const start: number = this.index;
    const ident: string = this.readIdent();
    if (!KEYS.has(ident)) {
      this.index = start;
      return false;
    }
    if (this.peek() === "~" || this.peek() === "=") {
      this.index += 1;
    }
    const keyed: boolean = this.peek() === ":";
    this.index = start;
    return keyed;
  }

  private validateRegex(mode: MatchMode, value: string): void {
    if (mode !== "regex") {
      return;
    }
    try {
      RegExp(value);
    } catch {
      throw new QuerySyntaxError(`正则无效：${value}`);
    }
  }

  private hasJuxtaposedTerm(): boolean {
    const start: number = this.index;
    this.skipWhitespace();
    const next: string = this.peek();
    const hasTerm: boolean = next.length > 0 && next !== "|" && next !== "&" && next !== ")";
    if (!hasTerm) {
      this.index = start;
    }
    return hasTerm;
  }

  private consumeSymbol(symbol: string): boolean {
    this.skipWhitespace();
    if (!this.source.startsWith(symbol, this.index)) {
      return false;
    }
    this.index += symbol.length;
    return true;
  }

  private readIdent(): string {
    const start: number = this.index;
    while (/[A-Za-z]/.test(this.peek())) {
      this.index += 1;
    }
    return this.source.slice(start, this.index).toLowerCase();
  }

  /**
   * 值读到空格、&、| 或用来闭合分组的右括号。
   * tag:syncListOrder() 里的括号属于值。
   */
  private readValue(): string {
    this.skipWhitespace();
    if (this.peek() === "\"") {
      return this.readQuoted();
    }
    const start: number = this.index;
    let depth: number = 0;
    while (!this.isAtEnd()) {
      const current: string = this.peek();
      if (current === "(") {
        depth += 1;
        this.index += 1;
        continue;
      }
      if (current === ")") {
        if (depth === 0) {
          break;
        }
        depth -= 1;
        this.index += 1;
        continue;
      }
      if (depth === 0 && (current === "|" || current === "&" || /\s/.test(current))) {
        break;
      }
      this.index += 1;
    }
    return this.source.slice(start, this.index);
  }

  private readQuoted(): string {
    this.index += 1;
    const start: number = this.index;
    while (!this.isAtEnd() && this.peek() !== "\"") {
      this.index += 1;
    }
    if (this.peek() !== "\"") {
      throw new QuerySyntaxError("字符串缺少结束引号");
    }
    const value: string = this.source.slice(start, this.index);
    this.index += 1;
    return value;
  }

  private skipWhitespace(): void {
    while (/\s/.test(this.peek())) {
      this.index += 1;
    }
  }

  private peek(): string {
    return this.source.charAt(this.index);
  }

  private isAtEnd(): boolean {
    return this.index >= this.source.length;
  }
}

function parseAge(value: string): number {
  const normalized: string = value.toLowerCase();
  if (!AGE_PATTERN.test(normalized)) {
    throw new QuerySyntaxError(`无法识别的时间范围 ${value}，请写成 30s、5m、2h 或 1d`);
  }
  const parts: readonly string[] = normalized.match(/\d+[smhd]/g) ?? [];
  return parts.reduce((totalMs: number, part: string): number => {
    const unit: string = part.slice(-1);
    const amount: number = Number(part.slice(0, -1));
    const unitMs: number = AGE_UNIT_MS[unit] ?? 0;
    return totalMs + amount * unitMs;
  }, 0);
}

function parseLevel(value: string): LevelLetter {
  const level: LevelLetter | undefined = LEVEL_ALIASES[value.toUpperCase()];
  if (!level) {
    throw new QuerySyntaxError(`无法识别的级别 ${value}`);
  }
  return level;
}

function parseIs(value: string): IsTarget {
  const normalized: string = value.toLowerCase();
  if (normalized === "crash") {
    return { kind: "crash" };
  }
  if (normalized === "stacktrace") {
    return { kind: "stacktrace" };
  }
  const level: LevelLetter | undefined = LEVEL_ALIASES[value.toUpperCase()];
  if (!level) {
    throw new QuerySyntaxError(`无法识别的 is 条件 ${value}，请写成 is:debug、is:crash 或 is:stacktrace`);
  }
  return { kind: "level", level };
}

function foldSameKey(items: QueryNode[]): QueryNode {
  if (items.length === 1) {
    return items[0];
  }
  const buckets: QueryNode[][] = [];
  const indexByKey: Map<string, number> = new Map();
  items.forEach((item: QueryNode) => {
    const key: string | null = positiveTextKey(item);
    if (key === null) {
      buckets.push([item]);
      return;
    }
    const existing: number | undefined = indexByKey.get(key);
    if (existing === undefined) {
      indexByKey.set(key, buckets.length);
      buckets.push([item]);
      return;
    }
    buckets[existing].push(item);
  });
  const folded: QueryNode[] = buckets.map((bucket: QueryNode[]) => {
    if (bucket.length === 1) {
      return bucket[0];
    }
    return { kind: "or", items: bucket };
  });
  if (folded.length === 1) {
    return folded[0];
  }
  return { kind: "and", items: folded };
}

function positiveTextKey(item: QueryNode): string | null {
  if (item.kind !== "text") {
    return null;
  }
  return `${item.key}:${item.mode}`;
}
