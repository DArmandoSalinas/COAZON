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

Each flow accepts both Spanish and English labels where it can, so it works in either app language. Passwords come from `-e`, never from the file.
