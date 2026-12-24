# Box app (Expo)

- Expo ships breaking changes every SDK release, so do not trust your training data. Before using an Expo, EAS or React Native API, read the major version of `expo` in `package.json` and fetch `https://docs.expo.dev/versions/v<major>.0.0/`. For anything else start from https://docs.expo.dev/llms.txt.
- Add packages with `npx expo install <package>`, never pnpm directly. Prefer Expo modules. After adding native code, the app needs a development build, not Expo Go.
- `ios/` and `android/` are generated. Never create or edit them; configure native behavior in `app.json` and config plugins.
- Every file in `src/app/` is a screen. Keep other code outside it.
- `printer.ts`, `auth.ts` and `label-preview.tsx` each have a `.web` twin with the same exports. Nothing checks one against the other, so change them together.
- Types shared with the Worker live in `packages/api`. Change a response shape there.
- Fix lint errors in the code. Switch a rule off only in `/oxlint.config.mts`, with the reason next to it; an inline `oxlint-disable` needs a `-- reason` too.
- Narrow nulls once at a boundary and pass non-null props down. No `any`, no non-null assertions.
- Box doesn't use EAS. Never sign a build with EAS credentials or a new keystore: Android updates an installed app only from an APK signed with the same key, and only the Release workflow signs releases.
- Run `pnpm check:ci` from the repo root before declaring any task done.
