// Plain Markdown report (also what `--output text` prints). The renderer lives in core/report.mjs.
import { renderMarkdown } from "../core/report.mjs";

export class MarkdownFormatter {
  name = "markdown";
  ext = "md";
  format(r) { return renderMarkdown(r); }
}
