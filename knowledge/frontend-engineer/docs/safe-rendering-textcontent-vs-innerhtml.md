# Safe rendering: `textContent`, not `innerHTML` (MDN)

Sources:
- `Node.textContent`: <https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent>
- `Element.innerHTML`: <https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML>
- OWASP XSS cheat sheet (see `knowledge/security-expert/docs/owasp-xss-csp-and-headers.md`)

## Quotes
- textContent vs innerHTML: "We advise against using innerHTML to get or set text inside an element because it deals with raw HTML rather than plain text and can be susceptible to XSS attacks."
- innerHTML: "APIs like this are known as injection sinks, and are potentially a vector for cross-site scripting (XSS) attacks, if the input originally came from an attacker." "The innerHTML property is probably the most common vector for cross-site scripting (XSS) attacks".
- Mitigation MDN names: "always assigning TrustedHTML objects instead of strings, and enforcing trusted types using the require-trusted-types-for CSP directive."

## Beach Day rules
- Build DOM with `document.createElement` + `textContent` (or `el.append(text)`), and set attributes with `setAttribute`/properties. **No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` anywhere in `src/`.** A lint rule and a grep in CI enforce it.
- This matters most in the **Agent Console**: model output, repo file contents and diffs are untrusted text. Show them with `textContent` inside `<pre>`. Never render Markdown to HTML without a sanitizer, and prefer not to render it at all.
- Open-Meteo data is numbers and short strings, but treat it as untrusted too: format with `Intl` and insert as text.
- URLs: only build links from our own `beaches.json` allow-list (`https:` only). Never put an API value into `href`.
- CSP backs this up (`script-src 'self'`, no `unsafe-inline`). The `require-trusted-types-for 'script'` directive is a possible next step. Note that browser support varies, so treat it as defense in depth, not the main control.
