import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { SupervisorMarkdown } from "./SupervisorMarkdown";

const sample = [
  "# Plan", "", "Some **bold**, *italic* and `inline code` with a [link](https://example.com/a).", "",
  "- one", "  - nested", "- [x] done", "- [ ] todo", "", "1. first", "2. second", "   1. nested step", "", "> quoted", "", "---", "",
  "```ts", "const  spaced   = 1;", "```", "", "| A | B |", "| - | - |", "| 1 | 2 |",
].join("\n");

test("renders headings, lists, emphasis, links, code, quotes, rules, tables and task lists", () => {
  const { container } = render(<SupervisorMarkdown source={sample} />);
  expect(screen.getByRole("heading", { name: "Plan" })).toBeInTheDocument();
  expect(container.querySelector("strong")).toHaveTextContent("bold");
  expect(container.querySelector("em")).toHaveTextContent("italic");
  expect(container.querySelector("ul ul")).toHaveTextContent("nested");
  expect(container.querySelector("ol")?.children).toHaveLength(2);
  expect(container.querySelector("ol ol")).toHaveTextContent("nested step");
  expect(container.querySelector("blockquote")).toHaveTextContent("quoted");
  expect(container.querySelector("hr")).not.toBeNull();
  const pre = container.querySelector("pre");
  expect(pre).toHaveAttribute("tabindex", "0");
  expect(pre?.querySelector("code")?.textContent).toBe("const  spaced   = 1;\n");
  const checks = screen.getAllByRole("checkbox"); expect(checks).toHaveLength(2); expect(checks[0]).toBeChecked(); expect(checks[1]).not.toBeChecked();
  const table = screen.getByRole("table"); expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["A", "B"]);
  expect(table.parentElement).toHaveAttribute("tabindex", "0");
  const link = screen.getByRole("link", { name: "link" });
  expect(link).toHaveAttribute("href", "https://example.com/a"); expect(link).toHaveAttribute("target", "_blank"); expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("an owner decision's API address opens the Decisions page", () => {
  const id = "1e80ed93-d172-5bba-b945-a2b52bab939e";
  render(<MemoryRouter><SupervisorMarkdown source={`[full](http://127.0.0.1:28080/api/human/owner-decisions/${id}) [path](/api/human/owner-decisions/${id})`} /></MemoryRouter>);
  for (const name of ["full", "path"]) {
    const link = screen.getByRole("link", { name });
    expect(link).toHaveAttribute("href", `/decisions/${id}?kind=question`);
    expect(link).not.toHaveAttribute("target");
  }
});

test("plain text stays readable", () => {
  render(<SupervisorMarkdown source="Just a plain reply, nothing special." />);
  expect(screen.getByText("Just a plain reply, nothing special.")).toBeInTheDocument();
});

test("streaming partial Markdown re-renders without throwing and preserves unchanged DOM on equal updates", () => {
  const { container, rerender } = render(<SupervisorMarkdown source="Working on **it" />);
  const bubble = container.firstElementChild;
  for (const partial of ["```ts\nconst a", "```ts\nconst a = 1;\n```\n\n| A | B", "| A | B |\n| - |", sample]) {
    rerender(<SupervisorMarkdown source={partial} />);
  }
  expect(container.firstElementChild).toBe(bubble);
  expect(container.querySelector("table")).not.toBeNull();
  const heading = screen.getByRole("heading", { name: "Plan" });
  rerender(<SupervisorMarkdown source={sample} taskReferences={[]} />);
  expect(screen.getByRole("heading", { name: "Plan" })).toBe(heading);
});

test("embedded HTML and unsafe link protocols are inert", () => {
  const { container } = render(<SupervisorMarkdown source={'<script>window.__pwn = 1</script><img src=x onerror="window.__pwn = 1">\n\n<b onclick="x()">raw</b>\n\n[bad](javascript:alert(1)) [data](data:text/html;base64,AAAA) [vb](vbscript:msgbox(1)) ![pic](https://example.com/p.png)'} />);
  expect(container.querySelector("script, img, b")).toBeNull();
  for (const anchor of container.querySelectorAll("a")) expect(anchor.getAttribute("href") ?? "").not.toMatch(/^(javascript|data|vbscript):/i);
  expect((window as unknown as Record<string, unknown>).__pwn).toBeUndefined();
});

test("renders task references inside Markdown blocks while keeping code and literal titles safe", () => {
  const project = "00000000-0000-4000-8000-000000000030";
  const task = "abcdef12-3456-4789-8000-000000000001";
  const body = [
    "## Plan for #abcdef12",
    "",
    "> line 1",
    "> Check task:abcdef12 in quote",
    "",
    "- **#abcdef12** in list",
    "",
    "`#abcdef12` in code",
  ].join("\n");
  const refs = [
    { start: body.indexOf("#abcdef12"), end: body.indexOf("#abcdef12") + 9, project_id: project, task_id: task, title: "Heading task" },
    { start: body.indexOf("task:abcdef12"), end: body.indexOf("task:abcdef12") + 13, project_id: project, task_id: task, title: '<img src=x> [quoted](javascript:alert(1))' },
    { start: body.indexOf("#abcdef12", body.indexOf("- **")), end: body.indexOf("#abcdef12", body.indexOf("- **")) + 9, project_id: project, task_id: task, title: "List task" },
    { start: body.indexOf("`#abcdef12`") + 1, end: body.indexOf("`#abcdef12`") + 10, project_id: project, task_id: task, title: "Should stay code" },
  ];
  const { container } = render(<MemoryRouter><SupervisorMarkdown source={body} taskReferences={refs} /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "Plan for Heading task" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Heading task" })).toHaveAttribute("href", `/work/${task}?scope=project%3A${project}`);
  expect(screen.getByRole("link", { name: '<img src=x> [quoted](javascript:alert(1))' })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "List task" }).closest("strong")).not.toBeNull();
  expect(container.querySelector("code")).toHaveTextContent("#abcdef12");
  expect(screen.queryByRole("link", { name: "Should stay code" })).toBeNull();
});
