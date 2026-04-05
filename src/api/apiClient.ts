import * as https from "https";
import * as http from "http";

export type ThinkingMode = "Auto" | "Thinking" | "Fast";

export interface ChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface FunctionTool {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export type ChatModeTool = { type: "web_dev" };

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  stream: boolean;
  thinking_mode?: ThinkingMode;
  tools?: Array<ChatModeTool | FunctionTool>;
  chat_id?: string;
  parent_id?: string;
  project_id?: string;
}

export interface Model {
  id: string;
  object: string;
}

export interface StreamEvent {
  type: "delta" | "tool_call" | "done" | "error";
  delta?: string;
  toolCall?: ToolCall;
  error?: string;
}

export class ApiClient {
  private baseUrl: string;
  private token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.token = token;
  }

  async listModels(): Promise<Model[]> {
    const res = await fetch(`${this.baseUrl}/models`, { headers: this.headers() });
    if (!res.ok) { throw new Error(`Models fetch failed: ${res.status}`); }
    const data = await res.json() as { data: Model[] };
    return data.data ?? [];
  }

  async validate(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/validate`, { headers: this.headers() });
      return res.status >= 200 && res.status < 300;
    } catch { return false; }
  }

  async createProject(title: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/projects`, {
      method: "POST",
      headers: { ...this.headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) { throw new Error(`Create project failed: ${res.status}`); }
    const data = await res.json() as { data: { id: string } };
    return data.data.id;
  }

  completeStream(
    req: CompletionRequest,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal
  ): Promise<{ chatId: string; responseId: string }> {
    const url = new URL(`${this.baseUrl}/chat/completions`);
    const isHttps = url.protocol === "https:";
    const lib = isHttps ? https : http;

    return new Promise((resolve, reject) => {
      const body = JSON.stringify({ ...req, stream: true });

      const options: http.RequestOptions = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname,
        method: "POST",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      };

      const request = lib.request(options, (res) => {
        let chatId = "";
        let responseId = "";
        let buffer = "";
        const pendingToolCalls: Map<number, ToolCall> = new Map();

        const headerChatId = res.headers["x-chat-id"];
        if (typeof headerChatId === "string") { chatId = headerChatId; }

        res.on("data", (chunk: Buffer) => {
          buffer += chunk.toString();
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) { continue; }
            const data = line.slice(6).trim();
            if (data === "[DONE]") { continue; }

            try {
              const parsed = JSON.parse(data) as {
                id?: string;
                chat_id?: string;
                response_id?: string;
                choices?: Array<{
                  delta?: {
                    content?: string;
                    tool_calls?: Array<{
                      index: number;
                      id?: string;
                      type?: string;
                      function?: { name?: string; arguments?: string };
                    }>;
                  };
                  message?: { content?: string };
                  finish_reason?: string;
                }>;
              };

              if (parsed.chat_id) { chatId = parsed.chat_id; }
              if (parsed.response_id) { responseId = parsed.response_id; }
              if (!responseId && parsed.id) { responseId = parsed.id; }

              const choice = parsed.choices?.[0];
              if (!choice) { continue; }

              const delta = choice.delta?.content ?? choice.message?.content ?? "";
              if (delta) { onEvent({ type: "delta", delta }); }

              const toolCallChunks = choice.delta?.tool_calls;
              if (toolCallChunks) {
                for (const tc of toolCallChunks) {
                  if (!pendingToolCalls.has(tc.index)) {
                    pendingToolCalls.set(tc.index, {
                      id: tc.id ?? `tc_${tc.index}`,
                      type: "function",
                      function: { name: tc.function?.name ?? "", arguments: "" },
                    });
                  }
                  const pending = pendingToolCalls.get(tc.index)!;
                  if (tc.function?.name) { pending.function.name = tc.function.name; }
                  if (tc.function?.arguments) { pending.function.arguments += tc.function.arguments; }
                }
              }

              if (choice.finish_reason === "tool_calls") {
                for (const [, tc] of pendingToolCalls) { onEvent({ type: "tool_call", toolCall: tc }); }
                pendingToolCalls.clear();
              }
            } catch { /* partial chunk */ }
          }
        });

        res.on("end", () => {
          for (const [, tc] of pendingToolCalls) { onEvent({ type: "tool_call", toolCall: tc }); }
          resolve({ chatId, responseId });
        });
        res.on("error", reject);
      });

      request.on("error", reject);

      if (signal) {
        signal.addEventListener("abort", () => {
          request.destroy();
          reject(new Error("Aborted"));
        });
      }

      request.write(body);
      request.end();
    });
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };
  }
}
