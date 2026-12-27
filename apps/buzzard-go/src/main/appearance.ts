// How the window looks before the page has loaded: its place, its size and the colours of the title bar.
import type { Rectangle } from "electron";
import * as fs from "fs";

export type Theme = "dark" | "light" | "system";
export interface SavedWindow {
  bounds?: Rectangle;
  maximized: boolean;
  theme: Theme;
}

export const BAR_HEIGHT = 46; // `.bar` in styles/index.css
export const MIN_WIDTH = 900;
export const MIN_HEIGHT = 600;
const DEFAULT: SavedWindow = { maximized: false, theme: "dark" };

export const isTheme = (value: unknown): value is Theme => value === "dark" || value === "light" || value === "system";
const isBounds = (value: unknown): value is Rectangle =>
  typeof value === "object" && value !== null && ["x", "y", "width", "height"].every((key) => Number.isFinite((value as Record<string, unknown>)[key]));

export function readWindow(file: string): SavedWindow {
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<SavedWindow> | null;
    return {
      bounds: isBounds(saved?.bounds) ? saved.bounds : undefined,
      maximized: saved?.maximized === true,
      theme: isTheme(saved?.theme) ? saved.theme : DEFAULT.theme,
    };
  } catch {
    return DEFAULT; // the first start, or an unreadable file
  }
}

export function writeWindow(file: string, saved: SavedWindow): void {
  try {
    fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  } catch (error) {
    console.warn("The place of the window could not be saved", error);
  }
}

/** The saved place, unless its title bar would be out of reach, as after a monitor was removed. */
export function reachable(bounds: Rectangle | undefined, screens: Rectangle[]): Rectangle | undefined {
  if (!bounds || bounds.width < MIN_WIDTH || bounds.height < MIN_HEIGHT) return undefined;
  const visible = screens.some((screen) => {
    const across = Math.min(bounds.x + bounds.width, screen.x + screen.width) - Math.max(bounds.x, screen.x);
    return across >= 200 && bounds.y >= screen.y - 8 && bounds.y + BAR_HEIGHT <= screen.y + screen.height;
  });
  return visible ? bounds : undefined;
}

/** The same colours as `--bg` and `--soft` in styles/index.css. */
export const colours = (dark: boolean) => (dark ? { color: "#121214", symbolColor: "#a0a0ab" } : { color: "#ffffff", symbolColor: "#5f5f6b" });
