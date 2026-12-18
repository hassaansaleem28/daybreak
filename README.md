# Daybreak

Daybreak aims to help maintainers review Dependabot upgrades overnight. The planned Omega agents will trace dependency changes across services, look for earlier reversions and check whether tests exercised the affected behavior. Maintainers keep the merge decision.

## Current status

This initial commit contains the Omega dependencies and [research on five real upgrade incidents](research/dependabot.md). The review workflow is under development.

## Local setup

Use Node.js 22.18 or newer and npm. From the repository root, install the locked packages and check the dependency tree.

```sh
npm ci
npm ls --depth=0
```

Keep provider credentials and local Omega state outside version control.

## Development

Built for WeMakeDevs Night Shift. Tirion is the planned primary coding agent. Codex assisted with research, planning and repository setup.

[MIT license](LICENSE)
