# DPIA draft

Pending professional review. This is a working risk note, not a finished assessment.

## What is being assessed

Processing of health data that adults type in, optional transcription of a prescription photo, and alerts that compare a reading with a limit the person confirmed.

## Why it needs a closer look

The data is in the strictest category in the regions we care about. A wrong alert, a leaked log, or copy that sounds like a clinical instruction can harm someone.

## Risks and what the build does about them

| Risk | What we built | What is still open |
|---|---|---|
| Someone thinks the app is making a clinical judgment | Factual alert text, claims scan, disclaimers, Health & Fitness category | Counsel review of the wording |
| A reading is judged against a threshold the person never accepted | Alarms stay silent until they confirm limits | They might confirm the reference numbers without talking to their doctor. The screen says to confirm with their doctor |
| An alert never arrives | Copy says alerts can fail (no signal, notifications off, battery saver) and tells them to call the local number | No guarantee of delivery. That is stated, not solved |
| Health values land in logs or crash reports | Log filter and Sentry `before_send`. `send_default_pii` stays off | Confirm the Railway log drain does not store request bodies |
| A prescription photo is kept or used to train a model | Image is not written to the database. AI is off until a separate consent | Confirm no data-sharing opt-in in the OpenAI organization (training is off by default), optionally get a countersigned DPA. Requests send `store=False` |
| Consent is a bare checkbox | Separate highlighted checkbox plus the account password, version, hash, time, IP | The July 2026 SABG FAN ID decision treated a website checkbox as weak evidence of express written consent. Counsel must say whether password plus the stored record is enough |
| Data leaves the country | Processor list and a transfer note | Railway DocuSign DPA and ImprovMX countersignature still to sign (DPA_REGISTER.md). Launch is Mexico and the US only. Quebec transfer assessment before treating that as settled |
| EU/UK users with no representative | Registration stays closed until the env vars are set | Appoint the representatives |
| A breach | Playbook in INCIDENT_RESPONSE.md | Name the people who will actually send the notices |
| Family sharing reaches the wrong person or more than intended | Off until the owner creates an invite. Code is one-time, expires in 48 h, stored only as a hash, and accepting it is rate limited. Owner must approve the person (name and masked email shown) before any data flows. Scopes are granular and read-only; widening needs consent again. Either side can end it at once. Audit log the owner can read. Medication names stay hidden if the owner hides them. Server switch `FAMILY_SHARING_ENABLED` | Counsel on the share consent (checklist 19). Notices are in-app only, by design |
| Health logs copied into a cloud backup | Android `allowBackup` is false. Tokens are in SecureStore | iOS backup exclusion of the cache directory is not set |

## Outcome of this draft

Proceed with the controls above for a logging tool, and do not open EU/UK or describe the product as a medical device, until the open items are closed with a professional.
