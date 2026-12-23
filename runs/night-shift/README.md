# Night Shift evidence

The [December 23 morning report](recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/report.md) and [original event journal](recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/events-000000.jsonl) cover one uninterrupted GitHub read-only run. The runner used [6cc510c](https://github.com/hassaansaleem28/daybreak/commit/6cc510ce79b68bbd97b504992e2a6a2e7d594215). The redesigned viewer was built later.

| Measurement | Recorded value |
| --- | --- |
| Start and finish (UTC) | 2026-12-23 04:40:26 to 10:55:26 |
| Measured continuous time | 22,500,077 ms (6 hours 15 minutes) |
| Continuity gaps | 0 |
| Discovery cycles | 29 |
| Journal entries | 672 |
| New model calls during this shift | 0 |

The runner revisited open PRs, rotating up to three per poll. Polls include idle time and backoff. One discovery failed. The remaining 28 were bounded, so a poll does not represent the entire repository. The final handoff blocked PR #2 and left PRs #3 and #4 incomplete.

## Trace the result

1. Read the [plan](recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/manifest.json), [completion checkpoint](recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/checkpoint.json) and [full shift report](recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/report.json). The viewer uses the three final review reports and the final verification. Older event references identify historical work and may have no bundled report.
2. Compare the [original Groq verification on December 22](first-repair/report.md) with the [December 23 recheck](recorded/verify-aae4315a-c022-4b16-9361-3874f255eb80/report.md). The earlier shift stopped short. Its time contributes nothing to the six-hour result. The later run rechecked the same [local guard](recorded/verify-aae4315a-c022-4b16-9361-3874f255eb80/proposal.diff) without another model request.
3. Inspect the separate [offline recovery journal](recovery/events.jsonl) and [verdict](recovery/report.md). Find the resume, reused impact step and reconciled verification. The crash test is separate from the uninterrupted run.

The journals and JSON reports are original copies. The two verification Markdown reports have trailing spaces trimmed. The historical main gate belongs to the observed revision. It does not certify today's main or the proposed patch. The dashboard reads isolated copies of the recorded files. It cannot reuse the public files to authorize a repair.

## Verify the archive

From this directory, run `sha256sum -c SHA256SUMS` on Linux to check the published copies. From the repository root, run `npm run dashboard:recorded` after installing the root dependencies. See the [project guide](../../README.md) for reproduction steps.
