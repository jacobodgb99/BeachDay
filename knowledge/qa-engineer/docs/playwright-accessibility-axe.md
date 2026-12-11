# Playwright accessibility testing with axe-core

Source: <https://playwright.dev/docs/accessibility-testing> (uses `@axe-core/playwright`).

## Key points (quotes)
- "Automated accessibility tests can detect some common accessibility problems such as missing or invalid properties. But many accessibility problems can only be discovered through manual testing. We recommend using a combination of automated testing, manual accessibility assessments, and inclusive user testing."
- "Note that automated testing cannot detect all types of WCAG violations."
- Scan: `const results = await new AxeBuilder({ page }).analyze(); expect(results.violations).toEqual([]);`
- Limit to WCAG A/AA rules: `.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])`. Beach Day also adds `'wcag22aa'` (target size and focus rules).
- `.include(selector)` scans part of a page (for example a sheet after it opens).
- `exclude()` "will exclude the specified elements and all of their descendants" and "will prevent all rules from running against the specified elements, not just the rules corresponding to known issues". `disableRules(['duplicate-id'])` turns off one rule. Both are for known, ticketed issues only.
- For many known issues, snapshot the violation list so it can't grow. The doc says this avoids `exclude()`'s downsides "at the cost of slightly more complexity and fragility".
- Share config with a fixture (`makeAxeBuilder`).

## Beach Day rules
- Scan every state, not only the loaded screen: loading, loaded, error, offline, the beach picker sheet, and the console login and chat screens.
- Scan in light and dark (`colorScheme`), and with `reducedMotion: 'reduce'`.
- Zero violations is the Definition of Done (`docs/05-testing-and-accessibility.md` §3). Manual VoiceOver and TalkBack passes are still required before a release.
