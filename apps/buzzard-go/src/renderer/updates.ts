import { useSyncExternalStore } from "react";
import type { UpdateState } from "../shared/types";

let current: UpdateState = { status: "idle" };
const listeners = new Set<() => void>();
const take = (state: UpdateState) => {
  current = state;
  listeners.forEach((listener) => listener());
};

/** Called once, when the window opens. */
export function watchUpdates(): void {
  window.buzzard.onUpdate(take);
  void window.buzzard.updateState().then(take);
}
export const useUpdate = (): UpdateState => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
}, () => current);
