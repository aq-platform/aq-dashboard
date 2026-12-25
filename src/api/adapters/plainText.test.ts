import { expect, test } from "vitest";
import { plainText } from "./plainText";

test.each([
  ['Allow it? Choice c1 authorizes workspace.binding.reapprove: {"task_id":"67a9","target_project_revision":88,"access":"read"}',
    "Allow it? Choice c1 authorizes workspace.binding.reapprove: task id: 67a9; target project revision: 88; access: read"],
  ['{"question":"Deploy?","hosts":["a","b"],"note":null}', "question: Deploy?; hosts: a, b; note: null"],
  ["Paste the exact parser reference {id, version, digest}.", "Paste the exact parser reference {id, version, digest}."],
  ["{}", "{}"],
  ["Deploy now?", "Deploy now?"],
])("%s", (text, shown) => expect(plainText(text)).toBe(shown));
