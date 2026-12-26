import React, { useState } from "react";
import { Pin, ProjectInfo, XrayExample, XrayFinding, XrayResult } from "../../shared/types";
import { Shell } from "../commands";
import { Result } from "./Result";
import { Working } from "./Working";

const plural = (count: number, word: string) => `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;

/** Why an X-ray cannot run here, or null. */
export function obstacle(project: ProjectInfo): string | null {
  if (!project.git) return "Buzzard needs Git to compare versions. Install it from git-scm.com, then open the project again.";
  if (!project.repository) return "This folder has no Git history yet, so there is no old version to compare with. Commit your work once first.";
  return null;
}

/** "Which answer is right?" The choice becomes a test, and a wrong answer in the code becomes a task. */
const Choice: React.FC<{ finding: XrayFinding; example: XrayExample; shell: Shell }> = ({ finding, example, shell: { buzzard, show } }) => {
  const [pin, setPin] = useState<(Pin & { answer: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  if (!example.code || !example.before_code || !example.after_code || example.before_code === example.after_code) return null;
  const choose = async (answer: "before" | "after") => {
    setBusy(true);
    const made = await buzzard.request<Pin>("check/pin", { function: finding.qualname, path: finding.path, call: example.call, answer });
    setBusy(false);
    if (!made) return;
    setPin({ ...made, answer: answer === "before" ? example.before : example.after });
    await buzzard.load("changes", "project");
  };
  const fix = () => {
    show("chat");
    void buzzard.send(`Fix ${finding.qualname} in ${finding.path}: ${example.code} must give ${pin!.answer}. The test ${pin!.test} in ${pin!.path} proves it. Do not change that test.`);
  };
  if (pin) {
    return (
      <div className="choice-made">
        <span className={`tag ${pin.passes ? "good" : "bad"}`}>{pin.passes ? "Test passes" : "Test fails"}</span>
        <span>{pin.already ? "This test was already in" : "Added a test to"} <code>{pin.path}</code>. {pin.passes ? "Your code is right, and stays that way." : "Your code still gives the other answer."}</span>
        {!pin.passes && <button className="primary" disabled={buzzard.state.working !== null} onClick={fix}>Have Buzzard fix it</button>}
      </div>
    );
  }
  return (
    <div className="choice-made">
      <span>Which answer is right?</span>
      <button disabled={busy || buzzard.state.working !== null} onClick={() => void choose("before")}><code className="cut">{example.before}</code></button>
      <button disabled={busy || buzzard.state.working !== null} onClick={() => void choose("after")}><code className="cut">{example.after}</code></button>
      <small>Writes a test for it</small>
    </div>
  );
};

const Finding: React.FC<{ finding: XrayFinding; shell: Shell | null }> = ({ finding, shell }) => (
  <article className="finding">
    <header>
      <h3>{finding.qualname}</h3>
      <code>{finding.path}:{finding.line}</code>
      <span className="tag mid">{finding.changed ? "Changed" : "Not in the diff, but affected"}</span>
    </header>
    <p>
      {finding.different.toLocaleString("en")} of {plural(finding.inputs, "input")} {finding.different === 1 ? "gets" : "get"} a different answer
      {finding.condition && <>, all with <code>{finding.condition}</code></>}.{" "}
      {finding.different_in_tests ? `Your tests use ${finding.different_in_tests} of them.` : "None of them is in your tests."}
    </p>
    <div className="scroll">
      <table>
        <thead><tr><th scope="col">Call</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>
          {finding.examples.map((example, index) => (
            <React.Fragment key={index}>
              <tr><th scope="row">{example.call}</th><td className="mid">{example.before}</td><td className="mid">{example.after}</td></tr>
              {shell && <tr className="ask"><td colSpan={3}><Choice finding={finding} example={example} shell={shell} /></td></tr>}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  </article>
);

const Outcome: React.FC<{ result: XrayResult; report?: string; shell: Shell }> = ({ result, report, shell }) => {
  const different = result.findings.filter((finding) => finding.different > 0);
  const same = result.findings.filter((finding) => finding.different === 0);
  const title = result.status === "different" ? `${plural(different.length, "function")} behave${different.length === 1 ? "s" : ""} differently`
    : result.status === "same" ? "No difference found" : "Nothing could be compared";
  return (
    <Result>
      <h2>{title}</h2>
      {result.change && <p >The change says: “{result.change}”</p>}
      <p className="soft">
        {result.status === "not_checked" ? `${result.note || "No affected function could be called safely"}.`
          : `Called ${plural(result.findings.length, "affected function")} in both versions with the same ${plural(result.inputs, "input")}, in ${Math.round(result.seconds)} s.`}
        {result.status !== "not_checked" && result.note ? ` Note: ${result.note}.` : ""}
      </p>
      {different.map((finding) => <Finding key={finding.path + finding.qualname} finding={finding} shell={result.change ? null : shell} />)}
      {same.length > 0 && (
        <details open={different.length === 0}>
          <summary>Same answers: {plural(same.length, "function")}</summary>
          <ul className="plain">{same.map((finding) => <li key={finding.path + finding.qualname}><code>{finding.path}:{finding.line} {finding.qualname}</code> {plural(finding.inputs, "input")}</li>)}</ul>
        </details>
      )}
      {result.skipped.length > 0 && (
        <details open={result.status === "not_checked"}>
          <summary>Not compared: {plural(result.skipped.length, "function")}</summary>
          <ul className="plain">{result.skipped.map((item) => <li key={item.path + item.qualname}><code>{item.path} {item.qualname}</code> {item.reason}</li>)}</ul>
        </details>
      )}
      <p className="soft small">Only the inputs that were tried count: no difference found is evidence, not proof. A difference can be exactly what you wanted.</p>
      {report && <button onClick={() => void window.buzzard.openReport(report)}>Open the full report</button>}
    </Result>
  );
};

export const XrayView: React.FC<{ shell: Shell }> = ({ shell }) => {
  const { buzzard } = shell;
  const { state, check, stop } = buzzard;
  const { project } = state;
  const [since, setSince] = useState("");
  const running = state.working === "xray";
  const blocked = project && obstacle(project);
  const python = project?.changedFiles.filter((file) => file.endsWith(".py")).length ?? 0;
  const nothing = project !== null && !since && python === 0;

  return (
    <section className="page">
      <h1>Which answers changed?</h1>
      <p className="lead">Buzzard calls the old and the new version of your Python code with the same inputs, and shows every one that comes out differently.</p>
      {blocked ? <p className="notice">{blocked}</p> : (
        <div className="line end">
          <div className="field">
            <label htmlFor="since">Compare</label>
            <select id="since" value={since} onChange={(event) => setSince(event.target.value)} disabled={state.working !== null}>
              <option value="">My changes since the last commit ({plural(python, "Python file")})</option>
              {project?.branches.filter((branch) => branch !== project.branch).map((branch) => (
                <option key={branch} value={branch}>Everything since I left {branch}</option>
              ))}
              <option value="HEAD~1..HEAD">What the last commit did</option>
            </select>
          </div>
          <button className="primary" disabled={state.working !== null || !project || nothing}
                  onClick={() => void check("xray", since ? { revisions: since } : {})}>X-ray it</button>
        </div>
      )}
      {!blocked && nothing && !running && !state.xray && <p className="soft">You have no uncommitted Python changes. Pick another comparison, or look at the example.</p>}
      {running && <Working steps={state.steps} stopping={state.stopping} onStop={stop} />}
      {state.xray?.result && <Outcome result={state.xray.result} report={state.xray.report} shell={shell} />}
      {!running && !state.xray && (
        <button className="link" disabled={state.working !== null} onClick={() => void check("xray", { demo: true })}>
          Show me an example first
        </button>
      )}
    </section>
  );
};
