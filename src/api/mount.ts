/** The production listener mounts the API beside the app. Mock handlers
 * are registered at the origin root, including in the subpath dev server. */
export function apiPath(path: string): string {
  if (import.meta.env.MODE === "mock" || !path.startsWith("/api/")) return path;
  return import.meta.env.BASE_URL.replace(/\/$/, "") + path;
}
