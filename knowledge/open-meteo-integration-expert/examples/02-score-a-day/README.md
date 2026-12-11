# Example 2: score a beach day

A pure, table-driven implementation of the scoring spec in `docs/01-use-case-and-beach-score.md` §4, with the "must exist" test cases from `docs/05-testing-and-accessibility.md` §1.1.

What good looks like:
- Thresholds live in **one config** (`SUB`, `W`), so tuning is one change and tests pin it.
- Hard caps run **after** the weighted score: thunder ≤ 15, gusts ≥ 35 mph ≤ 30, waves ≥ 6 ft ≤ 35.
- Missing marine data **renormalises** the weights. It never scores as 0.
- UV is an advisory only. Heat ≥ 103 °F zeroes the air sub-score and adds an advisory.
- Best window = the best run of ≥ 3 hours; on a tie the **longer** window wins. The first version of this example returned 9–11 am for a perfect morning instead of 9 am–1 pm, and the test caught it.

Run: `node --test score.test.ts`

Output (2026-12-11):
```
# tests 7
# pass 7
# fail 0
```
