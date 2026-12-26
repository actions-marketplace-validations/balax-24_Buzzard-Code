import React, { useState } from "react";
import { Buzzard } from "../useBuzzard";
import { Markdown } from "./Markdown";
import { Result } from "./Result";
import { Working } from "./Working";
import { obstacle } from "./XrayView";

/** The completion gate on committed work, as the GitHub Action runs it on a pull request. */
export const GateView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const { project, gate, working, steps, stopping } = buzzard.state;
  const others = project?.branches.filter((branch) => branch !== project.branch) ?? [];
  const [picked, setPicked] = useState("");
  const [title, setTitle] = useState("");
  const base = picked || (others.includes("main") ? "main" : others.includes("master") ? "master" : "HEAD~1");
  const blocked = project && obstacle(project);
  const running = working === "gate";
  return (
    <section className="page">
      <h1>Is it ready to merge?</h1>
      <p className="lead">Runs your real tests on your commits, and checks whether existing tests were weakened, whether tests reach the changed lines, and whether a fix is proven.</p>
      {blocked ? <p className="notice">{blocked}</p> : (
        <form onSubmit={(event) => { event.preventDefault(); void buzzard.check("gate", { base, ...(title.trim() ? { title: title.trim() } : {}) }); }}>
          <div className="field"><label htmlFor="base">Check the commits since</label>
            <select id="base" value={base} onChange={(event) => setPicked(event.target.value)}>
              {others.map((branch) => <option key={branch} value={branch}>I left {branch}</option>)}<option value="HEAD~1">The commit before the last one</option>
            </select></div>
          <div className="field"><label htmlFor="title">What the change is for (optional)</label>
            <input id="title" value={title} onChange={(event) => setTitle(event.target.value)} /><small>If it is a fix, Buzzard also checks that a test failed before it. Uncommitted changes are not included.</small></div>
          <button className="primary" disabled={working !== null || !project}>Run the gate</button>
        </form>
      )}
      {running && <Working steps={steps} stopping={stopping} onStop={buzzard.stop} />}
      {gate?.result && (
        <Result><h2>{gate.result.passed ? "Passed" : "Not ready"} <span className={`tag ${gate.result.passed ? "good" : "bad"}`}>{gate.result.passed ? "Gate passed" : "Gate rejected it"}</span></h2>
          {gate.text && <Markdown text={gate.text.replace(/^\*\*Evidence Report\*\*\s*/, "")} />}
          <details open={!gate.result.passed}><summary>What the gate said</summary><pre className="block">{gate.result.message}</pre></details></Result>
      )}
    </section>
  );
};
