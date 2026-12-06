# App Privacy labels: exact answers for App Store Connect

DRAFT: implemented to best practice; pending professional legal review.

The App Store Connect API (and EAS Metadata) cannot set App Privacy. Enter these in the web UI: App Store Connect → COAZON → **App Privacy** → Get Started / Edit. Privacy Policy URL: `https://coazon.app/legal/privacy`. Derived from the code as of commit af0d63f (backend `models.py`, `main.py`, `log_scrub.py`; mobile `services/observability.ts`, `notifications.ts`, `package.json`). Re-check if any SDK or field is added.

## Step 1: "Do you or your third-party partners collect data from this app?"

**Yes, we collect data.**

## Step 2: Data types to select

| Apple category → data type | Where it comes from in the code | Linked to the user's identity? | Used to track? | Purpose (select only this) |
|---|---|---|---|---|
| Contact Info → **Email Address** | `users.email` (sign-up, login, privacy requests) | Yes | No | App Functionality |
| Contact Info → **Name** | `users.full_name` (profile), names of the people they add as emergency contacts or invite | Yes | No | App Functionality |
| Contact Info → **Phone Number** | `emergency_contacts.phone` (entered by the user for an emergency contact) | Yes | No | App Functionality |
| Health & Fitness → **Health** | blood pressure, heart rate, glucose, weight, medications and doses, conditions, allergies, limits, studies, appointments | Yes | No | App Functionality |
| Health & Fitness → **Fitness** | **Do not select.** No activity or exercise data | n/a | n/a | n/a |
| Sensitive Info → **Sensitive Info** | **Do not select** (no race, religion, etc.). Smoking status and sex are inside the profile and covered by Health | n/a | n/a | n/a |
| User Content → **Photos or Videos** | photo of a prescription or a medicine box (1.1), sent for transcription only if the user turns AI on. The image itself is never stored: only the fields the user reviews and confirms are saved | Yes | No | App Functionality |
| User Content → **Other User Content** | free-text notes on readings, doses, appointments, studies; 1.1 dose notes (fixed tags such as dizziness plus optional text, `dose_notes`); family sharing invites and approvals | Yes | No | App Functionality |
| Identifiers → **User ID** | internal account id and session id (`auth_sessions`) | Yes | No | App Functionality |
| Other Data → **Other Data Types** | IP address and user-agent stored with each consent record as proof of consent (`consent_records.ip`, `user_agent`), and rate-limit counters | Yes | No | App Functionality (account security and proof of consent) |

Select **no** for: Financial Info, Location (country is typed by the user, never read from the device or IP), Contacts (the address book is never read), Browsing History, Search History, Purchases, Usage Data (no analytics SDK), Diagnostics (see below), Device ID (no IDFA, no push token; reminders are local notifications), Audio, Gameplay content, Customer Support (support is by email outside the app).

## Step 3: For every selected type, the three follow-ups

1. **Is it linked to the user's identity?** Yes.
2. **Is it used for tracking?** No.
3. **Purposes:** App Functionality only. Do not tick Analytics, Product Personalization, Developer's Advertising, Third-Party Advertising or Other Purposes.

## Diagnostics

**Build 8 (1.0.0): answer No** for Crash Data, Performance Data and Other Diagnostic Data. Build 8 has no Sentry DSN, so the app sends nothing to Sentry. **From 1.1, before submitting 1.1:** the app sends crash reports to Sentry (release builds only). Answer **Yes** for Diagnostics → **Crash Data** → **not linked to the user** (no account id, no IP stored, no device identifier attached) → **not used for tracking** → purpose **App Functionality**. Do not select Performance Data (tracing is off in the app) or Other Diagnostic Data. Keep "Prevent Storing of IP Addresses" on in the Sentry project; if it is ever off, the IP address makes the data linkable and this answer must change. Update the published privacy policy with the 1.1 changes in `legal/drafts/1.1-privacy-changes.md` first.

## Tracking

**Tracking: No.** No ads, no data broker, no sharing for advertising. This matches `NSPrivacyTracking: false` and an empty tracking-domains list in `app.json`. Data goes only to processors: Railway (hosting and database), OpenAI (only if the user turns AI on and sends text or a photo), Expo/EAS Updates (app update checks, not linked to the user). Apple does not ask processors to be listed.

## 1.1 changes (branch `1.1`, not in build 8)

No new Apple data type is needed. Dose notes are health information the user types (already covered by Health and Other User Content). Medication-name suggestions come from a list bundled inside the app (RxNorm and the Mexican Compendio Nacional de Insumos), so typing a name sends nothing anywhere. The package photo follows the same path as the prescription photo. Dose notes are excluded from the AI summary payload and are not shown to family or caregivers.

## Review-time consistency checks

- `app.json` privacy manifest declares UserDefaults, FileTimestamp, SystemBootTime and DiskSpace API reasons only, no collected-data types: consistent with the above because collection happens on the server.
- The in-app privacy screen, `docs/STORE_COMPLIANCE.md` and the privacy policy say the same: health data is collected, linked, not sold, not used for tracking.
- Sections "Name" and "Phone Number" include third parties' details that the user types in; they are listed to be conservative.

Legal review: counsel should confirm whether IP and user-agent need a separate label type and whether emergency contacts count as "Contacts".
