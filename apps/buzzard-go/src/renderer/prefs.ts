import { useSyncExternalStore } from "react";

/** Choices about this window only; everything the engine uses is stored by the engine. */
export interface Prefs {
  theme: "dark" | "light" | "system";
  size: "small" | "normal" | "large";
  sendWith: "enter" | "ctrl";
  notify: boolean;
  reopen: boolean;
  evidence: "failed" | "always";
  autoUpdate: boolean;
}
const DEFAULTS: Prefs = { theme: "dark", size: "normal", sendWith: "enter", notify: true, reopen: false, evidence: "failed", autoUpdate: true };
const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem("prefs") ?? "{}") as Partial<Prefs>) };
  } catch {
    return DEFAULTS; // a damaged entry: start again from the defaults
  }
}
let current = typeof localStorage === "undefined" ? DEFAULTS : read(); // tests have no window

export function applyPrefs(): void {
  document.documentElement.dataset.theme = current.theme;
  window.buzzard.setLook(current.theme, { small: 0.9, normal: 1, large: 1.15 }[current.size] ?? 1);
  window.buzzard.setAutoUpdate(current.autoUpdate);
}
export const getPrefs = (): Prefs => current;
export function setPrefs(change: Partial<Prefs>): void {
  current = { ...current, ...change };
  localStorage.setItem("prefs", JSON.stringify(current));
  applyPrefs();
  listeners.forEach((listener) => listener());
}
export const usePrefs = (): Prefs => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
}, getPrefs);
