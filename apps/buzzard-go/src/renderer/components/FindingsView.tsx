import React, { useCallback, useEffect, useState } from "react";
import { FindingRow, FindingsList } from "../../shared/types";
import { Buzzard } from "../useBuzzard";

const band = (severity: string): string => {
  const value = severity.toLowerCase();
  if (value === "critical" || value === "high") return "bad";
  if (value === "medium") return "mid";
  return "good";
};

const Row: React.FC<{ finding: FindingRow }> = ({ finding }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr onClick={() => setOpen((v) => !v)} style={{ cursor: "pointer" }}>
        <td><span className={`tag ${band(finding.cvss.severity)}`}>{finding.cvss.score.toFixed(1)}</span></td>
        <td>{finding.title}</td>
        <td><small className="cut">{finding.owasp || "—"}</small></td>
        <td><small className="cut">{finding.cwe || "—"}</small></td>
        <td><small className="cut">{finding.target || finding.asset}</small></td>
        <td><small className="cut">{finding.evidenceCount} ev.</small></td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={5}>
            <div><small className="cut">CVSS {finding.cvss.severity} · {finding.cvss.vector}</small></div>
            {finding.asset && <div><strong>Asset:</strong> <code>{finding.asset}</code></div>}
            {finding.impact && <div><strong>Impact:</strong> {finding.impact}</div>}
            {finding.remediation && <div><strong>Fix:</strong> {finding.remediation}</div>}
          </td>
        </tr>
      )}
    </>
  );
};

/** Verified findings from past assessments, scored (CVSS v3.1) and classified (OWASP 2021 + CWE), worst first. */
export const FindingsView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const [findings, setFindings] = useState<FindingRow[] | null>(null);
  const load = useCallback(async () => {
    const answer = await buzzard.request<FindingsList>("findings/list", {});
    if (answer) setFindings(answer.findings);
  }, [buzzard]);
  useEffect(() => { void load(); }, [load]);
  if (!findings) return <div className="page"><p className="soft">Loading findings…</p></div>;
  if (findings.length === 0) {
    return (
      <div className="page">
        <h2>Findings</h2>
        <p className="soft">No findings yet. When an assessment finds and verifies a vulnerability, it appears here — scored with CVSS v3.1 and mapped to the OWASP Top 10 and a CWE, worst first.</p>
        <p className="soft">Set an authorized scope in Settings → Permissions, then ask Buzzard to test a target.</p>
      </div>
    );
  }
  const counts = findings.reduce((acc, f) => { const key = band(f.cvss.severity); acc[key] = (acc[key] || 0) + 1; return acc; }, {} as Record<string, number>);
  return (
    <div className="page">
      <h2>Findings</h2>
      <p className="soft">{findings.length} verified finding{findings.length === 1 ? "" : "s"}, worst first.{" "}
        <button className="link" onClick={() => void load()}>Refresh</button></p>
      <p>
        {counts.bad ? <span className="tag bad" style={{ marginRight: 6 }}>{counts.bad} high/critical</span> : null}
        {counts.mid ? <span className="tag mid" style={{ marginRight: 6 }}>{counts.mid} medium</span> : null}
        {counts.good ? <span className="tag good">{counts.good} low</span> : null}
      </p>
      <table className="grid">
        <thead><tr><th scope="col">CVSS</th><th scope="col">Finding</th><th scope="col">OWASP</th><th scope="col">CWE</th><th scope="col">Target</th><th scope="col">Evidence</th></tr></thead>
        <tbody>{findings.map((finding) => <Row key={`${finding.session}:${finding.id}`} finding={finding} />)}</tbody>
      </table>
      <p className="soft">Click a row for impact, fix, and the CVSS vector.</p>
    </div>
  );
};
