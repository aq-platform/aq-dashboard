// Labelled runtime-module fixture. Served only by the Playwright route fixture.
export function register(host) {
  const h = host.react.createElement;
  const name = host.plugin.name;
  const broken = () => { throw new Error(`Fixture ${name} render failure`); };
  host.slots.workAction({
    id: "same-local-id", label: `Open ${name}`,
    render: name === "action-failure" ? broken : ctx => h("div", null,
      h("p", null, `Fixture project: ${ctx.project?.name ?? "none"}`),
      h("label", null, "Fixture reference", h("input", { "aria-label": "Fixture reference" })),
      h(host.ui.ActionButton, { onClick: ctx.close }, "Finish fixture")),
  });
  host.slots.page({
    path: "home", title: `${name} fixture page`, nav: true,
    render: name === "page-failure" ? broken : ctx => h("div", null,
      h("p", null, `Fixture ${name} / ${ctx.project?.id ?? "all"} / ${ctx.subpath}`),
      h(host.ui.ActionButton, { onClick: () => host.navigate({ to: "plugin", path: "home/next" }) }, "Next fixture page")),
  });
  host.slots.page({ path: "hidden", title: "Hidden fixture page", render: () => "Hidden fixture content" });
  if (name === "register-failure") throw new Error("Fixture partial register failure");
}
