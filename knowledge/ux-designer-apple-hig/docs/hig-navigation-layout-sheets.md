# Navigation, layout and sheets (Apple HIG)

Sources:
- Layout: <https://developer.apple.com/design/human-interface-guidelines/layout>
- Tab bars: <https://developer.apple.com/design/human-interface-guidelines/tab-bars>
- Sheets: <https://developer.apple.com/design/human-interface-guidelines/sheets>
- Toolbars: <https://developer.apple.com/design/human-interface-guidelines/toolbars>

## Layout (quotes)
- "Order content by relative importance… place the most important items near the top and leading side". **Beach Day:** verdict word + score first, then the best window, then reasons, then hourly detail.
- "Group related items to clearly express related information or functions."
- "Use progressive disclosure to make layouts cleaner and easier to interact with." Hourly details and the score breakdown are behind a disclosure, not on the first screen.
- "Differentiate controls from content." (The glass layer is Sable's domain.)

## Tab bars (quotes)
- "A tab bar lets people navigate between top-level sections of your app."
- "Use a tab bar to support navigation, not to provide actions."
- "Make sure the tab bar is visible when people navigate to different sections of your app." Exception: a modal covers it.
- "Avoid overflow tabs." "Don't disable or hide tab bar buttons, even when their content is unavailable… If a section is empty, explain why".
- "Include tab labels… Use single words whenever possible." **Beach Day tabs:** Today · Week · Beaches (3 tabs). Settings live behind a toolbar button, not in a tab.

## Sheets (quotes)
- "A sheet helps people perform a scoped task that's closely related to their current context." **Beach Day:** the beach picker and "How the score works" are sheets.
- "detents specify particular heights at which a sheet naturally rests". "Adding the medium detent allows the sheet to rest at both heights".
- "A grabber shows people that they can drag the sheet to resize it; they can also tap it to cycle through the detents." The grabber "also works with VoiceOver". On the web, the grabber is a real `<button>`, so dragging is never required (WCAG 2.5.7).
- Buttons: "The Cancel (or Close) button dismisses a sheet without saving any changes." "If you provide a Done button, always pair it with a Cancel button". "The Back button… isn't intended to dismiss a sheet."
- "If people have unsaved changes in the sheet when they begin swiping to dismiss it, use an action sheet to let them confirm their action."
- **Web build:** a sheet is a `<dialog>` opened with `showModal()` (focus is trapped and restored, Esc closes). It has a visible Close button and sits above the tab bar, which the modal may cover.
