// Tiny static server for the QA examples (stands in for `vite preview` of dist/).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const root = join(import.meta.dirname, "site");
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
const port = Number(process.env.PORT ?? 4173);
createServer(async (req, res) => {
  const p = normalize(new URL(req.url, "http://x").pathname).replace(/^(\.\.[/\\])+/, "");
  try {
    const body = await readFile(join(root, p === "/" ? "index.html" : p));
    res.writeHead(200, { "content-type": types[extname(p)] ?? "text/html" }).end(body);
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, () => console.log(`serving ${root} on ${port}`));
