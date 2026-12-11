# LLM prompt injection and agent security (OWASP)

Sources:
- OWASP LLM Prompt Injection Prevention Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html>
- OWASP GenAI Top 10, LLM01 Prompt Injection: <https://genai.owasp.org/llmrisk/llm01-prompt-injection/>

## Attacks that apply to the Agent Console
- **Indirect injection:** instructions hidden in repo files, docs or tool results that the agent reads.
- **Agent-specific (quote):** "Thought/Observation Injection: Forging agent reasoning steps and tool outputs · Tool Manipulation: Tricking agents into calling tools with attacker-controlled parameters · Context Poisoning".
- HTML/Markdown injection in output (e.g. image links that exfiltrate data); system prompt extraction; data exfiltration.

## Defences (quotes) → Beach Day control
| OWASP | Beach Day |
|---|---|
| Structured prompts: "Keep trusted instructions separate from untrusted data, but do not treat text labels or prompt wording as an enforcement boundary… enforce permissions at the tool boundary." | Repo content goes in labelled blocks, **and** every tool re-checks paths on the server. |
| HITL: "Require human approval for consequential tool actions before execution… The execution component must verify approval for the exact action." | Only the approve Function commits, for the exact stored proposal, after the human clicks Approve. |
| "Reserve approval prompts for consequential actions… user fatigue." | Reading files needs no approval; committing does. |
| Agent defences: "Validate tool calls against user permissions and session context · Implement tool-specific parameter validation · Restrict tool access based on principle of least privilege." | Allow-list and deny-list; propose-only tool; experts have no spawn or message tools. |
| Server-side enforcement: "A control that runs only in the browser is advisory." | All checks in Functions. |
| "Conversation history received from the client is untrusted input… keep the authoritative transcript on the server and accept only a server-issued conversation or message identifier from the client." | `/api/chat` takes `{conversationId, text}`, not a message array. History lives in Blobs. |
| "Re-check authorization for every action at execution time… An approval recorded in the transcript does not authorize the next call." | Approve re-validates the stored proposal at commit time. |
| Monitoring: "rate limiting per user/IP"; log decisions "excluding credentials, secrets, and unnecessary sensitive prompt or response content". | Rate limits and an audit log without prompts or secrets. |

## Rendering model output
Treat it like user input: text only (see `owasp-xss-csp-and-headers.md`). No auto-loading remote images from model output, since CSP `img-src 'self'` blocks exfiltration via image URLs.
