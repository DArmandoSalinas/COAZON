# Maestro flows

Smoke flows for the iOS simulator in Expo Go (`host.exp.Exponent`), run against a **local** backend with seeded demo accounts. Never point them at production: none of them delete data, but they sign in and change settings.

```sh
# backend on :8000, Metro on :8081 with EXPO_PUBLIC_API_URL=http://127.0.0.1:8000
xcrun simctl openurl booted exp://127.0.0.1:8081
maestro test -e EMAIL=demo.es@example.com -e PASSWORD='…' .maestro/login.yaml
maestro test .maestro/today_tabs.yaml
maestro test .maestro/privacy_mx.yaml     # Mexican account: "Aviso de privacidad (MX)" listed
maestro test .maestro/signout.yaml
maestro test -e EMAIL=demo.en@example.com -e PASSWORD='…' .maestro/login.yaml
maestro test .maestro/privacy_us.yaml     # US account: consumer-health policy, no Mexico notice
maestro test .maestro/dates_en.yaml       # English dates month-first ("Friday, December 4") on an es-MX phone
```

Family sharing (needs two accounts; `FAMILY_SHARING_ENABLED` unset or true on the local backend):

```sh
# signed in as the owner
maestro test .maestro/share_invite.yaml        # consent box required, then a one-time code is shown
# get the code from the screen (or POST /sharing/invites as the owner), sign in as the caregiver
maestro test -e CODE=ABCD-2345 .maestro/share_accept.yaml   # shows "waiting for approval"
# approve as the owner in the app, then as the caregiver
maestro test .maestro/share_caregiver_view.yaml  # read-only view, alert notices on
```

Each flow accepts both Spanish and English labels where it can, so it works in either app language. Passwords come from `-e`, never from the file.

## 1.1 flows (dev build `com.coazon.app`, local backend)

Run the 1.1 dev build on the simulator (`npx expo run:ios`, Metro with `EXPO_PUBLIC_API_URL=http://127.0.0.1:8000`) against a seeded local backend.

```sh
maestro test -e EMAIL=demo.es@example.com -e PASSWORD='…' .maestro/v11_login_dev.yaml
maestro test .maestro/v11_med_autocomplete.yaml   # offline name suggestions, strength chip fills the dose, free text still allowed
maestro test .maestro/v11_dose_note.yaml          # tag + text note on a medication, shown in the report
maestro test .maestro/v11_scan_ai_off.yaml        # photo-to-log without AI (or AI consent off) offers manual entry
```

The confirmation gate (nothing saves without an explicit tap on "Guardar medicamentos") is covered by unit tests in `__tests__/scanReview.test.ts`; the AI path needs the production key, so it was checked by hand on the simulator with sample images.
