#!/usr/bin/env python3
"""One command to publish the operator's business address.

    python3 scripts/set_address.py "Calle Ejemplo 123, Col. Centro, 64000 Monterrey, N.L., México" [--deploy]

Steps: write ADDRESS into legal/operator.json, re-render backend/legal/*.html and
mobile/constants/operator.ts, run the backend tests, commit. With --deploy it
also pushes to origin/main, runs `railway up --ci` from backend/, sets
GIT_COMMIT_SHA, and checks that coazon.app/legal/privacy shows the address and no
[[ADDRESS]] remains. The address is never invented: pass exactly what Diego gave.
The mobile app only shows the address through the web pages, so no new EAS build is needed.
"""
import json, subprocess, sys, time, urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
BACKEND = REPO / "backend"

def run(cmd, cwd=REPO, **kw):
    print("+", " ".join(cmd)); return subprocess.run(cmd, cwd=cwd, check=True, **kw)

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1 or not args[0].strip():
        sys.exit(__doc__)
    address = " ".join(args[0].split())
    if "[[" in address:
        sys.exit("Refusing a placeholder as the address")
    p = REPO / "legal" / "operator.json"
    data = json.loads(p.read_text(encoding="utf-8"))
    data["ADDRESS"] = address
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    py = str(BACKEND / ".venv" / "bin" / "python")
    run([py, "legal_render.py"], cwd=BACKEND)
    run([py, "legal_render.py", "--check"], cwd=BACKEND)
    run([py, "-m", "pytest", "-q"], cwd=BACKEND)
    left = subprocess.run(["grep", "-rl", "[[]ADDRESS[]]", str(BACKEND / "legal")], capture_output=True, text=True).stdout.strip()
    if left:
        sys.exit(f"[[ADDRESS]] still present in: {left}")
    run(["git", "add", "legal/operator.json", "backend/legal", "mobile/constants/operator.ts"])
    run(["git", "commit", "-m", "legal: publish operator business address (DRAFT headers kept)"])
    if "--deploy" not in sys.argv:
        print("Committed. Re-run with --deploy, or: git push origin main && cd backend && railway up --ci"); return
    run(["git", "push", "origin", "main"])
    sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=REPO, text=True).strip()
    run(["railway", "variables", "--set", f"GIT_COMMIT_SHA={sha}", "--skip-deploys"], cwd=BACKEND)
    run(["railway", "up", "--ci"], cwd=BACKEND)
    for _ in range(20):
        time.sleep(10)
        try:
            h = json.load(urllib.request.urlopen("https://api-production-5ee0.up.railway.app/health"))
            if h.get("commit") == sha: break
        except Exception: pass
    page = urllib.request.urlopen("https://coazon.app/legal/privacy").read().decode()
    import html
    ok = html.escape(address, quote=True) in page and "[[ADDRESS]]" not in page
    print("live check:", "OK" if ok else "FAILED (cache? retry in a minute)")

main()
