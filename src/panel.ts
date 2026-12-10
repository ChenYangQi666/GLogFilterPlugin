import { TextDecoder } from "util";
import * as vscode from "vscode";
import { filterEntries } from "./filter";
import { isSupportedLogFileName } from "./logFile";
import { parseLog, toDisplayRows } from "./parseLog";
import {
  advanceMatchIndex,
  EMPTY_SEARCH_OUTCOME,
  ResultSearchMatch,
  ResultSearchOptions,
  ResultSearchOutcome,
  searchDisplayRows,
} from "./resultSearch";
import { DisplayRow, ParseResult } from "./types";

export const LOG_EDITOR_VIEW_TYPE: string = "glogfilter.logViewer";

const HISTORY_KEY: string = "glogfilter.history";
const HISTORY_LIMIT: number = 20;
const textDecoder: TextDecoder = new TextDecoder("utf-8");

type SearchRequest = {
  type: "find";
  query: string;
  options: ResultSearchOptions;
  backward: boolean;
  recalculate: boolean;
};

type InboundMessage =
  | { type: "ready" }
  | { type: "apply"; query: string }
  | { type: "openLine"; lineNumber?: number }
  | { type: "closeFind" }
  | { type: "saveState"; query: string; scrollTop: number }
  | SearchRequest;

type ResultMessage = {
  type: "result";
  ok: boolean;
  error: string;
  rows?: DisplayRow[];
  matched?: number;
  total?: number;
  headerCount?: number;
  history: string[];
  query?: string;
  restoreQuery?: boolean;
  scrollTop?: number;
};

type SearchResultMessage = {
  type: "searchResult";
  matches: ResultSearchMatch[];
  currentIndex: number;
  error: string | null;
};

type SearchPositionMessage = {
  type: "searchPosition";
  currentIndex: number;
  total: number;
};

class GLogDocument implements vscode.CustomDocument {
  public constructor(public readonly uri: vscode.Uri) {}

  public dispose(): void {}
}

export class LogEditorProvider implements vscode.CustomReadonlyEditorProvider<GLogDocument> {
  private readonly sessions: Map<string, GLogSession> = new Map();
  private readonly lastQueries: Map<string, string> = new Map();
  private readonly scrollPositions: Map<string, number> = new Map();

  public constructor(private readonly context: vscode.ExtensionContext) {}

  public register(): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(LOG_EDITOR_VIEW_TYPE, this, {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
      supportsMultipleEditorsPerDocument: false,
    });
  }

  public async open(uri: vscode.Uri): Promise<void> {
    const key: string = uri.toString();
    const existing: GLogSession | undefined = this.sessions.get(key);
    if (existing) {
      existing.revealAndFocus();
      return;
    }
    await replaceEditorTab(uri, LOG_EDITOR_VIEW_TYPE);
  }

  public focusFind(): void {
    const input: unknown = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (!(input instanceof vscode.TabInputCustom) || input.viewType !== LOG_EDITOR_VIEW_TYPE) {
      return;
    }
    this.sessions.get(input.uri.toString())?.focusFind();
  }

  public openCustomDocument(uri: vscode.Uri): GLogDocument {
    return new GLogDocument(uri);
  }

  public resolveCustomEditor(document: GLogDocument, webviewPanel: vscode.WebviewPanel): void {
    const key: string = document.uri.toString();
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "media")],
    };

    const session: GLogSession = new GLogSession(
      this.context,
      document.uri,
      webviewPanel,
      this.lastQueries.get(key) ?? "",
      this.scrollPositions.get(key) ?? 0,
      (query: string, scrollTop: number, queryApplied: boolean) => {
        if (queryApplied) {
          this.lastQueries.set(key, query);
        }
        this.scrollPositions.set(key, scrollTop);
      },
    );
    this.sessions.set(key, session);

    webviewPanel.webview.onDidReceiveMessage((message: InboundMessage) => {
      void session.onMessage(message);
    });
    webviewPanel.onDidDispose(() => {
      session.dispose();
      if (this.sessions.get(key) === session) {
        this.sessions.delete(key);
      }
    });
    webviewPanel.webview.html = buildHtml(this.context, webviewPanel.webview);
  }
}

class GLogSession {
  private requestId: number = 0;
  private disposed: boolean = false;
  private rows: DisplayRow[] = [];
  private searchOutcome: ResultSearchOutcome = EMPTY_SEARCH_OUTCOME;
  private currentMatchIndex: number = -1;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly uri: vscode.Uri,
    private readonly panel: vscode.WebviewPanel,
    private query: string,
    private readonly initialScrollTop: number,
    private readonly saveState: (query: string, scrollTop: number, queryApplied: boolean) => void,
  ) {}

  public revealAndFocus(): void {
    this.panel.reveal();
    this.post({ type: "focusQuery" });
  }

  public focusFind(): void {
    this.post({ type: "focusFind" });
  }

  public dispose(): void {
    this.disposed = true;
    this.requestId += 1;
  }

  public async onMessage(message: InboundMessage): Promise<void> {
    if (message.type === "ready") {
      await this.apply(this.query, false, this.initialScrollTop, true);
      return;
    }
    if (message.type === "apply") {
      this.query = message.query;
      await this.apply(message.query, true, 0, false);
      return;
    }
    if (message.type === "openLine") {
      await this.openOriginalAtLine(message.lineNumber);
      return;
    }
    if (message.type === "saveState") {
      this.query = message.query;
      this.saveState(message.query, message.scrollTop, false);
      return;
    }
    if (message.type === "closeFind") {
      this.searchOutcome = EMPTY_SEARCH_OUTCOME;
      this.currentMatchIndex = -1;
      return;
    }
    await this.find(message);
  }

  private async apply(query: string, recordHistory: boolean, scrollTop: number, restoreQuery: boolean): Promise<void> {
    const request: number = ++this.requestId;
    try {
      const text: string = await this.readLogText();
      if (this.disposed || request !== this.requestId) {
        return;
      }
      const parsed: ParseResult = parseLog(text);
      const outcome = filterEntries(parsed.entries, query);
      if (outcome.error) {
        this.post({
          type: "result",
          ok: false,
          error: outcome.error,
          history: this.readHistory(),
          query,
          restoreQuery,
        });
        return;
      }

      const history: string[] = recordHistory ? await this.remember(query) : this.readHistory();
      if (this.disposed || request !== this.requestId) {
        return;
      }
      this.rows = toDisplayRows(outcome.entries);
      this.searchOutcome = EMPTY_SEARCH_OUTCOME;
      this.currentMatchIndex = -1;
      this.saveState(query, scrollTop, true);
      this.post({
        type: "result",
        ok: true,
        error: "",
        rows: this.rows,
        matched: outcome.entries.length,
        total: parsed.entries.length,
        headerCount: parsed.headerCount,
        history,
        query,
        restoreQuery,
        scrollTop,
      });
    } catch (err: unknown) {
      if (this.disposed || request !== this.requestId) {
        return;
      }
      const detail: string = err instanceof Error ? err.message : "未知错误";
      this.post({
        type: "result",
        ok: false,
        error: `读取日志失败：${detail}`,
        history: this.readHistory(),
        query,
        restoreQuery,
      });
    }
  }

  private async readLogText(): Promise<string> {
    const openDocument: vscode.TextDocument | undefined = vscode.workspace.textDocuments.find((document) => {
      return !document.isClosed && document.uri.toString() === this.uri.toString();
    });
    if (openDocument) {
      return openDocument.getText();
    }
    const bytes: Uint8Array = await vscode.workspace.fs.readFile(this.uri);
    return textDecoder.decode(bytes);
  }

  private async find(request: SearchRequest): Promise<void> {
    if (request.recalculate) {
      this.searchOutcome = searchDisplayRows(this.rows, request.query, request.options);
      this.currentMatchIndex = this.searchOutcome.matches.length === 0
        ? -1
        : request.backward
          ? this.searchOutcome.matches.length - 1
          : 0;
      const message: SearchResultMessage = {
        type: "searchResult",
        matches: this.searchOutcome.matches,
        currentIndex: this.currentMatchIndex,
        error: this.searchOutcome.error,
      };
      this.post(message);
      return;
    }

    this.currentMatchIndex = advanceMatchIndex(
      this.currentMatchIndex,
      this.searchOutcome.matches.length,
      request.backward,
    );
    const message: SearchPositionMessage = {
      type: "searchPosition",
      currentIndex: this.currentMatchIndex,
      total: this.searchOutcome.matches.length,
    };
    this.post(message);
  }

  private async openOriginalAtLine(lineNumber: number | undefined): Promise<void> {
    let document: vscode.TextDocument;
    try {
      document = await vscode.workspace.openTextDocument(this.uri);
    } catch (err: unknown) {
      const detail: string = err instanceof Error ? err.message : "无法以文本方式打开";
      void vscode.window.showWarningMessage(`无法打开原文件：${detail}`);
      return;
    }

    const viewColumn: vscode.ViewColumn | undefined = this.panel.viewColumn;
    const replaced: boolean = await replaceEditorTab(this.uri, "default");
    if (!replaced) {
      return;
    }

    const lastLine: number = Math.max(0, document.lineCount - 1);
    const requestedLine: number = lineNumber ?? 1;
    const target: number = Math.min(Math.max(0, requestedLine - 1), lastLine);
    const position: vscode.Position = new vscode.Position(target, 0);
    await vscode.window.showTextDocument(document, {
      selection: new vscode.Range(position, position),
      viewColumn,
      preview: false,
      preserveFocus: false,
    });
  }

  private readHistory(): string[] {
    const stored: unknown = this.context.globalState.get(HISTORY_KEY);
    if (!Array.isArray(stored)) {
      return [];
    }
    return stored.filter((item: unknown): item is string => typeof item === "string");
  }

  private async remember(query: string): Promise<string[]> {
    const trimmed: string = query.trim();
    const current: string[] = this.readHistory();
    if (trimmed.length === 0) {
      return current;
    }
    const next: string[] = [trimmed, ...current.filter((item: string) => item !== trimmed)].slice(0, HISTORY_LIMIT);
    await this.context.globalState.update(HISTORY_KEY, next);
    return next;
  }

  private post(message: ResultMessage | SearchResultMessage | SearchPositionMessage | { type: string }): void {
    if (this.disposed) {
      return;
    }
    void this.panel.webview.postMessage(message).then(undefined, () => undefined);
  }
}

type TabInfo = {
  tab: vscode.Tab;
  group: vscode.TabGroup;
};

let reopenActiveEditorCommandAvailable: boolean | undefined;

function findTab(uri: vscode.Uri): TabInfo | undefined {
  const key: string = uri.toString();
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input: unknown = tab.input;
      if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
        if (input.uri.toString() === key) {
          return { tab, group };
        }
      }
    }
  }
  return undefined;
}

function tabUsesViewType(tab: vscode.Tab | undefined, viewType: string): boolean {
  if (!tab) {
    return false;
  }
  if (viewType === "default") {
    return tab.input instanceof vscode.TabInputText;
  }
  return tab.input instanceof vscode.TabInputCustom && tab.input.viewType === viewType;
}

async function canReopenActiveEditorInPlace(): Promise<boolean> {
  if (reopenActiveEditorCommandAvailable === undefined) {
    const commands: string[] = await vscode.commands.getCommands(true);
    reopenActiveEditorCommandAvailable = commands.includes("reopenActiveEditorWith");
  }
  return reopenActiveEditorCommandAvailable;
}

async function replaceEditorTab(uri: vscode.Uri, viewType: string): Promise<boolean> {
  const existing: TabInfo | undefined = findTab(uri);
  if (!existing) {
    await vscode.commands.executeCommand("vscode.openWith", uri, viewType, {
      viewColumn: vscode.ViewColumn.Active,
      preview: true,
      preserveFocus: false,
    });
    return true;
  }

  const activeGroup: vscode.TabGroup = vscode.window.tabGroups.activeTabGroup;
  const isActiveTab: boolean = activeGroup === existing.group && activeGroup.activeTab === existing.tab;
  if (isActiveTab && await canReopenActiveEditorInPlace()) {
    try {
      await vscode.commands.executeCommand("reopenActiveEditorWith", viewType);
      if (tabUsesViewType(findTab(uri)?.tab, viewType)) {
        return true;
      }
    } catch {
      // 旧版本或非标准编辑器可能不支持该内部命令，继续使用公开 API 的回退方案。
    }
  }

  const viewColumn: vscode.ViewColumn = existing.group.viewColumn;
  const wasPreview: boolean = existing.tab.isPreview;
  const wasPinned: boolean = existing.tab.isPinned;
  const closed: boolean = await vscode.window.tabGroups.close(existing.tab, false);
  if (!closed) {
    return false;
  }

  await vscode.commands.executeCommand("vscode.openWith", uri, viewType, {
    viewColumn,
    preview: wasPreview,
    preserveFocus: false,
  });
  if (wasPinned) {
    await vscode.commands.executeCommand("workbench.action.pinEditor");
  }
  return true;
}

export function resolveActiveLogUri(resource: unknown): vscode.Uri | undefined {
  if (resource instanceof vscode.Uri) {
    return resource;
  }
  const input: unknown = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

export function isSupportedLogUri(uri: vscode.Uri): boolean {
  return isSupportedLogFileName(uri.fsPath || uri.path);
}

function buildHtml(context: vscode.ExtensionContext, webview: vscode.Webview): string {
  const scriptUri: vscode.Uri = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", "main.js"));
  const styleUri: vscode.Uri = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", "main.css"));
  const csp: string = webview.cspSource;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${csp} 'unsafe-inline'; script-src ${csp};" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>GLog Filter</title>
</head>
<body>
  <div class="top">
    <div class="input-wrap">
      <input id="query" type="text" spellcheck="false" placeholder="level:debug tag:Retrofit age:30m" />
      <ul id="history" class="history"></ul>
      <p id="error" class="error"></p>
    </div>
    <button id="update" class="button primary" type="button">更新</button>
    <button id="original" class="button" type="button" title="在原生文本编辑器中打开当前行">查看原文</button>
  </div>
  <div id="find-bar" class="find-bar" hidden>
    <input id="find-input" type="text" spellcheck="false" placeholder="在过滤结果中查找" />
    <button id="find-case" class="toggle" type="button" title="区分大小写">Aa</button>
    <button id="find-words" class="toggle" type="button" title="全词匹配">ab</button>
    <button id="find-regex" class="toggle" type="button" title="正则表达式">.*</button>
    <span id="find-count" class="find-count"></span>
    <button id="find-prev" class="button compact" type="button" title="上一个匹配 (Shift+Enter)">↑</button>
    <button id="find-next" class="button compact" type="button" title="下一个匹配 (Enter)">↓</button>
    <button id="find-close" class="button compact" type="button" title="关闭查找栏 (Esc)">×</button>
  </div>
  <div id="list" class="list" tabindex="0" aria-label="过滤后的日志">
    <div id="spacer" class="spacer"></div>
  </div>
  <div id="footer" class="footer">正在读取日志</div>
  <script src="${scriptUri}"></script>
</body>
</html>`;
}
