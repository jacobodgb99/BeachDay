// Static server for this example (stands in for `vite preview` of dist/).
// BROKEN injects classic 3.3.8 mistakes (paste blocked, autocomplete="off") so the suite must fail (see below).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const here = import.meta.dirname;
const port = Number(process.env.PORT ?? 4175);
const broken = ["1", "paste", "autocomplete"].includes(process.env.BROKEN ?? "");
const copyDeck = join(here, "..", "..", "..", "ux-designer-apple-hig", "examples", "02-copy-deck-lint", "copy.auth.en.json");
const routes = {
  "/": ["site/index.html", "text/html"],
  "/agents": ["site/agents.html", "text/html"],
  "/auth/callback": ["site/callback.html", "text/html"], // Google (PKCE) return only
  "/auth/confirm": ["site/confirm.html", "text/html"],   // every email link (verifyOtp with a token_hash)
  "/app.js": ["site/app.js", "text/javascript"],
  "/agents.js": ["site/agents.js", "text/javascript"],
  "/callback.js": ["site/callback.js", "text/javascript"],
  "/confirm.js": ["site/confirm.js", "text/javascript"],
  "/shared.js": ["site/shared.js", "text/javascript"],
  "/config.js": ["site/config.js", "text/javascript"],
  "/style.css": ["site/style.css", "text/css"],
  "/vendor/supabase.js": ["node_modules/.vendor/supabase.js", "text/javascript"],
  "/copy.auth.en.json": [copyDeck, "application/json"], // the real deck, so tests assert the real copy
};
// BROKEN=paste blocks paste; BROKEN=autocomplete sets autocomplete="off"; BROKEN=1 does both.
const sabotage =
  (["1", "paste"].includes(process.env.BROKEN ?? "") ? `document.addEventListener("paste", (e) => e.preventDefault(), true);\n` : "") +
  (["1", "autocomplete"].includes(process.env.BROKEN ?? "")
    ? `new MutationObserver(() => document.querySelectorAll("input").forEach((i) => i.setAttribute("autocomplete", "off"))).observe(document, { subtree: true, childList: true });\n`
    : "");
createServer(async (req, res) => {
  const hit = routes[new URL(req.url, "http://x").pathname];
  if (!hit) return void res.writeHead(404).end("not found");
  try {
    let body = await readFile(hit[0].startsWith("/") ? hit[0] : join(here, hit[0]));
    if (broken && hit[0] === "site/shared.js") body = Buffer.concat([body, Buffer.from(sabotage)]);
    res.writeHead(200, { "content-type": hit[1], "cache-control": "no-store" }).end(body);
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, () => console.log(`serving on ${port}${broken ? " (BROKEN)" : ""}`));
