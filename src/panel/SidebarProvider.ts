import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { ApiClient, ThinkingMode, ChatMessage, ToolCall, FunctionTool } from "../api/apiClient";
import { ChatSession, newSession, sessionToRequestFields } from "../state/conversationState";

export interface WrapperProfile {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  thinkingMode: ThinkingMode;
}

interface WebviewMessage {
  type: string;
  [key: string]: unknown;
}

const sessionHistory = new Map<string, ChatMessage[]>();

const LOCAL_TOOLS: FunctionTool[] = [
  { type: "function", function: { name: "read_file", description: "Read a file in the workspace.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } },
  { type: "function", function: { name: "create_file", description: "Create or overwrite a file.", parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } } },
  { type: "function", function: { name: "edit_file", description: "Replace exact text in a file.", parameters: { type: "object", properties: { path: { type: "string" }, old_str: { type: "string" }, new_str: { type: "string" } }, required: ["path", "old_str", "new_str"] } } },
  { type: "function", function: { name: "list_directory", description: "List files in a directory.", parameters: { type: "object", properties: { path: { type: "string" } }, required: [] } } },
  { type: "function", function: { name: "run_terminal_command", description: "Run a shell command in the workspace root.", parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } } },
];

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewId = "leocode.sidebar";

  private _view?: vscode.WebviewView;
  private _sessions: ChatSession[] = [];
  private _activeSessionId: string | null = null;
  private _abortControllers = new Map<string, AbortController>();
  private _onReadyRunning = false;

  constructor(private readonly _extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this._view = webviewView;
    this._onReadyRunning = false;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };
    webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);
    webviewView.webview.onDidReceiveMessage(async (msg: WebviewMessage) => {
      await this._handleMessage(msg);
    });
  }

  postMessage(msg: unknown) {
    this._view?.webview.postMessage(msg);
  }

  private _getProfiles(): WrapperProfile[] {
    const cfg = vscode.workspace.getConfiguration("leocode");
    return cfg.get<WrapperProfile[]>("profiles") ?? [];
  }

  private async _saveProfiles(profiles: WrapperProfile[]) {
    const cfg = vscode.workspace.getConfiguration("leocode");
    await cfg.update("profiles", profiles, vscode.ConfigurationTarget.Global);
  }

  private _makeClientForProfile(profile: WrapperProfile): ApiClient {
    return new ApiClient(profile.baseUrl, profile.token);
  }

  private async _handleMessage(msg: WebviewMessage) {
    switch (msg.type) {
      case "ready": {
        // Guard against duplicate ready calls while _onReady is still running
        if (this._onReadyRunning) { break; }
        this._onReadyRunning = true;
        await this._onReady();
        this._onReadyRunning = false;
        break;
      }

      case "saveProfile": {
        const incoming = msg.profile as WrapperProfile;
        const profiles = this._getProfiles();
        const idx = profiles.findIndex((p) => p.id === incoming.id);
        if (idx >= 0) {
          if (!incoming.token) { incoming.token = profiles[idx].token; }
          profiles[idx] = incoming;
        } else {
          profiles.push(incoming);
        }
        await this._saveProfiles(profiles);
        const client = this._makeClientForProfile(incoming.token ? incoming : profiles.find(p => p.id === incoming.id)!);
        const valid = await client.validate();
        this._view?.webview.postMessage({ type: "profileSaved", profiles, profileId: incoming.id, valid });
        await this._loadModelsForProfile(incoming.id);
        break;
      }

      case "deleteProfile": {
        const id = msg.profileId as string;
        const profiles = this._getProfiles().filter((p) => p.id !== id);
        await this._saveProfiles(profiles);
        this._view?.webview.postMessage({ type: "profileDeleted", profiles, profileId: id });
        break;
      }

      case "loadModels":
        await this._loadAllModels();
        break;

      case "loadModelsForProfile":
        await this._loadModelsForProfile(msg.profileId as string);
        break;

      case "newSession": {
        const model = msg.model as string;
        const profileId = msg.profileId as string;
        const session = newSession(model, undefined, profileId);
        this._sessions.unshift(session);
        sessionHistory.set(session.id, []);
        this._activeSessionId = session.id;
        this._view?.webview.postMessage({ type: "sessionCreated", session, sessions: this._sessions });
        break;
      }

      case "switchSession": {
        const sid = msg.sessionId as string;
        if (this._sessions.find((s) => s.id === sid)) {
          this._activeSessionId = sid;
          const history = sessionHistory.get(sid) ?? [];
          this._view?.webview.postMessage({ type: "sessionSwitched", sessionId: sid, history });
        }
        break;
      }

      case "deleteSession": {
        const sid = msg.sessionId as string;
        this._sessions = this._sessions.filter((s) => s.id !== sid);
        sessionHistory.delete(sid);
        this._abortControllers.get(sid)?.abort();
        this._abortControllers.delete(sid);
        if (this._activeSessionId === sid) {
          this._activeSessionId = this._sessions[0]?.id ?? null;
        }
        this._view?.webview.postMessage({
          type: "sessionDeleted",
          sessionId: sid,
          sessions: this._sessions,
          activeSessionId: this._activeSessionId,
        });
        break;
      }

      case "sendMessage": {
        let sessionId = (msg.sessionId as string) || this._activeSessionId;
        if (!sessionId || !this._sessions.find((s) => s.id === sessionId)) {
          const session = newSession(msg.model as string, undefined, msg.profileId as string);
          this._sessions.unshift(session);
          sessionHistory.set(session.id, []);
          this._activeSessionId = session.id;
          sessionId = session.id;
          this._view?.webview.postMessage({ type: "sessionCreated", session, sessions: this._sessions });
        }
        const session = this._sessions.find((s) => s.id === sessionId)!;
        const profiles = this._getProfiles();
        const profile = profiles.find((p) => p.id === session.profileId) ?? profiles[0];
        if (!profile) { break; }
        await this._sendMessage(
          session, profile,
          msg.content as string,
          msg.codeMode as boolean,
          msg.model as string,
          (msg.thinkingMode as ThinkingMode) || profile.thinkingMode,
          msg.agenticMode as boolean
        );
        break;
      }

      case "stopGeneration": {
        const sid = (msg.sessionId as string) || this._activeSessionId;
        if (sid) { this._abortControllers.get(sid)?.abort(); }
        break;
      }
    }
  }

  private async _onReady() {
    const profiles = this._getProfiles();
    this._view?.webview.postMessage({
      type: "init",
      profiles,
      sessions: this._sessions,
      activeSessionId: this._activeSessionId,
    });
    if (profiles.length === 0) {
      this._view?.webview.postMessage({ type: "modelsLoaded", profileId: "", models: [] });
    } else {
      await this._loadAllModels();
    }
    this._view?.webview.postMessage({ type: "allReady" });
  }

  private async _loadAllModels() {
    for (const profile of this._getProfiles()) {
      await this._loadModelsForProfile(profile.id);
    }
  }

  private async _loadModelsForProfile(profileId: string) {
    const profile = this._getProfiles().find((p) => p.id === profileId);
    if (!profile) { return; }
    try {
      const models = await this._makeClientForProfile(profile).listModels();
      this._view?.webview.postMessage({ type: "modelsLoaded", profileId, models });
    } catch {
      this._view?.webview.postMessage({ type: "modelsLoaded", profileId, models: [] });
    }
  }

  private async _sendMessage(
    session: ChatSession, profile: WrapperProfile,
    content: string, codeMode: boolean, model: string,
    thinkingMode: ThinkingMode, agenticMode: boolean
  ) {
    const client = this._makeClientForProfile(profile);
    const history = sessionHistory.get(session.id) ?? [];

    if (history.length === 0) {
      session.title = content.slice(0, 40) + (content.length > 40 ? "…" : "");
      this._view?.webview.postMessage({ type: "sessionUpdated", session });
    }

    history.push({ role: "user", content });
    sessionHistory.set(session.id, history);
    this._view?.webview.postMessage({ type: "streamStart", sessionId: session.id });

    const abort = new AbortController();
    this._abortControllers.set(session.id, abort);

    const tools: Array<{ type: "web_dev" } | FunctionTool> = [];
    if (codeMode) { tools.push({ type: "web_dev" }); }
    if (agenticMode) { tools.push(...LOCAL_TOOLS); }

    console.log("[LeoCode] _sendMessage — agenticMode:", agenticMode, "codeMode:", codeMode, "tools:", tools.map(t => t.type));
    console.log("[LeoCode] history length:", history.length);

    let messages: ChatMessage[] = [{ role: "user", content }];
    let iteration = 0;

    try {
      while (iteration < 8) {
        iteration++;
        let fullContent = "";
        const pendingToolCalls: ToolCall[] = [];

        if (agenticMode) {
          const { chatId, responseId, content, toolCalls } = await client.completeOnce(
            { model, messages, stream: false, thinking_mode: thinkingMode, tools: tools.length > 0 ? tools : undefined, ...sessionToRequestFields(session) },
            (delta) => {
              fullContent += delta;
              this._view?.webview.postMessage({ type: "streamChunk", sessionId: session.id, delta });
            },
            abort.signal
          );
          if (chatId) { session.chatId = chatId; }
          if (responseId) { session.parentId = responseId; }
          fullContent = content;
          pendingToolCalls.push(...toolCalls);
          for (const tc of toolCalls) {
            this._view?.webview.postMessage({ type: "toolCallStart", sessionId: session.id, toolCall: tc });
          }
        } else {
          const { chatId, responseId } = await client.completeStream(
            { model, messages, stream: true, thinking_mode: thinkingMode, tools: tools.length > 0 ? tools : undefined, ...sessionToRequestFields(session) },
            (event) => {
              if (event.type === "delta" && event.delta) {
                fullContent += event.delta;
                this._view?.webview.postMessage({ type: "streamChunk", sessionId: session.id, delta: event.delta });
              } else if (event.type === "tool_call" && event.toolCall) {
                pendingToolCalls.push(event.toolCall);
                this._view?.webview.postMessage({ type: "toolCallStart", sessionId: session.id, toolCall: event.toolCall });
              }
            },
            abort.signal
          );
          if (chatId) { session.chatId = chatId; }
          if (responseId) { session.parentId = responseId; }
        }

        if (pendingToolCalls.length === 0) {
          console.log("[LeoCode] no tool calls, done. content length:", fullContent.length);
          this._view?.webview.postMessage({ type: "streamEnd", sessionId: session.id });
          break;
        }

        // Execute tools — next iteration sends only tool results, server tracks context via chat_id/parent_id
        const toolResults: ChatMessage[] = [];
        for (const tc of pendingToolCalls) {
          console.log("[LeoCode] executing tool:", tc.function.name, "args:", tc.function.arguments);
          const result = await this._executeToolCall(tc);
          console.log("[LeoCode] tool result:", result.slice(0, 200));
          toolResults.push({ role: "tool", content: result, tool_call_id: tc.id, name: tc.function.name });
          this._view?.webview.postMessage({ type: "toolCallResult", sessionId: session.id, toolCallId: tc.id, result });
        }
        messages = toolResults;
      }

      if (iteration >= 8) {
        this._view?.webview.postMessage({ type: "streamEnd", sessionId: session.id });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.log("[LeoCode] ERROR in _sendMessage:", message);
      if (err instanceof Error) { console.log("[LeoCode] stack:", err.stack); }
      if (message === "Aborted") {
        this._view?.webview.postMessage({ type: "streamAborted", sessionId: session.id });
      } else {
        this._view?.webview.postMessage({ type: "streamError", sessionId: session.id, error: message });
      }
    } finally {
      this._abortControllers.delete(session.id);
    }
  }

  private async _executeToolCall(tc: ToolCall): Promise<string> {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
    let args: Record<string, string> = {};
    try { args = JSON.parse(tc.function.arguments); } catch { /* ignore */ }

    const resolvePath = (p: string) =>
      path.isAbsolute(p) ? p : path.join(workspaceRoot, p);

    try {
      switch (tc.function.name) {
        case "read_file": {
          const content = fs.readFileSync(resolvePath(args.path), "utf8");
          return JSON.stringify({ content });
        }
        case "create_file": {
          const target = resolvePath(args.path);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, args.content ?? "", "utf8");
          return JSON.stringify({ success: true, path: target });
        }
        case "edit_file": {
          const target = resolvePath(args.path);
          let src = fs.readFileSync(target, "utf8");
          src = src.replace(args.old_str, args.new_str ?? "");
          fs.writeFileSync(target, src, "utf8");
          return JSON.stringify({ success: true });
        }
        case "list_directory": {
          const entries = fs.readdirSync(resolvePath(args.path ?? "."), { withFileTypes: true });
          const result = entries.map((e) => ({ name: e.name, type: e.isDirectory() ? "dir" : "file" }));
          return JSON.stringify({ entries: result });
        }
        case "run_terminal_command": {
          const { execSync } = await import("child_process");
          const output = execSync(args.command, { cwd: workspaceRoot, encoding: "utf8", timeout: 15000 });
          return JSON.stringify({ output });
        }
        default:
          return JSON.stringify({ error: `Unknown tool: ${tc.function.name}` });
      }
    } catch (e) {
      return JSON.stringify({ error: String(e) });
    }
  }

  private _getHtmlForWebview(webview: vscode.Webview): string {
    const distPath = path.join(this._extensionUri.fsPath, "webview-ui", "dist");
    const indexPath = path.join(distPath, "index.html");

    if (fs.existsSync(indexPath)) {
      let html = fs.readFileSync(indexPath, "utf8");
      const distUri = webview.asWebviewUri(vscode.Uri.file(distPath)).toString();
      html = html
        .replace(/(src|href)="\/([^"]+)"/g, `$1="${distUri}/$2"`)
        .replace(/(src|href)="\.\//g, `$1="${distUri}/`);
      html = html.replace(
        "<head>",
        `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${webview.cspSource}; style-src 'unsafe-inline' ${webview.cspSource}; img-src ${webview.cspSource} https: data:; connect-src *;">`
      );
      return html;
    }

    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
<style>body{font-family:var(--vscode-font-family);padding:20px;color:var(--vscode-foreground);}
code{background:var(--vscode-textCodeBlock-background);padding:2px 6px;border-radius:4px;}</style>
</head><body><h3>LeoCode — UI not built yet</h3>
<p>Run <code>npm run build:all</code> then reload.</p></body></html>`;
  }
}
