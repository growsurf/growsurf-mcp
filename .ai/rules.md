# AI Rules for growsurf-mcp

> Behavioral instructions for any AI tool working in this repo. Read `.ai/CONTEXT.md` first.

## This Repo Is Public

`growsurf-mcp` is a public, open-source repository. Everything committed here — code, docs, and these `.ai/` files — is world-readable.

**Never commit internal-facing content.** Before adding or editing anything in this repo, including these `.ai/` files, make sure it contains none of the following:

- References or file paths to GrowSurf's private repositories (the API, dashboard app, docs, website, SDK, or SDK-generation repos) or to any local machine paths.
- Names of third-party backend services that power a GrowSurf feature behind the scenes (image hosting, tax filing, payout rails, and similar). Integrations a customer connects themselves — such as Stripe, PayPal, and Tango Card gift cards — are fine to name.
- Internal implementation mechanics: queue/job/retry phrasing, cache/TTL details, anti-abuse mechanics, internal service or class names.
- Internal engineering history, cross-repo coordination notes, release credentials/private operational notes, staging or database specifics, employee or maintainer names, or anything else meaningful only to the GrowSurf team. Public contributor instructions may describe workflows visible in this repo's checked-in GitHub Actions.

Anything the GrowSurf team needs to track that is not safe to publish belongs in an internal repository, not here. This repo's `.ai/` describes only what an outside contributor needs to work on the public package.

## Session Start Rules

- Always read `.ai/CONTEXT.md` and this file before making changes.
- Check installed skills before non-trivial work, especially MCP, TypeScript, API docs, SDK guidance, and testing tasks.
- Keep changes inside this repo. This package is self-contained and does not import runtime code from any other repository.

## Staying In Sync With The Public API

- API parity means keeping existing contracts accurate, not exposing every REST endpoint as a tool. Before adding a tool, name the user task, explain why an existing tool, prompt, resource, or guide cannot serve it, and report the discovery count before and after the change.
- Prefer extending a focused existing tool or documentation resource over adding a separate guide, snippet, advisor, or evaluation tool. Keep read, write, destructive, and money actions distinct when combining them would obscure permissions or safety hints. Do not replace the catalog with an untyped catch-all executor to reduce the count.
- Treat tool discovery as part of compatibility. Do not remove, rename, or hide a published tool by default merely because its handler remains callable. A smaller catalog needs an explicit opt-in or versioned migration path; preserve existing names, input/output contracts, scopes, and safety metadata for existing clients.
- Exception: `growsurf_create_account` was retired on 2026-11-03 by product decision. Its code is commented out, not deleted, so it can return.
- Use verb-first display titles and "program" in ordinary prose. Preserve published `campaign` identifiers and established terms such as Campaign Reward. Explain which helper to choose and what it returns. Do not list duplicate aliases just for naming consistency.
- Use usage data as supporting evidence, not removal authority: hosted telemetry does not cover local clients, and low usage does not prove a workflow is unnecessary. Improve task selection and documented coverage rather than adding tools only to satisfy a directory score.
- Keep MCP tool descriptions, schemas, and snippets aligned with the public GrowSurf REST API and the published GrowSurf documentation.
- Docs links use the current `docs.growsurf.com` path for a page, even when that page or its redirect has not been published yet (decided 2026-10-15). When the docs rename a page, update links here to the new path and let the docs site redirect the old one. Never switch a link back to a legacy path to avoid a temporary 404; coordinate the docs publish instead. Since 2026-11-03 docs.growsurf.com needs a GrowSurf sign-in (Kevin): link it only for a person to open. For text the agent itself should read, link a public source such as `https://growsurf.com/developers/` or `https://growsurf.com/openapi.json`.
- **Every tool advertises an output schema** from `src/growsurf/outputSchemas.ts`, and every success result carries matching `structuredContent` (a tool that declares a schema and omits structured content fails client-side validation). REST tools return their JSON response; guidance and snippet tools return the markdown envelope `{ markdown }` via `markdownToolResult` while keeping the raw document in the text block. A new tool must be added to the schema map and its handler in the same change; a test asserts full coverage.
- When a REST response shape changes, update the matching output schema in the same session. Keep output schemas drift-tolerant (no `required` lists, no `additionalProperties: false`) so additive API changes never fail client-side validation, and document each response shape in full exactly once, on its canonical read tool; sibling tools reference it via `sameShapeAs`.
- Keep scoped business actions available, including destructive actions, and publish standard MCP safety annotations plus `_meta["growsurf/riskTier"]` (`READ`, `CONTENT`, `DESTRUCTIVE`, or `MONEY`) for every tool. These are host-facing hints, not server-side approval enforcement. Credential rotation is a direct REST/SDK/dashboard operation, not an MCP tool.
- Advertised JSON schemas must express every runtime cross-field requirement. When runtime validation requires one of several identifiers, keep that `anyOf`/`allOf` requirement in `tools/list` too.
- When a public API field, mobile SDK install snippet, participant-token handoff, or webhook behavior changes in the public contract, update the matching MCP tool metadata and snippets in the same work session when practical.
- When a new GrowSurf mobile SDK version is published, bump the mobile SDK version literal everywhere this repo hardcodes it:
  - `src/growsurf/mobileSdkGuide.ts` — constants `IOS_SDK_GUIDANCE_VERSION` and `ANDROID_SDK_GUIDANCE_VERSION`.
  - `src/index.ts` — inline `iOS/Android SDK X.Y.Z` references in the capabilities overview and the `growsurf_mobile_sdk_guide` tool description. The `Server({ version })` argument is the `GROWSURF_MCP_VERSION` literal in `src/index.ts` (this MCP server's own version; `test/package.test.ts` asserts it equals `package.json`) and is NOT the mobile SDK version — do not point it at the mobile SDK literal.
  - `src/growsurf/installKit.ts` — the `native iOS/Android SDK X.Y.Z` capability line.
  - `test/mobileSdkGuide.test.ts` — version assertions and test names that embed the version.
- The React Native SDK (`growsurf-react-native-sdk`) has its own version and pins its own native SDK versions. When it publishes a new version, bump `REACT_NATIVE_SDK_GUIDANCE_VERSION` and its pinned iOS version `REACT_NATIVE_PINNED_IOS_SDK_VERSION` in `src/growsurf/mobileSdkGuide.ts` and the inline `React Native SDK X.Y.Z` references in `src/index.ts` and `src/growsurf/installKit.ts`. A native SDK bump does not change the React Native version, and a React Native bump does not change `IOS_SDK_GUIDANCE_VERSION` or `ANDROID_SDK_GUIDANCE_VERSION`.
- When a new version of a GrowSurf API library (`growsurf-typescript`, `growsurf-python`, `growsurf-ruby`, `growsurf/growsurf-php`, `com.growsurf.api:growsurf-java`) is published, update `src/growsurf/apiLibrarySnippets.ts` to match: the version floor in each language section heading, and any install line that embeds a version (the Ruby `gem "growsurf-ruby", "~> X.Y.Z"` constraint and the Java Gradle `implementation(...:X.Y.Z)` coordinate). Mirror each library README's own install line rather than inventing a different constraint.

## Writing Style For User-Facing Copy

Applies to anything an MCP consumer reads: tool names/descriptions, guidance text, snippets, and the README.

- **Avoid redundant names in namespaced MCP UI.** MCP clients often show prompts/tools under the server namespace, e.g. `/growsurf:<name>`. For any new user-facing command or prompt name that will be listed in that UI, use short verb-object names like `list_participants` or `get_participant`, not `growsurf_list_participants`. If a raw MCP tool identifier must stay `growsurf_*` for compatibility with the existing public tool set, add or preserve a short user-facing prompt, alias, or label so users do not see `/growsurf:growsurf_*`.
- Before writing or editing that copy, load the `human-writing` skill if available. It covers the AI-generated patterns to avoid (buzzwords, hedging, robotic lists, generic transitions) and the human patterns to use (specifics, active voice, short plain sentences).
- Em dashes: use rarely. Prefer a comma, a period, parentheses, or a restructured sentence. Prose peppered with em dashes reads as AI-written.
- Bold: reserve for the one thing per section a reader must not miss. Do not bold every key term; heavy bolding is an AI tell and makes nothing stand out.
- **Backtick all code in descriptions.** Field and param names, enum values, path/query params, HTTP status codes, and template tokens (`{{firstName}}`) go in backticks so MCP clients and the README render them as inline code. Verify enum values and field names against the public API contract, not just an existing string.
- **Never describe internal mechanics on this public surface.** Tool and field descriptions state the contract and the behavior a consumer can observe or act on, never how GrowSurf implements it. Cut queue/job phrasing, cache/TTL details, the names of backend services that power a feature, and anti-abuse mechanics. Preserve any consumer-visible consequence. (See "This Repo Is Public" above.)
- Do not mass-rewrite existing tool text for style; apply this to new copy and to text you are already changing.

## Releases Are Push-Button, Not Hand-Run

**Never run `npm publish` from a laptop, and never tell the user to.** GitHub Actions owns publishing:

- Push to `main` → `.github/workflows/publish.yml` runs the full test/typecheck/lint/build gate, publishes to npm with provenance through OIDC trusted publishing, tags `v<version>`, creates a GitHub release, and publishes `server.json` to the Official MCP Registry.
- The workflow skips the publish when the version already exists, so re-pushing `main` is safe.
- The npm publish and the registry publish are gated separately. The registry step checks the registry's own state, so a version that reached npm but not the registry is published on the next run rather than drifting further behind.

The Official MCP Registry is a second, independent publication. Install metadata that customers see in MCP clients comes from the registry, not from npm, so a registry entry left behind npm ships stale install instructions. Two things outside this repo make the registry step work, and both already exist:

- A `v=MCPv1; k=ed25519; p=<public key>` TXT record on `growsurf.com`, which proves the `com.growsurf/growsurf` namespace.
- A repository secret `MCP_REGISTRY_DNS_PRIVATE_KEY` holding the hex-encoded ed25519 private key that matches it. The workflow fails with an explicit message when the secret is missing, rather than publishing to npm and silently skipping the registry.

The registry verifies ownership by reading `mcpName` from the published npm package, so the registry step waits for npm to serve the version before publishing. Keep `mcpName` in `package.json` and keep `server.json`'s `version` and its npm package `version` equal to `package.json`'s; `test/package.test.ts` asserts that parity.

To prepare a release: bump `version` in `package.json` (and the `GROWSURF_MCP_VERSION` literal in `src/index.ts`, the `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` manifests, `server.json`, and the assertions in `test/package.test.ts`, which are all pinned to it), then run local verification. A push to `main` publishes externally, so an AI agent must present the exact version and revision and receive separate immediate approval for that npm/GitHub release before pushing. Ordinary permission to push code is not release approval unless it explicitly covers that publication.

A local `npm publish` fails with a misleading `404 Not Found - PUT` when the local token is missing or expired, because npm masks auth failures as 404 on scoped packages. Do not chase that error or ask the user to `npm login`; push to `main` instead.

## Verification And Handoff

- Run the narrowest relevant checks when practical: `npm run test`, `npm run typecheck`, or `npm run build`.
- For customer-facing snippet changes, inspect the rendered README/tool text or tests that assert it.
- Say what was verified and what was not.
