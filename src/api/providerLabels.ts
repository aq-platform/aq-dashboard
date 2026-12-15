import type { Provider } from "./providerSettings";

// Display the agent name without changing any stored provider, account or limit keys.
export function providerLabel(id: string, fallback = id) {
  if (id === "ollama") return "OpenCode";
  if (id === "opencode") return "OpenCode (separate connection)";
  return fallback;
}

export function providerChoices(available: Provider[], added: string[]) {
  const local = available.some(p => p.id === "ollama" && p.accounts.includes("local-ollama"));
  return available.filter(p => !added.includes(p.id) &&
    !(local && p.id === "opencode" && !p.accounts.length && p.credential_status === "not_configured"));
}
