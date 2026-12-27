# Buzzard Go

The Windows desktop app for Buzzard Code. It holds the engine, so people do not need a terminal or a Buzzard installation.

| Place | What it does |
|---|---|
| **Chat** | Buzzard's agent: approvals, plan-only and free-editing modes, best of N attempts, `/` commands, `@` files, Evidence Report, rewinding files, sessions from other agents. Chats are saved, searched (Ctrl+K), named and pinned; messages can be edited, retried and queued; pictures and files can be pasted or dropped |
| **Stats** | Tasks, gate results, changed answers found, tokens, cost, streak and activity, over time, by model and project |
| **X-ray** | Shows every input that gets a different answer from changed Python code |
| **Trial** | Gives one task to several agents, or takes existing branches, and lets their tests judge; puts the chosen solution into the project |
| **Team** | Runs subtasks in parallel copies, planned by Buzzard or written by the user |
| **Gate** | Checks commits as the GitHub Action does |
| **Ship** | Commits exactly the chosen files, checks the commits (the gate and an X-ray), pushes, and opens the pull request with that proof attached. Never forces a push |
| **Changes** | Uncommitted changes and recent commits, beside any screen |
| **Preview** | The website being built, beside the chat: the project's own server, a folder, or a local address. Errors and a picture of the page can go to the agent |
| **Console** | Any other Buzzard command, such as `skills list`, `bench` or `hack list`. It is not a shell |
| **Settings** | Appearance, notifications, models and keys, instructions (yours, the project's, reply style and language), saved prompts, memory, usage and limits, permission rules, MCP servers and hooks, tools, diagnostics |

Every slash command of the terminal app exists here; `tests/commands.test.mjs` compares the two lists.

Users need Git. X-rays and tests of Python projects also need the project's Python with pytest. Chat and Team need a model, chosen in Settings.

## How it fits together

- **Engine:** `resources/engine/buzzard.exe serve --stdio`, one process per open project, spoken to over stdin and stdout ([protocol](../../docs/architecture/RUNTIME_PROTOCOL.md)). There is no network port. During development the repository's `.venv` is used instead.
- `src/main/` (Electron): `engine.ts` is the connection, `main.ts` the window, the recent projects and an allow-list of what the window may ask for.
- `src/renderer/` (React): `useBuzzard.ts` holds the whole state in one reducer; the screens are in `components/`.
- **Approvals** are asked and enforced by the engine. The window only shows the question.
- The window runs in Electron's sandbox, loads nothing from the network, and cannot open other pages.
- **Look:** a quiet workspace, dark by default. Colours are variables at the top of `styles/index.css`; violet marks the main action, focus, links and work in progress, and green, red and amber only mean passed, failed and undecided.

- **Window:** on Windows the app draws its own title bar (`.bar`), under the system's three buttons; `appearance.ts` keeps the window's place and theme.
- **Icons:** `resources/`, drawn by `resources/build_icons.py`. The taskbar finds them through the app's id, which must be the same in `package.json` and `main.ts`.

- **Preview:** `preview.ts` starts and finds the server, `previewPage.ts` holds the page: a sandboxed view without a preload, with its own cookies per project, refused permissions and downloads, and only addresses of this computer. A new command is confirmed in a system dialog, which the window cannot answer.
- **Updates:** `updates.ts` asks this project's GitHub releases for a newer version at the start and every 6 hours, downloads it, and installs it on a restart. It can be switched off in Settings. A release must contain the installer, its `.blockmap` and `latest.yml`; a file that does not match the SHA-512 in `latest.yml` is refused.

## Development

```bash
npm install
npm start          # needs the repository's .venv
npm test           # builds, then tests the state and the engine connection
```

## The installer

```bash
npm run engine     # packaging/build_app_engine.py: the engine, from a fresh environment
npm run dist       # release/Buzzard-Go-Setup.exe, its .blockmap and latest.yml
```

`BUZZARD_GO_TEST=1` draws the window off the screen, for driving the app with `--remote-debugging-port`. Use it with the packaged program: `electron.exe` puts Electron's own icon in docks and taskbars.

The installer is not signed, so Windows shows "Windows protected your PC" until a certificate is bought.
