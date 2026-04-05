// Acquire the VS Code API once — calling acquireVsCodeApi() more than once throws
declare function acquireVsCodeApi(): {
  postMessage: (msg: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
};

let _vscode: ReturnType<typeof acquireVsCodeApi> | null = null;

export function getVsCodeApi() {
  if (!_vscode) {
    try {
      _vscode = acquireVsCodeApi();
    } catch {
      // Running outside VS Code (e.g. during local dev) — provide a no-op shim
      _vscode = {
        postMessage: (msg) => console.log("[vscode shim] postMessage:", msg),
        getState: () => null,
        setState: () => {},
      };
    }
  }
  return _vscode;
}

export function postMessage(msg: unknown) {
  getVsCodeApi().postMessage(msg);
}
