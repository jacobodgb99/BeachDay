# GitHub fine-grained personal access tokens (D-005)

Sources:
- Managing your personal access tokens: <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens>
- Permissions required for fine-grained personal access tokens: <https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens>
- Repository contents API: <https://docs.github.com/en/rest/repos/contents>

## Facts (quotes)
- "GitHub recommends that you use fine-grained personal access tokens instead of personal access tokens (classic)."
- Advantages: "Each token is limited to access resources owned by a single user or organization." "Each token can be further limited to only access specific repositories." "Each token is granted specific, fine-grained permissions."
- "Both fine-grained personal access tokens and personal access tokens (classic) are tied to the user who generated them and will become inactive if the user loses access to the resource."
- "Tokens always include read-only access to all public repositories on GitHub." So a leaked token can still read public repos; that's acceptable.
- "GitHub automatically removes personal access tokens that haven't been used in a year… we highly recommend adding an expiration."
- "There is a limit of 50 fine-grained personal access tokens you can create."
- "Treat your access tokens like passwords."

## Permission we need: "Contents" (write)
The permissions reference lists, under **Repository permissions for "Contents"**: `PUT/DELETE /repos/{o}/{r}/contents/{path}`, `POST …/git/blobs`, `POST …/git/commits`, `POST …/git/trees`, `PATCH …/git/refs/{ref}` (write). Reading contents needs Contents (read). "Metadata: read" is added automatically.
The Contents API notes that changing files under `.github/workflows` additionally needs **"Workflows" (write)**. Our token doesn't have it, so even a bypassed allow-list can't change CI.

## Beach Day token recipe
Resource owner: the repo owner · Repository access: **Only select repositories → BeachDay** · Permissions: **Contents: Read and write** (nothing else) · Expiration: **90 days** with a calendar reminder · Stored only as the `GITHUB_TOKEN` Netlify env var · Used only by the approve Function · Rotate immediately if it appears in any log, chat or commit.

## Second token: `GITHUB_READ_TOKEN` (console rules §4)
Same recipe but **Contents: Read-only**. It is used only by the background agent run (`list_files`, `read_file`), the code that reads untrusted repo text and model output, so a prompt-injected job holds no write credential. The write token `GITHUB_TOKEN` is referenced only by the approve Function (a grep test, SEC-T21). On the Free plan both variables are visible to every Function and the build (no scopes, D-004), so this separation is enforced by code review and that test, not by the platform. Rotate both on the same 90-day reminder. D-005 is not changed: the write token's recipe is the same.
