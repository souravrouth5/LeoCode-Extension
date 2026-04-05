import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Message } from "../hooks/useChat";
import { ToolSteps } from "./ToolSteps";

interface MessageBubbleProps {
  message: Message;
  isLast?: boolean;
}

export function MessageBubble({ message, isLast }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const showCursor = message.streaming && isLast;

  return (
    <div className={`message ${isUser ? "user" : "assistant"} ${message.error ? "error" : ""}`}>
      <div className="message-role">{isUser ? "You" : "AI"}</div>
      {message.toolSteps && message.toolSteps.length > 0 && (
        <ToolSteps steps={message.toolSteps} />
      )}
      <div className="message-content">
        {isUser ? (
          <span>{message.content}</span>
        ) : (
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {message.content || (showCursor ? "▋" : "")}
          </ReactMarkdown>
        )}
        {showCursor && message.content && (
          <span className="cursor">▋</span>
        )}
      </div>
    </div>
  );
}
