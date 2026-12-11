# Typography, motion, icons and app icons (Apple HIG)

Sources:
- Typography: <https://developer.apple.com/design/human-interface-guidelines/typography>
- Motion: <https://developer.apple.com/design/human-interface-guidelines/motion>
- Icons: <https://developer.apple.com/design/human-interface-guidelines/icons>
- App icons: <https://developer.apple.com/design/human-interface-guidelines/app-icons>
- Accessibility: <https://developer.apple.com/design/human-interface-guidelines/accessibility>

## Typography (quotes)
| Platform | Default size | Minimum size |
|---|---|---|
| iOS, iPadOS | 17 pt | 11 pt |
- "In general, avoid light font weights… prefer Regular, Medium, Semibold, or Bold font weights, and avoid Ultralight, Thin, and Light font weights".
- "Be sure to maintain the relative hierarchy and visual distinction of text elements when people adjust text sizes."
- Larger text: "Ideally, give people the option to enlarge text by at least 200 percent".
- **Web translation:** use `font: -apple-system-body` or `system-ui` stacks and size in `rem`, so iOS Safari's text-size setting and browser zoom scale the type. Body is 17 px (1.0625 rem), and nothing is smaller than 11 px. Test at 200 % zoom.

## Motion (quotes)
- "Add motion purposefully, supporting the experience without overshadowing it. Don't add motion for the sake of adding motion."
- "Make motion optional… avoid using it as the only way to communicate important information."
- "In apps, generally avoid adding motion to UI interactions that occur frequently."
- "Let people cancel motion… don't make people wait for an animation to complete".
- Reduce Motion: "ensure your app or game responds by reducing automatic and repetitive animations, including zooming, scaling, and peripheral motion."
- **Web translation:** every transition is defined by a `--motion-*` duration token that becomes `0.01ms` under `@media (prefers-reduced-motion: reduce)`. No parallax or zoom on scroll.

## Interface icons (quotes)
- "all interface icons in your app need to use a consistent size, level of detail, stroke thickness (or weight), and perspective."
- "In general, match the weights of interface icons and adjacent text."
- "If you create a custom interface icon, use a vector format like PDF or SVG."
- SF Symbols come with Apple's tools under Apple's license terms (<https://developer.apple.com/sf-symbols/>). Before using any glyph on the web, read those terms; this note doesn't quote them, because the page didn't show them when fetched. Default for Beach Day: our own (or openly licensed) SVG icons drawn to *match the SF style* (consistent stroke, rounded caps, weight matched to adjacent text).

## App icon (quotes)
- iOS: "icons are square, and the system applies masking to produce rounded corners". "Produce appropriately shaped, unmasked layers." "Keep primary content centered to avoid truncation".
- "Include text only when it's essential to your experience or brand."
- Liquid Glass icon effects apply to Icon Composer icons in native apps. A PWA's home-screen icon is a flat PNG (`apple-touch-icon`, 180×180), so design it as a simple, bold, centered, full-bleed square with no transparency. The mobile/PWA expert owns the files.
