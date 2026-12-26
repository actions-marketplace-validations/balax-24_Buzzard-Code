// What the window shows for the engine's messages.
import assert from "node:assert/strict";
import test from "node:test";
import { initial, reducer } from "../src/renderer/useBuzzard.ts";

const engine = { workspace: "C:\\shop", model: "m", provider: "p" };
const play = (state, ...events) => events.reduce((now, [method, params]) => reducer(now, { type: "event", event: { method, params } }), state);
const working = (work, message) => reducer({ ...initial, engine }, { type: "working", work, message });

test("a chat reply collects streamed text, one card per tool, and the report", () => {
  const state = play(working("chat", "Fix it"),
    ["run/delta", { text: "Look" }], ["run/delta", { text: "ing" }],
    ["tool/started", { tool: "file_edit", arguments: { path: "a.py" } }], ["tool/started", { tool: "file_edit", arguments: {} }],
    ["tool/completed", { tool: "file_edit", durationMs: 5 }], ["tool/started", { tool: "file_read", arguments: { path: "b.py" } }],
    ["run/evidence", { report: "tests passed" }], ["run/finished", { runId: "1", status: "completed" }]);
  assert.equal(state.messages.at(-1).taskId, "1");
  assert.equal(state.working, null);
  assert.equal(state.live, null);
  const [question, reply] = state.messages;
  assert.equal(question.text, "Fix it");
  assert.equal(reply.text, "Looking");
  assert.equal(reply.evidence, "tests passed");
  assert.deepEqual(reply.tools.map((tool) => [tool.tool, tool.status]), [["file_edit", "completed"], ["file_read", "stopped"]]);
});

test("a failed task says why and keeps what was already written", () => {
  const state = play(working("chat", "Fix it"), ["run/delta", { text: "Trying" }], ["run/finished", { status: "failed", error: "no model" }]);
  assert.match(state.messages.at(-1).text, /Trying[^]*no model/);
});

test("a failed or cancelled check shows no result; only the failure is explained", () => {
  const failed = play(working("xray"), ["check/finished", { kind: "xray", status: "failed", error: "no git" }]);
  assert.deepEqual([failed.working, failed.xray, failed.problem], [null, null, "no git"]);
  const cancelled = play(working("trial"), ["approval/requested", { requestId: "1" }], ["check/finished", { kind: "trial", status: "cancelled" }]);
  assert.deepEqual([cancelled.working, cancelled.trial, cancelled.approval, cancelled.problem], [null, null, null, null]);
});

test("agent output is kept per agent and does not grow without limit", () => {
  const state = play(working("trial"), ["check/agentOutput", { name: "a", text: "x".repeat(30_000) }], ["check/agentOutput", { name: "b", text: "hi" }]);
  assert.equal(state.lanes.a.length, 20_000);
  assert.equal(state.lanes.b, "hi");
});

test("when the engine stops, the window goes back to the start and says so", () => {
  const state = play(working("trial"), ["engine/exited", { message: "stopped" }]);
  assert.deepEqual([state.engine, state.working, state.problem], [null, null, "stopped"]);
});

test("every kind of check keeps its own result", () => {
  const state = play(play(working("gate"), ["check/finished", { kind: "gate", status: "completed", result: { passed: true } }]),
    ["check/finished", { kind: "team", status: "completed", result: { applied: false } }]);
  assert.equal(state.gate.result.passed, true);
  assert.equal(state.team.result.applied, false);
});

test("console output is kept in order and the end is marked", () => {
  let state = reducer({ ...initial, engine }, { type: "console", line: "doctor" });
  state = play(state, ["console/output", { text: "fine\n" }], ["console/ended", { code: 2 }]);
  assert.equal(state.console.running, false);
  assert.match(state.console.text, /^> buzzard doctor\nfine\n\n\[ended with code 2\]/);
});

test("a chat keeps its file while it grows, and a new chat starts without one", () => {
  let state = reducer({ ...initial, engine }, { type: "saved", id: "chat-1" });
  state = play(reducer(state, { type: "working", work: "chat", message: "Look", pictures: ["a.png"] }), ["run/finished", { runId: "t", status: "completed", finalAnswer: "A dot" }]);
  assert.equal(state.chatId, "chat-1");
  assert.deepEqual(state.messages[0].pictures, ["a.png"]);
  assert.ok(state.messages[1].seconds >= 0 && state.messages[1].at > 0);
  state = reducer(reducer(state, { type: "queue", queue: [{ text: "next", pictures: [] }] }), { type: "chat", messages: [], id: null });
  assert.deepEqual([state.chatId, state.messages, state.queue], [null, [], []]);
});
