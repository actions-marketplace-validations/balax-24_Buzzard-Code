# Buzzard Go

The Windows desktop app for Buzzard Code. It holds the engine, so people do not need a terminal or a Buzzard installation.

| Screen | What it does |
|---|---|
| **X-ray** | Compares uncommitted changes, a branch or the last commit, and shows every input that gets a different answer |
| **Trial** | Gives one task to several installed agents, or takes existing branches; shows each agent's output, the verdict and the code, and puts the chosen solution into the project (uncommitted) |
| **Chat** | Buzzard's own agent, with approvals and the Evidence Report; also continues sessions from Claude Code, Codex, Antigravity and ChatGPT |

Users need Git. X-rays and tests of Python projects also need the project's Python with pytest. Chat needs a model, which "Choose a model" sets up in a separate terminal window, so that keys never pass through the app's window.

## How it fits together

- **Engine:** `resources/engine/buzzard.exe serve --stdio`, one process per open project, spoken to over stdin and stdout ([protocol](../../docs/architecture/RUNTIME_PROTOCOL.md)). There is no network port. During development the repository's `.venv` is used instead.
- `src/main/` (Electron): `engine.ts` is the connection, `main.ts` the window, the recent projects and an allow-list of what the window may ask for.
- `src/renderer/` (React): `useBuzzard.ts` holds the whole state in one reducer; the screens are in `components/`.
- **Approvals** are asked and enforced by the engine. The window only shows the question.
- The window runs in Electron's sandbox, loads nothing from the network, and cannot open other pages.
- The look follows [docs/site/DESIGN.md](../../docs/site/DESIGN.md).

## Development

```bash
npm install
npm start          # needs the repository's .venv
npm test           # builds, then tests the state and the engine connection
```

## The installer

```bash
npm run engine     # packaging/build_app_engine.py: the engine, from a fresh environment
npm run dist       # release/Buzzard-Go-Setup-<version>.exe
```

`BUZZARD_GO_TEST=1` draws the window off the screen, for driving the app with `--remote-debugging-port`.

The installer is not signed, so Windows shows "Windows protected your PC" until a certificate is bought.
