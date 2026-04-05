export interface ChatSession {
  id: string;
  title: string;
  chatId: string | null;
  parentId: string | null;
  projectId: string | null;
  profileId: string;
  model: string;
  createdAt: number;
}

let _counter = 0;

export function newSession(model: string, projectId?: string, profileId?: string): ChatSession {
  return {
    id: `s_${Date.now()}_${_counter++}`,
    title: "New chat",
    chatId: null,
    parentId: null,
    projectId: projectId ?? null,
    profileId: profileId ?? "",
    model,
    createdAt: Date.now(),
  };
}

export function sessionToRequestFields(s: ChatSession): {
  chat_id?: string;
  parent_id?: string;
  project_id?: string;
} {
  const f: ReturnType<typeof sessionToRequestFields> = {};
  if (s.chatId) { f.chat_id = s.chatId; }
  if (s.parentId) { f.parent_id = s.parentId; }
  if (s.projectId) { f.project_id = s.projectId; }
  return f;
}
