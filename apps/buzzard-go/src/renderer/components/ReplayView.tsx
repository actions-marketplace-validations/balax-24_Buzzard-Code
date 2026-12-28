import React, { useState } from "react";
import { ReplayResult } from "../../shared/types";
import { Buzzard } from "../useBuzzard";

const SAMPLE = "GET / HTTP/1.1\nHost: localhost:3000\nUser-Agent: Buzzard\nAccept: */*\n";

const band = (status: number): string => {
  if (status >= 500) return "bad";
  if (status >= 400) return "mid";
  if (status >= 200 && status < 300) return "good";
  return "own";
};

/** A scope-gated HTTP repeater: tamper a raw request and replay it against an authorized target. */
export const ReplayView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const [raw, setRaw] = useState(SAMPLE);
  const [scheme, setScheme] = useState<"https" | "http">("http");
  const [result, setResult] = useState<ReplayResult | null>(null);
  const [busy, setBusy] = useState(false);
  const scope = buzzard.state.status?.scope ?? [];
  const send = async () => {
    if (!raw.trim()) return;
    setBusy(true);
    const answer = await buzzard.request<ReplayResult>("http/replay", { raw, scheme });
    if (answer) setResult(answer);
    setBusy(false);
  };
  return (
    <div className="page">
      <h2>HTTP replay</h2>
      <p className="soft">Paste a raw HTTP request, change anything, and send it to a target in your authorized scope. Redirects are not followed. Only hosts you’ve added to scope can be reached.</p>
      <p className="soft">Scope: {scope.length ? scope.map((h) => <code key={h} style={{ marginRight: 6 }}>{h}</code>) : <>none set — only <code>localhost</code> and <code>127.0.0.1</code> are allowed. Add hosts in Settings → Permissions.</>}</p>
      <div className="line">
        <label htmlFor="scheme">Scheme</label>
        <select id="scheme" value={scheme} onChange={(event) => setScheme(event.target.value as "https" | "http")}>
          <option value="http">http</option>
          <option value="https">https</option>
        </select>
        <small className="cut">used when the request line isn’t an absolute URL</small>
      </div>
      <textarea aria-label="Raw HTTP request" value={raw} onChange={(event) => setRaw(event.target.value)} spellCheck={false} rows={10} style={{ width: "100%", fontFamily: "var(--mono, monospace)" }} />
      <div className="line"><button className="primary" disabled={busy || !raw.trim()} onClick={() => void send()}>{busy ? "Sending…" : "Send"}</button></div>
      {result && ("error" in result ? (
        <p className="wrong">{result.error}</p>
      ) : (
        <div>
          <p><span className={`tag ${band(result.status)}`}>{result.status} {result.reason}</span> <small className="cut">{result.elapsedMs} ms · {result.bodyLength.toLocaleString("en")} bytes</small></p>
          <details><summary>Response headers ({Object.keys(result.headers).length})</summary>
            <pre className="scroll">{Object.entries(result.headers).map(([key, value]) => `${key}: ${value}`).join("\n")}</pre>
          </details>
          <pre className="scroll tall" aria-label="Response body">{result.bodyPreview || "(empty body)"}{result.truncated ? "\n… (truncated)" : ""}</pre>
        </div>
      ))}
    </div>
  );
};
