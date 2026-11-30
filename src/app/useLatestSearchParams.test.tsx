import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { useLatestSearchParams } from "./useLatestSearchParams";
import { useScope } from "./scope";

function Filters() {
  const [params, setParams] = useLatestSearchParams();
  const [, setScope] = useScope();
  const [renders, setRenders] = useState(0);
  const edit = (key: string, value: string) => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  return <>
    <output aria-label="Filters">{params.toString()}</output>
    <button onClick={() => edit("lifecycle", "all")}>Lifecycle</button>
    <button onClick={() => edit("verification", "unverified")}>Verification</button>
    <button onClick={() => edit("sort", "title")}>Sort</button>
    <button onClick={() => edit("lifecycle", "")}>Reset lifecycle</button>
    <button onClick={() => setScope({ kind: "project", project_id: "beta" })}>Scope</button>
    <button onClick={() => setRenders(n => n + 1)}>Render {renders}</button>
  </>;
}

test("composes edits across consumers and renders while a navigation is pending", async () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let hold = false;
  const router = createMemoryRouter([{
    path: "/knowledge", Component: Filters,
    loader: async () => { if (hold) await pending; return null; },
  }], { initialEntries: ["/knowledge?scope=project:alpha&category=note"] });
  const app = render(<RouterProvider router={router} />);
  try {
    await screen.findByRole("button", { name: "Lifecycle" });
    hold = true;
    fireEvent.click(screen.getByRole("button", { name: "Lifecycle" }));
    expect(router.state.navigation.state).toBe("loading");
    // An unrelated render must not reset the pending edit to the old URL.
    fireEvent.click(screen.getByRole("button", { name: "Render 0" }));
    fireEvent.click(screen.getByRole("button", { name: "Verification" }));
    fireEvent.click(screen.getByRole("button", { name: "Scope" }));
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    expect(Object.fromEntries(new URLSearchParams(router.state.navigation.location!.search))).toEqual({
      scope: "project:beta", category: "note", lifecycle: "all", verification: "unverified", sort: "title",
    });
    await act(async () => { release(); });
    await waitFor(() => expect(router.state.navigation.state).toBe("idle"));
    expect(screen.getByLabelText("Filters")).toHaveTextContent("lifecycle=all&verification=unverified&sort=title");
  } finally {
    release(); app.unmount(); router.dispose();
  }
});

test("composes committed edits before a render and follows Back instead of retaining stale filters", async () => {
  const router = createMemoryRouter([{ path: "/knowledge", Component: Filters }], {
    initialEntries: ["/knowledge?scope=project:alpha", "/knowledge?scope=project:alpha&category=note"], initialIndex: 1,
  });
  const app = render(<RouterProvider router={router} />);
  try {
    act(() => {
      for (const name of ["Lifecycle", "Verification", "Sort", "Reset lifecycle"]) screen.getByRole("button", { name }).click();
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      scope: "project:alpha", category: "note", verification: "unverified", sort: "title",
    });
    await act(async () => { await router.navigate(-1); });
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ scope: "project:alpha", sort: "title" });
  } finally {
    app.unmount(); router.dispose();
  }
});
