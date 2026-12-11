# Writing, onboarding, help and inclusion (Apple HIG)

Sources:
- Writing: <https://developer.apple.com/design/human-interface-guidelines/writing>
- Onboarding: <https://developer.apple.com/design/human-interface-guidelines/onboarding>
- Offering help: <https://developer.apple.com/design/human-interface-guidelines/offering-help>
- Inclusion: <https://developer.apple.com/design/human-interface-guidelines/inclusion>

## Writing (quotes)
- "Determine your app's voice." "Match your tone to the context." People at the beach are outdoors, glancing in sunlight and deciding quickly. Write short and direct.
- "Be clear… Check each word to be sure it needs to be there. If you can use fewer words, do so. When in doubt, read your writing out loud."
- "Write for everyone… Choose simple, plain language and write with accessibility and localization in mind, avoiding jargon and gendered terminology."
- "Consider each screen's purpose… put the most important information first."
- Capitalization: "Choose a style for each UI element type and use it consistently throughout your app — for example, title case for all alerts or sentence case for all headlines." **Beach Day:** sentence case everywhere except proper nouns.
- Fields: "label all fields clearly, and use hint or placeholder text so people know how to format the information."

## Onboarding (quotes)
- "People want to start using your app or game immediately after first launching it". **Beach Day:** no onboarding carousel. The first screen is the nearest or last beach's forecast.
- "If you let people skip the tutorial… don't present it again on subsequent launches, but make sure it's easy for people to find if they want to view it later." Put "How the score works" in a sheet that's always reachable.
- Permission requests: explain "why your app or game needs their permission and the benefits of granting it". Ask for location only when someone taps "Use my location", never at launch.

## Offering help (quotes)
- "Although the most effective experiences are approachable and intuitive, you can provide contextual help when necessary."
- For "simple, one- or two-step tasks", display "an inline view that succinctly describes the task".
- "Avoid bloating your help content by explaining how standard components or patterns work." Explain what *our* things mean (the score, "best window", "marine data unavailable"), not how a tab bar works.
- Tips: "Display a popover tip when you want to preserve the content flow, or an inline tip when you want to ensure that surrounding information is visible."

## Safety wording (Beach Day decisions, D-002)
- Never say or imply "safe to swim", "safe", "no rip currents" or "lifeguard". The score is about **comfort**, not safety.
- Always show "Official rip current forecast (National Weather Service)" and "Obey beach flags and lifeguards."
- Thunderstorms: state the fact and the action ("Thunderstorms likely 2–5 PM. Leave the beach when you hear thunder.").

## Inclusion (quotes)
- "Inclusive apps and games put people first by prioritizing respectful communication and presenting content and functionality in ways that everyone can access and understand."
- "designing an inclusive app is an iterative process… be prepared to examine your assumptions".
- Beach Day: plain language, no idioms that don't translate, no gendered terms, and copy keys ready for Spanish (South Florida). Expand layouts for longer Spanish strings (about 30 % longer), never truncate.
