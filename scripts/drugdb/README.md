# Bundled medication-name list (`mobile/assets/drugdb/drugs.json`)

Autocomplete for the medication form and for matching names read from a photo. Bundled in the app, so it works offline and typing a name sends nothing. The person can always type any other name.

## Sources and licences

| Country | Source | Licence | What we take |
|---|---|---|---|
| US | **RxNorm Current Prescribable Content**, U.S. National Library of Medicine, release 2026-11-02 (`RxNorm_full_prescribe_11022026.zip`) | NLM: "No license required; public domain" ([page](https://www.nlm.nih.gov/research/umls/rxnorm/docs/prescribe.html)). Only SAB=RXNORM rows are used, no third-party vocabularies | Ingredient (IN) and brand (BN) names, brand→ingredient links, strengths of the clinical drug components (SCDC) |
| MX | **Compendio Nacional de Insumos para la Salud, versión 2025**, Categoría I Medicamentos, Consejo de Salubridad General, published in the Diario Oficial de la Federación on 26 Apr 2025 ([PDF](https://dof.gob.mx/2025/SALUD/SALUD_260425.pdf)) | Official administrative text published in the DOF. Not subject to copyright under the Ley Federal del Derecho de Autor, art. 14, fr. VIII. Pending confirmation in the legal review | Generic names (DCI), pharmaceutical forms and strengths only. No indications, doses, warnings or other clinical text |

Not used: the ISSSTE "Catálogo Institucional de Insumos" on datos.gob.mx (CC BY 4.0) could not be downloaded (the host returns 403 to scripts). Mexican brand names are not in either source; free text covers them.

## Rebuild

```bash
curl -LO https://download.nlm.nih.gov/rxnorm/RxNorm_full_prescribe_11022026.zip && unzip RxNorm_full_prescribe_11022026.zip -d rx
curl -LO https://dof.gob.mx/2025/SALUD/SALUD_260425.pdf && pdftotext -layout SALUD_260425.pdf cnis.txt
python3 scripts/drugdb/build_drugdb.py rx/rrf cnis.txt mobile/assets/drugdb/drugs.json
```

Output (5 Dec 2026): 1,044 MX generics + 6,843 US ingredients and brands, 564 KB (125 KB gzipped). Format: `rows` of `[name, ingredient (brands only), strengths "a|b", forms "a|b", kind+source ("gmx" generic MX, "gus", "bus" brand US)]`.

The list is an input aid. It is not dosing information and the app does not present it as such.
