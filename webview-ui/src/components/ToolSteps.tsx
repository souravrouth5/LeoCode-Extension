import { useState } from "react";
import { ToolStep } from "../hooks/useChat";

interface ToolStepsProps {
  steps: ToolStep[];
}

export function ToolSteps({ steps }: ToolStepsProps) {
  const [expanded, setExpanded] = useState(false);

  if (steps.length === 0) { return null; }

  const allDone = steps.every((s) => s.done);

  return (
    <div className="tool-steps">
      <button
        className="tool-steps-toggle"
        onClick={() => setExpanded((v) => !v)}
      >
        <span className={`tool-steps-icon ${!allDone ? "spinning" : ""}`}>⚙</span>
        <span>{allDone ? `${steps.length} tool step${steps.length > 1 ? "s" : ""}` : "Running tools…"}</span>
        <span className="tool-steps-chevron">{expanded ? "▲" : "▼"}</span>
      </button>
      {expanded && (
        <div className="tool-steps-list">
          {steps.map((step) => (
            <div key={step.id} className={`tool-step ${step.done ? "done" : "running"}`}>
              <span className="tool-step-name">{step.name}</span>
              {step.done && step.result && (
                <span className="tool-step-result">
                  {step.result.slice(0, 120)}{step.result.length > 120 ? "…" : ""}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
