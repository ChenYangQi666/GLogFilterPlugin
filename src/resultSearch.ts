import { DisplayRow } from "./types";

export type ResultSearchOptions = {
  matchCase: boolean;
  wholeWords: boolean;
  regex: boolean;
};

export type ResultSearchMatch = {
  rowIndex: number;
  start: number;
  end: number;
};

export type ResultSearchOutcome = {
  matches: ResultSearchMatch[];
  error: string | null;
};

export const EMPTY_SEARCH_OUTCOME: ResultSearchOutcome = { matches: [], error: null };

export function searchDisplayRows(
  rows: readonly DisplayRow[],
  query: string,
  options: ResultSearchOptions,
): ResultSearchOutcome {
  if (query.length === 0) {
    return EMPTY_SEARCH_OUTCOME;
  }

  let expression: string = options.regex ? query : escapeRegExp(query);
  if (options.wholeWords) {
    expression = `(?<![\\p{L}\\p{N}_])(?:${expression})(?![\\p{L}\\p{N}_])`;
  }

  const flags: string = `g${options.matchCase ? "" : "i"}${options.wholeWords ? "u" : ""}`;
  let pattern: RegExp;
  try {
    pattern = new RegExp(expression, flags);
  } catch (err: unknown) {
    const detail: string = err instanceof Error ? err.message.split(/\r?\n/)[0] : "表达式格式不正确";
    return { matches: [], error: `正则表达式无效：${detail}` };
  }

  const matches: ResultSearchMatch[] = [];
  rows.forEach((row: DisplayRow, rowIndex: number) => {
    for (const match of row.text.matchAll(pattern)) {
      const start: number = match.index ?? 0;
      matches.push({
        rowIndex,
        start,
        end: start + match[0].length,
      });
    }
  });
  return { matches, error: null };
}

export function advanceMatchIndex(currentIndex: number, matchCount: number, backward: boolean): number {
  if (matchCount === 0) {
    return -1;
  }
  if (currentIndex < 0 || currentIndex >= matchCount) {
    return backward ? matchCount - 1 : 0;
  }
  if (backward) {
    return (currentIndex - 1 + matchCount) % matchCount;
  }
  return (currentIndex + 1) % matchCount;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
