# Interaction: buttons, gestures, charts, and WCAG 2.2 interaction criteria

Sources:
- Buttons: <https://developer.apple.com/design/human-interface-guidelines/buttons>
- Gestures: <https://developer.apple.com/design/human-interface-guidelines/gestures>
- Charts: <https://developer.apple.com/design/human-interface-guidelines/charts>
- Accessibility: <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- WCAG 2.2: target size (minimum) <https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum>, focus not obscured <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum>, dragging movements <https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements>, use of color <https://www.w3.org/WAI/WCAG22/Understanding/use-of-color>, accessible authentication <https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum>

## Buttons and targets
- HIG: "A button initiates an instantaneous action." "include enough space around a button so that people can visually distinguish it from surrounding components".
- HIG control sizes: iOS/iPadOS **default 44×44 pt, minimum 28×28 pt**.
- WCAG 2.5.8: "The size of the target for pointer inputs is at least 24 by 24 CSS pixels" (with exceptions). **Beach Day uses the stricter 44×44 CSS px** for every tap target, because the app is used one-handed, outdoors.

## Gestures (quotes)
- "Give people more than one way to interact with your app… Don't assume that people can use a specific gesture to perform a given task."
- "people expect tap to activate or select an object. Avoid using a familiar gesture" for something else.
- "Indicate when a gesture isn't available."
- "Add custom gestures only when necessary."
- WCAG 2.5.7: "All functionality that uses a dragging movement for operation can be achieved by a single pointer without dragging". So swiping between days also has Previous/Next buttons, and sheet resizing has the grabber button.

## Focus (WCAG 2.4.11)
- "When a user interface component receives keyboard focus, the component is not entirely hidden due to author-created content." The fixed tab bar must not cover focused items: add `scroll-padding-bottom` equal to the bar height.

## Charts (quotes)
- Provide "labels that name items like axes, grid lines, ticks, or marks, and accessibility labels that describe chart elements".
- "If you don't use Audio Graphs, you need to provide an overview of the chart's structure and purpose." Audio Graphs is native-only, so the web chart gets a text summary and a data table.
- "describing the colors that visually represent them can add unnecessary information". Name the series, not the colours.
- Bar charts: "use zero for the lower bound of the Y axis".
- Summaries can be better than per-point labels: Maps "provides accessibility labels that summarize the elevation changes over a portion of the route".
- WCAG 1.4.1: "Color is not used as the only visual means of conveying information".

## Console login (WCAG 3.3.8)
- "A cognitive function test (such as remembering a password…) is not required… unless that step provides" an alternative or "A mechanism… to assist the user". So the password field must allow paste and password managers (`autocomplete="current-password"`), with no paste blocking and no CAPTCHA puzzles.
