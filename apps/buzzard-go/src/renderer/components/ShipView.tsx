import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, ShieldCheck, Sparkles } from "lucide-react";
import { ShipGithub, ShipStatus } from "../../shared/types";
import { Buzzard } from "../useBuzzard";
import { CopyButton, Markdown } from "./Markdown";
import { Working } from "./Working";

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
type Doing = "draft" | "commit" | "push" | "send" | null;

/** From changed files to a pull request that carries what Buzzard checked. */
export const ShipView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const { state, request, load } = buzzard;
  const [status, setStatus] = useState<ShipStatus | null>(null);
  const [github, setGithub] = useState<ShipGithub | null>(null);
  const [left, setLeft] = useState<string[]>([]); // files that stay out of the commit
  const [message, setMessage] = useState("");
  const [branch, setBranch] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [withProof, setWithProof] = useState(true);
  const [draft, setDraft] = useState(false);
  const [doing, setDoing] = useState<Doing>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<{ url: string; opened: boolean; body: string } | null>(null);
  const { working, changes, commits, project } = state;
  const repository = project?.repository;

  const look = useCallback(async () => {
    if (!repository) return;
    const found = await request<ShipStatus>("ship/status");
    if (found) setStatus(found);
  }, [request, repository]);
  useEffect(() => void look(), [look, changes, commits, working]);
  const place = status && `${status.github}|${status.branch}`;
  useEffect(() => {
    if (!place) return;
    let current = true;
    void window.buzzard.request<ShipGithub>("ship/github").then((answer) => { if (current && answer.ok) setGithub(answer.value); });
    return () => { current = false; };
  }, [place]);

  if (project && !repository) {
    return <section className="page"><h1>Ship it</h1><p className="notice">{project.git ? "This folder has no commits yet. Run git init and make a first commit, then come back." : "Git is not installed, so nothing can be committed."}</p></section>;
  }
  if (!status) return <section className="page"><h1>Ship it</h1><p className="soft">Loading…</p></section>;

  const files = status.files.filter((file) => !file.private && !left.includes(file.path));
  const onDefault = status.branch === status.default;
  const busy = working !== null || doing !== null;
  const proof = status.proof;
  const open = github?.pullRequest ?? (sent?.opened ? sent.url : null);
  const act = async (what: Doing, work: () => Promise<void>) => {
    setDoing(what);
    setNote("");
    buzzard.problem(null);
    await work();
    setDoing(null);
  };
  const write = () => act("draft", async () => {
    const made = await request<{ message: string; note: string }>("ship/draft", { paths: files.map((file) => file.path) });
    if (made) { setMessage(made.message); setNote(made.note); }
  });
  const commit = () => act("commit", async () => {
    const made = await request<{ commit: string; branch: string }>("ship/commit", { message, paths: files.map((file) => file.path), ...(branch.trim() ? { branch: branch.trim() } : {}) });
    if (!made) return;
    setMessage(""); setBranch(""); setLeft([]); setSent(null);
    await load("project", "changes", "commits");
    await look();
    setNote(`Committed ${made.commit} on ${made.branch}.`);
  });
  const push = () => act("push", async () => {
    const made = await request<{ branch: string; remote: string }>("ship/push");
    if (made) setNote(`Pushed ${made.branch} to ${made.remote}.`);
    await look();
  });
  const send = () => act("send", async () => {
    const made = await request<{ url: string; opened: boolean; body: string }>("ship/pullRequest", { title: title ?? firstTitle, body, draft, proof: withProof && Boolean(proof?.current) });
    if (made) {
      setSent(made);
      if (!made.opened) await window.buzzard.openHelp(made.url);
    }
    await look();
  });
  const firstTitle = status.commits.at(-1)?.subject ?? "";
  const target = status.github || status.remote;

  return (
    <section className="page ship">
      <h1>Ship it</h1>
      <p className="lead">Commit your work, let Buzzard check it, and send it with the proof attached.</p>

      <section className="stage" aria-labelledby="ship-commit">
        <h2 id="ship-commit">Commit</h2>
        {!status.files.length ? <p className="soft">Nothing is waiting to be committed on {status.branch || "this commit"}.</p> : (
          <form onSubmit={(event) => { event.preventDefault(); void commit(); }}>
            <ul className="plain picks" aria-label="Files to commit">
              {status.files.map(({ path, private: hidden }) => (
                <li key={path}><label className="check"><input type="checkbox" disabled={hidden || busy} checked={!hidden && !left.includes(path)}
                  onChange={() => setLeft(left.includes(path) ? left.filter((item) => item !== path) : [...left, path])} /><code>{path}</code>{hidden && <small>Stays out: it looks like it holds secrets</small>}</label></li>
              ))}
            </ul>
            <div className="field"><label htmlFor="ship-message">What does it do?</label>
              <textarea id="ship-message" rows={3} value={message} disabled={busy} onChange={(event) => setMessage(event.target.value)} /></div>
            <div className="field"><label htmlFor="ship-branch">New branch{onDefault ? "" : " (optional)"}</label>
              <input id="ship-branch" value={branch} disabled={busy} placeholder={onDefault ? "fix/rounding" : ""} onChange={(event) => setBranch(event.target.value.replace(/\s+/g, "-"))} />
              <small>{onDefault ? `A pull request needs its own branch. Leave this empty to commit to ${status.branch}.` : `Leave this empty to commit to ${status.branch || "the current commit"}.`}</small></div>
            {!status.author && <p className="notice">Git does not know who you are yet. Set <code>user.name</code> and <code>user.email</code> first.</p>}
            <div className="line">
              <button className="primary" disabled={busy || !files.length || !message.trim() || !status.author}>{doing === "commit" ? "Committing…" : `Commit ${count(files.length, "file")}`}</button>
              <button type="button" disabled={busy || !files.length || !project?.modelConfigured} title={project?.modelConfigured ? "Your model reads these changes and writes a message" : "This needs a model. Choose one in Settings"} onClick={() => void write()}><Sparkles size={14} aria-hidden /> {doing === "draft" ? "Writing…" : "Write the message"}</button>
              {status.author && <small>As {status.author}</small>}
            </div>
          </form>
        )}
      </section>

      <section className="stage" aria-labelledby="ship-check">
        <h2 id="ship-check">Check</h2>
        {!status.base || !status.commits.length ? <p className="soft">{status.base ? `There are no commits that ${status.base} does not have.` : "There is no branch to compare with yet."}</p> : <>
          <p>{count(status.commits.length, "commit")} since <code>{status.base}</code></p>
          <ul className="plain">{status.commits.slice(0, 6).map((item) => <li key={item.id}><code>{item.id}</code>{item.subject}</li>)}{status.commits.length > 6 && <li className="soft">and {status.commits.length - 6} more</li>}</ul>
          <button className={proof?.current ? "" : "primary"} disabled={busy} onClick={() => void buzzard.check("ship", { base: status.base, ...(firstTitle ? { title: firstTitle } : {}) })}><ShieldCheck size={15} aria-hidden /> {proof?.current ? "Check again" : "Check these commits"}</button>
          {working === "ship" && <Working steps={state.steps} stopping={state.stopping} onStop={buzzard.stop} />}
          {proof && working !== "ship" && (
            <details open={!proof.passed && proof.current}><summary>The proof <span className={`tag ${!proof.current ? "mid" : proof.passed ? "good" : "bad"}`}>{!proof.current ? "Out of date" : proof.passed ? "Gate passed" : "Gate did not pass"}</span></summary>
              <div className="block"><Markdown text={proof.text} /></div></details>
          )}
        </>}
      </section>

      <section className="stage" aria-labelledby="ship-send">
        <h2 id="ship-send">Send</h2>
        {!status.remote ? <p className="soft">This project has no remote yet, so there is nowhere to send it.</p>
          : !status.commits.length && !status.unsent ? <p className="soft">Everything is already on {target}.</p>
          : onDefault || !status.github || open ? <>
            <p>{open ? "This branch has an open pull request. New commits are added to it when you push." : onDefault ? `These commits go straight to ${status.default}, without a pull request.` : "Pull requests can be opened here for projects on GitHub."}</p>
            <button className="primary" disabled={busy || !status.unsent} onClick={() => void push()}>{doing === "push" ? "Pushing…" : status.unsent ? `Push ${count(status.unsent, "commit")} to ${target}` : "Everything is pushed"}</button>
          </> : (
            <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
              <div className="field"><label htmlFor="ship-title">Title</label><input id="ship-title" value={title ?? firstTitle} disabled={busy} maxLength={250} onChange={(event) => setTitle(event.target.value)} /></div>
              <div className="field"><label htmlFor="ship-body">What should reviewers know? (optional)</label><textarea id="ship-body" rows={3} value={body} disabled={busy} onChange={(event) => setBody(event.target.value)} /></div>
              <label className="check"><input type="checkbox" checked={withProof && Boolean(proof?.current)} disabled={busy || !proof?.current} onChange={(event) => setWithProof(event.target.checked)} />Attach the proof{!proof?.current && <small>Check the commits first</small>}</label>
              {proof?.current && !proof.passed && withProof && <p className="notice">The gate did not pass, and the pull request will say so.</p>}
              {github?.ready && <label className="check"><input type="checkbox" checked={draft} disabled={busy} onChange={(event) => setDraft(event.target.checked)} />Open it as a draft</label>}
              <div className="line"><button className="primary" disabled={busy || !github || !(title ?? firstTitle).trim()}>{doing === "send" ? "Sending…" : github?.ready === false ? "Push and continue on GitHub" : "Push and open the pull request"}</button><small>{status.branch} into {status.default} on {status.github}</small></div>
              {github && !github.ready && <small>{github.reason === "missing" ? "With GitHub's program gh installed, Buzzard opens it for you." : "Sign in once with gh auth login, and Buzzard opens it for you."}</small>}
            </form>
          )}
        {sent && !sent.opened && <div className="notice"><p>The branch is pushed. Finish the pull request in your browser, and paste the description there.</p><div className="line"><button onClick={() => void window.buzzard.openHelp(sent.url)}><ExternalLink size={14} aria-hidden /> Open GitHub</button><CopyButton text={() => sent.body} label="Copy the description" /></div></div>}
        {open && <p className="line"><button onClick={() => void window.buzzard.openHelp(open)}><ExternalLink size={14} aria-hidden /> Open the pull request</button><small>{open.replace("https://github.com/", "")}</small></p>}
      </section>
      <p role="status" className="fine">{note}</p>
    </section>
  );
};
