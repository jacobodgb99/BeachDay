# `<dialog>`, live regions, `env()` and container queries (MDN)

Sources:
- `<dialog>`: <https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog>
- ARIA live regions: <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions>
- `env()`: <https://developer.mozilla.org/en-US/docs/Web/CSS/env>
- Container queries: <https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries>
- `AbortSignal.timeout()`: <https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static>
- `Intl.DateTimeFormat`: <https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat>

## `<dialog>` for sheets and confirmations (quotes)
- "It is recommended to use the `.show()` or `.showModal()` method to render dialogs, rather than the `open` attribute. If a `<dialog>` is opened using the `open` attribute, it is non-modal."
- "Modal dialog boxes block interaction with other UI elements, making the rest of the page inert".
- "Modal dialogs can also be closed by pressing the Esc key."
- "The autofocus attribute should be added to the element the user is expected to interact with immediately upon opening a modal dialog. If no other element involves more immediate interaction, it is recommended to add autofocus to the close button".
- "Do not add the tabindex property to the `<dialog>` element".

## Live regions (quotes)
- "Normally, only `aria-live="polite"` is used." "The screen reader will speak changes whenever the user is idle."
- "`aria-live="assertive"` should only be used for time-sensitive/critical notifications that absolutely require the user's immediate attention."
- "Establish the live region before updating its content. Start with an empty live region, then allow time for it to be exposed to assistive technologies before updating." So the `role="status"` element is in the HTML from the start, and code changes only its text.
- **Agent Console chat:** don't make the streaming message itself a live region (every token would be read out). Announce "Reply finished" in a separate polite status region when the stream ends.

## `env()` for the iPhone notch and home indicator
- `safe-area-inset-top|right|bottom|left`, with an optional fallback: `env(safe-area-inset-right, 1em)`.
- Requires `<meta name="viewport" content="…, viewport-fit=cover">`. Pad the fixed tab bar with `calc(12px + env(safe-area-inset-bottom))`.

## Container queries
- "use the `container-type` property with a value of `size`, `inline-size`, or `normal`", then `@container (width > 700px) { … }`.
- Use them for components (the score card switches from stacked to side by side based on its own width), and media queries for page layout.

## Fetch timeouts and dates
- `fetch(url, { signal: AbortSignal.timeout(8000) })`. Combine with a user cancel through `AbortSignal.any()`. "`AbortSignal.timeout()` does not provide a way to cancel its timeout."
- Always format dates with `timeZone: "America/New_York"`. The device may be elsewhere, but the beach isn't. `formatToParts()` gives the pieces for custom layouts.
