# Launch regions

**v1 launch scope: Mexico and the United States only** (Diego, 5 Dec 2026). The EU, the EEA and the United Kingdom are out of scope for v1, not merely waiting: no store availability, no sign-up, no representatives appointed. Other American countries are also closed for v1.

Country is whatever the person picks at sign-up. The API does not use IP geolocation.

## How the scope is enforced

1. **Server (authoritative).** `backend/regions.py` has an outer gate, `LAUNCH_COUNTRIES` (comma-separated ISO-2, default `MX,US`). A country outside it returns `enabled: false` from `GET /regions/{cc}` and registration returns 403 `region_unavailable`, even if its catalogue row is enabled and a representative env var is set. Tests: `test_launch_scope_is_mexico_and_us_only`, `test_register_outside_launch_scope_is_refused`.
2. **App.** `mobile/constants/countries.ts` offers only Mexico and the United States at sign-up and re-consent (from build 8). Build 7 still lists 13 countries, but the server refuses every one except MX and US and the app shows "COAZON aún no está disponible en tu país".
3. **Stores.** App Store Connect availability: Mexico and United States only. Play Console (later): the same two.

Emergency numbers in scope: MX and US 911.

## Not in v1

- EU/EEA (Spain included) and the United Kingdom. Opening them later needs, in this order: appointed Article 27 representatives, privacy policy sections rewritten (they were removed for v1), `EU_REPRESENTATIVE` / `UK_REPRESENTATIVE` set, `LAUNCH_COUNTRIES` extended, store availability added.
- Canada, Brazil and the rest of Latin America. The catalogue rows remain in `regions.py` (emergency numbers, supplements) but `LAUNCH_COUNTRIES` keeps them closed. Brazil (LGPD) and Quebec (Law 25) text was removed from the privacy policy for v1 and must be restored and reviewed before opening them.

## Minimum age

18 in every profile for v1. The App Store age rating is set to 18+ to match.
