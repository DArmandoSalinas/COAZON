# Processors

Draft. Signing the agreements is an owner action. Nothing here is "fully compliant".

| Processor | Role | Data it can receive | Region | Agreement |
|---|---|---|---|---|
| Railway | API hosting and Postgres | Account, health logs, consents, files the product stores | The project region in the Railway dashboard | Sign Railway's DPA. Confirm disk encryption at rest on the Postgres service and write down the date you checked |
| OpenAI | Optional transcription and summaries | Photo or text the person sends. Summaries should not include email, name, or phone | OpenAI API region on the account | Sign the OpenAI DPA. In the API settings, confirm content is not used to train models. The app copy says this is the intended configuration and still needs that check |
| Sentry | Error reports, only if `SENTRY_DSN` is set | Stack traces. Default personal data is off. A scrubber strips measures and images | The Sentry org region | Turn on data scrubbing in the project. Keep `send_default_pii` false |
| Expo / EAS | Builds and, if used, over-the-air updates | Build artifacts, not the health database | Expo | Review Expo's DPA before relying on updates for a native change. This release needs a new build, not an OTA |
| Apple / Google | Push delivery | The notification text. Medication names are hidden by default | The person's device vendor | Covered by the store terms. Do not put health values in the notification body |

## On the device

Tokens live in `expo-secure-store` (Keychain / Android Keystore), not in app files. Account deletion and sign-out clear the token, the cached API responses (AsyncStorage), the offline dose queue, and every scheduled reminder. Account deletion also clears the device-only reminder settings.

Android: `android.allowBackup` is `false` in `mobile/app.json`, so Android backup does not copy app data.

iOS: the config plugin `mobile/plugins/withExcludeFromBackup.js` (listed in `app.json` `plugins`) sets exactly this:

1. `Info.plist`: `RCTAsyncStorageExcludeFromBackup` = `true`. AsyncStorage keeps the health cache and the dose queue in `Library/Application Support/<bundle id>/RCTAsyncLocalStorage_V1` and already excludes that folder by default. The key pins that default.
2. `AppDelegate.swift`, at the start of `application(_:didFinishLaunchingWithOptions:)`, on every launch: `URLResourceValues.isExcludedFromBackup = true` (`NSURLIsExcludedFromBackupKey`) on the app's `Documents`, `Library/Application Support`, and `Library/Caches` directories. The flag on a directory covers everything inside it. It runs on every launch because a restore or device migration can drop it.

This is a native change. It needs a new EAS build (`eas build`), not an OTA update; an `eas update` cannot apply it. The plugin was checked with `npx expo prebuild --platform ios` (generated `AppDelegate.swift` and `Info.plist` contain the change). Re-check after any Expo SDK upgrade, because the plugin finds `didFinishLaunchingWithOptions` by text and fails the prebuild if it cannot.

What it does not cover: the Keychain item from `expo-secure-store` follows Keychain rules, not file backup rules, and data the person shares out of the app (the JSON export, the PDF report) is outside the app's control.

## Owner actions, in order

1. Sign the processor DPAs (OpenAI, Railway, Sentry if used).
2. Create [[PRIVACY_EMAIL]] and put it in the legal pages in place of the placeholder.
3. Register a domain and point `EXPO_PUBLIC_LEGAL_BASE_URL` at it, for example `https://coazon.app/legal/`.
4. Appoint EU and UK representatives before enabling those store regions.
5. Send the legal HTML to a professional. Use LEGAL_REVIEW_CHECKLIST.md.
