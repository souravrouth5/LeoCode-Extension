import { useState, useRef, useEffect, KeyboardEvent } from "react";
import { useChat, WrapperProfile } from "./hooks/useChat";
import { MessageBubble } from "./components/MessageBubble";
import { SettingsPanel } from "./components/SettingsPanel";
import { ChatList } from "./components/ChatList";
import { InlineChat } from "./components/InlineChat";

declare const window: Window & { LEOCODE_MODE?: string };

export default function App() {
  if (window.LEOCODE_MODE === "inline") { return <InlineChat />; }
  return <SidebarApp />;
}

function SidebarApp() {
  const {
    ready,
    profiles, modelMap,
    sessions, activeSessionId, activeMessages, isStreaming,
    selectedProfileId, setSelectedProfileId,
    selectedModel, setSelectedModel,
    thinkingMode, setThinkingMode,
    codeMode, setCodeMode,
    agenticMode, setAgenticMode,
    showSettings, setShowSettings,
    createSession, switchSession, deleteSession,
    sendMessage, stopGeneration,
    saveProfile, deleteProfile, loadModelsForProfile,
  } = useChat();

  const [input, setInput] = useState("");
  const [showChatList, setShowChatList] = useState(false);
  const [savedProfileId, setSavedProfileId] = useState<string | undefined>();
  const [savedValid, setSavedValid] = useState<boolean | undefined>();
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) { return; }
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [input]);

  // Listen for profileSaved — only act if user triggered a save
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as { type: string; [k: string]: unknown };
      if (msg.type === "profileSaved" && isSavingProfile) {
        setSavedProfileId(msg.profileId as string);
        setSavedValid(msg.valid as boolean);
        setIsSavingProfile(false);
        if (msg.valid) {
          setTimeout(() => setShowSettings(false), 1200);
        }
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [isSavingProfile, setShowSettings]);

  function handleSend() {
    if (!input.trim() || isStreaming) { return; }
    sendMessage(input.trim());
    setInput("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }

  // Build flat model list: [{profileId, profileName, modelId}]
  const allModels = profiles.flatMap((p) =>
    (modelMap[p.id] ?? []).map((m) => ({ profileId: p.id, profileName: p.name, modelId: m.id }))
  );



  if (!ready) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100vh", gap: 12, opacity: 0.5 }}>
        <div style={{ fontSize: 28 }}>🦁</div>
        <div style={{ fontSize: 12 }}>Loading LeoCode…</div>
      </div>
    );
  }

  if (showSettings) {
    return (
      <SettingsPanel
        profiles={profiles}
        modelMap={modelMap}
        onSave={(p: WrapperProfile) => { setSavedProfileId(undefined); setSavedValid(undefined); setIsSavingProfile(true); saveProfile(p); }}
        onDelete={deleteProfile}
        onLoadModels={loadModelsForProfile}
        onClose={() => setShowSettings(false)}
        savedProfileId={savedProfileId}
        savedValid={savedValid}
      />
    );
  }

  if (showChatList) {
    return (
      <ChatList
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelect={(id) => { switchSession(id); setShowChatList(false); }}
        onNew={() => { createSession(); setShowChatList(false); }}
        onDelete={deleteSession}
        onClose={() => setShowChatList(false)}
      />
    );
  }

  return (
    <div className="app">
      <div className="header">
        <div className="header-left">
          <button className="icon-btn" onClick={() => setShowChatList(true)} title="All chats">☰</button>
          <span className="logo">🦁 LeoCode</span>
        </div>
        <div className="header-right">
          <button className="icon-btn" onClick={createSession} title="New chat">＋</button>
          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Settings">⚙</button>
        </div>
      </div>

      <div className="messages">
        {activeMessages.length === 0 && (
          <div className="empty-state">
            <div className="empty-icon">🦁</div>
            <p>Ask anything</p>
            {profiles.length === 0 && (
              <small>Add a profile in ⚙ Settings to get started.</small>
            )}
          </div>
        )}
        {activeMessages.map((msg, i) => (
          <MessageBubble key={msg.id} message={msg} isLast={i === activeMessages.length - 1} />
        ))}
        <div ref={messagesEndRef} />
      </div>

      <div className="input-area">
        <textarea
          ref={textareaRef}
          className="input-box"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message LeoCode…"
          disabled={isStreaming}
        />
        <button
          className={`send-btn ${isStreaming ? "stop" : ""}`}
          onClick={isStreaming ? stopGeneration : handleSend}
        >
          {isStreaming ? "⏹" : "▶"}
        </button>
      </div>

      <div className="bottom-bar">
        {/* Model picker — grouped by profile */}
        <select
          className="model-select"
          value={`${selectedProfileId}::${selectedModel}`}
          onChange={(e) => {
            const [pid, mid] = e.target.value.split("::");
            setSelectedProfileId(pid);
            setSelectedModel(mid);
            const profile = profiles.find((p) => p.id === pid);
            if (profile) { setThinkingMode(profile.thinkingMode); }
          }}
          disabled={isStreaming}
        >
          {allModels.length === 0 && (
            <option value="::">No models — add a profile</option>
          )}
          {profiles.map((p) => {
            const pModels = modelMap[p.id] ?? [];
            if (pModels.length === 0) { return null; }
            return (
              <optgroup key={p.id} label={p.name}>
                {pModels.map((m) => (
                  <option key={m.id} value={`${p.id}::${m.id}`}>{m.id}</option>
                ))}
              </optgroup>
            );
          })}
        </select>

        <select
          className="thinking-select"
          value={thinkingMode}
          onChange={(e) => setThinkingMode(e.target.value as typeof thinkingMode)}
          disabled={isStreaming || agenticMode}
        >
          <option value="Auto">Auto</option>
          <option value="Thinking">Think</option>
          <option value="Fast">Fast</option>
        </select>

        <button
          className={`mode-btn ${codeMode ? "active" : ""}`}
          onClick={() => setCodeMode((v) => !v)}
          disabled={isStreaming}
          title="Code mode"
        >💻</button>

        <button
          className={`mode-btn ${agenticMode ? "active" : ""}`}
          onClick={() => setAgenticMode((v) => !v)}
          disabled={isStreaming}
          title="Agentic mode"
        >🤖</button>
      </div>

      {profiles.length === 0 && (
        <div className="token-warning">
          No profiles configured.{" "}
          <span className="link" onClick={() => setShowSettings(true)}>Open Settings</span>
        </div>
      )}
    </div>
  );
}
