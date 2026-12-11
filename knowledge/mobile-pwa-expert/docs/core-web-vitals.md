# Core Web Vitals

Sources: web.dev, Web Vitals <https://web.dev/articles/vitals>, LCP <https://web.dev/articles/lcp>, INP <https://web.dev/articles/inp>, CLS <https://web.dev/articles/cls>, HTTP cache <https://web.dev/articles/http-cache>.

## Targets (quotes)
- **LCP:** "should occur within 2.5 seconds of when the page first starts loading."
- **INP:** "pages should have a INP of 200 milliseconds or less."
- **CLS:** "pages should maintain a CLS of 0.1 or less."
- "A good threshold to measure is the 75th percentile of page loads, segmented across mobile and desktop."

## What drives them in Beach Day
| Metric | Likely LCP/INP/CLS element | Fix |
|---|---|---|
| LCP | the today score card | render the cached forecast immediately from the service worker cache; no web fonts; small JS |
| INP | switching beach or day | keep handlers short; render only the changed card; no long tasks |
| CLS | card height changing when data arrives | reserve space (skeletons with fixed size), fixed chart height |

## HTTP caching (web.dev)
- Versioned, hashed asset URLs → `Cache-Control: max-age=31536000, immutable`.
- HTML, `sw.js` and the manifest → `no-cache` (revalidate every time).
- API responses with private data → `no-store`.
