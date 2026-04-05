# Qwen Chat — VS Code Extension

A VS Code sidebar extension that connects to your `qwen-web-custom-api-wrapper`, giving you a full chat UI with streaming, tool toggles, and automatic conversation threading — right inside Cursor, Windsurf, or any VS Code-compatible IDE.

---

## Features

- **Sidebar chat panel** — persistent chat UI in the activity bar
- **Streaming responses** — real-time SSE streaming with live markdown rendering
- **Automatic threading** — `chat_id` and `parent_id` managed for you across turns
- **Tool toggles** — enable Web Search, Code Mode, Research, Deep Research, Slides per message
- **Model picker** — live list from `/v1/models`, switch mid-session
- **Thinking mode** — Auto / Thinking / Fast selector
- **Stop generation** — abort in-flight streams
- **New chat** — reset conversation state instantly
- **Settings panel** — paste wrapper URL + Qwen token, save to VS Code config

---

## Project Structure

```
qwen-extension/
├── src/                          # Extension host (Node.js / VS Code API)
│   ├── extension.ts              # Entry point — registers sidebar + commands
│   ├── panel/
│   │   └── SidebarProvider.ts    # Webview host, message bridge to React UI
│   ├── api/
│   │   └── qwenClient.ts         # HTTP client for your wrapper
│   └── state/
│       └── conversationState.ts  # chat_id / parent_id / response_id tracker
├── webview-ui/                   # React app rendered inside the sidebar
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx               # Root component, layout
│   │   ├── index.css             # VS Code theme-aware styles
│   │   ├── components/
│   │   │   ├── MessageBubble.tsx # Markdown-rendered message
│   │   │   ├── ToolBar.tsx       # Qwen tool toggle buttons
│   │   │   └── SettingsPanel.tsx # URL + token config form
│   │   └── hooks/
│   │       ├── useChat.ts        # All chat state + VS Code message bridge
│   │       └── useVsCode.ts      # acquireVsCodeApi() singleton
│   ├── index.html
│   ├── vite.config.ts
│   └── package.json
├── media/
│   └── qwen.svg                  # Activity bar icon
├── package.json                  # Extension manifest + build scripts
└── tsconfig.json
```

---

## Setup

### 1. Install dependencies

```bash
# Extension host deps
npm install

# React UI deps
cd webview-ui && npm install && cd ..
```

### 2. Build

```bash
# Build everything (extension + UI)
npm run build:all
```

Or watch both in parallel during development:

```bash
npm run dev
```

### 3. Run in VS Code

1. Open the `qwen-extension/` folder in VS Code
2. Press **F5** to launch the Extension Development Host
3. The **Qwen Chat** icon appears in the activity bar (left sidebar)
4. Click it → open Settings → paste your wrapper URL and Qwen token → Save

---

## Configuration

Settings are stored in VS Code user config (`settings.json`):

| Key | Default | Description |
|---|---|---|
| `qwenChat.wrapperUrl` | `http://localhost:3001` | Base URL of your wrapper |
| `qwenChat.token` | `` | Qwen access token |
| `qwenChat.defaultModel` | `qwen3.5-plus` | Default model |
| `qwenChat.thinkingMode` | `Auto` | Auto / Thinking / Fast |

You can also edit these directly via **Settings → search "Qwen Chat"**.

### Getting your Qwen token

1. Open [chat.qwen.ai](https://chat.qwen.ai) in your browser
2. Open DevTools → Console
3. Run: `localStorage.getItem("token")`
4. Copy the value and paste into the extension settings

---

## How Conversation Threading Works

The extension handles all state automatically:

```
Turn 1:  POST /v1/chat/completions  { messages, stream: true }
         ← Response: chat_id="abc", response_id="r1"
         State: chatId="abc", parentId="r1"

Turn 2:  POST /v1/chat/completions  { messages, chat_id="abc", parent_id="r1" }
         ← Response: response_id="r2"
         State: chatId="abc", parentId="r2"

New Chat → state.reset() → chatId=null, parentId=null
```

This maps exactly to your wrapper's conversation flow spec.

---

## Tools

Toggle tools in the toolbar before sending a message:

| Button | Wrapper tool type | Effect |
|---|---|---|
| 🔍 Search | `web_search` | Live web search |
| 💻 Code | `web_dev` | Code/artifacts mode |
| 🔬 Research | `deep_research` | Multi-step research |
| 🧠 Deep | `deep_research_advanced` | Advanced depth research |
| 📊 Slides | `slides` | Generate presentation |

Active tools are sent as `tools: [{ type: "web_search" }, ...]` in each request.

---

## Commands

| Command | Description |
|---|---|
| `Qwen: New Chat` | Reset conversation state, clear messages |
| `Qwen: Open Settings` | Open VS Code settings filtered to Qwen Chat |

Access via Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).

---

## Building for Production

```bash
npm run build:all
npx vsce package
```

This produces a `.vsix` file you can install in any VS Code-compatible IDE:

```bash
code --install-extension qwen-chat-0.1.0.vsix
```

---

## IDE Compatibility

| IDE | Supported |
|---|---|
| VS Code | ✅ |
| Cursor | ✅ |
| Windsurf | ✅ |
| VSCodium | ✅ |
| Cline (inside VS Code) | ✅ (side by side) |

---

## Architecture Notes

**Message flow:**

```
User types → React (useChat) → postMessage → SidebarProvider
→ QwenApiClient.completeStream() → your wrapper → Qwen
→ onChunk(delta) → postMessage(streamChunk) → React state → UI
```

**Why Node.js http for streaming?**  
The VS Code extension host runs in Node.js, not a browser. `fetch()` with streaming (`response.body`) has inconsistent behaviour in older Node versions, so `http`/`https` with chunked event listeners is used for reliable SSE handling.

**React in Webview:**  
The React app is built by Vite into `webview-ui/dist/`. The `SidebarProvider` reads `index.html`, rewrites asset paths to `webview.asWebviewUri()` URIs, and injects a CSP header. This is the standard pattern for rich VS Code webviews.
