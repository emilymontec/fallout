// Output factory: the one place that maps a --output value to a formatter.
// Every formatter exposes { name, ext, format(analysisResult) -> string }.
import { createRequire } from "node:module";
import { JsonFormatter } from "./json.mjs";
import { HtmlFormatter } from "./html.mjs";
import { MarkdownFormatter } from "./markdown.mjs";
import { GitHubFormatter } from "./github.mjs";

const { version } = createRequire(import.meta.url)("../../package.json");

export class OutputFactory {
  // "text" is an alias of "markdown" (the historical default of `analyze`).
  static formats = ["text", "markdown", "json", "html", "github"];
  static create(format = "text", ctx = { version }) {
    switch (format) {
      case "text":
      case "markdown": return new MarkdownFormatter(ctx);
      case "json": return new JsonFormatter(ctx);
      case "html": return new HtmlFormatter(ctx);
      case "github": return new GitHubFormatter(ctx);
      default: throw new Error(`unknown output format "${format}" (use: ${OutputFactory.formats.join(", ")})`);
    }
  }
}
export const FORMATS = OutputFactory.formats;
export { RESULT_SCHEMA, validate } from "./schema.mjs";
export { toFindings } from "./findings.mjs";
