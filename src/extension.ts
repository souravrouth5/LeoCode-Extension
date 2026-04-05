import * as vscode from "vscode";
import { SidebarProvider } from "./panel/SidebarProvider";
import { InlineChatProvider } from "./panel/InlineChatProvider";

export function activate(context: vscode.ExtensionContext) {
  const sidebarProvider = new SidebarProvider(context.extensionUri);
  const inlineChatProvider = new InlineChatProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewId, sidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("leocode.newChat", () => {
      sidebarProvider.postMessage({ type: "triggerNewSession" });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("leocode.openSettings", () => {
      sidebarProvider.postMessage({ type: "triggerSettings" });
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("leocode.inlineChat", () => {
      inlineChatProvider.open(context);
    })
  );
}

export function deactivate() {}
