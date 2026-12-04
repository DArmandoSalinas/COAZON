# Launch regions

Country is whatever the person picks at sign-up. The API does not use IP geolocation.

`GET /regions/{cc}` returns `enabled: false` when the catalogue is off, or when the region needs a representative and the env var is empty. Registration then returns 403 `region_unavailable` and the app shows "COAZON aún no está disponible en tu país".

## Turn on in the stores now

App Store Connect and Play Console availability for the first public build:

- Mexico, United States, Canada
- Brazil, Argentina, Colombia, Chile, Peru
- Uruguay, Paraguay, Bolivia, Ecuador, Venezuela
- Costa Rica, Panama, Guatemala, Honduras, El Salvador, Nicaragua, Dominican Republic, Puerto Rico

Emergency numbers wired in `backend/regions.py` for the ones named in the launch brief: MX/US/CA 911, BR 192, AR 107, CO 123, CL 131, PE 116. Other enabled countries use the label `local emergency number` until a local number is confirmed. Do not guess a number in the store listing.

## Leave off until representatives exist

EU and EEA countries, Spain included, and the United Kingdom (`GB`, alias `UK`).

Their catalogue rows are present, but `enabled` stays false until:

1. Appoint an EU representative and a UK representative (Article 27. A health app is not in the exemption).
2. Set `EU_REPRESENTATIVE` and `UK_REPRESENTATIVE` on the API to the published contact string. Do not invent the name in code; the value is the placeholder until counsel fills it.
3. Redeploy the API and confirm `GET /regions/DE` and `GET /regions/GB` return `enabled: true`.
4. Only then add those countries in App Store Connect and Play Console.

`representative_configured` is true only when the matching env var is non-empty.

## Minimum age

18 in every profile for v1.
