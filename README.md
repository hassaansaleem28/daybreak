# Daybreak

A local dependency review for WeMakeDevs Night Shift. Two builds can pass while the same bulk order goes from rejected to accepted. Daybreak shows the evidence and leaves the decision to a maintainer. It cannot approve, publish or merge.

## Reproduce from this directory

Node.js 22.18+ and npm, on a POSIX host:

```sh
npm ci --ignore-scripts && npm run demo
```

The install primes npm's cache. The demo runs offline, including both `npm ci --offline` sample installs. A successful CLI exit means the review ran, **not** that the candidate is ready. Open the printed `runs/<run-id>/report.md`, `report.json` and `events.jsonl`. Run `npm run typecheck`, `npm test` and `npm run build` for development.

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
