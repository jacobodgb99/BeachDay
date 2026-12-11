# Color, Dark Mode and contrast (Apple HIG + WCAG 2.2)

Sources:
- Color: <https://developer.apple.com/design/human-interface-guidelines/color>
- Dark Mode: <https://developer.apple.com/design/human-interface-guidelines/dark-mode>
- Accessibility: <https://developer.apple.com/design/human-interface-guidelines/accessibility>
- WCAG 2.2 Understanding 1.4.3 Contrast (Minimum): <https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum>

## Color (quotes)
- "Make sure all your app's colors work well in light, dark, and increased contrast contexts."
- **Sunlight matters for a beach app:** "Colors can look different when you view your app outside on a sunny day or in dim light. In bright surroundings, colors look darker and more muted."
- Dynamic system colors are "semantically defined by its purpose, rather than its appearance". "Avoid redefining the semantic meanings of dynamic system colors."
- Liquid Glass color: "symbols and text on these elements follow a monochromatic color scheme, becoming darker when the underlying content is light, and lighter when it's dark." "Avoid using similar colors in control labels if your app has a colorful background."
- Inclusive color: "people who are color blind might not be able to distinguish some color combinations."

## Dark Mode (quotes)
- People "generally expect all apps and games to respect their preference". The Auto setting can switch appearance "potentially while your app is running".
- Dark colors "aren't necessarily inversions of their light counterparts".
- "At a minimum, make sure the contrast ratio between colors is no lower than 4.5:1."
- Test "in Dark Mode with Increase Contrast and Reduce Transparency turned on (both separately and together)".
- "Soften the color of white backgrounds" in images shown in Dark Mode.

## Contrast table (HIG Accessibility)
| Text size | Text weight | Minimum contrast ratio |
|---|---|---|
| Up to 17 pts | All | 4.5:1 |
| 18 pts | All | 3:1 |
| All | Bold | 3:1 |

"If your app doesn't provide this minimum contrast by default, ensure it at least provides a higher contrast color scheme when the system setting Increase Contrast is turned on."

## WCAG 2.2 (the web standard we test against)
- 1.4.3: "The visual presentation of text and images of text has a contrast ratio of at least 4.5:1", with 3:1 for large text.
- 1.4.11 Non-text contrast: 3:1 for UI component boundaries and meaningful graphics (<https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast>).
- Relative luminance (sRGB): `L = 0.2126 R + 0.7152 G + 0.0722 B`, where each channel is `c/12.92` if `c <= 0.04045`, else `((c+0.055)/1.055)^2.4`. Ratio = `(L1 + 0.05) / (L2 + 0.05)`. Implemented in `examples/01-tokens-contrast-check`.
- 1.4.1 Use of color: color must not be the only way to convey information. So the score label always has a word ("Great", "Good", "Fair", "Poor") as well as a color.

## Beach Day rules
- Every text/background token pair passes 4.5:1 in light, dark and `prefers-contrast: more`. Checked by script, not by eye.
- Score colors are paired with words and icons, and chosen to be colour-blind-safe.
