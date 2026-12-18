# Daybreak

A local dependency review for WeMakeDevs Night Shift. Two builds can pass while the same bulk order goes from rejected to accepted. Daybreak shows the evidence and leaves the decision to a maintainer. It cannot approve, publish or merge.

## Reproduce from this directory

Node.js 22.18+ and npm, on a POSIX host:

```sh
npm ci --ignore-scripts && npm run demo
```

The install primes npm's cache. The demo runs offline, including both `npm ci --offline` sample installs. A successful CLI exit means the review ran, **not** that the candidate is ready. Open the printed `runs/<run-id>/report.md`, `report.json` and `events.jsonl`. Run `npm run typecheck`, `npm test` and `npm run build` for development.

## Read-only GitHub review

Install the GitHub CLI in `/usr/bin`, `/usr/local/bin`, `/opt/homebrew/bin` or `~/.local/bin` and authenticate with `gh auth login` for github.com. Use an account with access to `hassaansaleem28/daybreak` and only read permissions for metadata, pull requests, contents, checks, commit statuses and issues. Verify `gh auth status` locally. Never paste credentials into command arguments or reports. This version deliberately rejects other repositories.

```sh
npm run github -- list --repo hassaansaleem28/daybreak
npm run github -- review --repo hassaansaleem28/daybreak --pr 2
```

Discovery lists up to 150 open PRs, filtering on GitHub's Dependabot account ID, login, Bot type and both repositories. Review expects a positive PR number. Only authenticated REST GETs are used. No checkout, PR install, script, AI provider, comment or merge. Titles appear only in sanitized discovery output. Review uses offline Omega notes with real GitHub evidence, never the demo's contract results.

Read the generated `runs/gh-…/report.md`, `report.json` and `events.jsonl` locally. `INCOMPLETE` is a successful review, not an approval. The final recheck must match both SHAs. Repeating the command resumes the immutable impact checkpoint when possible and always refreshes checks, history and identity. Each invocation has a distinct evidence folder; the private logical key covers repository, PR, both revisions, implementation and policy. Use one worker per review. An inaccessible or malformed comparison is not cached.

- **Impact:** merge base → head, npm lock v2/v3, root and workspace manifests from lock entries. Physical additions/removals are separate from consumer rebinding (e.g. removal of a nested version exposing a hoisted root version). Unsupported mappings are gaps. No claim of runtime behavior or attribution to one member of a group.
- **Coverage:** three pages of 100 per check/status endpoint. Only the exact `build` check from the `github-actions` app counts. Higher run IDs supersede earlier attempts; ambiguous results are unknown. Legacy statuses and GitHub Sonar results are observations, not independent proof. Branch protection, paired contracts and independent Sonar verification remain unknown, so GitHub mode cannot yet recommend readiness.
- **Memory:** inspect the first eight merged PRs among up to 40 recently updated closed PRs, comparing merge commits against first parents. A verified revert needs an explicit reference and inverse resolved transition for the same workspace/package. Read up to five referenced issues. No comments or standalone revert commits; issue closure alone never clears a warning. No match applies only to the inspected window.
- **Limits:** 100 calls, 120 seconds total, 12 seconds/request, no application retries, 2 MiB/response and 24 MiB aggregate response budget. Files up to 750,000 bytes, 3,000 lock entries, 12 manifests per side, 24 levels and 5,000 dependency edges. Private artifacts are ignored by Git; inspect before sharing.

For the offline fixture suite run `node --test tests/github.test.ts tests/checks.test.ts`. A new SonarQube Cloud scan after publication is required to evaluate the security gate. The local demo resolves npm only from the active Node installation (including nvm); unsupported layouts fail closed.

## What the demo measures

`sample/` has three npm workspaces. Checkout allows an omitted quantity; the batch importer requires an explicit count. Both use the same schema. [Zod 4 applies defaults inside optional fields](https://zod.dev/v4/changelog?id=defaults-applied-within-optional-fields). With `quantity` absent, the shared parser can now supply `1` before the importer checks the parsed row.

`src/sample.ts` projects two standalone lockfiles from root pins (validation's Zod 3.25.76 and Daybreak's Zod 4.6.7). It installs them in separate `.daybreak/<run-id>/{base,candidate}` directories, checks installed versions, compiles each with strict TypeScript and runs `node sample/contracts.ts` against identical sources. Revisions are SHA-256 content identifiers, **not Git commits**. This is trusted personal code only, not a sandbox for external PRs. The historical Zod 3 baseline is affected by [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5); use only the bundled small inputs, never deploy it. The comparator follows npm runtime dependency edges and workspace links for this sample, not every npm lockfile feature.

The [Omega](https://github.com/future-agi/omega) core runner executes three ordered tool steps: Impact Analyst, local verification, Review Agent. The two SDK agents run inside the first and last steps. A typed on-disk handoff carries paths and versions. TypeScript owns comparison, checks and verdict; schema-validated notes cannot change them. Offline uses Omega Echo with deterministic notes, not model inference. Contract results are measured locally. History and Sonar are unknown. Synthetic incidents live only in tests. All three published `@future-agi/omega-*` packages are pinned at 1.5.0; source aliases are not npm imports. No long-term memory store is needed for checkpoint recovery.

**Optional live notes:** only after authorizing the provider and any costs, export the four variables in `.env.example` in your shell. Use a Chat Completions compatible base URL (HTTPS or loopback), model, API key and `DAYBREAK_ALLOW_LIVE=yes`, then `npm run live`. This sends review facts to that provider, not to Tirion. No automatic `.env` loading or CLI credential fallback. Live notes do not make GitHub or Sonar evidence available.

## Stop and restart

Use a fresh ID, one process per ID. Repeat the last command to reuse the finished review:

```sh
npm run demo -- --id morning-1 --stop-after-impact
npm run demo -- --id morning-1
npm run demo -- --id morning-1
```

Look for `resume` with `impact` reused and only one `started` per stage in the same events file. `npm test` also kills an offline child with SIGKILL after verification writes its receipt but before Omega checkpoints it, restarts it, verifies reconciliation, then changes the candidate in a disposable copy. This is a local recovery test, not an overnight run or a draft PR.

Synchronous Omega checkpoints and stage receipts use flushed temporary files and atomic rename. The key includes the logical ID, both revisions, provider identity, runtime and implementation. A changed key selects a different run; old reports are historical only. A crash before receipt persistence can repeat computation or a live model request; there is no exactly-once billing guarantee. Keep `.daybreak/` private and review ignored `runs/` before sharing.

[Five incidents](research/dependabot.md) · [Roadmap](ROADMAP.md) · [MIT license](LICENSE)

Tirion is the primary implementation agent. Codex assisted with research, planning and repository setup.
