---
name: verify
description: Verify packing, searching, local and relayed D30 printing, invites and access control in Box with the web export and a local Worker.
---

# Verify Box

Run serially from the root in a fresh macOS zsh with Swift. Use Node 26, the pinned pnpm with dependencies cached and Playwright's installed Chromium shell. Never run deploy or remote migration commands. No devices or credentials.

## Launch

Build a private copy. Set `VERIFY_EVIDENCE` to an existing parent directory outside the checkout or leave it unset. Each launch gets a new directory. The native tests start their own Worker and fake issuer on ephemeral loopback ports. They apply local migrations to fresh D1, use temporary R2, seed Alice as owner and disable external AI. Each invocation owns its servers and closes them when it ends.

```sh
REPO=$PWD CHECKED= BOX_PRINT= EVIDENCE=
EVIDENCE=$(mktemp -d "${VERIFY_EVIDENCE:-${TMPDIR:-/tmp}}/box.XXXXXXXX") && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || EVIDENCE=
RUN=$(mktemp -d) && RUN=$(cd "$RUN" && pwd -P) || RUN=
printf 'RUN=%q REPO=%q EVIDENCE=%q\n' "$RUN" "$REPO" "$EVIDENCE"
BROWSERS=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}
STORE=$(pnpm store path)
box_iso() {
  [ -n "$RUN" ] && (cd "$RUN/app" && env -i PATH="$PATH" HOME="$RUN/home" TMPDIR="$RUN/tmp" PLAYWRIGHT_BROWSERS_PATH="$BROWSERS" PNPM_CONFIG_STORE_DIR="${STORE%/*}" HUSKY=0 CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 WRANGLER_SEND_METRICS=false CLOUDFLARE_TELEMETRY_DISABLED=1 "$@" </dev/null)
}
box_files() { (set -o pipefail; cd "${REPO:?}" && git -c core.quotePath=false ls-files -co --exclude-standard | grep -vE '(^|/)(\.env|\.dev\.vars)|^\.claude/skills/verify$' | sort -u); }
box_launch() {
  [ -n "$RUN" ] && [ -n "$EVIDENCE" ] && [ -n "$STORE" ] && [ -f apps/worker/test/local-server.mjs ] || return 1
  echo "$RUN" > "$RUN/.verify-run" && mkdir -p "$RUN"/{home,tmp,app} "$EVIDENCE" &&
    box_files > "$RUN/files" && tar -cf "$RUN/src.tar" -T "$RUN/files" && tar -xf "$RUN/src.tar" -C "$RUN/app" &&
    box_iso pnpm install --offline --frozen-lockfile > "$EVIDENCE/install.log" 2>&1 &&
    box_iso pnpm build:web > "$EVIDENCE/build.log" 2>&1 && touch "$RUN/built" && tail -1 "$EVIDENCE/build.log"
}
box_launch
```

## Doctor

Expect versions and `ready` after Chromium launches and Swift loads Core Image. After any edit clean up and relaunch. Each journey checks again before starting a server.

```sh
box_doctor() {
  CHECKED=
  [ -f "${RUN:?}/built" ] && [ -s "$RUN/app/apps/app/dist/index.html" ] &&
    box_files | cmp - "$RUN/files" &&
    (cd "$REPO" && while IFS= read -r file; do [ -f "$file" ] && [ "$file" -ot "$RUN/built" ] && cmp -s "$file" "$RUN/app/$file" || { echo "Stale $file"; exit 1; }; done < "$RUN/files") &&
    box_iso node -v && box_iso pnpm -v && box_iso pnpm --filter @box/worker exec playwright --version &&
    box_iso pnpm --filter @box/worker exec node --input-type=module -e 'import { chromium } from "@playwright/test"; const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] }); await browser.close()' &&
    box_iso swift -e 'import CoreImage' &&
    CHECKED=$RUN && echo ready
}
box_drive() {
  local out
  [ -n "$CHECKED" ] && box_doctor && out=$(mktemp -d "${EVIDENCE:?}/$1.XXXXXXXX") && echo "$out" &&
    box_iso env BX_SCREENSHOTS=1 pnpm --filter @box/worker exec playwright test --output="$out/results" --trace=on -g "$2" > "$out/run.log" 2>&1 &&
    cat "$out/run.log" && grep -q '1 passed' "$out/run.log" || return 1
  if [ "$1" = printing ]; then BOX_PRINT=$out; fi
}
box_doctor
```

## Drive and evidence

Run [every feature](features/README.md). Inspect the traces, screenshots and logs in `$EVIDENCE`. Stop on any failed assertion. Treat traces as private because they include local cookies.

## Clean up

Wait for the foreground test to exit. Its fixture stops the child process group it spawned. Cleanup never signals a PID from the shell. Paste the printed assignments first in a fresh shell. If a process remains, inspect it before retrying. Never kill by name or port.

```sh
box_cleanup() {
  [ -n "$RUN" ] && [ "$(cat "$RUN/.verify-run")" = "$RUN" ] && [ -d "$EVIDENCE" ] || return 1
  local procs dirs
  procs=$(ps -axww -o pid=,command=) && dirs=$(lsof -a -u "$(id -u)" -d cwd -Fpn) || return 1
  printf '%s\n' "$procs" | awk -v me=$$ '$1 == me { seen=1 } END { exit seen != 1 }' || return 1
  [[ "$dirs" != *"n$RUN"$'\n'* ]] && [[ "$dirs" = *"p$$"$'\n'* ]] && [[ "$dirs" != *"n$RUN/"* ]] && [[ "$procs" != *"$RUN/"* ]] || return 1
  CHECKED=; rm -rf "${RUN:?}" && [ -d "$EVIDENCE" ] && echo "evidence $EVIDENCE"
}
box_cleanup
```

## Report

Give the commit, steps, UI messages, status codes, byte counts and evidence paths. State that sign-in, AI and Bluetooth were simulated. Native builds, hardware, Safari and live services remain unverified.
