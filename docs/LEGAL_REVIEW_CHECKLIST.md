# Legal review checklist

Ordered by the harm if we get it wrong. Every item is open. Do not mark the product compliant from this list.

1. **Express written consent in Mexico.** The July 2026 SABG decision on FAN ID treated a website checkbox as not enough to prove express written consent for sensitive data. We store a separate highlighted checkbox, the account password, the document version, a hash, the time, and the IP (`checkbox+password_auth`). Counsel must say if that record is enough or if we need a typed name or a second password entry on the health-consent sentence alone.
2. **Placeholders.** All values live in `legal/operator.json`; publish with `python backend/legal_render.py`. Filled (2026-12-04): legal name DIEGO ARMANDO SALINAS LUGO (persona física con actividad empresarial / an individual), RFC SALD030630KS5, governing city Monterrey, Nuevo León. Still pending: [[ADDRESS]], [[PRIVACY_EMAIL]], [[EU_REPRESENTATIVE]], [[UK_REPRESENTATIVE]], [[DPO_OR_PRIVACY_OFFICER]], [[DEMO_ACCOUNT_EMAIL]], [[DEMO_ACCOUNT_PASSWORD]] (the demo password stays in App Store Connect, never in the repo). Counsel to confirm whether publishing the RFC and, once added, the address of a persona física is required or whether a contact address is enough.
3. **Controller and governing law.** The draft now reads "laws of Mexico, courts of Monterrey, Nuevo León" (replacing "laws of [[GOVERNING_CITY]]", which named a city as the law). Counsel to confirm the wording and the limitation of liability. Consumer rules in MX, EU, UK, and BR may override the clause. Counsel writes the final sentence.
4. **EU and UK representatives.** Article 27. Do not enable those store countries until the people are appointed and the env vars are set.
5. **SABG complaint channel.** The 2025 LFPDPPP moved private-sector oversight from INAI to the Secretaría Anticorrupción y Buen Gobierno. Confirm the current way to complain and put it in the Mexico notice.
6. **US consumer health policy.** Washington My Health My Data Act (including smaller businesses and a private right of action), Nevada, Connecticut. Confirm the appeal wording and that "processors only" matches how the app actually shares data.
7. **FTC Health Breach Notification Rule.** Confirm the notice clock and whether this app is in scope the way we described it. The playbook is in INCIDENT_RESPONSE.md.
8. **CPRA sensitive personal information.** Controls exist even if the business is under the threshold. Confirm whether a "limit the use of sensitive PI" link is required at launch.
9. **LGPD.** Highlighted consent is the health checkbox. Confirm the Encarregado wording and ANPD detail.
10. **Quebec Law 25.** Privacy officer is a placeholder. A transfer assessment is not done. Do not treat Quebec as finished.
11. **Processor agreements.** OpenAI, Railway, Sentry. See PROCESSORS.md. Confirm OpenAI training is off for the API key we will use.
12. **Retention of the deletion receipt.** A hash and a timestamp, no health data. Confirm that keeping it is allowed.
13. **Medical device boundary.** REGULATORY_POSITION.md. COFEPRIS, FDA general wellness / device software, EU MDR Rule 11, MHRA, ANVISA.
14. **Liability cap and indemnities.** Terms are a draft. Do not ship the cap until counsel edits it.
15. **Store forms.** STORE_COMPLIANCE.md must match the final policy word for word on sale, sharing, and health data.
16. **Age.** v1 is 18 everywhere. Confirm that is the right floor for each store country, including regions that sometimes allow 16.
17. **Spanish and English parity.** Both languages are in each HTML file. Counsel should read both, not only one.
17. **Fixed glucose safety thresholds.** `backend/alarms.py` warns below 54 mg/dL and above 400 mg/dL even before limits are confirmed. The message quotes the reading, the person's own limit, the emergency number (911 in MX/US), and "follow the plan your doctor gave you". No insulin, dose, or food advice. Confirm with counsel and a clinician that a fixed, non-personalised threshold keeps the app inside the wellness/logging boundary in REGULATORY_POSITION.md, and that the wording is acceptable.
