// Trusted, test-only example v1.0.0. React and native AQ controls come from the host.
export function register(host) {
  const { createElement: h, useState } = host.react;
  const { ActionButton, Panel, Toolbar } = host.ui;
  function Lookup({ context }) {
    const [reference, setReference] = useState("");
    const [result, setResult] = useState(null);
    const [pending, setPending] = useState(false);
    async function submit(event) {
      event.preventDefault();
      setPending(true);
      const idempotencyKey = crypto.randomUUID();
      const call = () => host.commands.call("ext.example.lookup", { reference }, { idempotencyKey });
      let response = await call();
      if (response.kind === "unknown") response = await call();
      setResult(response);
      setPending(false);
    }
    return h(Panel, { title: "Example lookup fixture" },
      h("p", null, `Project: ${context.project?.name ?? "none"}`),
      h("form", { onSubmit: submit },
        h("label", null, "Reference", h("input", {
          value: reference, required: true, onChange: event => setReference(event.target.value),
        })),
        h(ActionButton, { type: "submit", disabled: pending }, pending ? "Looking up…" : "Look up")),
      result && h("p", { role: "status" }, result.kind === "outcome" ? result.output.title
        : result.kind === "unknown" ? "Lookup outcome unknown after one replay" : `Lookup refused (${result.status})`),
      h(Toolbar, null,
        h(ActionButton, { onClick: context.close }, "Close lookup"),
        result?.kind === "outcome" && h(ActionButton, { onClick: () => {
          context.close();
          host.navigate({ to: "plugin", path: `lookup/${encodeURIComponent(reference)}` });
        } }, "Open lookup page")));
  }
  host.slots.workAction({ id: "lookup", label: "Look up reference", render: context => h(Lookup, { context }) });
  host.slots.page({ path: "lookup", title: "Example lookup", nav: true,
    render: context => h(Panel, { title: "Example lookup fixture" }, h("p", null, `Subpath: ${context.subpath}`)) });
}
