#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_CHECKOUTS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)/backend/checkouts"
CHECKOUTS_DIR="${CHECKOUTS_DIR:-$DEFAULT_CHECKOUTS_DIR}"
LOCK_FILE="${LOCK_FILE:-/tmp/bilara-git-gc.lock}"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Another git gc run is already in progress; skipping."
  exit 0
fi

for name in unpublished published; do
  repo="${CHECKOUTS_DIR}/${name}"
  if [ ! -d "${repo}/.git" ]; then
    echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Skip missing repo: ${repo}"
    continue
  fi

  echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Maintenance start: ${name}"

  # Remove stale libgit2 temporary pack files older than 48 hours.
  find "${repo}/.git/objects/pack" -maxdepth 1 -type f -name 'pack_git2_*' -mtime +1 -print -delete || true

  # Use git gc --auto (never --prune=now) so Git keeps its default 2-week grace
  # period and stays safe alongside live commit/pr worker writes.
  git -C "${repo}" \
    -c gc.auto=2500 \
    -c gc.autoPackLimit=10 \
    -c pack.threads=1 \
    -c pack.windowMemory=256m \
    -c pack.deltaCacheSize=128m \
    -c core.packedGitWindowSize=64m \
    -c core.packedGitLimit=256m \
    gc --auto

  echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Maintenance done: ${name} ($(du -sh "${repo}/.git" | awk '{print $1}'))"
done
