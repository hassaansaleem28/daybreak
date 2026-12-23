# BLOCKED — Daybreak

importer accepted an order it previously rejected: {"sku":"[redacted]"}.

**Next:** Ask the importer owner whether the previous behavior must be preserved before changing validation.

Local npm snapshots and contracts; offline Omega Echo (deterministic notes); no GitHub PR. History and Sonar unknown.

- importer: regression
- Sonar: unknown
- importer: failed
- Prior reversions: unknown
- Behavior policy requires a human decision

## Resolved impact
- zod: 3.25.76 → 4.6.7 (changed)
  - sample/orders → sample/validation → node_modules/zod
  - sample/importer → sample/validation → node_modules/zod
  - sample/validation → node_modules/zod

Base: 74393cb5e9d1458926134dfbbf497c3b4ba7832339a575a3de127cc951c7f7f1

Candidate: be951575bf615ad6426cdc08917c6517c3384238386ff192826e7c9da0f6d4f3

| Check | Base | Candidate |
|---|---|---|
| build | passed | passed |
| Sonar | unknown | unknown |
| orders | passed | passed |
| importer | passed | failed |

- importer regression: `{"sku":"[redacted]"}` expected accepted=false, observed accepted=true

See report.json for every assertion and events.jsonl for recovery. Maintainers alone decide whether to merge.
