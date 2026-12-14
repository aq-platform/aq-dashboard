import { apiGet, apiSend } from "../../api/client";
import { canonicalUuid, ContractError, isRecord } from "../../api/adapters/contract";
import { BINDING_DEFAULT_INTELLIGENCE, BINDING_DEFAULT_ROLE, type ProjectBindingView } from "../../api/adapters/projectBindings";

const route = "/api/repositories/projects";
export const APP = "aq-github-app";
export type Defaults = { name: string; default_role: string; default_intelligence: string };
export type Registration = Defaults & {
  operation_id: string;
  mode: "create" | "existing";
  github: { owner: string; name: string };
  environment: string;
  credential_profile: string;
};
export type Options = { owners: string[]; profiles: string[]; environments: string[]; roles: string[]; levels: string[]; app_creation: boolean; unavailable: string | null };
type Outcome = { kind: "saved" } | { kind: "retry" | "refused"; message: string };

const text = (value: unknown): value is string => typeof value === "string" && !!value.trim() && value.length <= 128;
export const validRepository = (value: string) => /^[a-z\d_.-]{1,100}$/i.test(value) && ![".", ".."].includes(value) && !value.endsWith(".git");
export const validName = (value: string) => !!value.trim() && new TextEncoder().encode(value.trim()).length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);

export function isRegistration(value: unknown): value is Registration | null {
  return value === null || isRecord(value) && canonicalUuid(value.operation_id)
    && (value.mode === "create" || value.mode === "existing")
    && isRecord(value.github) && text(value.github.owner) && text(value.github.name)
    && validRepository(value.github.name) && text(value.name) && validName(value.name)
    && text(value.default_role) && text(value.default_intelligence) && text(value.environment) && text(value.credential_profile);
}

export async function projectOptions(signal: AbortSignal): Promise<Options> {
  const raw = await apiGet<unknown>(route, signal);
  if (!isRecord(raw) || typeof raw.app_creation !== "boolean" || !(raw.unavailable === null || typeof raw.unavailable === "string")
    || !["owners", "profiles", "roles", "levels", "environments"].every(key => {
      const values = raw[key];
      return Array.isArray(values) && values.length <= 1024 && values.every(text);
    })) throw new ContractError("Invalid project settings");
  return raw as Options;
}

/** Only a bound, worker-enabled receipt for the saved operation confirms registration. */
export async function registerProject(body: Registration): Promise<Outcome> {
  const raw = await apiSend<unknown>("POST", route, body, AbortSignal.timeout(120000));
  if (!isRecord(raw) || raw.operation_id !== body.operation_id || !canonicalUuid(raw.project_id)) {
    throw new ContractError("Unconfirmed project receipt");
  }
  if (raw.disposition === "bound" && raw.execution === true) return { kind: "saved" };
  const refused = raw.disposition === "refused";
  const problem = refused ? raw.refusal : raw.error;
  const message = isRecord(problem) && typeof problem.message === "string" && problem.message.length <= 2000 ? problem.message : null;
  if (refused) return { kind: "refused", message: message || "AQ refused the repository. Check the name and connection." };
  return { kind: "retry", message: message || "AQ has not confirmed worker setup. Check the project list and retry this operation." };
}

export function configuration(project: ProjectBindingView, values: Defaults) {
  return { operation_id: crypto.randomUUID(), expected_revision: project.revision, binding: { ...project.binding, ...values } };
}
export async function configureProject(id: string, body: ReturnType<typeof configuration>): Promise<Outcome> {
  const raw = await apiSend<unknown>("POST", `/api/projects/${id}`, body, AbortSignal.timeout(15000));
  if (!isRecord(raw) || raw.operation_id !== body.operation_id || !isRecord(raw.record)
    || raw.record.revision !== body.expected_revision + 1 || !isRecord(raw.record.binding)
    || raw.record.binding.project_id !== id || raw.record.binding.name !== body.binding.name
    || (raw.record.binding.default_role ?? BINDING_DEFAULT_ROLE) !== body.binding.default_role
    || (raw.record.binding.default_intelligence ?? BINDING_DEFAULT_INTELLIGENCE) !== body.binding.default_intelligence) {
    throw new ContractError("Unconfirmed project settings");
  }
  return { kind: "saved" };
}
