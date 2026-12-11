# States: loading, feedback, alerts, errors and offline (Apple HIG)

Sources:
- Loading: <https://developer.apple.com/design/human-interface-guidelines/loading>
- Feedback: <https://developer.apple.com/design/human-interface-guidelines/feedback>
- Alerts: <https://developer.apple.com/design/human-interface-guidelines/alerts>
- WCAG 2.2 Status Messages (4.1.3): <https://www.w3.org/WAI/WCAG22/Understanding/status-messages>

## Loading (quotes)
- "The best content-loading experience finishes before people become aware of it."
- "Show something as soon as possible… consider showing placeholder text, graphics, or animations". **Beach Day:** show the cached forecast instantly with its "Updated … ago" stamp, and refresh in the background. On first launch with no cache, show skeleton cards, never a blank screen.
- "Clearly communicate that content is loading and how long it might take to complete."

## Feedback (quotes)
- "Feedback helps people know what's happening, discover what they can do next, understand the results of actions, and avoid mistakes."
- "display status information in a passive way so that people can view it when they need it". Save interruptions for warnings.
- "Make sure all feedback is accessible… when you provide feedback using color, text, sound, and haptics…" Never use colour alone.
- Confirmation: "reserve this type of confirmation for activities that are sufficiently important — because people typically expect their action or task to succeed, they only need to know when it doesn't."

## Alerts (quotes)
- "Use alerts sparingly." "Avoid using an alert merely to provide information." "Avoid showing an alert when your app starts."
- **Startup problems:** "If your app detects a problem at startup, like no network connection, consider alternative ways to let people know. For example, you could show cached or placeholder data and a nonintrusive label that describes the problem." This is exactly Beach Day's offline state.
- "when people take an uncommon destructive action that they can't undo, it's important to display an alert". In the console, **Approve** (commits to `main`) gets a confirmation dialog that names the files.

## Status messages on the web (WCAG 4.1.3)
- "status messages can be programmatically determined through role or properties such that they can be presented to the user by assistive technologies without receiving focus."
- Use `role="status"` (polite) for "Updated 2 min ago" and "Forecast refreshed". Use `role="alert"` only for a failure the person must act on. Don't move focus for status.

## Beach Day state matrix (every screen must design all of these)
| State | What people see | Announced (role) |
|---|---|---|
| First load, no cache | Skeleton cards | "Loading forecast" (status) |
| Loaded | Verdict, score, best window, reasons | none |
| Refreshing with cache | Cached content plus a small "Updating…" | status |
| Offline with cache | Cached content plus "Offline · Updated 3 h ago" | status |
| Offline, no cache | Explanation and a Try again button | alert |
| Error (429/5xx) with cache | Cached content plus "Couldn't refresh. Showing earlier forecast." | status |
| Marine data missing | Score from weather only plus "Wave data unavailable for this beach today" | none |
| Stale (more than 3 h) | Stamp in the warning style plus the word "Old forecast" | none |
