# Materials and Liquid Glass (Apple HIG)

Sources:
- Materials: <https://developer.apple.com/design/human-interface-guidelines/materials>
- Adopting Liquid Glass: <https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass>

## Two kinds of material (quotes)
- "Apple platforms feature two types of materials: Liquid Glass, and standard materials. Liquid Glass is a dynamic material… allowing you to present controls and navigation without obscuring underlying content. In contrast to Liquid Glass, the Standard materials help with visual differentiation within the content layer."
- "Liquid Glass forms a distinct functional layer for controls and navigation elements — like tab bars and sidebars — that floats above the content layer".
- **"Don't use Liquid Glass in the content layer."** "Instead, use Standard materials for elements in the content layer, such as app backgrounds." The exception is transient controls such as sliders and toggles, which take on Liquid Glass "when a person activates it".
- **"Use Liquid Glass effects sparingly."** "overusing this material in multiple custom controls can provide a subpar user experience by distracting from that content. Limit these effects to the most important functional elements in your app."

## Regular and clear variants
- "The regular variant blurs and adjusts the luminosity of background content to maintain legibility". Use it "when background content might create legibility issues, or when components have a significant amount of text, such as alerts, sidebars, or popovers."
- "The clear variant is highly translucent". "Only use clear Liquid Glass for components that appear over visually rich backgrounds."
- Dimming for clear glass: "If the underlying content is bright, consider adding a dark dimming layer of 35% opacity."
- Variants change "if people choose a preferred look for Liquid Glass in their device's settings, or turn on accessibility settings that reduce transparency or increase contrast".

## Standard materials
- iOS has "four standard materials — ultra-thin, thin, regular (default), and thick". "Thicker materials, which are more opaque, can provide better contrast for text and other elements with fine features." "Thinner materials… help people retain their context".
- "Avoid selecting a material or effect based on the apparent color it imparts to your interface, because system settings can change its appearance".
- "Help ensure legibility by using vibrant colors on top of materials."

## Adopting (quotes)
- "Reduce your use of custom backgrounds in controls and navigation elements."
- "Test your interface with a variety of display and accessibility settings… people can… turn on accessibility settings that reduce transparency or motion in the interface."

## What this means for a web PWA (Beach Day)
Beach Day is a web app, so it can't use the system `glassEffect`/`UIGlassEffect`. We *approximate* the look with CSS. See `web-translation-backdrop-filter-and-media-queries.md` and `examples/02-glass-tab-bar`.
- **Glass layer (regular variant only):** the bottom tab bar, the top bar and sheet chrome. That is all.
- **Content layer (score card, hourly list, charts):** solid or "standard material" surfaces (opaque or nearly opaque), never glass.
- **Never** put long text, the score or a safety advisory on a glass surface.
