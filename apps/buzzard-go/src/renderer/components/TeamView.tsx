import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { Buzzard } from "../useBuzzard";
import { Result } from "./Result";
import { Working } from "./Working";
import { obstacle } from "./XrayView";

/** Several copies of Buzzard at once: a planned goal with a reviewer, or subtasks the user wrote. */
export const TeamView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const { project, team, working, steps, stopping } = buzzard.state;
  const [mode, setMode] = useState<"goal" | "tasks">("goal");
  const [goal, setGoal] = useState("");
  const [tasks, setTasks] = useState(["", ""]);
  const [commands, setCommands] = useState(true);
  const [review, setReview] = useState(true);
  const written = tasks.map((task) => task.trim()).filter(Boolean);
  const missing = mode === "goal" ? (goal.trim() ? "" : "Describe the goal.") : written.length < 2 ? "Write at least two subtasks." : "";
  const blocked = project && obstacle(project);
  const running = working === "team";
  const latest = new Map(steps.map((step) => /^(\d+\. .*): (.+)$/s.exec(step)).filter((match): match is RegExpExecArray => match !== null).map((match) => [match[1], match[2]]));
  return (
    <section className="page">
      <h1>Work in parallel</h1>
      <p className="lead">Each subtask gets its own agent and its own copy of the project. The merged result reaches your files only if the completion gate passes.</p>
      {blocked ? <p className="notice">{blocked}</p> : !running && (
        <form onSubmit={(event) => {
          event.preventDefault();
          void buzzard.check("team", { allowCommands: commands, ...(mode === "goal" ? { goal: goal.trim(), review } : { tasks: written }) });
        }}>
          <div className="tabs" role="group" aria-label="How to split the work">
            <button type="button" aria-pressed={mode === "goal"} onClick={() => setMode("goal")}>Buzzard plans it</button><button type="button" aria-pressed={mode === "tasks"} onClick={() => setMode("tasks")}>I write the subtasks</button>
          </div>
          {mode === "goal" ? <div className="field"><label htmlFor="goal">Goal</label><textarea id="goal" rows={3} value={goal} onChange={(event) => setGoal(event.target.value)} /></div> : (
            <fieldset><legend>Subtasks that do not depend on each other</legend>
              {tasks.map((task, index) => (
                <div key={index} className="line"><input aria-label={`Subtask ${index + 1}`} value={task} onChange={(event) => setTasks(tasks.map((item, place) => (place === index ? event.target.value : item)))} />
                  {tasks.length > 2 && <button type="button" className="icon" aria-label={`Remove subtask ${index + 1}`} onClick={() => setTasks(tasks.filter((_, place) => place !== index))}><X size={15} /></button>}</div>
              ))}
              {tasks.length < 6 && <button type="button" className="ghost" onClick={() => setTasks([...tasks, ""])}><Plus size={14} aria-hidden /> Add a subtask</button>}
            </fieldset>
          )}
          <label className="check"><input type="checkbox" checked={commands} onChange={(event) => setCommands(event.target.checked)} /> Let the agents run commands, such as tests, in their copies</label>
          {mode === "goal" && <label className="check"><input type="checkbox" checked={review} onChange={(event) => setReview(event.target.checked)} /> Have the merged changes reviewed</label>}
          <div className="line"><button className="primary" disabled={working !== null || Boolean(missing)}>Start the team</button>{missing && <span className="soft">{missing}</span>}</div>
        </form>
      )}
      {running && <><Working steps={steps} stopping={stopping} onStop={buzzard.stop} />{latest.size > 0 && <ul className="plain">{[...latest].map(([task, state]) => <li key={task}><p>{task}</p><small>{state}</small></li>)}</ul>}</>}
      {team?.result && <Result><h2>{team.result.applied ? "Done and merged" : "Nothing was changed"} <span className={`tag ${team.result.applied ? "good" : "mid"}`}>{team.result.applied ? "Gate passed" : "Not applied"}</span></h2><pre className="block">{team.text}</pre></Result>}
    </section>
  );
};
