# Buzzard Go Desktop Application

**Buzzard Go** is the Windows-first desktop workspace and agent supervisor for Buzzard Code.

Built on the core principle: **the model proposes, code decides**.

## Key Capabilities

1. **Native Agent Workspace:**
   - Interactive chat interface with real-time streaming tokens and model activity.
   - Plan Mode toggle enforcing strict read-only operation in code.
   - Comprehensive Evidence Report viewer rendering authoritative gate results.

2. **Authoritative Approval Broker:**
   - Every file edit, command execution, and network access is visually gated before running.
   - Inline diff viewer for file modifications and command line previews.
   - Risk classification badges with one-time or session-wide approval decisions.

3. **Cross-Agent Session Importers:**
   - Attach and resume transcripts from external coding agents:
     - Claude Code (`~/.claude/projects/.../*.jsonl`)
     - Codex CLI (`~/.codex/sessions/.../*.jsonl`)
     - Antigravity (`~/.gemini/antigravity/brain/.../transcript.jsonl`)
     - ChatGPT data export (`conversations.json`)
   - Resumes seamlessly with any configured model through the Buzzard completion gate.

4. **Multi-Task & Workspace Management:**
   - Native directory switcher with per-workspace task persistence.
   - Task resumption and durable state replay.

## Architecture

- **Shell:** Electron 33 + TypeScript
- **Renderer:** React 18 + Vite (Tailwind / Custom CSS)
- **Engine Sidecar:** Spawns `buzzard serve --stdio` over newline-delimited JSON-RPC 2.0.
  There are no open network ports or web servers; all communication travels over secure OS process pipes.

## Development

```bash
cd apps/buzzard-go
npm install
npm run build
npm start
```

## Packaging the Windows Installer

```bash
cd apps/buzzard-go
npm run dist
```
Produces `release/Buzzard-Go-Setup-1.0.0.exe` (NSIS one-click installer).
