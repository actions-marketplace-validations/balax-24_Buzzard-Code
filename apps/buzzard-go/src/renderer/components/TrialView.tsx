import React, { useMemo, useState } from "react";
import { AgentInfo, TrialFinished, TrialResult } from "../../shared/types";
import { Buzzard } from "../useBuzzard";
import { Diff } from "./Diff";
import { Result } from "./Result";
import { Working } from "./Working";
import { obstacle } from "./XrayView";

const NAMES: Record<string, string> = { buzzard: "Buzzard", claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", opencode: "OpenCode" };
const ORIGINAL = "original tests";
const RULINGS = {
  upheld: ["bad", "Upheld: most solutions satisfy this test"],
  disputed: ["mid", "Disputed: the solutions are evenly split"],
  overruled: ["good", "Overruled: most solutions contradict this test"],
} as const;

function agentState(agent: AgentInfo): string {
  if (!agent.installed) return "Not installed";
  if (agent.name === "buzzard") return "Uses your Buzzard model";
  return agent.signedIn === false ? "Not signed in" : agent.signedIn ? "Ready" : "Installed";
}

const Matrix: React.FC<{ result: TrialResult }> = ({ result }) => {
  const solutions = result.contestants.filter((item) => item.changed_files.length > 0).map((item) => item.name);
  const cell = (witness: string, accused: string) => {
    if (witness === accused) return <td key={accused} className="own">own tests</td>;
    const answers = result.answers.filter((answer) => answer.witness === witness && answer.accused === accused);
    const agrees = answers.filter((answer) => answer.outcome === "agrees").length;
    const total = agrees + answers.filter((answer) => answer.outcome === "contradicts").length;
    if (!total) return <td key={accused} className="own">{answers.length ? "not comparable" : "no tests"}</td>;
    return <td key={accused} className={agrees === total ? "good" : "bad"}>{agrees}/{total} pass</td>;
  };
  return (
    <div className="scroll">
      <table>
        <thead><tr><th scope="col">Tests from</th>{solutions.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{[ORIGINAL, ...solutions].map((witness) => <tr key={witness}><th scope="row">{witness}</th>{solutions.map((name) => cell(witness, name))}</tr>)}</tbody>
      </table>
    </div>
  );
};

const Verdict: React.FC<{ finished: TrialFinished; result: TrialResult; used: string | null; busy: boolean; onUse: (name: string) => void }> = ({ finished, result, used, busy, onUse }) => {
  const [asking, setAsking] = useState<string | null>(null);
  const title = result.verdict === "winner" ? `Winner: ${result.winner}` : result.verdict === "hung_jury" ? "Hung jury" : "No winner";
  return (
    <Result>
      <h2>{title}</h2>
      <p>{result.reason}</p>
      {result.cross_examined ? <Matrix result={result} /> : <p className="soft">Not cross-examined: {result.cross_examination_note || "fewer than two solutions changed anything"}.</p>}
      {result.contradictions.length > 0 && (
        <>
          <h3>Where they disagree</h3>
          {result.contradictions.slice(0, 25).map((item, index) => (
            <article key={index} className="finding">
              <span className={`tag ${RULINGS[item.ruling][0]}`}>{RULINGS[item.ruling][1]}</span>
              <p><code>{item.test}</code></p>
              <p className="soft">From {item.witness}. Fails on {item.contradicted_by.join(", ")}.</p>
              <pre>{item.message || "no message"}</pre>
            </article>
          ))}
        </>
      )}
      {result.differences.map((pair) => pair.status === "different" ? (
        <React.Fragment key={pair.first + pair.second}>
          <h3>Same input, different answer</h3>
          <p className="soft">Found by calling both solutions with the same inputs, also where no test looks.</p>
          <div className="scroll"><table>
            <thead><tr><th scope="col">Call</th><th scope="col">{pair.first}</th><th scope="col">{pair.second}</th></tr></thead>
            <tbody>{pair.findings.flatMap((finding) => finding.examples).slice(0, 6).map((example, index) => (
              <tr key={index}><th scope="row">{example.call}</th><td className="mid">{example.before}</td><td className="mid">{example.after}</td></tr>))}</tbody>
          </table></div>
        </React.Fragment>
      ) : <p key={pair.first + pair.second} className="soft">{pair.status === "same" ? `${pair.first} and ${pair.second} gave the same answers to ${pair.inputs} inputs.`
        : `The answers of ${pair.first} and ${pair.second} could not be compared: ${pair.note || "no function could be called safely"}.`}</p>)}
      <h3>The solutions</h3>
      {result.contestants.map((item) => (
        <article key={item.name} className="finding">
          <header>
            <h3>{item.name}</h3>
            <span className={`tag ${item.cleared ? "good" : "bad"}`}>{item.cleared ? "Cleared" : "Out"}</span>
            <code>{item.changed_lines} changed lines, {item.proving_tests} new proving test{item.proving_tests === 1 ? "" : "s"}</code>
          </header>
          {!item.cleared && <p>{item.charges.join("; ")}</p>}
          {finished.patches?.[item.name] && <details><summary>See the code</summary><Diff patch={finished.patches[item.name]} /></details>}
          {used === item.name ? <p className="done">This code is in your project now. Nothing is committed.</p>
            : !used && finished.usable?.includes(item.name) && (asking === item.name ? (
              <div className="confirm">
                <p>Change {item.changed_files.join(", ")} in your project?</p>
                <button className="primary" disabled={busy} onClick={() => { setAsking(null); onUse(item.name); }}>Change my files</button>
                <button onClick={() => setAsking(null)}>Cancel</button>
              </div>
            ) : <button className={result.winner === item.name ? "primary" : ""} disabled={busy} onClick={() => setAsking(item.name)}>Use this code</button>)}
        </article>
      ))}
      <p className="soft small">A fixed rule decided; no model judged. Agreement is evidence, not proof: solutions can share the same mistake.</p>
      {finished.report && <button onClick={() => void window.buzzard.openReport(finished.report!)}>Open the case file</button>}
    </Result>
  );
};

export const TrialView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const { state, check, stop } = buzzard;
  const [mode, setMode] = useState<"agents" | "branches">("agents");
  const [task, setTask] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [models, setModels] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<string[]>([]);
  const running = state.working === "trial";
  const blocked = state.project && obstacle(state.project);
  const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((item) => item !== name) : [...list, name]);
  const agents = useMemo(() => chosen.map((name) => (models[name]?.trim() ? `${name}:${models[name].trim()}` : name)), [chosen, models]);
  const missing = mode === "branches" ? (branches.length < 2 ? "Pick at least two branches." : "")
    : !task.trim() ? "Describe the task." : agents.length < 2 ? "Pick at least two agents." : "";
  const lanes = [...new Set([...state.steps.map((step) => /^([^:]+): /.exec(step)?.[1]).filter((name): name is string => Boolean(name)), ...Object.keys(state.lanes)])];

  return (
    <section className="page">
      <h1>Put your agents on trial</h1>
      <p className="lead">Every solution's tests run against every other solution's code. You see who is right, and exactly where they disagree.</p>
      {blocked ? <p className="notice">{blocked}</p> : !running && (
        <form onSubmit={(event) => {
          event.preventDefault();
          void check("trial", mode === "agents" ? { task: task.trim(), agents } : { task: task.trim() || undefined, branches });
        }}>
          <div className="tabs" role="group" aria-label="What to judge">
            <button type="button" aria-pressed={mode === "agents"} onClick={() => setMode("agents")}>Agents, live</button>
            <button type="button" aria-pressed={mode === "branches"} onClick={() => setMode("branches")}>Existing branches</button>
          </div>
          <div className="field">
            <label htmlFor="task">{mode === "agents" ? "The task they all get" : "What the branches are for (optional)"}</label>
            <textarea id="task" rows={3} value={task} maxLength={8000} onChange={(event) => setTask(event.target.value)} />
            <small>For example: Fix the refund rounding bug</small>
          </div>
          {mode === "agents" ? (
            <fieldset>
              <legend>Agents</legend>
              {state.agents === null && <p className="soft">Looking for agents on this computer…</p>}
              <div className="choices">
                {state.agents?.map((agent) => (
                  <div key={agent.name} className="choice" data-chosen={chosen.includes(agent.name)} data-missing={!agent.installed}>
                    <label>
                      <input type="checkbox" checked={chosen.includes(agent.name)} disabled={!agent.installed}
                             onChange={() => setChosen(toggle(chosen, agent.name))} />
                      <span><strong>{NAMES[agent.name] ?? agent.name}</strong><small>{agentState(agent)}</small></span>
                    </label>
                    {chosen.includes(agent.name) && (
                      <label className="model">Model
                        <input value={models[agent.name] ?? ""} placeholder="its default" onChange={(event) => setModels({ ...models, [agent.name]: event.target.value })} />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              <button type="button" className="link" onClick={() => void buzzard.load("agents")}>Look again</button>
            </fieldset>
          ) : (
            <fieldset>
              <legend>Branches</legend>
              {state.project?.branches.length ? (
                <div className="choices">
                  {state.project.branches.map((branch) => (
                    <div key={branch} className="choice" data-chosen={branches.includes(branch)}>
                      <label><input type="checkbox" checked={branches.includes(branch)} onChange={() => setBranches(toggle(branches, branch))} /><strong>{branch}</strong></label>
                    </div>
                  ))}
                </div>
              ) : <p className="soft">This project has no branches yet.</p>}
            </fieldset>
          )}
          {state.project && !state.project.testCommand && <p className="notice">Buzzard found no tests in this project. Without tests there can be no winner.</p>}
          <div className="line">
            <button className="primary" disabled={state.working !== null || Boolean(missing)}>Start the trial</button>
            {missing && <span className="soft">{missing}</span>}
          </div>
        </form>
      )}
      {running && (
        <>
          <Working steps={state.steps} stopping={state.stopping} onStop={stop} />
          <div className="lanes">
            {lanes.map((name) => (
              <div key={name} className="lane">
                <h3>{name}</h3>
                <p className="soft">{state.steps.filter((step) => step.startsWith(`${name}: `)).at(-1)?.slice(name.length + 2)}</p>
                {mode === "agents" && <pre>{(state.lanes[name] ?? "").trimEnd().split("\n").slice(-14).join("\n") || "Nothing printed yet"}</pre>}
              </div>
            ))}
          </div>
        </>
      )}
      {state.trial?.result && !running && <Verdict finished={state.trial} result={state.trial.result} used={state.used} busy={state.working !== null} onUse={(name) => void buzzard.useSolution(name)} />}
      {!running && !state.trial && <button className="link" disabled={state.working !== null} onClick={() => void check("trial", { demo: true })}>Show me an example first</button>}
    </section>
  );
};
