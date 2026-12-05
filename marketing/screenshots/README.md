# Screenshots

Real captures from the iPhone 17 Pro Max simulator (iOS 26.5, Expo Go 54) against a local backend, with seeded demo accounts that hold no real personal data (demo.es@example.com "María Fernanda Ruiz", demo.en@example.com "Alex Morgan"; 14 days of synthetic readings). Status bar overridden with `xcrun simctl status_bar override`: 9:41, full battery, full signal.

| Folder | Size | Use |
|---|---|---|
| `{es,en}/raw/` | 1320×2868 | 6.9" App Store size, unedited |
| `{es,en}/framed/` | 1320×2868 | 6.9" marketing frames (notebook paper, heart mark, headline) |
| `{es,en}/framed-6.5/` | 1284×2778 | 6.5" frames rendered at native size from the same raw shots |

No 6.5" simulator runtime is installed, so there are no raw 6.5" captures. App Store Connect accepts the 6.9" set alone for iPhone; the 6.5" frames are optional.

Screens (ES / EN): 01 Hoy / Today, 02 Medicinas / Medications, 03 Métricas / Metrics, 04 Reporte / Report, 05 Registro / Log a reading, 06 Mis límites / My limits, 07 Privacidad / Privacy.

Headlines come from `marketing/app-store/listing-*.md` and make no medical claims. They live in `tools/es.json` and `tools/en.json`. Regenerate with Pillow and the Fraunces font: `python3 tools/frame.py tools/es.json es/raw es/framed` (add `1284 2778` for 6.5"). The script's ICON and SERIF paths point at the build box; adjust them locally.

`en/01-welcome.png` (1206×2622) is an older capture from the iPhone 17 Pro and is not an App Store size.
