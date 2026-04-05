import { useState, useEffect, useRef, KeyboardEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { postMessage } from "../hooks/useVsCode";
import { ThinkingMode, Model } from "../hooks/useChat";

interface InlineMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
}

function uid() { return Math.random().toString(36).slice(2, 10); }

export function InlineChat() {
  const [messages, setMessages] = useState<InlineMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [models, setModels] = useState<Model[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>("Auto");
  const [fileName, setFileName] = useState("");
  const streamingIdRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) { return; }
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, [input]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as { type: string; [k: string]: unknown };
      switch (msg.type) {
        case "inlineInit":
          setFileName(msg.fileName as string);
          if (msg.selection) {
            setInput(`\`\`\`${msg.language as string}\n${msg.selection as string}\n\`\`\`\n`);
          }
          break;
        case "models":
          setModels(msg.models as Model[]);
          break;
        case "inlineStreamStart": {
          const id = uid();
          streamingIdRef.current = id;
          setIsStreaming(true);
          setMessages((prev) => [...prev, { id, role: "assistant", content: "", streaming: true }]);
          break;
        }
        case "inlineChunk":
          setMessages((prev) =>
            prev.map((m) =>
              m.id === streamingIdRef.current ? { ...m, content: m.content + (msg.delta as string) } : m
            )
          );
          break;
        case "inlineStreamEnd":
          setMessages((prev) =>
            prev.map((m) => m.id === streamingIdRef.current ? { ...m, streaming: false } : m)
          );
          setIsStreaming(false);
          streamingIdRef.current = null;
          break;
        case "inlineAborted":
          setMessages((prev) =>
            prev.map((m) =>
              m.id === streamingIdRef.current
                ? { ...m, streaming: false, content: m.content + " _(stopped)_" }
                : m
            )
          );
          setIsStreaming(false);
          streamingIdRef.current = null;
          break;
        case "inlineError":
          setMessages((prev) =>
            prev.map((m) =>
              m.id === streamingIdRef.current
                ? { ...m, streaming: false, content: `Error: ${msg.error as string}` }
                : m
            )
          );
          setIsStreaming(false);
          streamingIdRef.current = null;
          break;
      }
    };
    window.addEventListener("message", handler);
    postMessage({ type: "loadModels" });
    return () => window.removeEventListener("message", handler);
  }, []);

  function buildHistory(): Array<{ role: "user" | "assistant"; content: string }> {
    return messages.map((m) => ({ role: m.role, content: m.content }));
  }

  function send() {
    if (!input.trim() || isStreaming) { return; }
    const content = input.trim();
    setMessages((prev) => [...prev, { id: uid(), role: "user", content }]);
    setInput("");
    const history = buildHistory();
    history.push({ role: "user", content });
    postMessage({ type: "inlineSend", messages: history, model: selectedModel, thinkingMode });
  }

  function handleKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant" && !m.streaming);

  return (
    <div className="inline-chat">
      <div className="inline-header">
        <span className="logo">🦁 LeoCode Inline</span>
        {fileName && <span className="chat-id-badge">{fileName}</span>}
        <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
          <select
            className="thinking-select"
            value={thinkingMode}
            onChange={(e) => setThinkingMode(e.target.value as ThinkingMode)}
            disabled={isStreaming}
          >
            <option value="Auto">Auto</option>
            <option value="Thinking">Think</option>
            <option value="Fast">Fast</option>
          </select>
          <button className="icon-btn" onClick={() => postMessage({ type: "inlineClose" })} title="Close">✕</button>
        </div>
      </div>

      <div className="inline-model-row">
        <select
          className="model-select"
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          disabled={isStreaming}
        >
          {models.length > 0
            ? models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)
            : <option value={selectedModel}>{selectedModel}</option>}
        </select>
      </div>

      <div className="inline-messages">
        {messages.map((m) => (
          <div key={m.id} className={`message ${m.role}`}>
            <div className="message-role">{m.role === "user" ? "You" : "AI"}</div>
            <div className="message-content">
              {m.role === "user" ? (
                <span>{m.content}</span>
              ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {m.content || (m.streaming ? "▋" : "")}
                </ReactMarkdown>
              )}
              {m.streaming && m.content && <span className="cursor">▋</span>}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {lastAssistant && (
        <div className="inline-actions">
          <button
            className="inline-action-btn"
            onClick={() => postMessage({ type: "inlineInsert", code: lastAssistant.content })}
            title="Insert response into editor"
          >
            ↙ Insert
          </button>
        </div>
      )}

      <div className="input-area">
        <textarea
          ref={taRef}
          className="input-box"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Ask about selected code… (Enter to send)"
          disabled={isStreaming}
        />
        <button
          className={`send-btn ${isStreaming ? "stop" : ""}`}
          onClick={isStreaming ? () => postMessage({ type: "inlineStop" }) : send}
        >
          {isStreaming ? "⏹" : "▶"}
        </button>
      </div>
    </div>
  );
}
