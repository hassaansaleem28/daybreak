# Daybreak operator runbook

## Before a shift

Use your own awake, powered, trusted Linux machine. Keep it plugged in, prevent sleep and automatic restarts for the whole window, verify disk space, network and system time, and leave the foreground terminal open. Do not change the checkout, cache, image or credentials mid-run. No daemon, cron, keep-awake service or automatic restart is installed. Closing the terminal may kill the runner.

From the project root use Node 24 (minimum 22.18), `npm ci --ignore-scripts`, `/usr/bin/flock`, Git, a read-authenticated GitHub CLI and the pinned local Docker engine and cached packages described in the [reference](docs/reference.md). Set only the optional dedicated `DAYBREAK_SONAR_TOKEN` via a secret manager for the private independent gate. Browser login does not supply this token. No model keys, live flags or repair authorization are needed.

```sh
npm run shift -- --help
npm run shift -- preflight --repo hassaansaleem28/daybreak
npm run shift -- once --repo hassaansaleem28/daybreak
```

Preflight exercises the exclusive lock, private storage, Git, cache integrity, Docker limits/image, GitHub main and PR reads. It checks token presence, not whether Sonar will authorize a particular analysis. Resolve degraded diagnostics before the real night. Missing Docker means no behavioral pass; an unavailable gate is unknown. A successful command means the poll ran, not that the queue was complete or a dependency was safe.

Omega's `DaybreakShiftV1` coordinates discovery, investigation and handoff. Each investigation runs the existing Impact Analyst, scoped Docker verification, offline planner and Review Agent. This path uses Echo and deterministic policy, not model inference. A review does not require a repair. A prior real repair is only a hint: verification must authenticate it again against matching inputs. Fixture proposals are excluded. No branch creation, comments, approvals or merging.

## Optional direct Cerebras proposal (M7)

A successful model list does not verify inference credit. If a synthetic probe returns HTTP 402, stop before starting an authorized watch. Check [Cerebras Billing](https://inference-docs.cerebras.ai/console/account-billing) for remaining trial credit and expiry. Do not enable billing or auto-retry. A 402 during a real repair consumes the local attempt reservation even if no model output was produced. A separate synthetic probe has no PR reservation.

Skip this section for read-only operation. Offline development, with trusted dependencies installed, local Docker and both cache entries ready:

```sh
npm run typecheck && npm run build
DAYBREAK_TEST_DOCKER=yes npm test
DAYBREAK_TEST_DOCKER=yes node --test tests/cerebras.test.ts tests/m7.test.ts
npm run verify:demo && npm run demo && npm run shift -- rehearsal
git diff --check
npm run repair -- --public-task
```

The last command prints the exact public JSON offline. The following preview reads GitHub and uses isolated replay, **not inference**. Replace placeholders from a fresh review; never pass credentials as flags. The policy requires explicit batch quantities, preserving checkout defaults.

```sh
PR='<approved PR number>'
npm run repair -- --repo hassaansaleem28/daybreak --pr "$PR" --preserve-explicit-batch-quantity
npm run verify -- main
```

Check all three full lowercase revisions and the unchanged event gate. For independent main evidence use `DAYBREAK_SONAR_TOKEN` at sonarcloud.io for `hassaansaleem28_daybreak`. A personal token inherits user permissions: prefer a dedicated account with only project Browse. `verify -- main` checks the exact current revision, not the PR or local draft.

**Only after review and explicit approval for the recorded watch:** verify the account's current free trial, model support, remaining quota, data-use terms and absence of paid billing. Listing a model does not prove free access. Stop if uncertain; never enable billing. Use a scoped secret launcher to inject only `DAYBREAK_CEREBRAS_KEY`, `DAYBREAK_CEREBRAS_MODEL=gpt-oss-120b` and `DAYBREAK_ALLOW_CEREBRAS=yes` for generation. Desktop Secret Service is not inherited; Daybreak does not load it or `.env`. No general planner or Tirion key is needed. Keep the machine awake and follow the continuity instructions below. Use the exact argument order printed by preview:

```sh
HEAD_SHA='<fresh approved head>'
BASE_SHA='<fresh approved PR base>'
MAIN_SHA='<fresh approved main>'
npm run shift -- watch --repo hassaansaleem28/daybreak --duration-minutes 375 --interval-minutes 10 \
  --pr "$PR" --preserve-explicit-batch-quantity --run-cerebras --model gpt-oss-120b \
  --expected-head "$HEAD_SHA" --expected-base "$BASE_SHA" --expected-main "$MAIN_SHA" --max-requests 1
```

This replaces the read-only watch below, not an additional run. The suffix starting at `--pr` also works after `npm run shift -- once --repo hassaansaleem28/daybreak` or `npm run repair -- --repo hassaansaleem28/daybreak`. **Do not use either for a smoke test:** both can consume the only live attempt. No separate connectivity probe. One authorized PR, one head, one request maximum, no provider switching. Selection still rotates; a changed or missing PR is not substituted. The private `.daybreak/shift-<uuid>.budget` binds a recovery key, not permission. An incomplete reservation or timeout needs human inspection, never an automatic retry. Preserve state across restarts. A complete matching receipt can be revalidated and independently verified even without a prior verification report. A standalone repair produces only local evidence; verify its run ID explicitly.

After interruption, stop the scoped launcher and use a clean terminal without provider credentials. Resume only an incomplete shift. Review the journal, missing checks, local diff and independent comparison separately from the smaller review replay:

```sh
npm run shift -- resume --id "$SHIFT_ID"
npm run dashboard -- --shift "$SHIFT_ID"
# After Ctrl+C, recheck the exact local repair if needed:
npm run verify -- --repo hassaansaleem28/daybreak --pr "$PR" --run "$REPAIR_RUN"
npm run dashboard -- --snapshot "$VERIFY_ID"
# After Ctrl+C, clear any manually exported variables in this shell:
unset DAYBREAK_CEREBRAS_KEY DAYBREAK_CEREBRAS_MODEL DAYBREAK_ALLOW_CEREBRAS DAYBREAK_SONAR_TOKEN
```

Do not delete attempts, checkpoints or evidence. No live generation or six-hour continuity is proven by development tests.

## Morning edition

Use the generated basename, never an absolute path. Run one server at a time or add `--port 4174`. Open the printed `http://127.0.0.1:4173/dashboard` address. Keep it on this machine; don't expose or proxy the port. Stop with Ctrl+C.

```sh
npm run dashboard -- --shift "$SHIFT_ID"
npm run dashboard -- --snapshot "$VERIFY_ID"
npm run dashboard:demo
```

The demo explicitly generates an offline synthetic PR and deterministic proposal using real cached Docker contracts **before** listening. For a separate experiment on actual PR inputs, only if choosing the explicit-quantity fixture policy, run `npm run verify -- fixture --repo hassaansaleem28/daybreak --pr 2 --preserve-explicit-batch-quantity`. Use its `verify-…` ID with `--snapshot`. Neither fixture is an autonomous repair or a qualifying shift.

The selected report and recent validated entries are exposed through same-origin GETs. The selector is bounded to 12 entries from a limited directory scan; launch older evidence explicitly. URL fragments preserve selections. A visible running report refreshes every 15 seconds; opening a page never starts a workflow. Read-only is not authentication: other local processes may access the port. Markdown and the local diff view can contain a reconstructed, digest-matched importer edit. Review exports and screenshots for private repository names and identifiers before sharing. Historical snapshots are not reverified by the server.

### 30-second morning review

- **0–10 s:** On the saved read-only poll, select blocked PR #2 in the queue. Point out the partial poll and the two incomplete reviews. Follow Zod through shared validation: checkout allows the default; batch import now accepts a missing quantity.
- **10–20 s:** Open **Evidence**. Compare the expected rejection with the upgrade’s acceptance (6/6 → 5/6). There is no paired proposal. Open **Activity** and inspect a reused receipt.
- **20–30 s:** Explicitly switch to the separately served **fixture snapshot** (use its own `--snapshot` server if outside the recent list). The extended harness shows 16/16 → 14/16 → 16/16. Expand **Full context**. Original **BLOCKED**, proposal **LOCAL ONLY**: not live AI, a published candidate, or an overnight qualification.

## Recovery rehearsal (not qualification)

```sh
npm run shift -- rehearsal
node --test tests/shift-recovery.test.ts
```

The rehearsal performs two real Omega polls against a synthetic local graph, two seconds apart. The reproducible test starts a disposable rehearsal, waits for durable progress, stops the child while checking duplicate exclusion, sends SIGKILL, injects a torn final journal record and resumes. It asserts preserved history, a recorded gap, reused impact, refreshed checks and rejection of a second resume after completion. This test does not kill an unrelated process or touch live reservations.

For a visible manual unplug test use a **separate short** run, never the qualifying shift. Run `node src/shift-cli.ts rehearsal` and interrupt only that Node PID after the waiting checkpoint. In a second terminal inspect the printed directory and resume with:

```sh
npm run shift -- resume --id "$SHIFT_ID"
```

Ctrl+C or SIGTERM requests a graceful stop after in-flight work. A stopped, failed or interrupted ID resumes with its original plan, not new flags. An exclusive kernel lock on `.daybreak` prevents a second runner in the same checkout. No PID deletion or lock-file cleanup is required after a crash. Do not delete receipts or reservations. Keep `.daybreak/` and `runs/` private. Completed shifts cannot be extended. A crash before persistence can repeat computation, but never dispatches a generation step here.

## Later operator action only — uninterrupted attempt

After independent review and explicit scheduling approval, in a fresh terminal:

```sh
npm run shift -- watch --repo hassaansaleem28/daybreak --duration-minutes 375 --interval-minutes 10
```

This is a 6 h 15 min **foreground** window, not a command run during development. Watch supports 1–720 minutes, 1–60 minute intervals and at most 120 planned polls. Polls run serially, sleep after work and back off exponentially up to one hour on failures. A final in-flight poll can finish past the deadline. Discovery scans at most 150 open PRs and rotates up to three distinct bot PRs per cycle. GitHub transports are fresh per phase (100 requests, 120 seconds, 24 MiB each); see the [reference](docs/reference.md) for replay and Sonar limits. The brief presents the latest slice, not all historical PRs. Review earlier handoff IDs in the journal. Closed, changed or inaccessible inputs cannot inherit readiness.

Inspect `runs/shift-<uuid>/`: `manifest.json` (immutable plan), `checkpoint.json` (measured progress), `omega.json` (latest workflow checkpoint), `events-000000.jsonl` and subsequent segments (append-only UTC events; a resume leaves the previous tail untouched), `report.json` and `report.md` (current private handoff). Retain every segment. Real idle waits count toward continuous operation, not as investigations. Monotonic samples reconcile against wall time. Backward jumps, divergence over two seconds, samples delayed over a minute and process restarts break continuity. Unobserved downtime is not credited. Investigate gaps and errors; never add rehearsals or resumed streaks to claim six hours. Neither elapsed time nor a successful exit certifies qualification.

Follow the [event](https://www.wemakedevs.org/hackathons/nightshift) and [rules](https://www.wemakedevs.org/hackathons/nightshift/rules). Record the genuine restart separately. Leave the repository private pending the owner's publication decision. A new main revision requires its own unchanged Cloud gate. The submission video must be at most three minutes and include Tirion, the agents and a real interruption. Submit feedback and the approved open-source repository by Dec 23, 2026, 11:59 PM IST (11:29 PM Pakistan time).

### Opt in to Groq

The repair preview prints two alternative commands. Choose only one. For Groq,
inject DAYBREAK_GROQ_KEY through a secret manager, set DAYBREAK_GROQ_MODEL to
`openai/gpt-oss-120b` and DAYBREAK_ALLOW_GROQ to `yes` only for that process.
Use the exact `--run-groq` command from the preview after checking the revisions,
the explicit batch quantity policy and the cost on your account. The request
contains a fixed synthetic truth table. No repository content goes to Groq.
The reply selects predicates. Daybreak constructs and verifies the change locally.
All live providers share the same first-attempt reservation for each PR head.
There is no automatic fallback. Resume can reuse evidence but cannot authorize a
new request. A verified proposal still requires human review.
