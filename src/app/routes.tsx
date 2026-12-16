import { Navigate, redirect, useLocation, type LoaderFunctionArgs, type RouteObject } from "react-router";
import { NotFoundPage } from "./DestinationPage";
import { RouteError } from "./RouteError";
import { Shell } from "./Shell";
import { PluginPage } from "../plugins/PluginShell";
import { AGENTS_HISTORY_ENABLED } from "../features/agents/historyFlag";

function IndexRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/overview", search }} replace />;
}

function AgentsRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/agents/swarm", search }} replace />;
}

/** `/agents/sessions` is the legacy roster URL; it follows History, or Swarm while History is hidden. */
function HistoryRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: AGENTS_HISTORY_ENABLED ? "/agents/history" : "/agents/swarm", search }} replace />;
}
function historyLoader({ request }: LoaderFunctionArgs) {
  return AGENTS_HISTORY_ENABLED ? null : redirect(`/agents/swarm${new URL(request.url).search}`);
}
function IntelligenceSettingsRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search); params.set("tab", "intelligence");
  return <Navigate to={{ pathname: "/settings", search: `?${params}` }} replace />;
}

/** Routes from docs/specs/0002-product-design.md section 3; feature modules load lazily. */
export const appRoutes: RouteObject[] = [
  {
    path: "/",
    Component: Shell,
    errorElement: <RouteError />,
    children: [
      {
        // Pathless layer so route errors render inside the shell, keeping navigation available.
        errorElement: <RouteError />,
          children: [
          { index: true, Component: IndexRedirect },
          { path: "overview", lazy: () => import("../features/overview") },
          { path: "supervisors", lazy: () => import("../features/supervisor/SupervisorsPage") },
          { path: "supervisor", lazy: () => import("../features/supervisor") },
          { path: "performance", lazy: () => import("../features/performance") },
          { path: "performance/tasks/:taskId", lazy: () => import("../features/performance") },
          { path: "work/labels", lazy: () => import("../features/work/labelsRoute") },
          { path: "work/:taskId?", lazy: () => import("../features/work") },
          { path: "results", lazy: () => import("../features/results") },
          { path: "results/:resultId/revisions/:revision", lazy: () => import("../features/results") },
          { path: "decisions/:decisionId?", lazy: () => import("../features/decisions") },
          { path: "agents", Component: AgentsRedirect },
          { path: "agents/terminals", lazy: () => import("../features/agents/terminals") },
          { path: "agents/worker/:nodeId", lazy: () => import("../features/agents/host") },
          { path: "agents/swarm", lazy: () => import("../features/agents/swarm") },
          // The loader runs on every navigation: a hidden History redirects to Swarm instead of falling through to `agents/:sessionId`.
          { path: "agents/history", loader: historyLoader, lazy: () => import("../features/agents/history") },
          { path: "agents/sessions", Component: HistoryRedirect },
          { path: "agents/:sessionId", lazy: () => import("../features/agents") },
          { path: "playbooks", lazy: () => import("../features/playbooks") },
          { path: "playbooks/runs/:runId", lazy: () => import("../features/playbooks") },
          { path: "knowledge/:nodeId?", lazy: () => import("../features/knowledge") },
          { path: "settings", lazy: () => import("../features/settings") },
          { path: "settings/intelligence", Component: IntelligenceSettingsRedirect },
          { path: "plugins/:name/*", Component: PluginPage },
        { path: "*", Component: NotFoundPage },
        ],
      },
    ],
  },
];
