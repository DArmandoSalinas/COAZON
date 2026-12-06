# Product roadmap

Ranked after a pass on the current app. Impact is what a person notices. Effort is build time. Risk is privacy or medical-claim exposure.

Anything that needs a new consent, a new processor, or a lawyer stays in the last section and is not built.

## Do next, inside the current rules

| Rank | Item | Impact | Effort | Risk |
|---|---|---|---|---|
| 1 | Welcome line says what the app is: a diary, reminders, and a summary. Done in the copy change next to this note. | Medium | Low | Low. Removes "heart care" wording. |
| 2 | App Store screenshots at 1320×2868 and 1284×2778, ES and EN, with a demo account already past consent and limits. The booted iPhone 17 Pro captures 1206×2622, which is not a required size. | High for review | Medium | Low if the shots show logging, not a clinical judgment. |
| 3 | Empty states on Today, medications, and metrics that name the next action in one sentence. Done 5 Dec (Today and metrics already had a button; medications copy now names the next step). | Medium | Low | Low |
| 4 | Ask for an App Store review only after a person has saved a record and a reminder, using StoreKit. No new data leaves the phone beyond Apple, which is already the store. Done 5 Dec for 1.1 (`services/reviewPrompt.ts`, `expo-store-review`): needs a medication with a reminder and records on 3 different days, never right after an alert, once per version, 120 days apart; device-only state wiped on sign-out. The module loads lazily, so the JS is a no-op on build 8. Ships with the next EAS build. | Medium | Low | Low. Still a new native call, so it needs the EAS build. |
| 5 | Offline queue already exists. Show a quiet "se enviará cuando haya red" when a save is waiting, and clear it on logout (already cleared). Done 5 Dec for doses. | Medium | Low | Low |

| 6 | Glucose and weight first-class: time-of-day contexts, kg/lb, BMI, choose what to track, fixed glucose safety thresholds, report sections. Done 5 Dec (Phase B in LAUNCH_REPORT). | High | Medium | Medium: thresholds wording is checklist item 17. |
| 7 | Family sharing, read-only: owner invites with a one-time code (48 h), approves the person, picks doses / readings / alerts, can change or remove access at any time; activity log; in-app notices only; server kill switch `FAMILY_SHARING_ENABLED`. Done 5 Dec (Phase C in LAUNCH_REPORT). | High | Medium | Medium: needs counsel on the share consent, checklist item 19. |

## Later, still no new processor

| Item | Impact | Effort | Risk |
|---|---|---|---|
| Home-screen widget for the next reminder, with the medication name hidden by the same default as notifications | High | High | Lock-screen text must stay name-free |
| Live Activity for the next dose, same name-hiding rule | Medium | High | Same |
| Siri / App Intents to open "add a reading" | Medium | High | The shortcut must not speak a health value back |
| Refill reminder based on the end date the person already entered | Medium | Medium | Copy stays a reminder, not a supply instruction |
| Running-low notification for the "Avisar cuando queden / Warn when this many left" field. Done 5 Dec for 1.1 (`services/refill.ts`): local only, once per stock level at 10:00, name hidden by the same default as dose reminders, copy says "según tus registros / based on your records". | Medium | Low | Low |
| Onboarding that is three screens: country and consent, limits, first reminder | Medium | Medium | Must not skip the consent checkboxes |

## Needs Diego or counsel — not built

| Item | Why it waits |
|---|---|
| Apple Health read or write for blood pressure and medications | New health permission and a new disclosure. Confirm it does not make the app a device that monitors a condition. |
| Push notices to caregivers | Notices are in-app only. A push would put another person's health event on a lock screen. Decide the wording and opt-in with counsel first. |
| A second PDF path or email-to-doctor | The report share already exists. Sending it ourselves would be a new recipient. |
| EU or UK availability | Out of scope for v1 (Diego, 5 Dec 2026): MX and US only. Needs representatives, restored policy sections and counsel first. |
| Turning Sentry on | Done 2026-12-06: API on, app from 1.1 (allow-list scrubbers, tests). Open: accept the Sentry DPA, turn on "Prevent Storing of IP Addresses", add an auth token as an EAS secret for source maps. |
