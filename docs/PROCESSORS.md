# Processors

Draft. Signing the agreements is an owner action. Nothing here is "fully compliant". The checked-on-2026-12-05 register, with source URLs and what needs a signature, is in [DPA_REGISTER.md](DPA_REGISTER.md).

| Processor | Role | Data it can receive | Region | Agreement |
|---|---|---|---|---|
| Railway | API hosting and Postgres | Account, health logs, consents, files the product stores | US East (Virginia), `us-east4-eqdc4a` (checked 2026-12-05). AES-256 encryption at rest is applied by Railway; nothing to enable | Sign Railway's DPA. Confirm disk encryption at rest on the Postgres service and write down the date you checked |
| OpenAI | Optional transcription and summaries | Photo or text the person sends (emails and phone numbers redacted). Summaries do not include email, name, phone, birth date, allergies, or doctor name | US by default | DPA is incorporated in the OpenAI Services Agreement; a countersigned copy is optional via OpenAI's form. API data is not used for training unless the organization opts in to sharing (confirm no opt-in). Requests send `store=False`. Abuse-monitoring logs are kept up to 30 days; Zero Data Retention needs OpenAI approval |
| Sentry | Error reports. **On since 2026-12-06** for the API (`SENTRY_DSN` on Railway, org `coazon`, project `coazon-api`, US region). The app sends reports only from 1.1 release builds (DSN in `eas.json`, project `coazon-mobile`); build 8 (1.0.0) sends nothing | Allow-list only: error type, code locations in the stack, route template, release (git sha), environment, and for the app coarse device model and iOS version. No request data, headers, URLs, user or account id, breadcrumbs, local variables, exception message text, screenshots, view hierarchy or session replay. Default personal data is off | US (Sentry org region US) | Accept the DPA in Organization Settings > Legal & Compliance (Owner/Billing role). In Sentry project settings turn on "Prevent Storing of IP Addresses" and keep server-side data scrubbing on |
| Vercel | Website coazon.app and the `/legal/*` rewrite | Visitor request logs. No health data | US functions by default | Vercel's DPA applies to Pro and Enterprise plans, not Hobby. Check the team plan |
| ImprovMX | Forwarding of privacy@coazon.app | Sender, subject and body in transit | AWS Paris, plus France and US delivery servers | Countersign ImprovMX's pre-signed DPA |
| Expo / EAS | Builds and, if used, over-the-air updates | Build artifacts, not the health database | Expo | Review Expo's DPA before relying on updates for a native change. This release needs a new build, not an OTA |
| Apple / Google | Push delivery | The notification text. Medication names are hidden by default | The person's device vendor | Covered by the store terms. Do not put health values in the notification body |

## On the device

Tokens live in `expo-secure-store` (Keychain / Android Keystore), not in app files. Account deletion and sign-out clear the token, the cached API responses (AsyncStorage), the offline dose queue, and every scheduled reminder. Account deletion also clears the device-only reminder settings.

Android: `android.allowBackup` is `false` in `mobile/app.json`, so Android backup does not copy app data.

iOS: the config plugin `mobile/plugins/withExcludeFromBackup.js` (listed in `app.json` `plugins`) sets exactly this:

1. `Info.plist`: `RCTAsyncStorageExcludeFromBackup` = `true`. AsyncStorage keeps the health cache and the dose queue in `Library/Application Support/<bundle id>/RCTAsyncLocalStorage_V1` and already excludes that folder by default. The key pins that default.
2. `AppDelegate.swift`, at the start of `application(_:didFinishLaunchingWithOptions:)`, on every launch: `URLResourceValues.isExcludedFromBackup = true` (`NSURLIsExcludedFromBackupKey`) on the app's `Documents`, `Library/Application Support`, and `Library/Caches` directories. The flag on a directory covers everything inside it. It runs on every launch because a restore or device migration can drop it.

This is a native change. It needs a new EAS build (`eas build`), not an OTA update; an `eas update` cannot apply it. The plugin was checked with `npx expo prebuild --platform ios` (generated `AppDelegate.swift` and `Info.plist` contain the change), and a simulator build of that prebuild showed the `com.apple.metadata:com_apple_backup_excludeItem` attribute on all three directories after launch. Re-check after any Expo SDK upgrade, because the plugin finds `didFinishLaunchingWithOptions` by text and fails the prebuild if it cannot.

Keychain (iOS): every `expo-secure-store` value (the sign-in token, language, and reminder settings) goes through `mobile/services/secureStore.ts`, which writes it with `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY` (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`). Such items are readable only while the phone is unlocked and are not restored onto a different phone from an iCloud or computer backup. `expo-secure-store` never sets `kSecAttrSynchronizable`, so these items were never synced through iCloud Keychain; the change closes the backup-restore path. iOS keeps an item's class when only its value changes, so the wrapper deletes before each write, and a one-time migration on first launch re-writes values saved by earlier builds (which used the default `WHEN_UNLOCKED`). Effect for people: restoring a backup onto a new phone asks them to sign in again. This part is JavaScript and ships with an OTA update or a new build. On Android the option is ignored and values stay in the Keystore-backed store.

Photos: the prescription import uses the system photo picker (PHPicker on iOS, Android Photo Picker) and does not request photo-library access, so only the photo the person picks reaches the app. Android blocks `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_*`, and `RECORD_AUDIO` in `app.json` (`android.blockedPermissions`), which needs a new build.

Sentry (state on 2026-12-06): the API sends error events (`SENTRY_DSN` set on Railway; `backend/main.py`, `backend/log_scrub.py`). Events are rebuilt from an allow-list in `before_send`: error type, stack frames (file, function, line), route template (`transaction_style="url"`), release (git sha), environment. Request, headers, cookies, user, breadcrumbs (`max_breadcrumbs=0`), extras, local variables, source context and exception message text are never sent. Traces sample rate 0.05, with request and span descriptions removed. The app (branch `1.1`) initialises Sentry only in release builds and only when `EXPO_PUBLIC_SENTRY_DSN` is present (set in the `preview` and `production` profiles of `eas.json`; the DSN is a public identifier, not a secret). `mobile/services/sentryScrub.ts` rebuilds events from an allow-list (error type, stack frames, release, environment, device model, OS version, a fixed `area` label), with no tracing, no replay, no screenshots, no view hierarchy, no breadcrumbs, no failed-request capture and no user id (`identifyUser` does not call Sentry). Source maps are not uploaded (`SENTRY_DISABLE_AUTO_UPLOAD=true`): that needs a Sentry auth token from the owner as an EAS secret; until then stack frames from the app are minified. Native iOS crashes use the native SDK's own report (stack, OS, device model, no user data; `maxBreadcrumbs=0`). Tests: `backend/tests/test_processor_privacy.py`, `mobile/__tests__/sentryScrub.test.ts`.

Devices: the iOS build is iPhone-only (`ios.supportsTablet: false`). This is a native setting and needs a new EAS build; App Store Connect then no longer asks for iPad screenshots for new builds.

What it does not cover: data the person shares out of the app (the JSON export, the PDF report) is outside the app's control.

## Owner actions, in order

1. Processor DPAs, see DPA_REGISTER.md: Railway (DocuSign form), ImprovMX (countersign), OpenAI (optional countersigned copy; confirm no data-sharing opt-in), Vercel (check plan is Pro), Sentry only if turned on. None is recorded as signed.
2. Create the privacy mailbox. Address chosen: privacy@coazon.app (in `legal/operator.json` and the rendered pages; MX/SPF for ImprovMX forwarding added in Vercel DNS on 2026-12-04). Pending: ImprovMX account and alias to the owner's inbox, then a test email.
3. Domain coazon.app is registered (Vercel, MasdasAI team) and `EXPO_PUBLIC_LEGAL_BASE_URL=https://coazon.app/legal/` is set in `eas.json`. Pending: serve https://coazon.app/legal/ (Vercel rewrite to Railway) before the next EAS build.
4. Launch is Mexico and the United States only. EU and UK stay off; appoint representatives only if those regions are enabled later.
5. Send the legal HTML to a professional. Use LEGAL_REVIEW_CHECKLIST.md.

Photos sent to the AI: the prescription import re-encodes the picked photo to JPEG on the phone (expo-image-manipulator), which drops EXIF, and the API strips metadata again before forwarding (`backend/image_meta.py`: EXIF/GPS, XMP, IPTC, comments in JPEG, PNG, WebP; Exif/XMP items inside HEIC). Files that are not JPEG, PNG, WebP, or HEIC are not forwarded. The image is not stored by COAZON.

Sessions: sign-in creates a row in `auth_sessions` (random id, SHA-256 of the refresh token, times, revocation reason; no device or location data). Access tokens last 30 minutes; refresh tokens rotate. Sign-out, a password change (other devices), and account deletion revoke sessions. Sign-in failures are counted per account **and** IP in `login_guards`, with hashed email and IP, and old rows are cleaned up after a day.
