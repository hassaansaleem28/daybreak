# Daybreak • What dependency reviewers miss

## How often does this work arrive?

GitHub PR search, per repository, with `is:pr author:app/dependabot created:2026-05-01..2026-05-31`. The [sample](dependabot-may-2026.csv) retains PR links and timestamps. Outcomes below are measured at midnight UTC entering June, using merge and close dates. Reopened PRs can complicate historical reconstruction.

| Repository | Opened in May | Merged by month end | Closed unmerged by month end | Remaining |
|---|---:|---:|---:|---:|
| [Apache Airflow](https://github.com/apache/airflow/pulls?q=is%3Apr+author%3Aapp%2Fdependabot+created%3A2026-05-01..2026-05-31) | 95 | 46 | 40 | 9 |
| [Docker Compose](https://github.com/docker/compose/pulls?q=is%3Apr+author%3Aapp%2Fdependabot+created%3A2026-05-01..2026-05-31) | 13 | 8 | 2 | 3 |
| [GitHub Actions Runner](https://github.com/actions/runner/pulls?q=is%3Apr+author%3Aapp%2Fdependabot+created%3A2026-05-01..2026-05-31) | 13 | 0 | 8 | 5 |
| Total | 121 | 54 | 50 | 17 |

This measures incoming review volume in three selected repositories. A closure can reflect supersession or policy. A merge can later be reverted. Neither outcome establishes a defect rate. The cases below were separately selected by searching merged reverts across years and verifying the original PR author. They illustrate risks and cannot estimate prevalence.

## Five incidents and what to build

### 1. Airflow merged the same problematic upgrade twice

Dependabot raised Chakra UI 3.34.0 to 3.35.0 in [#66225](https://github.com/apache/airflow/pull/66225). That moved Ark UI from 5.34.1 to 5.36.2. Closing a dialog could leave the page ignoring clicks until refresh. [The first revert](https://github.com/apache/airflow/pull/67646) and [follow-up issue](https://github.com/apache/airflow/issues/67647) documented the interaction with conditional unmounting. Dependabot proposed [the same upgrade](https://github.com/apache/airflow/pull/67734) again and maintainers [reverted it again](https://github.com/apache/airflow/pull/67855).

**P0 • Prior reversions.** Match repository, workspace, package and resolved versions against merged PRs and their reverts. Follow linked issues and look for subsequent remediation. Show the prior failure and reproduction steps. Unresolved matches require review. A fixed issue with a passing targeted regression test can clear the warning. A similar title alone is weak evidence.

### 2. Docker Compose silently moved two other packages backwards

[Dependabot #10518](https://github.com/docker/compose/pull/10518/files) proposed an image-spec release candidate. The actual diff downgraded containerd from 1.6.20 to 1.6.19 and BuildKit from 0.11.6 to 0.11.5. [Reviewers](https://github.com/docker/compose/pull/10518#discussion_r1182356438) identified prerelease ordering and compatibility concerns. [Revert #10519](https://github.com/docker/compose/pull/10519) followed.

**P0 • Resolved dependency comparison.** Compare both lockfiles by package and installation path, preserving parallel versions. Distinguish direct changes, indirect changes, additions, removals and downgrades. Trace each affected workspace through shared libraries. Flag unexpected downgrades for review. A package moving paths may be a removal and addition. Do not guess when matching is ambiguous. Implement npm first. The Go incident motivates the check without requiring Go support.

### 3. Airflow ran too few checks on a 44-update PR

[Dependabot #51942](https://github.com/apache/airflow/pull/51942) grouped 44 updates. In the [revert discussion](https://github.com/apache/airflow/pull/52007#issuecomment-2993980130), maintainers reported that only basic static checks had triggered and fuller checks failed. The discussion does not isolate a single culprit.

**P0 • Verification coverage.** Maintain a small reviewed mapping of workspace paths to required tests. Compare it with successful jobs on the candidate SHA. Show missing, skipped, stale and failed jobs separately. For grouped updates, report the unresolved set. Later, test dependency-compatible subsets in isolation and verify the recombined result before attributing a cause.

### 4. GitHub Actions Runner updated only half of a runtime pair

[Dependabot #2745](https://github.com/actions/runner/pull/2745) moved a container base from .NET 6 to 7 while the runner still targeted .NET 6. [Maintainers reverted it](https://github.com/actions/runner/pull/2790). The revert establishes version misalignment. It does not establish a production outage.

**P1 • Runtime compatibility.** For npm, compare package engine requirements against declared Node versions in CI and deployment images. Show the incompatible target and request a coordinated upgrade. Report unknown if the deployed runtime cannot be determined.

### 5. Prometheus saw intermittent Windows failures

The [fsnotify 1.8.0 update](https://github.com/prometheus/prometheus/pull/15300) was [reverted](https://github.com/prometheus/prometheus/pull/15466) after Windows tests intermittently detected leftover goroutines. Maintainers left open whether their own tests mishandled watcher cleanup.

**P1 • Platform and flake evidence.** Compare base and candidate on the same runner type with a bounded repeat count. Preserve failures even after a passing retry. Report counts, environment and uncertainty. Never declare an upstream defect from a single failure.

## Acceptance tests for the overnight demo

Use personal sample code. The cases below are proposed tests, not observed results.

| Input | Required result |
|---|---|
| Minor update changes an indirect validator used by two services | Show both dependency paths and run both service contracts. |
| A prior revert matches the target and its tracking issue remains unresolved | Link the prior PR and issue, request review and do not reapply automatically. |
| An unrelated resolved package goes backwards | Show old and new versions and the affected consumer. Require review. |
| Build and Sonar pass but importer contract is skipped | Mark evidence incomplete. Name the missing check. |
| The same invalid order fails on base and candidate | Label the failure pre-existing. Do not blame the PR or mark it ready. |
| Only the candidate accepts an invalid order | Show the redacted input and both outcomes. Escalate the behavior decision. |
| A repaired candidate changes SHA during verification | Discard stale approvals and rerun affected checks. |
| Process dies after a draft is created but before checkpoint persistence | Reconcile by stable request key and reuse the existing draft. |

**Decision rule.** Block on reproducible regressions or failed mandatory gates. Withhold a recommendation while evidence is missing or stale. Escalate unresolved reversions, unexpected downgrades and behavior changes. Show all applicable reasons. Only recommend review when every required check passes on the current revision and no unresolved risk remains. Merging always belongs to the maintainer.
