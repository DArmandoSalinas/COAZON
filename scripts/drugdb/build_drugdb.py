#!/usr/bin/env python3
"""Build COAZON's bundled medication-name list (mobile/assets/drugdb/drugs.json).

Sources (both free to redistribute):
  US: RxNorm Current Prescribable Content (NLM). "No license required; public domain."
      https://www.nlm.nih.gov/research/umls/rxnorm/docs/prescribe.html
      Uses ingredient (IN) and brand (BN) names, brand->ingredient links, and the
      strengths of the clinical drug components (SCDC) of each ingredient.
  MX: Compendio Nacional de Insumos para la Salud 2025, Categoría I Medicamentos,
      Consejo de Salubridad General, published in the Diario Oficial de la Federación
      on 26 Apr 2025 (https://dof.gob.mx/2025/SALUD/SALUD_260425.pdf). Official
      administrative text, not subject to copyright (Ley Federal del Derecho de
      Autor, art. 14 fr. VIII). Uses generic names (DCI), pharmaceutical forms and
      strengths only. No indications, doses or other clinical text are copied.

Usage: build_drugdb.py <rxnorm rrf dir> <cnis.txt from pdftotext -layout> <out.json>
Output is names only: it is an autocomplete aid, never dosing guidance.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path


def fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


UNIT_US = {"MG": "mg", "MCG": "mcg", "G": "g", "UNT": "U", "MEQ": "mEq"}


def strength_key(s: str) -> tuple[float, str]:
    m = re.match(r"([\d.]+)\s*(\S+)", s)
    if not m:
        return (1e9, s)
    try:
        return (float(m.group(1)), m.group(2))
    except ValueError:
        return (1e9, s)


def rxnorm(rrf: Path):
    names: dict[str, tuple[str, str]] = {}
    with open(rrf / "RXNCONSO.RRF", encoding="utf-8") as f:
        for line in f:
            p = line.split("|")
            if p[11] != "RXNORM" or p[16] == "O":
                continue
            if p[12] in ("IN", "BN", "SCDC"):
                names[p[0]] = (p[12], p[14])
    tradenames = defaultdict(set)   # BN -> IN
    scdc_of = defaultdict(set)      # IN -> SCDC
    with open(rrf / "RXNREL.RRF", encoding="utf-8") as f:
        for line in f:
            p = line.split("|")
            rela, a, b = p[7], p[0], p[4]
            if rela == "has_tradename" and names.get(a, ("",))[0] == "BN" and names.get(b, ("",))[0] == "IN":
                tradenames[a].add(b)
            elif rela == "ingredient_of" and names.get(b, ("",))[0] == "IN" and names.get(a, ("",))[0] == "SCDC":
                scdc_of[b].add(a)
    strengths = defaultdict(set)
    for ing, comps in scdc_of.items():
        for c in comps:
            m = re.search(r"\s([\d.]+)\s(MG|MCG|G|UNT|MEQ)(/ML)?$", names[c][1])
            if m:
                strengths[ing].add(f"{m.group(1)} {UNIT_US[m.group(2)]}{'/mL' if m.group(3) else ''}")
    ingredients = {}
    for cui, (tty, name) in names.items():
        if tty == "IN" and scdc_of.get(cui):
            ingredients[cui] = name
    out = []
    for cui, name in ingredients.items():
        out.append({"n": name[:1].upper() + name[1:], "s": sorted(strengths[cui], key=strength_key)[:10], "src": "us"})
    for cui, (tty, name) in names.items():
        if tty != "BN":
            continue
        ings = sorted(ingredients[i][:1].upper() + ingredients[i][1:] for i in tradenames.get(cui, ()) if i in ingredients)
        if not ings:
            continue
        s = set()
        if len(ings) == 1:
            s = {x for i in tradenames[cui] for x in strengths.get(i, ())}
        out.append({"n": name, "b": 1, "i": " / ".join(ings), "s": sorted(s, key=strength_key)[:10], "src": "us"})
    return out


FORM_WORDS = (
    "TABLETA", "CÁPSULA", "CAPSULA", "GRAGEA", "COMPRIMIDO", "SOLUCIÓN", "SUSPENSIÓN", "JARABE",
    "POLVO", "GRANULADO", "PARCHE", "CREMA", "UNGÜENTO", "GEL", "SUPOSITORIO", "ÓVULO",
    "EMULSIÓN", "AEROSOL", "INHALADOR", "PLUMA", "CARTUCHO", "GOTAS", "ELÍXIR",
)


def compendio(txt: Path):
    lines = txt.read_text(encoding="utf-8").splitlines()
    start = next(i for i, l in enumerate(lines) if "Categoría I. Medicamentos" in l)
    end = next(i for i, l in enumerate(lines) if "Categoría II. Material de Curación" in l)
    lines = lines[start:end]
    heads = []
    for i, l in enumerate(lines):
        s = l.strip()
        if not s or l.startswith(" ") or not re.fullmatch(r"[A-ZÁÉÍÓÚÜÑ0-9 ,\-/()\.]+", s) or len(s) > 90:
            continue
        nxt = next((x for x in lines[i + 1 : i + 4] if x.strip()), "")
        if "Clave" in nxt and "Descripci" in nxt:
            heads.append((i, s))
    out = {}
    for k, (i, head) in enumerate(heads):
        stop = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
        block = lines[i + 1 : stop]
        forms, strengths = set(), set()
        for l in block:
            if "Generalidades" in l:
                break
            desc = l[:62]
            d = desc[19:].strip() if len(desc) > 19 else ""
            d = re.sub(r"\s{2,}.*$", "", d)  # drop the "Indicaciones" column that can start inside the slice
            if d and d == d.upper() and any(w in d for w in FORM_WORDS):
                # "CÁPSULA O TABLETA" lists two forms; keep both (the app leaves the form unpicked then).
                for part in re.sub(r"\s{2,}.*$", "", d.strip()).split(" O "):
                    f = part.strip().lower().rstrip(". ")
                    f = re.sub(r"\s(al|de|con|en|para)$", "", f).replace("capsula", "cápsula").replace("suspension", "suspensión")
                    if f:
                        forms.add(f)
            for m in re.finditer(r"(\d+(?:[.,]\d+)?)\s?(mg|µg|mcg|g|UI|U|mEq)\b", desc):
                num = m.group(1).replace(",", ".")
                num = re.sub(r"\.0+$", "", num)
                strengths.add(f"{num} {m.group(2)}")
        name = head.title()
        for w in ("Y", "E", "De", "Del", "Con", "La", "El"):
            name = name.replace(f" {w} ", f" {w.lower()} ")
        name = re.sub(r"\s*/\s*", " / ", name)
        combo = "/" in name or " y " in name or " e " in name
        if combo:
            strengths = set()
        forms = {re.sub(r"s$", "", f) if not f.endswith("ís") else f for f in forms}
        key = fold(name)
        e = out.setdefault(key, {"n": name, "s": set(), "f": set(), "src": "mx"})
        e["s"] |= strengths
        e["f"] |= forms
    res = []
    for e in out.values():
        res.append({"n": e["n"], "s": sorted(e["s"], key=strength_key)[:10], "f": sorted(e["f"])[:6], "src": "mx"})
    return res


def main() -> None:
    rrf, txt, dest = map(Path, sys.argv[1:4])
    us = rxnorm(rrf)
    mx = compendio(txt)
    rows = []
    for e in mx + us:
        row = [e["n"], e.get("i", ""), "|".join(e["s"]), "|".join(e.get("f", [])), ("b" if e.get("b") else "g") + e["src"]]
        rows.append(row)
    rows.sort(key=lambda r: fold(r[0]))
    meta = {
        "v": 1,
        "built": __import__("datetime").date.today().isoformat(),
        "sources": {
            "us": "RxNorm Current Prescribable Content, NLM, release 2026-11-02 (public domain)",
            "mx": "Compendio Nacional de Insumos para la Salud 2025, Consejo de Salubridad General, DOF 26-04-2025",
        },
        "cols": ["name", "ingredient", "strengths", "forms", "kind+source"],
    }
    dest.write_text(json.dumps({"meta": meta, "rows": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"mx={len(mx)} us={len(us)} total={len(rows)} bytes={dest.stat().st_size}")


if __name__ == "__main__":
    main()
