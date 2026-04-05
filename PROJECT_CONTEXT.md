# qwen-web-custom-api-wrapper — Project Context

## What It Is
Express API wrapper around `chat.qwen.ai` — OpenAI-compatible REST interface to Qwen's web chat. No session management. Client owns `chat_id` and `parent_id`.

## Stack
Node.js · Express 4 · Axios · Multer · ali-oss · Swagger UI · dotenv · CORS

## Structure
```
src/
├── index.js                  # App entry, route mounting, Swagger
├── config/index.js           # ENV vars, Qwen URLs, User-Agent
├── middleware/auth.js        # Bearer token extraction
├── routes/
│   ├── chat.routes.js        # Completions, projects, chats, models, auth
│   ├── file.routes.js        # Upload, download, image gen/edit, slides
│   └── health.routes.js      # GET /health
├── services/
│   ├── chat.service.js       # Qwen API calls
│   ├── file.service.js       # STS token, OSS upload, CDN download
│   └── stream.service.js     # SSE parsing, attachment extraction, tool streaming
└── tools/
    ├── index.js              # Registry, executor, system prompt builder, resolvers
    ├── definitions.js        # Built-in tool definitions (OpenAI schema)
    └── handlers.js           # Built-in tool handlers
openapi/
├── dev.yaml                  # Full developer spec
└── user.yaml                 # OpenAI-compatible spec
```

## ENV
```
PORT=3001
QWEN_BASE_URL=https://chat.qwen.ai/api/v2
```
`SESSION_TTL_MS` removed — no session management.

## Conversation Flow
No server-side sessions. Client manages state:
1. `POST /v1/chat/completions` — omit `chat_id` → auto-creates chat, returns `chat_id` + `response_id`
2. Follow-up → pass `chat_id` + `parent_id: <response_id>`
3. Optional: `POST /v1/projects` → `project_id` → pass in completions to link chat to project

## API Endpoints

### Auth
- `GET /v1/validate` — validate token
- `GET /v1/refresh` — refresh token

### Models
- `GET /v1/models` — list models (no auth needed)

### Projects (optional)
- `POST /v1/projects` — create project → returns `data.id` as `project_id`

### Chats (optional — completions auto-create)
- `POST /v1/chats` — create chat with `{ model, project_id? }` → returns `data.id` as `chat_id`
- `DELETE /v1/chats/delete` — delete all chats

### Completions
- `POST /v1/chat/completions` — main endpoint

### Files
- `POST /v1/files/token` — STS credentials + OSS URL
- `POST /v1/files/upload` — multipart upload → `file_id` + `file_url`
- `GET /v1/files/download?url=` — proxy CDN download

### Images & Slides (all support `chat_id`/`parent_id` for iterative refinement)
- `POST /v1/images/generations` — text → image
- `POST /v1/images/edits` — image + prompt → edited image
- `POST /v1/slides/generations` — prompt → PDF + slide images

### Docs
- `GET /docs/dev` — full Swagger
- `GET /docs/user` — OpenAI-compatible Swagger

## Chat Completion Request Fields
```json
{
  "model": "qwen3.5-plus",
  "messages": [{ "role": "user", "content": "..." }],
  "stream": true,
  "chat_id": "<optional — omit on first message>",
  "parent_id": "<null on first, response_id from previous reply>",
  "project_id": "<optional — links auto-created chat to project>",
  "thinking_mode": "Auto | Thinking | Fast",
  "tools": []
}
```

## Chat Completion Response Fields
```json
{
  "id": "...",
  "chat_id": "...",
  "response_id": "...",
  "model": "...",
  "timestamp": 1234567890,
  "choices": [{ "message": { "role": "assistant", "content": "..." }, "finish_reason": "finished" }],
  "usage": { "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0 }
}
```
Header: `X-Chat-Id: <chat_id>`

## Tools

### Chat Mode Tools (pass as `{ type: "<name>" }`)
| Type | Effect |
|---|---|
| `web_search` | Live web search |
| `web_dev` | Code/artifacts mode |
| `slides` | Presentation generation |
| `deep_research` | Multi-step research, normal depth (forces Fast thinking) |
| `deep_research_advanced` | Multi-step research, advanced depth (forces Fast thinking) |

### Function Tools (OpenAI-compatible)
- Pass `{ type: "function", function: { name, description, parameters } }`
- Works with `stream: true` and `stream: false`
- Server runs agentic loop (max 10 iterations) for tools with server-side handlers
- IDE clients (Cline, CodeGPT, Windsurf, Cursor) receive `tool_calls` chunks and execute locally
- IDE auto-detected by User-Agent; override with header `X-Tool-Execution: local`

### Built-in Handlers
- `callAPI` — HTTP requests
- `executeCode` — sandboxed JS
- `memory` — in-process key-value store
- `queryDatabase` / `mutateDatabase` — stubs (implement in handlers.js)

## Stream Modes (internal — stream.service.js)
| Mode | Behaviour |
|---|---|
| `true` | Raw Qwen SSE piped to client |
| `"tools"` | Answer tokens streamed live, content buffered for `<tool_call>` detection |
| `false` | Fully buffered, returns result object |

## Thinking Modes
- `Auto` — model decides (default)
- `Thinking` — always reasons
- `Fast` — skips reasoning

## IDE Integration
Plug wrapper as custom OpenAI endpoint in Cline/CodeGPT/Windsurf/Cursor:
- Base URL: `https://<your-host>/v1`
- API Key: Qwen token
- Model: any from `/v1/models`

Extensions manage their own tool loop locally — wrapper is a transparent bridge.

## Authentication
```
Authorization: Bearer <qwen_access_token>
```
Token from `localStorage.getItem("token")` on chat.qwen.ai.

## Key Implementation Notes
- `buildQwenBody` constructs Qwen payload explicitly — unknown OpenAI fields (temperature, max_tokens, tool_choice etc.) are silently ignored
- `parent_id` only set on last message in array — earlier history messages must not carry it
- Lazy chat creation — chat created on Qwen only when first message is sent
- Image/slides endpoints return `chat_id` + `response_id` for iterative refinement
- Attachment extraction: `image_gen_tool` phase → `extra.image_list`, `slides` phase → `extra.slides`
- Generic attachment fallback scans all `extra` fields for HTTP URLs

## Deployment
```bash
yarn dev    # development
yarn start  # production
```
Render · Railway · Fly.io
