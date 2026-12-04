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

Tokens live in `expo-secure-store`. Android `allowBackup` is false, so Android backup does not copy app data. iOS can still include the app container in an encrypted iCloud backup. There is no config plugin yet that sets `NSURLIsExcludedFromBackupKey` on the documents directory. The health cache is AsyncStorage. If an iCloud backup of those logs is unacceptable, that exclusion is still to build.

## Owner actions, in order

1. Sign the processor DPAs (OpenAI, Railway, Sentry if used).
2. Create [[PRIVACY_EMAIL]] and put it in the legal pages in place of the placeholder.
3. Register a domain and point `EXPO_PUBLIC_LEGAL_BASE_URL` at it, for example `https://coazon.app/legal/`.
4. Appoint EU and UK representatives before enabling those store regions.
5. Send the legal HTML to a professional. Use LEGAL_REVIEW_CHECKLIST.md.
