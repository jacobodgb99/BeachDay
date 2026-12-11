// Checks an ADR has the required sections, a valid status, a date, and https sources. Exit 1 on failure.
import { readFileSync } from "node:fs";
const file = process.argv[2];
const md = readFileSync(file, "utf8");
const need = ["## Context", "## Options", "## Decision", "## Consequences", "## Sources"];
const errors = [];
if (!/^# ADR-\d{3}: .+/m.test(md)) errors.push("title must be '# ADR-NNN: …'");
for (const h of need) if (!md.includes(h)) errors.push(`missing section ${h}`);
const status = md.match(/\*\*Status:\*\*\s*(\w+)/)?.[1];
if (!["Proposed", "Accepted", "Superseded", "Rejected"].includes(status ?? "")) errors.push(`bad status: ${status}`);
if (status === "Accepted" && !/D-\d{3}/.test(md)) errors.push("accepted ADRs must name their D-number");
if (!/\*\*Date:\*\*\s*\d{4}-\d{2}-\d{2}/.test(md)) errors.push("missing ISO date");
const sources = md.split("## Sources")[1]?.split("\n## ")[0] ?? "";
const links = [...sources.matchAll(/<(https:\/\/[^>]+)>/g)].map((m) => m[1]);
if (links.length < 1) errors.push("Sources must contain at least one <https://…> link");
console.log(errors.length ? errors.map((e) => `ERROR ${e}`).join("\n") : `OK ${file}: status ${status}, ${links.length} source link(s)`);
process.exit(errors.length ? 1 : 0);
