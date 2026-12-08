/**
 * Owner request 2026-12-07: Agents > History is hidden for now. This is a temporary hide, not a
 * deletion. The page, its route module and its links stay in the code; set this to `true` to restore
 * the History tab, the `/agents/history` route, the legacy `/agents/sessions` redirect and every
 * in-app link to the page. While `false`, `/agents/history` and `/agents/sessions` redirect to Swarm.
 */
export const AGENTS_HISTORY_ENABLED = false;
