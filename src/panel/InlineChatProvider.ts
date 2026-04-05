import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { ApiClient, ThinkingMode, ChatMessage } from "../api/apiClient";

export class InlineChatProvider {
  private _panel?: vscode.WebviewPanel;
  private _abort?: AbortController;

  constructor(private readonly _extensionUri: vscode.Uri) {}

  async open(context: vscode.ExtensionContext) {
    // If already open, focus it
    if (this._panel) {
      this._panel.reveal(vscode.ViewColumn.Beside);
      return;
    }

    // Grab selected text as initial context
    const editor = vscode.window.activeTextEditor;
    const selection = editor?.document.getText(editor.selection) ?? "";
    const fileName = editor?.document.fileName
      ? path.basename(editor.document.fileName)
      : "";
    const language = editor?.document.languageId ?? "";

    this._panel = vscode.window.createWebviewPanel(
      "leocodeInlineChat",
      "LeoCode Inline Chat",
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [this._extensionUri],
      }
    );

    this._panel.webview.html = this._getHtml(this._panel.webview);

    this._panel.webview.onDidReceiveMessage(async (msg) => {
      await this._handleMessage(msg, editor);
    });

    this._panel.onDidDispose(() => {
      this._abort?.abort();
      this._panel = undefined;
    });

    // Send initial context after a tick
    setTimeout(() => {
      this._panel?.webview.postMessage({
        type: "inlineInit",
        selection,
        fileName,
        language,
      });
    }, 300);
  }

  private _getConfig() {
    const cfg = vscode.workspace.getConfiguration("leocode");
    const profiles = cfg.get<Array<{ baseUrl: string; token: string; thinkingMode: string }>>("profiles") ?? [];
    const first = profiles[0];
    return {
      wrapperUrl: first?.baseUrl ?? "",
      token: first?.token ?? "",
      defaultModel: "",
      thinkingMode: (first?.thinkingMode ?? "Auto") as import("../api/apiClient").ThinkingMode,
    };
  }

  private async _handleMessage(msg: { type: string; [k: string]: unknown }, editor?: vscode.TextEditor) {
    switch (msg.type) {
      case "inlineSend": {
        const config = this._getConfig();
        const client = new ApiClient(config.wrapperUrl, config.token);
        const messages = msg.messages as ChatMessage[];
        const model = (msg.model as string) || config.defaultModel;
        const thinkingMode = (msg.thinkingMode as ThinkingMode) || config.thinkingMode;

        this._abort = new AbortController();
        this._panel?.webview.postMessage({ type: "inlineStreamStart" });

        try {
          let full = "";
          await client.completeStream(
            { model, messages, stream: true, thinking_mode: thinkingMode },
            (event) => {
              if (event.type === "delta" && event.delta) {
                full += event.delta;
                this._panel?.webview.postMessage({ type: "inlineChunk", delta: event.delta });
              }
            },
            this._abort.signal
          );
          this._panel?.webview.postMessage({ type: "inlineStreamEnd", full });
        } catch (err: unknown) {
          const msg2 = err instanceof Error ? err.message : String(err);
          if (msg2 !== "Aborted") {
            this._panel?.webview.postMessage({ type: "inlineError", error: msg2 });
          } else {
            this._panel?.webview.postMessage({ type: "inlineAborted" });
          }
        }
        break;
      }

      case "inlineStop":
        this._abort?.abort();
        break;

      case "inlineInsert": {
        if (editor) {
          const code = msg.code as string;
          await editor.edit((eb) => {
            if (editor.selection.isEmpty) {
              eb.insert(editor.selection.active, code);
            } else {
              eb.replace(editor.selection, code);
            }
          });
        }
        break;
      }

      case "inlineClose":
        this._panel?.dispose();
        break;
    }
  }

  private _getHtml(webview: vscode.Webview): string {
    const distPath = path.join(this._extensionUri.fsPath, "webview-ui", "dist");
    const indexPath = path.join(distPath, "index.html");

    if (fs.existsSync(indexPath)) {
      let html = fs.readFileSync(indexPath, "utf8");
      const distUri = webview.asWebviewUri(vscode.Uri.file(distPath)).toString();
      html = html
        .replace(/(src|href)="\/([^"]+)"/g, `$1="${distUri}/$2"`)
        .replace(/(src|href)="\.\//g, `$1="${distUri}/`);
      // Mark as inline mode (React reads window.LEOCODE_MODE)
      html = html.replace("<head>", `<head>
<script>window.LEOCODE_MODE="inline";</script>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${webview.cspSource}; style-src 'unsafe-inline' ${webview.cspSource}; img-src ${webview.cspSource} https: data:; connect-src *;">`);
      return html;
    }

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>body{font-family:var(--vscode-font-family);padding:20px;color:var(--vscode-foreground);}</style>
</head><body><p>Build the UI first: <code>npm run build:all</code></p></body></html>`;
  }
}
