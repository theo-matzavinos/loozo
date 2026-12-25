#!/bin/sh
# Runs one oracle gap check while holding a lock, so an account's checks from different checkouts
# queue instead of competing for the CPU. The check runs in this process and holds the lock until it
# exits. It has a lock of its own, not Origami's gate lock, because a full check can take hours.
set -eu

for argument in "$@"; do
  # A daemon goes on judging after its client is cancelled, when the lock is already free.
  # oracle-gaps reads every one of these spellings as --daemon, even --daemon=false. A value named
  # daemon is refused too, unless it's joined to its option: --out=daemon.
  case "$argument" in
    --daemon | --daemon=* | daemon | daemon=*)
      echo "gaps: --daemon isn't supported, because its work outlives the lock" >&2
      exit 2
      ;;
  esac
done

if ! command -v flock > /dev/null; then
  echo "gaps: needs flock, from util-linux" >&2
  exit 1
fi

# A fixed path: HOME and XDG_RUNTIME_DIR can differ between an account's shells and agents.
lock="/tmp/oracle-gaps-$(id -u).lock"

# pnpm can exit on a signal and leave the check running, so name the process to signal. It's this
# one, because the check replaces it.
echo "gaps: cancel this check with: kill $$" >&2

flock --nonblock "$lock" true || echo "gaps: waiting for another gap check on this machine" >&2

exec flock --no-fork "$lock" oracle-gaps --package . --config vitest.oracle.config.ts --seed 1 "$@"
