import * as vscode from "vscode";
import { isSupportedLogUri, LogEditorProvider, resolveActiveLogUri } from "./panel";

export function activate(context: vscode.ExtensionContext): LogEditorProvider {
  const provider: LogEditorProvider = new LogEditorProvider(context);
  context.subscriptions.push(provider.register());
  context.subscriptions.push(
    vscode.commands.registerCommand("glogfilter.find", () => {
      provider.focusFind();
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("glogfilter.open", (resource: unknown) => {
      const uri: vscode.Uri | undefined = resolveUri(resource);
      if (!uri) {
        void vscode.window.showWarningMessage("请先打开一个 .log 或 .logcompr 文件");
        return;
      }
      if (!isSupportedLogUri(uri)) {
        void vscode.window.showWarningMessage("请打开 .log 或 .logcompr 日志文件");
        return;
      }
      void provider.open(uri).then(undefined, (err: unknown) => {
        const detail: string = err instanceof Error ? err.message : "未知错误";
        void vscode.window.showWarningMessage(`无法打开 GLog 视图：${detail}`);
      });
    }),
  );
  return provider;
}

export function deactivate(): void {}

function resolveUri(resource: unknown): vscode.Uri | undefined {
  return resolveActiveLogUri(resource);
}
