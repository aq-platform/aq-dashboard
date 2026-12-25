import { expect, test } from "vitest";
import { withShape } from "./shapeWords";

const text = { type: "string", max_length: 4096, values: [] };

test.each([
  [{ type: "null" }, "main"],
  [{ type: "object", properties: {}, required: [] }, "main"],
  [{ type: "object", properties: { task: text, version: { type: "integer", minimum: 0, maximum: 9 } }, required: ["task"] }, "main: task (text), version (whole number, optional)"],
  [{ type: "array", max_items: 64, items: { ...text, values: ["a", "b"] } }, "main: list of one of a, b"],
  [{ type: "union", variants: [{ type: "boolean" }, { type: "nullable", inner: text }] }, "main: yes or no or text or nothing"],
  [{ type: "later" }, 'main: {"type":"later"}'],
])("%j reads as %s", (shape, words) => expect(withShape("main", shape)).toBe(words));
