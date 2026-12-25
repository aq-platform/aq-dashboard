import { isRecord } from "../../api/adapters/contract";

/** A compiled playbook schema in plain words; null has none. A shape this build does not know stays as sent. */
function shapeWords(shape: unknown): string | null {
  if (isRecord(shape)) switch (shape.type) {
    case "null": return null;
    case "boolean": return "yes or no";
    case "integer": return "whole number";
    case "string": return Array.isArray(shape.values) && shape.values.length ? `one of ${shape.values.join(", ")}` : "text";
    case "array": return `list of ${shapeWords(shape.items) ?? "nothing"}`;
    case "nullable": return `${shapeWords(shape.inner) ?? "nothing"} or nothing`;
    case "union": if (Array.isArray(shape.variants)) return shape.variants.map(v => shapeWords(v) ?? "nothing").join(" or "); break;
    case "object": if (isRecord(shape.properties)) {
      const required = Array.isArray(shape.required) ? shape.required : [];
      return Object.entries(shape.properties).map(([name, value]) =>
        `${name} (${shapeWords(value) ?? "nothing"}${required.includes(name) ? "" : ", optional"})`).join(", ") || null;
    }
  }
  return JSON.stringify(shape);
}

/** `held` for an outcome without a payload, `main: task (text)` for an entry that takes one. */
export function withShape(name: string, shape: unknown) {
  const words = shapeWords(shape);
  return words === null ? name : `${name}: ${words}`;
}
