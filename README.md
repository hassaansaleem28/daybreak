# Daybreak

**Find out what a dependency update changes before you merge it.** Daybreak follows Dependabot updates across services, checks behavior in isolation and gives the maintainer a morning report. It runs locally and has no GitHub write path.

[Morning report](runs/night-shift/recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/report.md) · [Run logs and recovery evidence](runs/night-shift/README.md) · [SonarQube Cloud](https://sonarcloud.io/dashboard?id=hassaansaleem28_daybreak) · [Operator guide](SHIFT.md) · [MIT license](LICENSE)

## Open the real run

Use Node.js 24 (minimum 22.18), npm and a POSIX shell. Run these commands from a fresh checkout. The dashboard build is included. Viewing the recorded evidence needs no GitHub login, Docker or model key.

```sh
git clone https://github.com/hassaansaleem28/daybreak.git
cd daybreak
npm ci --ignore-scripts
npm run dashboard:recorded
```

Open the [local dashboard](http://127.0.0.1:4173/dashboard). Choose **Shift activity**, expand poll 29 and inspect PR #2. Compare the review and verified repair. The [landing page](http://127.0.0.1:4173/) also replays the recorded shift. If the port is busy, run `npm run dashboard:recorded -- --port 4180` and use that port instead.

### What happened in PR #2?

[Dependabot upgraded Zod from 3.25.76 to 4.6.7](https://github.com/hassaansaleem28/daybreak/pull/2). Checkout accepts a missing quantity and defaults it to one. The batch importer must reject the same input. After the upgrade, the shared validator supplied a default before the importer checked for the missing field.

| Scope | Baseline | Upgrade | Local proposal |
| --- | ---: | ---: | ---: |
| Initial review | 6/6 | 5/6 | — |
| Extended verification | 16/16 | 14/16 | 16/16 |

The extended replay tests more inputs. Both changed cases involved the importer. A single approved Groq request on December 22 selected predicates from a synthetic truth table. Daybreak assembled the [one-line guard](runs/night-shift/first-repair/proposal.diff) locally. The December 23 run verified that proposal again without making another model call. **The original PR stayed blocked.** The local patch still needs current-main integration, candidate CI and human review.

## How the agents work

Built for [WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift). Tirion helped implement the runner, recovery journal and dashboard. Claude redesigned the frontend. Future AGI Omega coordinates the workflows. SonarQube Cloud evaluates the project on GitHub.

1. **Discovery** selects open Dependabot PRs and records exact revisions.
2. **Impact analysis** traces version changes through the workspace dependency graph.
3. **Verification** compares trusted service contracts in isolated containers. The planner and review agent classify regressions and missing evidence.
4. **Optional repair** uses a separately authorized provider. A second verifier checks the proposed edit and rechecks remote evidence before handoff.
5. **Morning review** shows the changed cases, outstanding decisions and recorded activity. Missing checks stay unknown.

The December 23 shift ran for **6 hours 15 minutes**, with **29 polls, 672 events and zero continuity gaps**. The runner backs off after failed reads. Completed time includes scheduled waits. [Inspect the raw journal](runs/night-shift/recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/events-000000.jsonl).

### Try the pull-the-plug test

After installing dependencies, run each line separately from the project root on Linux. The first invocation intentionally kills its own review process during verification. The second uses the same ID. Use a fresh ID for every new demonstration.

```sh
take="review-$(date +%s)"
node src/main.ts offline --id "$take" --interrupt-verification
node src/main.ts offline --id "$take"
```

Open `events.jsonl` beside the printed report. Look for impact reuse and verification reconciliation. The recovered review should report **BLOCKED**. Compare the [recorded recovery](runs/night-shift/recovery/events.jsonl) or run `node --test tests/recovery.test.ts tests/shift-recovery.test.ts`. No live shift or model call is needed.

## Scope and safety

The live integration is pinned to **hassaansaleem28/daybreak** and the repair demonstration is specific to the sample importer. This is a local prototype. It does not install as a GitHub App or accept arbitrary repositories. Live replay requires the trusted Linux setup in the [runbook](SHIFT.md). Keep private runs and credentials out of Git. Only the reviewed evidence under `runs/night-shift/` is distributed.

## Developer reference and offline sample

Node.js 22.18+ and npm, on a POSIX host:

```sh
npm ci --ignore-scripts && npm run demo
```

The install primes npm's cache. The demo runs offline, including both `npm ci --offline` sample installs. A successful CLI exit means the review ran, **not** that the candidate is ready. Open the printed `runs/<run-id>/report.md`, `report.json` and `events.jsonl`. Run `npm run typecheck`, `npm test` and `npm run build` for development.

## Direct repair providers

GitHub stays read-only. By default there is no model request. See the [operator runbook](SHIFT.md) for the exact authorization, offline tests, uninterrupted watch and recovery. `npm run repair -- --public-task` shows the Cerebras request offline. Use `npm run repair -- --public-task-groq` for the [Groq structured output](https://console.groq.com/docs/structured-outputs) alternative. Select it with `--run-groq` and `openai/gpt-oss-120b`. All providers share the live reservation. Only an explicit owner-approved invocation of `--run-cerebras` can use direct Cerebras Inference from the Omega proposal stage. Tirion built this adapter; it is **not** a call through Tirion or the planner. The pinned manual OpenAI/Tirion adapter below shares the same live reservation. Never smoke-test any provider against a head reserved for the watch.

The only reviewed model is [`gpt-oss-120b`](https://inference-docs.cerebras.ai/models/openai-oss.md), using [strict structured output](https://inference-docs.cerebras.ai/capabilities/structured-outputs) and [Chat Completions](https://inference-docs.cerebras.ai/api-reference/openapi.yaml). One fixed direct HTTPS POST, no tools, redirects, retries, streams or fallback. Limits: 4 KiB request body, 45 seconds including reads, 32 KiB response and 1,000 completion tokens including reasoning. The provider sees a public synthetic table and abstract symbols, not source, paths, PR data, identifiers or logs. Treat submitted data as disclosed to a third party; review its current retention and data-use terms. The model selects an ordered guard. Daybreak discards reasoning, assembles code locally using fixed terms, validates the exact one-line edit, and independently retests the local draft. No substitution on failure. The original stays blocked when the regression is reproduced. Local success says nothing about remote candidate CI.

## Live and fixture dashboards

Daybreak runs foreground investigations. It does not post reviews. Start with the [operator runbook](SHIFT.md), or open the fixture edition with `npm run dashboard:demo` (requires pinned Linux Docker and the cached tarballs below). Open **http://127.0.0.1:4173/dashboard** for the dashboard or **http://127.0.0.1:4173/** for the landing page, never a public host. Select a pull request in the sidebar, or press Ctrl+K to search; recorded times use your local zone.

```sh
npm run shift -- preflight --repo hassaansaleem28/daybreak
npm run shift -- once --repo hassaansaleem28/daybreak
npm run dashboard -- --shift "$SHIFT_ID"
# Alternatively, after stopping the server:
npm run dashboard -- --snapshot "$VERIFY_ID"
```

Use the full `shift-…` or `verify-…` basename printed by the command that created it. `once` exits after one bounded poll. Dashboard requests never initiate polls, contact providers, generate proposals or change state. Open **Review the evidence** for changed cases and exact revisions, or **Shift activity** for handoffs and event details. Copy or download the sanitized brief and inspect it privately before sharing. Snapshots do not establish current readiness. Separate review and repair harnesses may have different denominators. A fixture guard remains a fixture even when the dependency inputs came from GitHub.

### Web app

`web/` holds the React source for both pages and `dashboard/app/` the committed build, so the commands above need no extra install. `src/dashboard/server.ts` serves that build from a fixed list, with a strict content security policy, around the existing read-only evidence routes. The landing page replays a sanitized copy of one recorded shift and never reads your `runs/`. To change either page:

```sh
npm --prefix web ci
npm --prefix web run dev     # expects npm run dashboard on port 4173
npm --prefix web run build   # rewrites dashboard/app
```

Charts are [bklit UI](https://github.com/bklit/bklit-ui) (MIT). The case list and theme switch are adapted from [Kokonut UI](https://kokonutui.com); the tilting dashboard follows an idea from [Aceternity UI](https://ui.aceternity.com). The typeface is [Geist](https://vercel.com/font) (OFL). Both pages share one saved light or dark theme. Motion is by [Anime.js](https://animejs.com) and [Motion](https://motion.dev). The previous dashboard still runs with `node src/dashboard.ts`.

## Read-only GitHub review

Install the GitHub CLI in `/usr/bin`, `/usr/local/bin`, `/opt/homebrew/bin` or `~/.local/bin` and authenticate with `gh auth login` for github.com. Use an account with access to `hassaansaleem28/daybreak` and only read permissions for metadata, pull requests, contents, checks, commit statuses and issues. Verify `gh auth status` locally. Never paste credentials into command arguments or reports. This version deliberately rejects other repositories.

```sh
npm run github -- list --repo hassaansaleem28/daybreak
npm run github -- review --repo hassaansaleem28/daybreak --pr 2
```

Discovery lists up to 150 open PRs, filtering on GitHub's Dependabot account ID, login, Bot type and both repositories. Review expects a positive PR number. Only authenticated REST GETs are used for GitHub. No PR checkout, install, script, comment or merge. Titles appear only in sanitized discovery output. Default review uses offline Omega notes with real GitHub evidence, never the demo's contract results. Daybreak reads `git/ref/heads/<base>` separately at start and finish. PR base, merge base, current tip and head are distinct. A moving ref invalidates results; an unknown tip prevents replay. A stable tip ahead of the PR base is reported separately, not silently substituted.

Read the generated `runs/gh-…/report.md`, `report.json` and `events.jsonl` locally. `INCOMPLETE` is a successful review, not an approval. The final recheck must match both SHAs. Repeating the command resumes the immutable impact checkpoint when possible and always refreshes checks, history and identity. Each invocation has a distinct evidence folder; the private logical key covers repository, PR, both revisions, implementation and policy. Use one worker per review. An inaccessible or malformed comparison is not cached.

- **Impact:** merge base → head, npm lock v2/v3, root and workspace manifests from lock entries. Physical additions/removals are separate from consumer rebinding (e.g. removal of a nested version exposing a hoisted root version). Unsupported mappings are gaps. No claim of runtime behavior or attribution to one member of a group.
- **Coverage:** three pages of 100 per check/status endpoint. Only the exact `build` check from the `github-actions` app counts. Higher run IDs supersede earlier attempts; ambiguous results are unknown. Legacy statuses and GitHub Sonar results are observations, not independent proof. Branch protection and independent Sonar verification remain unknown, so even passing paired contracts cannot establish readiness.
- **Memory:** inspect the first eight merged PRs among up to 40 recently updated closed PRs, comparing merge commits against first parents. A verified revert needs an explicit reference and inverse resolved transition for the same workspace/package. Read up to five referenced issues. No comments or standalone revert commits; issue closure alone never clears a warning. No match applies only to the inspected window.
- **Limits:** 100 calls, 120 seconds total, 12 seconds/request, no application retries, 2 MiB/response and 24 MiB aggregate response budget. Files up to 750,000 bytes, 3,000 lock entries, 12 manifests per side, 24 levels and 5,000 dependency edges. Private artifacts are ignored by Git; inspect before sharing.

For the offline fixture suite run `node --test tests/github.test.ts tests/checks.test.ts`. A new SonarQube Cloud scan after publication is required to evaluate the security gate. The local demo resolves npm only from the active Node installation (including nvm); unsupported layouts fail closed.

## Opt-in scoped dependency replay

```sh
npm run github -- review --repo hassaansaleem28/daybreak --pr 2 --verify-contracts
```

This compares the **merge base and head only**. It is neither a full candidate build nor a test of merging onto today's main. The supported shape is intentionally narrow: the sample validator changes its exact Zod pin, drops its nested leaf and resolves an already trusted root version. Other upgrades remain review-only.

1. Require the merge base to be a locally trusted ancestor of HEAD. Compare the complete recursive Git trees, modes, merge-base local Git objects, lock, TypeScript config, sample sources, manifests and harness. Only the validator manifest and lock can change; validate the exact JSON delta against immutable blobs. Local harness drift, missing objects and unsupported changes fail closed.
2. Both tarballs must already exist in npm's SHA-512 content cache (`npm ci --ignore-scripts` on the trusted checkout). Verify bytes against the reviewed local lock and GitHub binding. Never download artifacts from PR URLs. Run from the project root with `/usr/bin/git`, `/usr/bin/docker`, local Linux Docker at `/var/run/docker.sock`, CPU/memory/PID limits and the reviewed **local** `node:24-slim` image ID `sha256:9564952982df837e05d23c77e319715650fafc77b1abce39a504b920fda46a44` (repository digest `node@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c`). A tag alone is not sufficient. Daybreak never pulls images. Only trusted operators should have engine access.
3. Two disposable non-root containers receive only trusted local files and one verified tarball each via stdin. No credentials, host bind mounts, socket, network, lifecycle scripts or host fallback. Read-only root, 64 MiB tmpfs, 256 MiB RAM, one CPU, 32 PIDs, 10-second inner timeout and bounded output. The observer records shared validation quantities alongside the identical orders/importer contracts. Missing prerequisites and execution failures are not test passes.
4. Compare both consumers by case ID and input/expectation fingerprint. A newly failing assertion blocks review. A pre-existing failure is not blamed on the upgrade. A changed policy belongs to the maintainer. Each completed side has a private atomic receipt bound to review identity, content, image, artifact integrity and harness. Repeat the same command to reuse completed work, refresh checks/history and recheck the PR. Default review does not import opt-in results.

## Local repair proposal

These previews use GitHub GETs, the trusted npm cache and the same pinned Docker engine as review. Neither starts a model, spends worker credits or changes a file in the sample:

```sh
npm run repair -- --repo hassaansaleem28/daybreak --pr 2
npm run repair -- --repo hassaansaleem28/daybreak --pr 2 --preserve-explicit-batch-quantity
```

The importer owner decides whether every batch row still needs an explicit positive integer while checkout may default to one. The flag selects that contract for this proposal alone. Neither planner advice nor a green check gives consent. A different policy needs a human review. The separate `--run-tirion` switch is ineffective without the policy choice.

Omega runs `eligibility → proposal → validation → retest → handoff` in DaybreakRepairV1, independently of review checkpoints. Every invocation reselects the open same-repository Dependabot PR, checks the complete supported tree delta, refreshes check observations and independently reads the branch. Daybreak refreshes CI at eligibility, before dispatch and at handoff. Failed or stale checks and incomplete queries stop repair. Only a clearly newer successful rerun from the same source, job, endpoint and revision clears an earlier failure. Absent CI is **not** proof of safety: even a successful scoped repair still needs a full build. A different stable branch tip is disclosed and must match the merge base on every trusted replay input, as must the PR base. Daybreak checks identities again before dispatch and after testing. It does not create a synthetic merge.

The immutable sample contract is extended only in the isolated snapshot: a second SKU, one, negative and fractional quantities and an invalid SKU. All eight cases must match the independent fingerprints, inputs and expectations for both consumers on each side. Only the missing-quantity importer regression with the observed default is eligible. A strictly parsed response can replace one return expression with a conjunction of allowlisted raw quantity checks; arbitrary TypeScript, commands, imports, paths and test edits are not accepted. Only the constrained Docker runner receives the proposed source for execution. The guard is deliberately narrow; valid alternatives may be rejected.

Read `runs/repair-<uuid>/report.md`, `report.json`, `omega.json` and, when available, `proposal.diff`. Results apply to the original merge-base → head comparison only. **The original regression remains BLOCKED.** A verified local diff is neither applied nor ready to merge. Review it privately, then obtain separate authorization for any subsequent action. Never publish the raw run folders.

### Offline validation and recovery

```sh
node --test tests/repair.test.ts
DAYBREAK_TEST_DOCKER=yes node --test --test-name-pattern='real isolated Docker' tests/repair.test.ts
```

The first uses synthetic GitHub data, a **fixture worker** and simulated runner, including a SIGKILL during retest. The second uses a fixture PR and worker but real pinned Docker and digest-checked cached Zod packages. Neither is live Tirion evidence. The private `.daybreak/repair-*` folder tracks live attempts per repository/PR/head across both adapters, independent of main, base, worker, model, shift and command. Fixtures have separate evidence-bound storage. Keep this trusted single-machine storage intact; do not share it across untrusted writers or erase reservations to retry. Every restart runs fresh eligibility, then reconciles matching atomic receipts rather than resuming past mutable checks. Bindings cover refs, artifacts, harness, implementation, runtime, policy, worker identity and proposed content. A changed binding, incomplete reservation, timeout or uncertain provider result stops dispatch for human investigation. Concurrent processes cannot both reserve the same attempt. This does not guarantee exactly-once provider billing or coordinate separate checkouts.

### Legacy Tirion adapter — separate data and spending approval, never a watch fallback

Use a trusted Linux host and the reviewed native `~/.local/bin/tirion` 0.5.0.983+a793bae22837, not a shell shim. Check the binary digest and flags without inference:

```sh
node --input-type=module -e "import {preflight} from './src/repair-worker.ts'; console.log(await preflight())"
```

Stop unless true. An upgrade needs a new binary review and pin. The help check does not validate provider support. After authorizing transfer of private importer source, its relative path, the redacted missing-quantity behavior, policy and response instructions to OpenAI through Tirion, inject **only a dedicated, provider-budgeted** `DAYBREAK_REPAIR_KEY` via a secret manager, and set `DAYBREAK_REPAIR_MODEL` to an approved `gpt-…` model supporting structured responses. Do not use a personal CLI login or reuse the planner key. Then, only for the authorized run:

```sh
DAYBREAK_ALLOW_REPAIR=yes npm run repair -- --repo hassaansaleem28/daybreak --pr 2 --preserve-explicit-batch-quantity --run-tirion
```

The live worker requires a user-owned Linux runtime directory at `/run/user/<uid>` with mode `0700`. It stops if that directory is unavailable or unsafe. Tirion gets a private temporary home/workspace, isolated environment auth, stdin prompt, no repository, GitHub tokens, user configuration, custom MCP or hooks. Manual access, `--deny-tool '*'`, `--no-subagents`, `--prompt-permission-mode fail-on-ask`, ephemeral session, one model request per turn, 1,000 output tokens, zero schema retries, 45-second CLI / 50-second parent timeout, 32 KiB output limit. Only validated code and numeric usage when available are retained, not raw responses. Billing is unknown; these controls are **not a dollar cap**. No automatic application retry. Only after a definite malformed/scope rejection and new budget approval may you append `--authorize-second-attempt` to the live command (two attempts maximum). An uncertain run is not eligible. Live authentication, provider transport and result compatibility still require an authorized smoke test.

## Independent verification

Run from this trusted checkout with the cache, Linux Docker and local image above. Verification never dispatches a model. Do not use live switches. The offline demo uses synthetic PR identities, the deterministic fixture guard and real isolated measurements; it never queries GitHub or Sonar. The `fixture` subcommand instead reads the real bot PR, **not** a real AI repair. Only use it if you choose to preserve the explicit batch contract for this experiment.

```sh
npm run verify -- --help
npm run verify:demo
npm run verify -- main
npm run verify -- fixture --repo hassaansaleem28/daybreak --pr 2 --preserve-explicit-batch-quantity
# Use only the printed repair-UUID basename, not a path or a verify-UUID.
npm run verify -- --repo hassaansaleem28/daybreak --pr 2 --run "$REPAIR_RUN"
# Only if a separate, already published candidate exists:
npm run verify -- --repo hassaansaleem28/daybreak --pr 2 --run "$REPAIR_RUN" --candidate "$CANDIDATE_SHA"
```

Open the new private `runs/verify-<uuid>/report.md` and `report.json`. The local draft is text only. The fingerprint covers the original head, importer path and exact replacement; it is **not** a commit. The original remains blocked when the scoped regression is reproduced. Local proposals have no remote evidence. A failed gate or build blocks the proposal. Missing or stale evidence cannot qualify. Even **ELIGIBLE FOR HUMAN REVIEW** is not approval, merge safety or permission to publish. Fixture labels apply to the whole report.

- **Trust and recovery:** Omega `DaybreakVerifyV1` authenticates the run, independently checks contracts, observes remote evidence and reconciles at handoff. Repeat the exact verification command after interruption. Start again at authentication, not after a cached mutable stage. `omega.json`, `contracts.json` and `observations.json` record progress; only complete matching per-side receipts under `.daybreak/verify-*` are reused. Reports are historical snapshots. Never edit or share `.daybreak` or use a checkout writable by others. The local user, code and private receipt store are trusted, not a defense against a compromised account. Run artifacts are bounded, checked for links and compared to a private report/completion digest, reservation, exact policy, provenance, source, lock, runtime and image. The verifier reconstructs the guard and patch; it never applies a diff. Old M4 reports lack the new anchor. Regenerate fixtures after implementation or base branch changes. Unchanged evidence reuses a completed fixture. Live attempt reservations remain spent; do not erase or retry them.
- **One remote topology:** a full lowercase 40-hex SHA at `daybreak/repair-<pr>` in the same repository, with the verified bot head as its only parent. Require the complete recursive trees and modes to match except the exact importer blob. No workflow, test or additional dependency edits. Base, merge base and current main must coincide for eligibility. No synthetic merge. A moved or inaccessible identity invalidates readiness. The read-only GitHub permissions above suffice for local investigation. For remote eligibility also require visibility into applicable branch rules and classic branch protection (Administration **read** for protection). Only a single required `build` from GitHub Actions app 15368 is supported. Unavailable protection, extra required workflows/jobs, incomplete pagination, ambiguous reruns or missing builds cannot certify readiness. GitHub Sonar observations never substitute for the independent gate.
- **Cloud:** inject only `DAYBREAK_SONAR_TOKEN` with Browse access to private project `hassaansaleem28_daybreak`. Expected organization key `hassaansaleem28` must be confirmed. No editor login, automatic `.env` loading, upload or gate configuration. `npm run verify -- main` reads the current main tip twice, shows the independent gate and, when bound, a separate branch-only issue list (rule, filtered path and line, not historical analysis proof). `null` means unavailable, not zero. Compare the SHA with the failed check before investigating [new-code issues](https://sonarcloud.io/project/issues?id=hassaansaleem28_daybreak&branch=main&issueStatuses=OPEN,CONFIRMED&sinceLeakPeriod=true). Main can never clear a candidate.
- **API limits:** GET only at `https://sonarcloud.io`, redirects rejected, 10 seconds per gate or issues query, 256 KiB per response, one page of at most 100 analyses or issues. Match [component](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apicomponents/api_components_show) identity and latest analysis date to a unique full revision in [branch history](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiproject_analyses/api_project_analyses_search), then query [gate by analysisId](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiqualitygates/api_qualitygates_project_status), never project latest. A pass also needs an idle successful [compute queue](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apice/api_ce_component). [Issues](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiissues/api_issues_search) are diagnostic only. Unsupported plans, PR-only analysis, missing revision, denial, pending work and deprecated endpoint removal yield unknown. Real response compatibility is unverified.

Run `DAYBREAK_TEST_DOCKER=yes npm test` for integration and the offline verification SIGKILL/restart test. These are not the qualifying overnight run. Tirion implements Daybreak, Future AGI Omega supervises workflows and checkpoints, SonarQube Cloud supplies independent evidence, and Codex assists planning, review, fixes and verification. No tool owns the maintainer decision.

## Optional Migration Planner

The offline planner uses Omega Echo and deterministic advice. To request live notes independently, add `--live-notes` to a review, with or without `--verify-contracts`. Only after approving the provider, cost and sanitized data transfer, inject `DAYBREAK_API_KEY` via a secret manager, set `DAYBREAK_MODEL` to an available compatible chat model and export `DAYBREAK_ALLOW_LIVE=yes`. For [Groq's compatible endpoint](https://console.groq.com/docs/openai) use `DAYBREAK_BASE_URL=https://api.groq.com/openai/v1`. Do not put keys in arguments, files or recordings.

```sh
npm run github -- review --repo hassaansaleem28/daybreak --pr 2 --verify-contracts --live-notes
```

Only allowlisted dependency, consumer and quantity categories and acceptance booleans are sent, not repo names, code, PR text, IDs, logs, input values or credentials in prompts. One request, no redirects or retry requests, five seconds, 32 KiB response and 1,000 output tokens. Notes are untrusted, schema-checked against evidence references, advisory only and never executed. Plans are regenerated, not reused across modes. `skipped` or `failed` preserves the deterministic review. The compatible path is tested with a local mock, not a paid Groq call. Run `node --test tests/replay.test.ts tests/planner.test.ts` for the offline fixtures and mock.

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
