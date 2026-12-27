// New versions of the app: found on the project's GitHub releases, downloaded in the background, installed on a restart.
import type { UpdateState } from "../shared/types";

/** The part of electron-updater's `autoUpdater` that is used here. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowDowngrade: boolean;
  allowPrerelease: boolean;
  requestHeaders: Record<string, any> | null;
  on(event: string, listener: (...values: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(silent: boolean, startAgain: boolean): void;
}

const EVERY = 6 * 60 * 60 * 1000;
const FIRST = 10_000; // the start of the app comes first

/**
 * The installer is not signed. What protects an update is that GitHub serves it over HTTPS, and that the updater refuses a
 * file whose SHA-512 differs from the one in the release's `latest.yml`.
 */
export class Updates {
  state: UpdateState = { status: "idle" };
  private timers: NodeJS.Timeout[] = [];
  private running = false;
  private asked = false; // whether the user asked for the running check, and so wants to see it and hear about a failure
  private automatic = false;

  /** Without an updater, as during development, the state stays "off". */
  constructor(private readonly updater: Updater | null, private readonly emit: (state: UpdateState) => void) {
    if (!updater) {
      this.state = { status: "off" };
      return;
    }
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.requestHeaders = { "x-user-staging-id": "0" }; // otherwise a random number that is unique to this computer
    let version = "";
    updater.on("update-available", (info: { version: string }) => {
      version = info.version;
      this.set({ status: "downloading", version, percent: 0 });
    });
    updater.on("download-progress", ({ percent }: { percent: number }) => {
      const whole = Math.floor(percent);
      if (this.state.status !== "downloading" || this.state.percent !== whole) this.set({ status: "downloading", version, percent: whole });
    });
    updater.on("update-not-available", () => this.set({ status: "current" }));
    updater.on("update-downloaded", (info: { version: string }) => this.set({ status: "ready", version: info.version }));
    updater.on("error", (error: unknown) => this.failed(error));
  }

  setAutomatic(on: boolean): void {
    if (!this.updater || on === this.automatic) return;
    this.automatic = on;
    this.timers.forEach(clearTimeout);
    this.timers = on ? [setTimeout(() => void this.check(false), FIRST), setInterval(() => void this.check(false), EVERY)] : [];
    this.timers.forEach((timer) => timer.unref());
  }

  async check(asked: boolean): Promise<void> {
    if (!this.updater || this.state.status === "downloading" || this.state.status === "ready") return;
    if (asked) {
      this.asked = true;
      this.set({ status: "checking" });
    }
    if (this.running) return;
    this.running = true;
    try {
      await this.updater.checkForUpdates();
    } catch (error) {
      this.failed(error); // electron-updater also reports it as an event, which may have been handled already
    }
  }

  install(): void {
    if (this.state.status !== "ready") throw new Error("There is no downloaded update.");
    this.updater?.quitAndInstall(true, true);
  }

  private failed(error: unknown): void {
    if (!this.running) return;
    this.running = false;
    console.warn("The update failed", error);
    if (this.asked || this.state.status === "downloading") this.set({ status: "failed" }); // being offline at the start is not worth a message
  }

  private set(state: UpdateState): void {
    if (state.status !== "checking") this.asked = false;
    if (state.status === "current" || state.status === "ready") this.running = false;
    this.state = state;
    this.emit(state);
  }
}
