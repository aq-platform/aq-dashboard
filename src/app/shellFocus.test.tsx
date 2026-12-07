import { screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { handlersFor } from "../mocks/handlers";
import { renderApp } from "../test/renderApp";

const server = setupServer(...handlersFor("default"));
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// Agents views use the full shell while a session detail uses the focused shell.
test.each(["/agents/swarm", "/agents/terminals"])("%s keeps the full shell with phone nav, scope row and search", async (path) => {
  renderApp(path);
  await screen.findByRole("navigation", { name: "Agents views" });
  expect(document.querySelector("[data-focused-session]")).toBeNull();
  expect(screen.getByRole("combobox", { name: "Scope" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /search/i })).toBeInTheDocument();
});

test("/agents/<id> is still the focused-session shell", async () => {
  renderApp("/agents/sess-07");
  await screen.findByRole("heading", { level: 2, name: "Worker 07" });
  expect(document.querySelector("[data-focused-session]")).not.toBeNull();
});
