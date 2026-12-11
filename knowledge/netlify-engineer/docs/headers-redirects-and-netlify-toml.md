# Headers, `netlify.toml`, deploys and ignore builds

Sources:
- Custom headers: <https://docs.netlify.com/manage/routing/headers/>
- File-based configuration: <https://docs.netlify.com/build/configure-builds/file-based-configuration/>
- Ignore builds: <https://docs.netlify.com/build/configure-builds/ignore-builds/>
- Manage deploys: <https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/>
- Rate limiting: <https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/>
- How credits work: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>

## Headers (quotes)
- Either a `_headers` file "to the publish directory" or `[[headers]]` in `netlify.toml` (`for = "/*"`), with wildcards.
- "Custom headers apply only to files Netlify serves from our own backing store." Proxied URLs and Function responses set their own headers, so `/api/*` Functions set `cache-control: no-store` in code.
- Headers "are global for all builds and cannot be scoped for specific branches or deploy contexts".

## Ignore builds (quotes)
- "An exit code of `1` indicates the contents have changed and the build process continues as usual. An exit code of `0` indicates that there are no changes and the build should stop."
- "The `ignore` command won't cancel a build triggered by a build hook, regardless of exit code."
- Default-like example: `ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF"`.

## Skipping and rolling back deploys (quotes)
- "Add `[skip ci]` or `[skip netlify]` anywhere in the Git commit message." For several commits pushed together, put it in the most recent one. "The next commit pushed without one of those messages will trigger a new… production deploy, including all changes from the skipped commits."
- Rollback: "publish one of the previous deploys… as the live version". But "if your Netlify site is connected to a Git repository and has auto publishing turned on, **any new Git-triggered production deploys will overwrite the previously rolled back version**". After a rollback, the next approved commit goes live, so fix forward or revert first.

## Rate limiting (quotes)
- Plan table: Free / Personal: **2 code-based rules per project**; Pro: 5.
- Rule fields: `windowLimit`, `windowSize` ("Maximum is 180" seconds), `aggregateBy: ["ip", "domain"]`, `action: "rate_limit"` (HTTP 429) or `"rewrite"`.
- "Netlify reads and validates code-based rate limit rules at the end of each deploy."

## Credits (Free plan, D-004)
300 credits/month · production deploy 15 · Deploy Previews and branch deploys 0 · compute 10 per GB-hour · web requests 2 per 10,000 · bandwidth 20 per GB · AI inference 180 per USD. "Once your credit balance is completely used up, all of your web projects… are paused."
