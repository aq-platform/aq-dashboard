import { isRecord } from "./contract";

function words(value: unknown): string {
  if (Array.isArray(value)) return value.map(words).join(", ");
  if (isRecord(value)) return Object.entries(value).map(([key, item]) => `${key.replaceAll("_", " ")}: ${words(item)}`).join("; ");
  return String(value);
}

/**
 * Text for the owner that is, or ends with, a JSON object (AQ states the exact workspace access a choice grants that
 * way): the same names and values in words, none left out. Any other text is returned as it is.
 */
export function plainText(text: string): string {
  const start = text.indexOf("{");
  if (start < 0) return text;
  try {
    return text.slice(0, start) + (words(JSON.parse(text.slice(start))) || text.slice(start));
  } catch {
    return text;
  }
}
