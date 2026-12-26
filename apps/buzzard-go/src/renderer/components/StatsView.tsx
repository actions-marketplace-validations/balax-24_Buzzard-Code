import React, { useEffect, useMemo, useState } from "react";
import { Stats, StatsShare } from "../../shared/types";
import { Buzzard } from "../useBuzzard";

const RANGES = [[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"]] as const;
const KINDS: Record<string, string> = { task: "Coding tasks", chat: "Questions", xray: "X-rays", trial: "Trials", team: "Team runs", gate: "Gate runs" };
const WEEKS = 53;

const short = (value: number): string => value >= 1e6 ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M` : value >= 1e4 ? `${Math.round(value / 1e3)}K` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}K` : String(value);
const day = (date: string, full = false) => new Date(`${date}T12:00`).toLocaleDateString([], full ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
const plural = (count: number, word: string) => `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
const duration = (seconds: number) => seconds < 60 ? `${seconds} s` : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`;

interface Tip { x: number; y: number; title: string; lines: string[] }
type SetTip = (tip: Tip | null) => void;
const show = (set: SetTip, title: string, lines: string[]) => (event: React.SyntheticEvent<HTMLElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  set({ x: box.left + box.width / 2, y: box.top, title, lines });
};

/** One year of activity. Darker to brighter is one hue, because it is one quantity. */
const Calendar: React.FC<{ stats: Stats; setTip: SetTip }> = ({ stats, setTip }) => {
  const days = stats.days.slice(-(WEEKS * 7));
  const most = Math.max(1, ...days.map((item) => item.count));
  const offset = (new Date(`${days[0].date}T12:00`).getDay() + 6) % 7; // weeks start on Monday
  const level = (count: number) => (count ? Math.min(4, Math.ceil((count / most) * 4)) : 0);
  const active = days.filter((item) => item.count).length;
  return (
    <figure className="card">
      <figcaption><h2>Activity</h2><small>{plural(active, "active day")} in the last year</small></figcaption>
      <div className="scroll-x"><div className="calendar" role="img" aria-label={`${plural(active, "active day")} in the last year, at most ${plural(most, "task")} on one day`}>
        {Array.from({ length: offset }, (_, index) => <i key={`empty${index}`} className="empty" />)}
        {days.map((item) => <i key={item.date} data-level={level(item.count)} onMouseEnter={show(setTip, day(item.date, true), [item.count ? `${item.count} ${item.count === 1 ? "task or check" : "tasks and checks"}` : "Nothing"])} onMouseLeave={() => setTip(null)} />)}
      </div></div>
      <div className="scale" aria-hidden><small>Less</small>{[0, 1, 2, 3, 4].map((step) => <i key={step} data-level={step} />)}<small>More</small></div>
    </figure>
  );
};

/** A rounded axis end, so that the grid lines have readable values. */
function niceTop(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((step) => step >= value) ?? value;
}

const Columns: React.FC<{ stats: Stats; setTip: SetTip }> = ({ stats, setTip }) => {
  // More than about 60 columns are too thin to read, so long ranges are shown per week
  const bars = useMemo(() => {
    if (stats.days.length <= 60) return stats.days.map((item) => ({ ...item, label: day(item.date, true) }));
    const weeks = [];
    for (let index = stats.days.length % 7 || 7, start = 0; start < stats.days.length; start = index, index += 7) {
      const part = stats.days.slice(start, index);
      weeks.push({ date: part[0].date, label: `${day(part[0].date)} to ${day(part.at(-1)!.date)}`, count: part.reduce((sum, item) => sum + item.count, 0),
        work: part.reduce((sum, item) => sum + item.work, 0), cost: part.reduce((sum, item) => sum + item.cost, 0) });
    }
    return weeks;
  }, [stats.days]);
  const top = niceTop(Math.max(...bars.map((item) => item.work)));
  const every = Math.ceil(bars.length / 6);
  return (
    <figure className="card">
      <figcaption><h2>Tokens {stats.days.length > 60 ? "per week" : "per day"}</h2><small>Sent and received</small></figcaption>
      <div className="columns" role="img" aria-label={`Tokens over time, ${short(stats.total.sent + stats.total.received)} in all`}>
        {[1, 0.5].map((part) => <span key={part} className="grid" style={{ bottom: `${part * 100}%` }}><small>{short(top * part)}</small></span>)}
        {bars.map((item) => (
          <div key={item.date} className="column" onMouseEnter={show(setTip, item.label, [`${item.work.toLocaleString("en")} tokens`, `${item.count} ${item.count === 1 ? "task or check" : "tasks and checks"}`, ...(item.cost ? [`about $${item.cost.toFixed(2)}`] : [])])} onMouseLeave={() => setTip(null)}>
            <i style={{ height: `${(item.work / top) * 100}%` }} data-some={item.work > 0} /></div>
        ))}
      </div>
      <div className="axis" aria-hidden>{bars.map((item, index) => <small key={item.date}>{index % every === 0 ? day(item.date) : ""}</small>)}</div>
    </figure>
  );
};

const Shares: React.FC<{ title: string; rows: StatsShare[]; empty: string; setTip: SetTip }> = ({ title, rows, empty, setTip }) => {
  const by = rows.some((row) => row.work) ? "work" : "count";
  const most = Math.max(1, ...rows.map((row) => row[by]));
  return (
    <figure className="card">
      <figcaption><h2>{title}</h2><small>{by === "work" ? "Tokens" : "Tasks and checks"}</small></figcaption>
      {rows.slice(0, 6).map((row) => (
        <div key={row.name} className="share" onMouseEnter={show(setTip, row.name, [`${row.work.toLocaleString("en")} tokens`, `${row.count} ${row.count === 1 ? "task or check" : "tasks and checks"}`, ...(row.cost ? [`about $${row.cost.toFixed(2)}`] : [])])} onMouseLeave={() => setTip(null)}>
          <span className="cut">{row.name}</span><span className="track"><i style={{ width: `${(row[by] / most) * 100}%` }} /></span><small>{short(row[by])}</small></div>
      ))}
      {!rows.length && <p className="soft">{empty}</p>}
    </figure>
  );
};

const Table: React.FC<{ stats: Stats }> = ({ stats }) => (
  <div className="scroll tall"><table>
    <thead><tr><th scope="col">Day</th><th scope="col">Tasks and checks</th><th scope="col">Tokens</th><th scope="col">Cost</th></tr></thead>
    <tbody>{stats.days.filter((item) => item.count).reverse().map((item) => <tr key={item.date}><th scope="row">{day(item.date, true)}</th><td>{item.count}</td><td>{item.work.toLocaleString("en")}</td><td>{item.cost ? `$${item.cost.toFixed(4)}` : ""}</td></tr>)}</tbody>
  </table></div>
);

export const StatsView: React.FC<{ buzzard: Buzzard }> = ({ buzzard: { request, state } }) => {
  const [days, setDays] = useState(30);
  const [here, setHere] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [year, setYear] = useState<Stats | null>(null);
  const [table, setTable] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const idle = state.working === null;
  useEffect(() => {
    let current = true;
    void Promise.all([request<Stats>("stats/get", { days, thisProject: here }), request<Stats>("stats/get", { days: WEEKS * 7 - 7, thisProject: here })]).then(([range, whole]) => {
      if (current) { setStats(range); setYear(whole); }
    });
    return () => { current = false; };
  }, [days, here, request, idle]);
  if (!stats || !year) return <section className="page stats"><p className="soft">Loading…</p></section>;
  const { total, streak } = stats;
  const tiles: [name: string, value: string, note: string][] = [
    ["Coding tasks", String(total.tasks), total.tasks ? `${total.completed} finished` : "none yet"],
    ["Passed the gate", total.judged ? `${Math.round((total.verified / total.judged) * 100)}%` : "–", total.judged ? `${total.verified} of ${total.judged} tasks with tests` : "no task with tests yet"],
    ["Changed answers found", String(total.found), `by ${plural(stats.kinds.xray ?? 0, "X-ray")}`],
    ["Tokens", short(total.sent + total.received), total.sent ? `${Math.round((total.cached / total.sent) * 100)}% from the cache` : "none yet"],
    ["Cost", total.cost !== null ? `$${total.cost.toFixed(2)}` : "–", total.cost !== null ? "about, for models with a known price" : "no price known for your models"],
    ["Streak", plural(streak.current, "day"), `longest: ${plural(streak.longest, "day")}`],
  ];
  return (
    <section className="page stats">
      <div className="line"><h1>Stats</h1><span className="grow" />
        <div className="tabs" role="group" aria-label="Period">{RANGES.map(([value, name]) => <button key={value} aria-pressed={days === value} onClick={() => setDays(value)}>{name}</button>)}</div>
        <div className="tabs" role="group" aria-label="Projects"><button aria-pressed={!here} onClick={() => setHere(false)}>All projects</button><button aria-pressed={here} onClick={() => setHere(true)}>{stats.project}</button></div></div>
      <dl className="tiles">{tiles.map(([name, value, note]) => <div key={name}><dt>{name}</dt><dd>{value}</dd><small>{note}</small></div>)}</dl>
      {total.count === 0 && <p className="soft">Nothing in this period yet. Work you do in this app from now on is counted here.</p>}
      <Calendar stats={year} setTip={setTip} />
      {total.count > 0 && <>
        <Columns stats={stats} setTip={setTip} />
        <div className="pair"><Shares title="Models" rows={stats.models} empty="No model was used." setTip={setTip} />
          {here ? <Shares title="Kinds of work" rows={Object.entries(stats.kinds).map(([name, count]) => ({ name: KINDS[name] ?? name, count, work: 0, cost: 0 })).sort((a, b) => b.count - a.count)} empty="" setTip={setTip} />
            : <Shares title="Projects" rows={stats.projects} empty="No project yet." setTip={setTip} />}</div>
        <p className="soft">{plural(total.requests, "request")} to models and {duration(total.seconds)} of work. {Object.entries(stats.kinds).map(([name, count]) => `${KINDS[name] ?? name}: ${count}`).join(", ")}.</p>
        <button onClick={() => setTable(!table)} aria-expanded={table}>{table ? "Hide the table" : "Show as a table"}</button>
        {table && <Table stats={stats} />}
      </>}
      <p className="soft small">Counted on this computer only. Buzzard stores numbers, model and project names, never your messages or code. Token counts and costs can be estimates.</p>
      {tip && <div className="tip" role="presentation" style={{ left: Math.min(Math.max(tip.x, 90), window.innerWidth - 90), top: tip.y }}><strong>{tip.title}</strong>{tip.lines.map((line) => <span key={line}>{line}</span>)}</div>}
    </section>
  );
};
