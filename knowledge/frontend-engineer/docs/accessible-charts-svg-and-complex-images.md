# Accessible charts: SVG `role="img"` and complex-image long descriptions

Sources:
- ARIA `img` role (SVG section): <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/img_role>
- W3C WAI complex images tutorial: <https://www.w3.org/WAI/tutorials/images/complex/>
- HIG Charts (see `knowledge/ux-designer-apple-hig/docs/hig-interaction-gestures-buttons-charts.md`)

## Quotes
- MDN: "If you are using embedded SVG images in your page, it is a good idea to set `role="img"` on the outer `<svg>` element and give it a label. This will cause screen readers to just consider it as a single entity". "most screen readers will consider the element with `role="img"` set on it to be like a black box".
- Label with `aria-label`, or "`aria-labelledby` when the text is a concise label".
- W3C: for complex images "a two-part text alternative is required. The first part is the short description to identify the image and, where appropriate, indicate the location of the long description. The second part is the long description – a textual representation of the essential information".
- W3C: "Make long descriptions available to everyone to reach a wider audience". "Approach 1: A text link to the long description adjacent to the image… All web browsers and assistive technologies support this approach."

## Beach Day chart pattern
1. `<figure>` holds the SVG chart, `role="img"` with `aria-labelledby` pointing at a **short description** in a `<figcaption>`, e.g. "Hourly beach score for Saturday: highest 88 at 11 AM, lowest 41 at 5 PM."
2. The **long description** is a real `<table>` with a caption, hour and score columns, placed right after the chart (shown, or behind a "Show as table" disclosure). It's available to everyone, as the W3C recommends.
3. The SVG's inner shapes are `aria-hidden` via the black-box `role="img"`, so there are no per-bar labels to keep in sync.
4. Colour isn't the only encoding: bars also carry the verdict word in the table, and the threshold lines are labelled in text.
5. The y-axis starts at zero (HIG Charts, for bar charts).
