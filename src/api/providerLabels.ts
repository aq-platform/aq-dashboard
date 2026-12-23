import type { Provider } from "./providerSettings";

// Match both parts of the account key so other Google or local accounts keep their own names.
export function accountAlias(provider: string, reference: string) {
  if (provider === "google" && reference === "owner-antigravity") {
    return { name: providerLabel(provider), profile: "owner-antigravity-subscription" };
  }
  if (provider === "ollama" && reference === "local-ollama") {
    return { name: providerLabel(provider), profile: "owner-opencode-local" };
  }
}

// Display the agent name without changing any stored provider, account or limit keys.
export function providerLabel(id: string, fallback = id) {
  if (id === "anthropic") return "Claude";
  if (id === "openai") return "Codex";
  if (id === "google") return "Antigravity";
  if (id === "google-claude") return "Antigravity Claude and GPT";
  if (id === "ollama") return "OpenCode";
  if (id === "opencode") return "OpenCode (separate connection)";
  return fallback;
}

// Antigravity's Claude-and-GPT pool has its own limits but runs on the Google account.
export function memberProvider(id: string) {
  return id === "google-claude" ? "google" : id;
}

export function providerChoices(available: Provider[], added: string[]) {
  const local = available.some(p => p.id === "ollama" && p.accounts.includes("local-ollama"));
  return available.filter(p => !added.includes(p.id) &&
    !(local && p.id === "opencode" && !p.accounts.length && p.credential_status === "not_configured"));
}
