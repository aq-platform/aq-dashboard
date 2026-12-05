import { render, screen } from "@testing-library/react";
import { ResultText } from "./ResultText";

test("keeps literal multiline prose and full URLs, trimming only surrounding punctuation", () => {
  const urls = [
    "http://localhost:3102/test-accounts",
    "https://preview.example.org/review/path?account=demo&mode=phone#results",
    "https://preview.example.org/path_(demo)",
    "HTTPS://preview.example.org/UPPER_case",
  ];
  const text = `Preview (${urls[0]}).\nSee <${urls[1]}>; [${urls[2]}], ${urls[3]}!\n**Literal** <script>worker text</script> src/features/results/ResultCard.tsx`;
  const { container } = render(<ResultText text={text} />);
  expect(container.textContent).toBe(text);
  expect(screen.getAllByRole("link")).toHaveLength(urls.length);
  for (const url of urls) {
    const link = screen.getByRole("link", { name: url });
    expect(link).toHaveAttribute("href", url);
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("target", "_blank");
  }
  expect(container.querySelector("script, strong")).toBeNull();
  expect(container.querySelector("wbr")).not.toBeNull();
});

test.each([
  "javascript:alert(1)", "data:text/html,<script>alert(1)</script>",
  "ftp://preview.example.org/path", "//preview.example.org/path", "www.example.org",
  "https:preview.example.org", "https:/preview.example.org", "https:///preview.example.org",
  "http://", "https://?preview", "https://[invalid]/path", "https://host:bad/path",
  "javascript:https://preview.example.org", "ftp://https://preview.example.org",
  "https://host\\path", "https://host\u0001/path",
])("leaves unsafe or malformed input inert: %s", text => {
  const { container } = render(<ResultText text={text} />);
  expect(container.textContent).toBe(text);
  expect(screen.queryByRole("link")).toBeNull();
});
