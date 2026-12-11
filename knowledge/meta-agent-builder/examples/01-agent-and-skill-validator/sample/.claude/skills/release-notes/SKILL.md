---
name: release-notes
description: "Write Beach Day release notes from git history: group by user-visible effect, plain language, five bullets max, no safety claims. Use after a production deploy or when asked what changed."
---
# Release notes

1. `git log --oneline <last-tag>..HEAD`; drop docs-, test- and agent-only commits.
2. Group what's left by what users notice: forecast and score, install/offline, accessibility, console.
3. One bullet per group, sentence case, at most 20 words each.
4. Never write "safe", "safer to swim" or similar (D-002). Point to the NWS link for water conditions.

<example>
- Hollywood Beach is now in the beach list.
- The hourly wave chart has a table view for screen readers.
</example>
