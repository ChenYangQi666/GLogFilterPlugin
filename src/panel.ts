import * as path from "path";
import * as vscode from "vscode";
import { filterEntries } from "./filter";
import { parseLog, toDisplayRows } from "./parseLog";
import { DisplayRow, ParseResult } from "./types";

const HISTORY_KEY: string = "glogfilter.history";
const HISTORY_LIMIT: number = 20;

type InboundMessage =
  | { type: "ready" }
  | { type: "apply"; query: string }
  | { type: "openLine"; lineNumber: number };

type ResultMessage = {
  type: "result";
  ok: boolean;
  error: string;
  rows?: DisplayRow[];
  matched?: number;
  total?: number;
  headerCount?: number;
  history: string[];
};

export class LogFilterPanel {
  private static readonly panels: Map<string, LogFilterPanel> = new Map();
  private readonly disposables: vscode.Disposable[] = [];

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
    private readonly uri: vscode.Uri,
  ) {}

  public static open(context: vscode.ExtensionContext, uri: vscode.Uri): void {
    const key: string = uri.toString();
    const existing: LogFilterPanel | undefined = LogFilterPanel.panels.get(key);
    if (existing) {
      existing.panel.reveal(vscode.ViewColumn.Active);
      existing.post({ type: "focus" });
      return;
    }
    const panel: vscode.WebviewPanel = vscode.window.createWebviewPanel(
      "glogfilter",
      `GLog ${path.basename(uri.fsPath)}`,
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "media")],
      },
    );
    const view: LogFilterPanel = new LogFilterPanel(context, panel, uri);
    LogFilterPanel.panels.set(key, view);
    panel.onDidDispose(() => view.dispose(), null, view.disposables);
    panel.webview.onDidReceiveMessage(
      (message: InboundMessage) => {
        void view.onMessage(message);
      },
      null,
      view.disposables,
    );
    panel.webview.html = view.buildHtml();
  }

  private dispose(): void {
    LogFilterPanel.panels.delete(this.uri.toString());
    this.disposables.forEach((item: vscode.Disposable) => item.dispose());
  }

  private async onMessage(message: InboundMessage): Promise<void> {
    if (message.type === "ready") {
      await this.apply("", false);
      return;
    }
    if (message.type === "apply") {
      await this.apply(message.query, true);
      return;
    }
    await this.openLine(message.lineNumber);
  }

  /** 每次更新都重新读文件，这样导出的新内容点一次就能看到。 */
  private async apply(query: string, recordHistory: boolean): Promise<void> {
    const document: vscode.TextDocument = await vscode.workspace.openTextDocument(this.uri);
    const parsed: ParseResult = parseLog(document.getText());
    const outcome = filterEntries(parsed.entries, query);
    if (outcome.error) {
      this.post({
        type: "result",
        ok: false,
        error: outcome.error,
        history: this.readHistory(),
      });
      return;
    }
    const history: string[] = recordHistory ? await this.remember(query) : this.readHistory();
    const rows: DisplayRow[] = toDisplayRows(outcome.entries);
    this.post({
      type: "result",
      ok: true,
      error: "",
      rows,
      matched: outcome.entries.length,
      total: parsed.entries.length,
      headerCount: parsed.headerCount,
      history,
    });
  }

  private async openLine(lineNumber: number): Promise<void> {
    const document: vscode.TextDocument = await vscode.workspace.openTextDocument(this.uri);
    const lastLine: number = Math.max(0, document.lineCount - 1);
    const target: number = Math.min(Math.max(0, lineNumber - 1), lastLine);
    const position: vscode.Position = new vscode.Position(target, 0);
    await vscode.window.showTextDocument(document, {
      selection: new vscode.Range(position, position),
      viewColumn: vscode.ViewColumn.Beside,
      preview: false,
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

  private post(message: ResultMessage | { type: "focus" }): void {
    void this.panel.webview.postMessage(message);
  }

  private buildHtml(): string {
    const webview: vscode.Webview = this.panel.webview;
    const scriptUri: vscode.Uri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "main.js"));
    const styleUri: vscode.Uri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "main.css"));
    const csp: string = webview.cspSource;
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${csp}; script-src ${csp};" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>GLog Filter</title>
</head>
<body>
  <div class="top">
    <div class="input-wrap">
      <input id="query" type="text" spellcheck="false" placeholder="tag:OrderConfig tag:AccountSecureStore level:W" />
      <ul id="history" class="history"></ul>
      <p id="error" class="error"></p>
    </div>
    <button id="update" class="update" type="button">更新</button>
  </div>
  <div id="list" class="list">
    <div id="spacer" class="spacer"></div>
  </div>
  <div id="footer" class="footer">正在读取日志</div>
  <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
