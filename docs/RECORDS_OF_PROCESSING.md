# Records of processing

Draft in the style of GDPR Article 30. Pending professional review. Not a statement that every regime is met.

Controller: DIEGO ARMANDO SALINAS LUGO, persona física con actividad empresarial (an individual), RFC SALD030630KS5, [[ADDRESS]]. Source of these values: `legal/operator.json`. Contact: [[PRIVACY_EMAIL]]. Officer: [[DPO_OR_PRIVACY_OFFICER]].

| Activity | People | Data | Purpose | Basis | Recipients | Transfer | Retention |
|---|---|---|---|---|---|---|---|
| Account | Adults 18+ who register | Email, password hash, country, locale, app version, platform | Provide the account | Contract | Railway | Where the database is hosted. SCCs/DPA still to sign | Life of the account |
| Health log | The same person | Blood pressure, heart rate, glucose, weight, medications, doses, conditions they enter, allergies, studies, appointments, emergency contacts, limits they confirm | Reminders, diary, summary for their doctor | Consent (health data) | Railway | Same | Life of the account |
| Prescription transcription | Only if they turn AI on | Photo or text they send, stripped of direct identifiers in summaries | Transcription they review before saving | Separate consent | OpenAI (requests sent with `store=False`; abuse-monitoring logs up to 30 days), Railway does not keep the image | US. OpenAI DPA is incorporated in its terms; optional countersigned copy not obtained | Image not stored after reading unless they save the fields |
| Safety and errors | Account holders | Request metadata. Health values are scrubbed from logs and Sentry | Security, incident response | Legitimate interest | Sentry if a DSN is set (none is set as of 2026-12-05); Railway logs (stored in US West) | Sentry US or EU as chosen | Short operational window |
| Consent record | Account holders | Document type, version, hash, action, method, country, IP, user agent, time | Show what was accepted and when | Legal obligation / consent evidence | Railway | Same | Deleted with the account |
| Rights request | Account holders or email requesters | Email, request type, message | Answer access, correction, deletion, objection, restriction, appeal, revocation | Legal obligation | [[PRIVACY_EMAIL]] mailbox | Mail host, once it exists | As long as needed to answer and to keep proof |
| Deletion receipt | Former accounts | Hash of the user id and a timestamp. No email, no health data | Show that a deletion happened | Legal obligation | Railway | Same | Kept after deletion |
| Family sharing | Account holders who invite someone, and the account holders they approve | Owner: the scopes they pick (doses, readings, alerts), invite code hash, expiry. Caregiver: name and email shown masked to the owner. Audit log of invites, approvals, scope changes, views (at most hourly) and removals | Let a trusted person read the owner's diary, read-only | Explicit consent (`share_consent`, versioned) | The approved caregiver account, Railway | Same | Until the owner or caregiver removes access; rows go with either account. Audit rows stay while the owner's account exists |
| Region waitlist | People in a closed country | Email, country, locale. Not health data | Tell them if the country opens | Separate opt-in | Railway | Same | Until they ask to be removed or the country opens |

No sale. No advertising. No automated decision with legal effect. Alerts compare a stored number with a limit the person confirmed.
