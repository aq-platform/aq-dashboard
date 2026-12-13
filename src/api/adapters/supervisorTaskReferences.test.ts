import { webcrypto } from "node:crypto";
import { vi } from "vitest";
import { adaptSupervisorHistory, type TaskReference } from "./supervisor";
import { supervisorDiscovery, supervisorHistory, supervisorId, supervisorMessage, supervisorReply } from "../../test/supervisor";

beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => vi.unstubAllGlobals());
const ref: TaskReference = { start: 3, end: 12, project_id: supervisorId(30), task_id: supervisorId(31), title: "Resolved task" };
const body = "😀 #abcdef12 after";

for (const author of ["human", "supervisor"] as const) {
  const message = (text = body) => author === "human" ? supervisorMessage(1, text) : supervisorReply(1, 1, text);
  const history = (item: ReturnType<typeof message>) => supervisorHistory([item], { through_cursor: "1" });
  const adapt = (value: unknown) => adaptSupervisorHistory(value, supervisorDiscovery.conversation);

  test(`${author}: accepts UTF-16 spans without changing body or digest; prior shape and empty enrichment remain readable`, async () => {
    for (const task_references of [undefined, [], [ref], [{ ...ref, title: "" }], [{ ...ref, title: " " }], [{ ...ref, title: "😀".repeat(256) }]]) {
      const item = { ...message(), ...(task_references === undefined ? {} : { task_references }) };
      const adapted = await adapt(history(item));
      expect(adapted.items[0]).toEqual(item);
      expect(item.body.slice(ref.start, ref.end)).toBe("#abcdef12");
    }
  });

  test(`${author}: full UUIDs, prefixes and cross-project targets are supplied by the server, unknown/ambiguous text stays unenriched`, async () => {
    const tokens = [supervisorId(31).toUpperCase(), "#abcdef12", "task:abcdef12", "aq:abcdef12", `task:${supervisorId(30)}/abcdef12`];
    const text = tokens.join(" 😀 ") + " unknown #ffffffff ambiguous #00000000";
    const refs = tokens.map(token => ({ ...ref, start: text.indexOf(token), end: text.indexOf(token) + token.length }));
    const item = { ...message(text), task_references: refs };
    expect((await adapt(history(item))).items[0]).toEqual(item);
    expect((await adapt(history(message(text)))).items[0]?.task_references).toBeUndefined();
  });

  test(`${author}: accepts exactly 64 ordered adjacent spans`, async () => {
    const item = { ...message("x".repeat(64)), task_references: Array.from({ length: 64 }, (_, start) => ({ ...ref, start, end: start + 1 })) };
    expect((await adapt(history(item))).items[0]?.task_references).toHaveLength(64);
  });

  const invalid: [string, unknown][] = [
    ["null", null], ["object", {}], ["65 spans", Array.from({ length: 65 }, (_, start) => ({ ...ref, start, end: start + 1 }))],
    ...[
      { start: -1 }, { start: 3.5 }, { end: 12.5 }, { start: "3" }, { end: Infinity }, { start: Number.MAX_SAFE_INTEGER + 1 },
      { start: 12 }, { start: 13 }, { end: 0 }, { end: body.length + 1 },
      { start: 1 }, { start: 0, end: 1 },
      { project_id: "javascript:alert(1)" }, { task_id: "/work/supplied" }, { project_id: "abcdef12" }, { task_id: "" },
      { task_id: "00000000-0000-0000-0000-000000000000" },
      { title: "a".repeat(257) }, { title: "😀".repeat(257) }, { title: null }, { title: 1 },
      { url: "https://example.com" },
    ].map((patch): [string, unknown] => [JSON.stringify(patch), [{ ...ref, ...patch }]]),
    ["missing title", [{ start: 3, end: 12, project_id: ref.project_id, task_id: ref.task_id }]],
    ["overlap", [ref, { ...ref, start: 11, end: 14 }]],
    ["unordered", [{ ...ref, start: 13, end: 14 }, ref]],
    ["duplicate", [ref, ref]],
  ];
  test.each(invalid)(`${author}: rejects invalid enrichment %s`, async (_label, task_references) => {
    await expect(adapt(history({ ...message(), task_references } as ReturnType<typeof message>))).rejects.toThrow();
  });

  test(`${author}: still verifies the unchanged body digest on enriched messages`, async () => {
    const item = { ...message(), task_references: [ref], body: body + "tampered" };
    await expect(adapt(history(item))).rejects.toThrow();
  });
}
