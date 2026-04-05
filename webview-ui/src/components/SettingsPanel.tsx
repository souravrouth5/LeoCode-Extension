import { useState } from "react";
import { WrapperProfile, ThinkingMode, ModelMap } from "../hooks/useChat";

interface SettingsPanelProps {
  profiles: WrapperProfile[];
  modelMap: ModelMap;
  onSave: (profile: WrapperProfile) => void;
  onDelete: (profileId: string) => void;
  onLoadModels: (profileId: string) => void;
  onClose: () => void;
  savedProfileId?: string;
  savedValid?: boolean;
}

function uid() { return `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`; }

function emptyProfile(): WrapperProfile {
  return { id: uid(), name: "", baseUrl: "", token: "", thinkingMode: "Auto" };
}

export function SettingsPanel({ profiles, modelMap, onSave, onDelete, onLoadModels, onClose, savedProfileId, savedValid }: SettingsPanelProps) {
  const [editing, setEditing] = useState<WrapperProfile | null>(null);
  const [saving, setSaving] = useState(false);

  function startAdd() {
    setEditing(emptyProfile());
    setSaving(false);
  }

  function startEdit(p: WrapperProfile) {
    setEditing({ ...p, token: "" }); // blank token = keep existing
    setSaving(false);
  }

  function handleSave() {
    if (!editing) { return; }
    if (!editing.name.trim() || !editing.baseUrl.trim()) { return; }
    onSave(editing);
    setSaving(true);
  }

  // Show result feedback
  const showResult = saving && savedProfileId === editing?.id;

  return (
    <div className="settings-panel">
      <div className="settings-header">
        <h2>Settings</h2>
        <button className="icon-btn" onClick={onClose} title="Close">✕</button>
      </div>

      {!editing ? (
        // ── Profile list ──
        <div className="settings-form">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <span style={{ fontSize: 11, opacity: 0.6, textTransform: "uppercase", letterSpacing: "0.4px" }}>API Profiles</span>
            <button className="inline-action-btn" onClick={startAdd}>＋ Add</button>
          </div>

          {profiles.length === 0 && (
            <div style={{ fontSize: 12, opacity: 0.45, textAlign: "center", padding: "20px 0" }}>
              No profiles yet. Add one to get started.
            </div>
          )}

          {profiles.map((p) => {
            const models = modelMap[p.id] ?? [];
            return (
              <div key={p.id} className="profile-item">
                <div className="profile-item-info">
                  <span className="profile-item-name">{p.name}</span>
                  <span className="profile-item-url">{p.baseUrl}</span>
                  <span className="profile-item-models">
                    {models.length > 0 ? `${models.length} model${models.length > 1 ? "s" : ""}` : "no models"}
                  </span>
                </div>
                <div className="profile-item-actions">
                  <button className="icon-btn" onClick={() => onLoadModels(p.id)} title="Refresh models">↻</button>
                  <button className="icon-btn" onClick={() => startEdit(p)} title="Edit">✎</button>
                  <button className="icon-btn" onClick={() => onDelete(p.id)} title="Delete" style={{ color: "var(--vscode-errorForeground)" }}>✕</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        // ── Edit / Add form ──
        <div className="settings-form">
          <button className="icon-btn" onClick={() => setEditing(null)} style={{ alignSelf: "flex-start", marginBottom: 4 }}>
            ← Back
          </button>

          <label>
            Profile Name
            <input
              type="text"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              placeholder="e.g. Qwen Local, OpenAI, Claude"
              autoFocus
            />
          </label>

          <label>
            Base URL
            <input
              type="text"
              value={editing.baseUrl}
              onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
              placeholder="http://localhost:14501/v1"
            />
            <small>Include the full path e.g. /v1 or /v2</small>
          </label>

          <label>
            Token
            <input
              type="password"
              value={editing.token}
              onChange={(e) => setEditing({ ...editing, token: e.target.value })}
              placeholder={profiles.find(p => p.id === editing.id) ? "Leave blank to keep existing" : "Bearer token"}
            />
          </label>

          <label>
            Thinking Mode
            <select
              value={editing.thinkingMode}
              onChange={(e) => setEditing({ ...editing, thinkingMode: e.target.value as ThinkingMode })}
            >
              <option value="Auto">Auto</option>
              <option value="Thinking">Thinking</option>
              <option value="Fast">Fast</option>
            </select>
          </label>

          <button className="save-btn" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save Profile"}
          </button>

          {showResult && savedValid === true && (
            <div style={{ fontSize: 11, color: "#7ec87e", marginTop: 4 }}>✓ Connected — profile saved.</div>
          )}
          {showResult && savedValid === false && (
            <div style={{ fontSize: 11, color: "var(--vscode-errorForeground, #f48771)", marginTop: 4 }}>✗ Could not connect. Check URL and token.</div>
          )}
        </div>
      )}
    </div>
  );
}
