# Processor agreements (DPA) register

Draft. Checked on 2026-12-05 against each provider's own public pages (URLs below). Launch scope: Mexico and the United States only. Nothing in this file is signed, and nothing here is "fully compliant". Professional legal review is still pending (`LEGAL_REVIEW_CHECKLIST.md` item 11).

**Status key.** *Verified* = read on the provider's page or in COAZON's own repo/Railway project on the date above. *Needs Diego* = only the account owner can do it (login, signature, or a setting inside the provider's dashboard). *Signed* stays blank until Diego records a date.

## Register

| Processor | What it receives | DPA mechanism (verified) | Signed by Diego | Data region (verified) | Action for Diego | Login needed |
|---|---|---|---|---|---|---|
| OpenAI (API, optional AI features) | Prescription photo (metadata stripped), free-text questions and logging phrases (emails and phone numbers redacted), report summary without name, email, phone, birth date, allergies, or doctor name. Key `OPENAI_API_KEY` is set on Railway. | The DPA "supplements, and is incorporated into" the OpenAI Services Agreement, and the page also offers an "Execute Data Processing Agreement" form for a countersigned copy. https://openai.com/policies/data-processing-addendum/ (form: https://ironcladapp.com/public-launch/63ffefa2bed6885f4536d0fe, PDF: https://cdn.openai.com/pdf/openai-data-processing-addendum.pdf) | ☐ date: ______ | US by default. Data residency controls exist for eligible customers: https://platform.openai.com/docs/guides/your-data | Optional: submit the Ironclad form to get a countersigned copy for the records. Confirm the API organization is the one that owns the production key. | Form: no (public Ironclad link, asks for company details). Dashboard check: yes |
| Railway (API and Postgres) | Everything the product stores: accounts, health logs, consents. | Needs a signature. DPA §14: complete the DocuSign form; binding on Railway's execution. https://railway.com/legal/dpa (form: https://powerforms.docusign.net/0c38a448-eda3-4139-99d6-f9c0eef94154?env=na4&acct=c0c04fce-9579-4f79-b028-7a946a40077d&accountId=c0c04fce-9579-4f79-b028-7a946a40077d) | ☐ date: ______ | **US East (Virginia), `us-east4-eqdc4a`**, read from the linked `coazon` project's deployment manifest on 2026-12-05. Volumes and backups stay in the deploy region. Application, deploy, build and HTTP logs are stored in US West for every region (https://station.railway.com/questions/us-east-data-residency-physical-locatio-5c46a1d1). | Complete and submit the DocuSign form with the operator details from `legal/operator.json`; save the countersigned copy and write the date above. | DocuSign form: no Railway login (needs legal name, address, signer). Railway account to check settings: yes |
| Sentry (errors) | **Nothing today.** `SENTRY_DSN` is not set on Railway (variable names listed on 2026-12-05) and the app has no DSN, so no event is sent. | Self-serve: Organization Settings > Legal & Compliance > accept the DPA (Owner or Billing role only). A DocuSign copy is also offered. https://docs.sentry.io/security-legal-pii/security/terms/ and https://www.sentry.help/en/articles/13965008-how-do-i-sign-your-data-processing-addendum . The DPA text says it binds the party that "electronically accepts" it: https://sentry.io/legal/dpa/ | n/a until Sentry is turned on | US (Iowa) or EU (Frankfurt), chosen when the organization is created and not changeable afterwards. https://docs.sentry.io/organization/data-storage-location/ | Only if Sentry is turned on: create the org with region US, accept the DPA in Legal & Compliance, keep server-side scrubbing on (default: https://docs.sentry.io/security-legal-pii/scrubbing/server-side-scrubbing/), then set `SENTRY_DSN`. | Yes (Owner or Billing) |
| Vercel (website coazon.app) | Visitor requests to the marketing site and the `/legal/*` rewrite (IP address, user agent, URL). No health data. The site has no accounts or forms. | Vercel's Terms incorporate the DPA by reference (https://vercel.com/legal/terms §11.1). The DPA says it applies "for Customers who are on Enterprise and Pro plans" and is binding on entering the Agreement, with no signature: https://vercel.com/legal/dpa . **It does not cover the Hobby plan.** | No signature exists. Plan of the MasdasAI team could not be read through the connector (no plan field). | Functions default to the US; Vercel may transfer data anywhere it operates: https://vercel.com/docs/security/compliance | Open Vercel > MasdasAI > Settings > Billing and check the plan. If it is Hobby, either upgrade to Pro (DPA then applies) or accept that no processor contract is in force for visitor logs. Hobby is also limited to personal, non-commercial use under the Terms (§4). | Yes |
| ImprovMX (privacy@coazon.app forwarding) | Emails sent to privacy@ and the catch-all: sender address, subject, body in transit, until delivered. Replies written by Diego go out from his Gmail, not through ImprovMX. May include health details if a user writes them. | Needs a countersignature: ImprovMX offers a DPA "pre-signed by us" that the customer downloads and countersigns. https://improvmx.com/transparency/gdpr-compliance/ . (The page at https://improvmx.com/dpa/ returns 404; use the link inside the GDPR page.) | ☐ date: ______ | Inbound mail is received in AWS Paris and deleted after delivery; delivery infrastructure in France (Scaleway) and the US (PhoenixNAP, Servers.com). Delivery logs (date, sender, subject, alias) kept 7 days. https://improvmx.com/transparency/what-do-we-log/ and https://improvmx.com/transparency/privacy-policy/ | Download the DPA from the GDPR page, countersign, store it. Tell users in the privacy notice not to send health details to privacy@. | Probably yes (link is in the ImprovMX/GDPR page; sign-in not confirmed) |

## OpenAI settings (verified, official docs)

- **Training.** "Data sent to the OpenAI API is not used to train or improve OpenAI models (unless you explicitly opt in to share data with us)", since 1 March 2023. https://platform.openai.com/docs/guides/your-data and https://openai.com/enterprise-privacy/ . There is no dashboard switch to turn on; the thing to avoid is opting in to data sharing. Diego should confirm no sharing opt-in exists in the API organization's data controls.
- **Retention.** Abuse-monitoring logs are kept up to 30 days by default. `/v1/chat/completions` stores no application state by default. COAZON also sends `store=False` on every request (since this commit).
- **Zero Data Retention (ZDR) / Modified Abuse Monitoring.** Both need prior approval by OpenAI sales and extra requirements; they are not self-serve. `/v1/chat/completions` is ZDR-eligible. With ZDR, `store` is always treated as false. ZDR is optional for launch and the privacy notice must not claim it unless approved.
- **Health data.** A HIPAA BAA is available on request (https://openai.com/enterprise-privacy/). COAZON is a consumer app, not a covered entity; whether a BAA is needed is a legal-review question.
- **Encryption.** AES-256 at rest, TLS 1.2+ in transit (same page).

## Railway settings (verified, official docs)

- **Encryption at rest.** "All data stored on Railway is encrypted at rest with AES-256 in every region", including volumes, volume backups, point-in-time recovery archives and environment variables; Railway manages the keys, there is no customer-managed key and no toggle. https://docs.railway.com/enterprise/security . Railway support gave written confirmation for Postgres volumes: https://station.railway.com/questions/encryption-at-rest-for-postgres-volumes-b861a997 . Diego's "confirm encryption at rest is on" item is therefore informational: nothing to enable. Trust Center: trust.railway.com (SOC 3 public).
- **Postgres.** Template image `ghcr.io/railwayapp-templates/postgres-ssl:18` (read from the project on 2026-12-05).
- **Region.** US East (Virginia) for both services. Region choice is a product setting, not a contractual residency commitment (Railway support, URL above).
- **Backups.** Volume backups are manual or scheduled; the in-database snapshot from the 2026-12-05 release is still in the database (see `LAUNCH_REPORT.md`).

## Sentry settings (verified, official docs; not active today)

- Server-side data scrubbing is on by default and covers passwords, tokens, keys, and card-like numbers; health values are not covered by it, so COAZON scrubs them in the app first. https://docs.sentry.io/security-legal-pii/scrubbing/server-side-scrubbing/
- Region is fixed at org creation (US Iowa / EU Frankfurt). https://docs.sentry.io/organization/data-storage-location/
- In code (`backend/main.py`, `backend/log_scrub.py`): `send_default_pii=False`, `include_local_variables=False`, `max_request_body_size="never"`, `before_send` removes request and user and scrubs messages, exception text, breadcrumbs and extra, `before_send_transaction` removes request and user. Init options were checked against sentry-sdk 2.77.

## Code findings (2026-12-05)

| Finding | Result |
|---|---|
| OpenAI requests carry no name, email or phone | Summary payload goes through `strip_identifiers` (drops email, full_name, name, phone, birth_date, cardiologist_name, allergies). No `user` or `metadata` field is sent. Free text (`/ai/ask`, logging phrases) now passes through `redact_contact_details` (emails, 10+ digit numbers). Medication names are dropped from the summary as a side effect of the `name` key rule. |
| `store=False` | Added to all four OpenAI calls (prescription, natural-language logging, summary, question). Chat Completions already does not keep application state, so this is a guard against a default change. |
| Log scrubber did not cover child loggers | **Bug found and fixed.** The filter was attached to the `coazon` logger, which Python does not apply to records from `coazon.ai`, where `log.warning("ai_summary failed: %s", exc)` runs. The scrubber now also runs in the log record factory, so every logger is covered. |
| Sentry extras | Stack-frame local variables, exception messages, breadcrumbs and traces were not covered by `before_send`. Fixed (see above). |

Tests: `backend/tests/test_processor_privacy.py` (store=False on every call, free-text redaction, child-logger scrubbing, Sentry options and event scrubbing).

## Not done and why

- No DPA was signed or accepted; every signature above needs Diego (identity, legal name, address).
- Vercel plan could not be read; ImprovMX sign-in was not tested.
- Railway "production variables" were read by name only; no secret values were printed or stored.
- Whether the Mexican and US state health-privacy laws require specific processor-contract terms beyond these DPAs goes to the professional legal review.
