import * as vscode from "vscode";
import { LogFilterPanel } from "./panel";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("glogfilter.open", (resource: unknown) => {
      const uri: vscode.Uri | undefined = resolveUri(resource);
      if (!uri) {
        void vscode.window.showWarningMessage("请先打开一个 .log 文件");
        return;
      }
      const filePath: string = uri.fsPath.toLowerCase();
      if (filePath.endsWith(".logcompr")) {
        void vscode.window.showWarningMessage("加密日志不能过滤，请打开明文 .log");
        return;
      }
      if (!filePath.endsWith(".log")) {
        void vscode.window.showWarningMessage("请打开明文 safelog（.log）");
        return;
      }
      LogFilterPanel.open(context, uri);
    }),
  );
}

export function deactivate(): void {}

function resolveUri(resource: unknown): vscode.Uri | undefined {
  if (resource instanceof vscode.Uri) {
    return resource;
  }
  return vscode.window.activeTextEditor?.document.uri;
}
