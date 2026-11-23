---
status: accepted
---
# Read public careers pages through String

On 21 November 2026 the owner chose String for public careers pages, sitemap documents and linked vacancies in every workspace. This supersedes the public-page provider order in [ADR 0014](0014-local-discovery-with-bounded-fallbacks.md). Both Find new jobs and Import URL use this provider order. A single URL import keeps the first complete structured posting and its source page URL. The original feed APIs retain stable requisition identifiers. PDFs and official logo files still use their original bytes. Robots directives, employer cooldowns, source receipts and incomplete-coverage reporting apply throughout discovery.

Use the local user’s String sign-in through Codex when String identifies the free trial and confirms automatic top-up is off. Use String’s keyless daily allowance when signed out or funding is ambiguous. This keeps purchased String credit outside discovery and keeps OAuth credentials with Codex. String’s keyless fetch can return the original HTML and render JavaScript. Fetch a supplied sitemap as XML so discovery can follow the original vacancy links. [String authentication](https://docs.usestring.ai/get-started/authentication) · [String pricing](https://docs.usestring.ai/get-started/pricing)

After String confirms that the applicable free allowance is exhausted, permit Firecrawl for up to two public pages in the entire discovery run, including linked pages. The user can disable this fallback for a run. Ordinary throttling, site denials and connection failures retain their own source outcomes. Each successful page check records the provider that supplied its content.
