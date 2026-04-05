import { ChatSession } from "../hooks/useChat";

interface ChatListProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function ChatList({ sessions, activeSessionId, onSelect, onNew, onDelete, onClose }: ChatListProps) {
  return (
    <div className="chat-list-panel">
      <div className="chat-list-header">
        <span className="chat-list-title">Chats</span>
        <div style={{ display: "flex", gap: 4 }}>
          <button className="icon-btn" onClick={onNew} title="New chat">＋</button>
          <button className="icon-btn" onClick={onClose} title="Close">✕</button>
        </div>
      </div>
      <div className="chat-list-items">
        {sessions.length === 0 && (
          <div className="chat-list-empty">No chats yet</div>
        )}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={`chat-list-item ${s.id === activeSessionId ? "active" : ""}`}
            onClick={() => onSelect(s.id)}
          >
            <span className="chat-list-item-title">{s.title}</span>
            <button
              className="chat-list-delete"
              onClick={(e) => { e.stopPropagation(); onDelete(s.id); }}
              title="Delete"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
