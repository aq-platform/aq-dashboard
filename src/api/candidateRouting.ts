export type CandidateRouting = { max_risk: string; capabilities: string[] };
export const ROUTING_RISKS = ["low", "medium", "high", "very_high"] as const;

export function routingProblem(harnesses: string[], routing?: CandidateRouting): string | undefined {
  if (!routing) return;
  if (harnesses.length !== 1 || !harnesses[0]?.trim()) return "Choose one harness for routing approval.";
  if (!ROUTING_RISKS.some(risk => risk === routing.max_risk)) return "Choose a maximum risk to approve this candidate.";
  const names = routing.capabilities;
  if (names.length > 12) return "Enter up to 12 capabilities.";
  if (names.some(name => !/^[a-z][a-z0-9_]{0,31}$/.test(name)))
    return "Use 1–32 lowercase letters, digits or underscores per capability, starting with a letter.";
  if (new Set(names).size !== names.length) return "List each capability only once.";
}
