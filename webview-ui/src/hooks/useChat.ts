import { useState, useEffect, useCallback, useRef, useReducer } from "react";
import { postMessage } from "./useVsCode";

export type Role = "user" | "assistant" | "tool";
export type ThinkingMode = "Auto" | "Thinking" | "Fast";

export interface WrapperProfile {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  thinkingMode: ThinkingMode;
}

export interface ToolStep {
  id: string;
  name: string;
  args: string;
  result?: string;
  done: boolean;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  streaming?: boolean;
  error?: boolean;
  toolSteps?: ToolStep[];
}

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

export interface Model {
  id: string;
  object: string;
}

export type ModelMap = Record<string, Model[]>;

interface CoreState {
  ready: boolean;
  profiles: WrapperProfile[];
  modelMap: ModelMap;
  sessions: ChatSession[];
  activeSessionId: string | null;
  selectedProfileId: string;
  selectedModel: string;
  thinkingMode: ThinkingMode;
}

type CoreAction =
  | { type: "INIT"; profiles: WrapperProfile[]; sessions: ChatSession[]; activeSessionId: string | null }
  | { type: "MODELS_LOADED"; profileId: string; models: Model[] }
  | { type: "SET_READY" }
  | { type: "PROFILES_UPDATED"; profiles: WrapperProfile[] }
  | { type: "SESSION_CREATED"; session: ChatSession; sessions: ChatSession[] }
  | { type: "SESSION_SWITCHED"; sessionId: string }
  | { type: "SESSION_DELETED"; sessions: ChatSession[]; activeSessionId: string | null }
  | { type: "SESSION_UPDATED"; session: ChatSession }
  | { type: "SET_PROFILE"; profileId: string }
  | { type: "SET_MODEL"; model: string }
  | { type: "SET_THINKING"; mode: ThinkingMode };

function coreReducer(state: CoreState, action: CoreAction): CoreState {
  switch (action.type) {
    case "INIT": {
      const first = action.profiles[0];
      return {
        ...state,
        ready: false,  // always reset on re-init (retained webview)
        profiles: action.profiles,
        sessions: action.sessions,
        activeSessionId: action.activeSessionId,
        selectedProfileId: first?.id ?? "",
        selectedModel: "",  // reset so MODELS_LOADED picks first model fresh
        thinkingMode: first?.thinkingMode ?? "Auto",
      };
    }
    case "MODELS_LOADED": {
      const newModelMap = { ...state.modelMap, [action.profileId]: action.models };
      const model = state.selectedModel || action.models[0]?.id || "";
      return { ...state, modelMap: newModelMap, selectedModel: model };
    }
    case "SET_READY":
      return { ...state, ready: true };
    case "PROFILES_UPDATED":
      return { ...state, profiles: action.profiles };
    case "SESSION_CREATED":
      return { ...state, sessions: action.sessions, activeSessionId: action.session.id };
    case "SESSION_SWITCHED":
      return { ...state, activeSessionId: action.sessionId };
    case "SESSION_DELETED":
      return { ...state, sessions: action.sessions, activeSessionId: action.activeSessionId };
    case "SESSION_UPDATED":
      return { ...state, sessions: state.sessions.map((s) => s.id === action.session.id ? action.session : s) };
    case "SET_PROFILE": {
      const profile = state.profiles.find((p) => p.id === action.profileId);
      const models = state.modelMap[action.profileId] ?? [];
      return {
        ...state,
        selectedProfileId: action.profileId,
        selectedModel: models[0]?.id ?? "",
        thinkingMode: profile?.thinkingMode ?? state.thinkingMode,
      };
    }
    case "SET_MODEL":
      return { ...state, selectedModel: action.model };
    case "SET_THINKING":
      return { ...state, thinkingMode: action.mode };
    default:
      return state;
  }
}

const initialCore: CoreState = {
  ready: false,
  profiles: [],
  modelMap: {},
  sessions: [],
  activeSessionId: null,
  selectedProfileId: "",
  selectedModel: "",
  thinkingMode: "Auto",
};

function uid() { return Math.random().toString(36).slice(2, 10); }

export function useChat() {
  const [core, dispatch] = useReducer(coreReducer, initialCore);
  const [messageMap, setMessageMap] = useState<Record<string, Message[]>>({});
  const [isStreaming, setIsStreaming] = useState(false);
  const [codeMode, setCodeMode] = useState(false);
  const [agenticMode, setAgenticMode] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const streamingMsgId = useRef<string | null>(null);
  const streamingSessionId = useRef<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const pendingUserMessage = useRef<string | null>(null);
  const selectedModelRef = useRef(core.selectedModel);
  const selectedProfileIdRef = useRef(core.selectedProfileId);
  const thinkingModeRef = useRef(core.thinkingMode);
  const codeModeRef = useRef(codeMode);
  const agenticModeRef = useRef(agenticMode);

  activeSessionIdRef.current = core.activeSessionId;
  selectedModelRef.current = core.selectedModel;
  selectedProfileIdRef.current = core.selectedProfileId;
  thinkingModeRef.current = core.thinkingMode;
  codeModeRef.current = codeMode;
  agenticModeRef.current = agenticMode;

  const activeMessages = core.activeSessionId ? (messageMap[core.activeSessionId] ?? []) : [];

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as { type: string; [key: string]: unknown };

      switch (msg.type) {
        case "init":
          setMessageMap({});
          setIsStreaming(false);
          streamingMsgId.current = null;
          streamingSessionId.current = null;
          pendingUserMessage.current = null;
          dispatch({
            type: "INIT",
            profiles: (msg.profiles as WrapperProfile[]) ?? [],
            sessions: (msg.sessions as ChatSession[]) ?? [],
            activeSessionId: msg.activeSessionId as string | null,
          });
          break;

        case "modelsLoaded":
          dispatch({
            type: "MODELS_LOADED",
            profileId: msg.profileId as string,
            models: msg.models as Model[],
          });
          break;

        case "allReady":
          dispatch({ type: "SET_READY" });
          break;

        case "profileSaved":
        case "profileDeleted":
          dispatch({ type: "PROFILES_UPDATED", profiles: msg.profiles as WrapperProfile[] });
          break;

        case "sessionCreated":
          dispatch({
            type: "SESSION_CREATED",
            session: msg.session as ChatSession,
            sessions: msg.sessions as ChatSession[],
          });
          break;

        case "sessionSwitched": {
          const sid = msg.sessionId as string;
          dispatch({ type: "SESSION_SWITCHED", sessionId: sid });
          const history = msg.history as Array<{ role: Role; content: string }>;
          setMessageMap((prev) => ({
            ...prev,
            [sid]: history.map((h) => ({ id: uid(), role: h.role, content: h.content })),
          }));
          break;
        }

        case "sessionDeleted":
          dispatch({
            type: "SESSION_DELETED",
            sessions: msg.sessions as ChatSession[],
            activeSessionId: msg.activeSessionId as string | null,
          });
          break;

        case "sessionUpdated":
          dispatch({ type: "SESSION_UPDATED", session: msg.session as ChatSession });
          break;

        case "streamStart": {
          const sid = msg.sessionId as string;
          const id = uid();
          streamingMsgId.current = id;
          streamingSessionId.current = sid;
          setIsStreaming(true);
          const pendingMsg = pendingUserMessage.current;
          pendingUserMessage.current = null;
          setMessageMap((prev) => ({
            ...prev,
            [sid]: [
              ...(prev[sid] ?? []),
              ...(pendingMsg ? [{ id: uid(), role: "user" as Role, content: pendingMsg }] : []),
              { id, role: "assistant" as Role, content: "", streaming: true, toolSteps: [] },
            ],
          }));
          break;
        }

        case "streamChunk": {
          const sid = msg.sessionId as string;
          if (sid !== streamingSessionId.current) { break; }
          setMessageMap((prev) => ({
            ...prev,
            [sid]: (prev[sid] ?? []).map((m) =>
              m.id === streamingMsgId.current
                ? { ...m, content: m.content + (msg.delta as string) }
                : m
            ),
          }));
          break;
        }

        case "toolCallStart": {
          const sid = msg.sessionId as string;
          if (sid !== streamingSessionId.current) { break; }
          const tc = msg.toolCall as { id: string; function: { name: string; arguments: string } };
          setMessageMap((prev) => ({
            ...prev,
            [sid]: (prev[sid] ?? []).map((m) =>
              m.id === streamingMsgId.current
                ? { ...m, toolSteps: [...(m.toolSteps ?? []), { id: tc.id, name: tc.function.name, args: tc.function.arguments, done: false }] }
                : m
            ),
          }));
          break;
        }

        case "toolCallResult": {
          const sid = msg.sessionId as string;
          if (sid !== streamingSessionId.current) { break; }
          setMessageMap((prev) => ({
            ...prev,
            [sid]: (prev[sid] ?? []).map((m) =>
              m.id === streamingMsgId.current
                ? { ...m, toolSteps: (m.toolSteps ?? []).map((s) => s.id === msg.toolCallId ? { ...s, result: msg.result as string, done: true } : s) }
                : m
            ),
          }));
          break;
        }

        case "streamEnd":
        case "streamAborted":
        case "streamError": {
          const sid = msg.sessionId as string;
          if (sid !== streamingSessionId.current) { break; }
          setMessageMap((prev) => ({
            ...prev,
            [sid]: (prev[sid] ?? []).map((m) =>
              m.id === streamingMsgId.current
                ? {
                    ...m,
                    streaming: false,
                    ...(msg.type === "streamAborted" ? { content: m.content + " _(stopped)_" } : {}),
                    ...(msg.type === "streamError" ? { error: true, content: `Error: ${msg.error as string}` } : {}),
                  }
                : m
            ),
          }));
          setIsStreaming(false);
          streamingMsgId.current = null;
          streamingSessionId.current = null;
          break;
        }

        case "triggerNewSession":
          postMessage({ type: "newSession", model: selectedModelRef.current, profileId: selectedProfileIdRef.current });
          break;

        case "triggerSettings":
          setShowSettings(true);
          break;
      }
    };

    window.addEventListener("message", handler);
    postMessage({ type: "ready" });
    return () => window.removeEventListener("message", handler);
  }, []);

  const createSession = useCallback(() => {
    postMessage({ type: "newSession", model: selectedModelRef.current, profileId: selectedProfileIdRef.current });
  }, []);

  const switchSession = useCallback((sessionId: string) => {
    postMessage({ type: "switchSession", sessionId });
  }, []);

  const deleteSession = useCallback((sessionId: string) => {
    postMessage({ type: "deleteSession", sessionId });
  }, []);

  const sendMessage = useCallback((content: string) => {
    if (!content.trim() || isStreaming) { return; }
    const sid = activeSessionIdRef.current;
    if (sid) {
      setMessageMap((prev) => ({
        ...prev,
        [sid]: [...(prev[sid] ?? []), { id: uid(), role: "user", content }],
      }));
    } else {
      pendingUserMessage.current = content;
    }
    postMessage({
      type: "sendMessage",
      sessionId: sid,
      content,
      codeMode: codeModeRef.current,
      agenticMode: agenticModeRef.current,
      model: selectedModelRef.current,
      profileId: selectedProfileIdRef.current,
      thinkingMode: thinkingModeRef.current,
    });
  }, [isStreaming]);

  const stopGeneration = useCallback(() => {
    postMessage({ type: "stopGeneration", sessionId: streamingSessionId.current });
  }, []);

  const saveProfile = useCallback((profile: WrapperProfile) => {
    postMessage({ type: "saveProfile", profile });
  }, []);

  const deleteProfile = useCallback((profileId: string) => {
    postMessage({ type: "deleteProfile", profileId });
  }, []);

  const loadModelsForProfile = useCallback((profileId: string) => {
    postMessage({ type: "loadModelsForProfile", profileId });
  }, []);

  const setSelectedProfileId = useCallback((profileId: string) => {
    dispatch({ type: "SET_PROFILE", profileId });
  }, []);

  const setSelectedModel = useCallback((model: string) => {
    dispatch({ type: "SET_MODEL", model });
  }, []);

  const setThinkingMode = useCallback((mode: ThinkingMode) => {
    dispatch({ type: "SET_THINKING", mode });
  }, []);

  return {
    ready: core.ready,
    profiles: core.profiles,
    modelMap: core.modelMap,
    sessions: core.sessions,
    activeSessionId: core.activeSessionId,
    activeMessages,
    isStreaming,
    selectedProfileId: core.selectedProfileId,
    setSelectedProfileId,
    selectedModel: core.selectedModel,
    setSelectedModel,
    thinkingMode: core.thinkingMode,
    setThinkingMode,
    codeMode,
    setCodeMode,
    agenticMode,
    setAgenticMode,
    showSettings,
    setShowSettings,
    createSession,
    switchSession,
    deleteSession,
    sendMessage,
    stopGeneration,
    saveProfile,
    deleteProfile,
    loadModelsForProfile,
  };
}
