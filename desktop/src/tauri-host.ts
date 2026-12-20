import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { BRIDGE_PROTOCOL, BridgeTimeout, JOB_PROGRESS_EVENT } from "./bridge/contracts";
import type { BridgeRequest, BridgeResponse, BridgeTransport, DragHoverListener, DroppedPathsListener, JobProgressFrame, JobProgressListener, RememberedVaultOpen } from "./bridge/contracts";

type TauriInternals = {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
};

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export function installTauriBridge(): boolean {
  if (typeof window === "undefined" || !window.__TAURI_INTERNALS__ || window.orionVivaBridge) {
    return false;
  }

  const invoke = window.__TAURI_INTERNALS__.invoke;
  const transport: BridgeTransport = {
    request: async <T>(frame: BridgeRequest) => {
      let response: string;
      try {
        response = await invoke<string>("bridge_request", { frame: JSON.stringify({ protocol: BRIDGE_PROTOCOL, request_id: frame.requestId, operation: frame.operation, payload: frame.payload }) });
      } catch (failure) {
        const said = String(failure);
        if (said.includes("timed out") || said.includes("maximum running time") || said.includes("interrupted") || said.includes("Outcome unknown")) {
          const read = frame.operation === "viva.surface.read" || frame.operation.endsWith(".read") || frame.operation === "viva.surface.capabilities" || frame.operation === "bridge.handshake";
          throw new BridgeTimeout(frame.operation, !read);
        }
        throw failure;
      }
      return JSON.parse(response) as BridgeResponse<T>;
    },
    openRememberedVault: () => invoke<RememberedVaultOpen>("open_remembered_vault"),
    closeVault: () => invoke<void>("close_vault"),
    rememberVault: (vaultDirectory, passphrase) => invoke<void>("remember_vault", { vaultDirectory, passphrase }),
    pickBackupSavePath: () => save({ title: "Choose a backup location", defaultPath: "backup.orionvault", filters: [{ name: "OrionViva encrypted backup", extensions: ["orionvault"] }] }),
    pickVaultDirectory: async () => {
      const selected = await open({
        directory: true,
        multiple: false,
        title: "Choose an OrionViva vault",
      });
      return typeof selected === "string" ? selected : null;
    },
    // The same call the vault folder uses, with different arguments. What
    // comes back is one path; the file itself is opened by the sidecar. One
    // document at a time, because one reply frame carries one answer and this
    // build has no channel that can report several as they happen.
    pickDocumentPaths: async () => {
      const selected = await open({
        directory: false,
        multiple: false,
        title: "Choose a file",
      });
      return typeof selected === "string" ? [selected] : [];
    },
    pickMultipleDocumentPaths: async () => {
      const selected = await open({ directory: false, multiple: true, title: "Choose documents" });
      return Array.isArray(selected) ? selected : typeof selected === "string" ? [selected] : [];
    },
    // The window layer takes an operating-system drop before the page can see
    // it, which is why no browser drop event fires for one. What arrives here
    // instead is the list of paths that landed on the window.
    subscribeToDroppedPaths: (listener: DroppedPathsListener) =>
      getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === "drop") listener(event.payload.paths);
      }),
    subscribeToDragHover: (listener: DragHoverListener) =>
      getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") listener(true);
        if (event.payload.type === "leave" || event.payload.type === "drop") listener(false);
      }),
    // A progress frame reaches this window on an event rather than in a
    // reply, because the reply arrives when the work is over. The host reads
    // the frame off the sidecar's own output and hands it here unchanged;
    // nothing between the two composes anything.
    subscribeToJobProgress: (listener: JobProgressListener) =>
      listen<JobProgressFrame>(JOB_PROGRESS_EVENT, (event) => listener(event.payload)),
  };
  window.orionVivaBridge = transport;
  return true;
}

export function desktopBrowserControls() {
  if (typeof window === "undefined" || !window.__TAURI_INTERNALS__) return null;
  const invoke = window.__TAURI_INTERNALS__.invoke;
  return {
    status: () => invoke<boolean>("browser_status"),
    start: () => invoke<void>("browser_start"),
    stop: () => invoke<void>("browser_stop"),
    returnToDesktop: () => invoke<void>("browser_return"),
    subscribe: (changed: (active: boolean) => void) => listen<boolean>("orionviva://browser-mode", (event) => changed(event.payload)),
  };
}
