# 02 · A decision record (ADR) and its lint

**What good looks like:** a short, sourced record that a busy lead can accept or reject in two minutes. It has the context with quotes, an options table with trade-offs, the proposed decision, its consequences (including how it's tested), sources and a review checklist naming the owners. Its status stays **Proposed** until the lead accepts it (this one was accepted on 2026-12-11 as D-006). Agents never accept decisions (CLAUDE.md).

This example records a real finding from the knowledge research: Netlify's AI Gateway would bill Claude usage in Netlify credits (180 per USD), and on the Free plan about $1.67 of usage would hit the 300-credit cap and pause every site.

## Files
- `ADR-006-claude-billing-off-ai-gateway.md`: the record (Proposed).
- `lint-adr.mjs`: checks the title format, required sections, status, ISO date and at least one `<https://…>` source. Accepted ADRs must name their `D-` number.

## Run
```bash
node lint-adr.mjs ADR-006-claude-billing-off-ai-gateway.md
```
Results when written (2026-12-11):
- ADR-006: `OK … status Proposed, 3 source link(s)`, exit 0. After acceptance: `status Accepted`, and the lint also checks that it names D-006.
- A three-line bad ADR ("Use Redis / Status: Done"): 9 errors, exit 1.

Sources for the ADR's facts: <https://docs.netlify.com/build/ai-gateway/overview/> ("Netlify does not override these keys"; "$1 USD of AI model usage equates to 180 credits"), <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>.
