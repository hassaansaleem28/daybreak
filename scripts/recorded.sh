#!/bin/sh
# Review a published run without mixing it with local evidence or live credentials.
set -eu
umask 077
root=$(pwd -P)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/dashboard" "$work/sample/importer"
cp -R runs/night-shift/recorded "$work/runs"
chmod -R go-rwx "$work/runs"
cp -R dashboard/app "$work/dashboard/app"
cp sample/importer/index.ts "$work/sample/importer/"
cd "$work"
node "$root/src/dashboard/server.ts" --shift shift-911d6bc1-6a24-4496-b124-a0699704262d "$@"
