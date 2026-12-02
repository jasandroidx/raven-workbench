/**
 * A dependency-free runtime check, so the browser build can ask "am I in the shell?" without
 * pulling the Tauri API into its initial chunk. Tauri v2 installs `__TAURI_INTERNALS__`
 * before the page scripts run.
 */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
