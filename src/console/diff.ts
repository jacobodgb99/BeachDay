// Line diff for the review screen (docs/design/ux/console-flows.md §7, docs/design/visual/console.md §6). Pure, bounded.
// Common prefix and suffix are trimmed, the middle gets an LCS when it is small enough (≤ 4 M cells); otherwise the middle is
// shown as all removed then all added, which is still correct, only less tidy. Three unchanged lines are kept around each
// change; longer runs collapse into one "skip" row.

export type DiffRow =
  | { readonly kind: "add" | "remove" | "context"; readonly no: number; readonly text: string }
  | { readonly kind: "skip"; readonly count: number };

export interface FileDiff {
  readonly rows: readonly DiffRow[];
  readonly added: number;
  readonly removed: number;
}

interface Op {
  readonly kind: "add" | "remove" | "context";
  readonly oldNo: number;
  readonly newNo: number;
  readonly text: string;
}

const MAX_CELLS = 4_000_000;

export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r\n|\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function middleOps(a: readonly string[], b: readonly string[], a0: number, b0: number): Op[] {
  const n = a.length;
  const m = b.length;
  const ops: Op[] = [];
  const removeAll = () => a.forEach((text, i) => ops.push({ kind: "remove", oldNo: a0 + i + 1, newNo: 0, text }));
  const addAll = () => b.forEach((text, j) => ops.push({ kind: "add", oldNo: 0, newNo: b0 + j + 1, text }));
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    removeAll();
    addAll();
    return ops;
  }
  // lcs[i][j] = LCS length of a[i..] and b[j..], stored row-major.
  const w = m + 1;
  const big = n > 65_534 || m > 65_534;
  const lcs = big ? new Uint32Array((n + 1) * w) : new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i] === b[j] ? (lcs[(i + 1) * w + j + 1] ?? 0) + 1 : Math.max(lcs[(i + 1) * w + j] ?? 0, lcs[i * w + j + 1] ?? 0);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: "context", oldNo: a0 + i + 1, newNo: b0 + j + 1, text: a[i] ?? "" });
      i++;
      j++;
    } else if ((lcs[(i + 1) * w + j] ?? 0) >= (lcs[i * w + j + 1] ?? 0)) {
      ops.push({ kind: "remove", oldNo: a0 + i + 1, newNo: 0, text: a[i] ?? "" });
      i++;
    } else {
      ops.push({ kind: "add", oldNo: 0, newNo: b0 + j + 1, text: b[j] ?? "" });
      j++;
    }
  }
  for (; i < n; i++) ops.push({ kind: "remove", oldNo: a0 + i + 1, newNo: 0, text: a[i] ?? "" });
  for (; j < m; j++) ops.push({ kind: "add", oldNo: 0, newNo: b0 + j + 1, text: b[j] ?? "" });
  return ops;
}

/** `oldText` null = created file, `newText` null = deleted file. */
export function diffLines(oldText: string | null, newText: string | null, context = 3): FileDiff {
  const a = splitLines(oldText ?? "");
  const b = splitLines(newText ?? "");
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;

  const ops: Op[] = [];
  for (let k = 0; k < p; k++) ops.push({ kind: "context", oldNo: k + 1, newNo: k + 1, text: a[k] ?? "" });
  ops.push(...middleOps(a.slice(p, a.length - s), b.slice(p, b.length - s), p, p));
  for (let k = 0; k < s; k++) {
    const oi = a.length - s + k;
    const ni = b.length - s + k;
    ops.push({ kind: "context", oldNo: oi + 1, newNo: ni + 1, text: a[oi] ?? "" });
  }

  const added = ops.filter((o) => o.kind === "add").length;
  const removed = ops.filter((o) => o.kind === "remove").length;
  if (added === 0 && removed === 0) return { rows: [], added, removed };

  const keep = new Uint8Array(ops.length);
  ops.forEach((o, idx) => {
    if (o.kind === "context") return;
    for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k++) keep[k] = 1;
  });
  const rows: DiffRow[] = [];
  let skipped = 0;
  ops.forEach((o, idx) => {
    if (!keep[idx]) {
      skipped++;
      return;
    }
    if (skipped > 0) rows.push({ kind: "skip", count: skipped });
    skipped = 0;
    rows.push({ kind: o.kind, no: o.kind === "remove" ? o.oldNo : o.newNo, text: o.text });
  });
  if (skipped > 0) rows.push({ kind: "skip", count: skipped });
  return { rows, added, removed };
}

/** Netlify's [build] ignore (scripts/ignore-build.sh) skips the build when only these change: docs, tests and Markdown. */
export function isNoDeploy(paths: readonly string[]): boolean {
  return paths.length > 0 && paths.every((p) => p.startsWith("docs/") || p.startsWith("tests/") || p.endsWith(".md"));
}
