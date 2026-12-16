This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
pnpm lint                   # lint the app with the workspace Oxlint config
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run `pnpm check` from the repo root (lint, format, typecheck and tests for every package) before declaring any task done.

## Code style

- Lint errors are fixed in the code. A rule is switched off only in `/oxlint.config.mts`, with the reason next to it; an inline `oxlint-disable` needs a `-- reason` too.
- Prevent nulls and trust the types: narrow once at a boundary and pass non-null props down, rather than re-checking with `?.`, `??` or `!` further in. No `any`, no non-null assertions.
- Types shared with the Worker live in `packages/api`. Change a response shape there, and the typecheck shows both sides.
- `printer.ts`, `auth.ts` and `label-preview.tsx` each have a `.web` twin with the same exports. Nothing checks one against the other, so change them together.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Builds and signing

Box doesn't use EAS. `/.github/workflows/android.yml` builds the APK in GitHub Actions, and `/.github/workflows/release.yml` re-signs it with Box's production key before attaching it to a release. Android updates an installed app only from an APK signed with the same key.

- Never sign a build with EAS credentials or a new keystore. Only the Release workflow signs releases.
- Local and CI builds use the public debug key, so Android won't install one over a release, or a release over one. Uninstall the other build first, which clears the phone's sign-in and its saved printer, label style and house, or test on another device or an emulator.

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
