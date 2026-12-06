/**
 * Medication-name suggestions from a bundled list (works offline).
 *
 * Sources, both free to redistribute (see scripts/drugdb/README.md):
 *   US  RxNorm Current Prescribable Content, U.S. National Library of Medicine (public domain).
 *   MX  Compendio Nacional de Insumos para la Salud 2025, Consejo de Salubridad General (DOF).
 *
 * Names and printed strengths only. A suggestion fills the form; the person can
 * always type anything else, and nothing here is dosing advice.
 */
import type { MedForm } from './api';

export type DrugSource = 'mx' | 'us';

export interface DrugSuggestion {
  /** Display name: generic (DCI/INN) or brand. */
  name: string;
  kind: 'generic' | 'brand';
  /** For a brand, its active ingredient(s). */
  ingredient: string;
  strengths: string[];
  forms: string[];
  source: DrugSource;
}

type Row = [string, string, string, string, string];
interface DrugDb { meta: { sources: Record<DrugSource, string> }; rows: Row[] }
interface Indexed { row: Row; folded: string; words: string[]; ingFolded: string }

let cache: Indexed[] | null = null;
let injected: DrugDb | null = null;

/** Tests can pass a small list instead of the bundled one. */
export function setDrugDbForTests(db: DrugDb | null): void {
  injected = db;
  cache = null;
}

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function index(): Indexed[] {
  if (cache) return cache;
  let db: DrugDb;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    db = injected ?? (require('../assets/drugdb/drugs.json') as DrugDb);
  } catch {
    db = { meta: { sources: { mx: '', us: '' } }, rows: [] };
  }
  cache = db.rows.map((row) => {
    const folded = fold(row[0]);
    return { row, folded, words: folded.split(/[\s/,()-]+/).filter(Boolean), ingFolded: fold(row[1]) };
  });
  return cache;
}

export function drugDbSources(): Record<DrugSource, string> {
  try {
    const db = injected ?? (require('../assets/drugdb/drugs.json') as DrugDb);
    return db.meta.sources;
  } catch {
    return { mx: '', us: '' };
  }
}

function toSuggestion(r: Row): DrugSuggestion {
  return {
    name: r[0],
    ingredient: r[1],
    strengths: r[2] ? r[2].split('|') : [],
    forms: r[3] ? r[3].split('|') : [],
    kind: r[4][0] === 'b' ? 'brand' : 'generic',
    source: r[4].slice(1) as DrugSource,
  };
}

/**
 * Up to `limit` suggestions for what the person is typing.
 * Ranking: exact name, then name prefix, then a word prefix, then a brand whose
 * ingredient starts with the query. The person's country list wins ties, and a
 * generic listed in both sources (Losartán / Losartan) appears once.
 */
export function searchDrugs(query: string, opts: { prefer?: DrugSource; limit?: number } = {}): DrugSuggestion[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const prefer = opts.prefer ?? 'mx';
  const limit = opts.limit ?? 6;
  const scored: { s: number; it: Indexed }[] = [];
  for (const it of index()) {
    let s = 0;
    if (it.folded === q) s = 100;
    else if (it.folded.startsWith(q)) s = 80 - Math.min(20, it.folded.length - q.length) / 2;
    else if (it.words.some((w) => w.startsWith(q))) s = 50;
    else if (q.length >= 3 && it.ingFolded.startsWith(q)) s = 30;
    if (!s) continue;
    if (it.row[4].slice(1) === prefer) s += 5;
    if (it.row[4][0] === 'g') s += 2;
    scored.push({ s, it });
  }
  scored.sort((a, b) => b.s - a.s || a.it.folded.length - b.it.folded.length || a.it.folded.localeCompare(b.it.folded));
  const out: DrugSuggestion[] = [];
  const seen = new Set<string>();
  for (const { it } of scored) {
    const key = it.folded + '|' + it.row[4][0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(toSuggestion(it.row));
    if (out.length >= limit) break;
  }
  return out;
}

/** Best entry for a name read off a label, or null when nothing matches well. */
const SALTS = /\b(potasico|sodico|calcico|magnesico|clorhidrato|hidrocloruro|maleato|besilato|succinato|tartrato|fumarato|mesilato|bromhidrato|acetato|citrato|sulfato|fosfato|de|potassium|sodium|calcium|magnesium|hydrochloride|hcl|maleate|besylate|succinate|tartrate|fumarate|mesylate|acetate|citrate|sulfate|phosphate)\b/g;

export function matchDrugName(name: string, prefer: DrugSource = 'mx'): DrugSuggestion | null {
  const q = fold(name).replace(/\s+\d.*$/, '').trim();
  if (q.length < 3) return null;
  const bare = q.replace(SALTS, ' ').replace(/\s+/g, ' ').trim();
  for (const candidate of [...new Set([q, bare])]) {
    if (candidate.length < 3) continue;
    const hits = searchDrugs(candidate, { prefer, limit: 5 });
    const exact = hits.find((h) => fold(h.name) === candidate);
    if (exact) return exact;
  }
  const first = bare.split(' ')[0];
  if (first.length < 4) return null;
  const hits = searchDrugs(first, { prefer, limit: 5 });
  return hits.find((h) => fold(h.name) === first) ?? null;
}

/** App form from the forms the source lists, when they agree on one. */
export function formFromSource(forms: string[]): MedForm | null {
  const mapped = new Set<MedForm>();
  for (const f of forms.map(fold)) {
    if (/inyectable|pluma|cartucho|jeringa/.test(f)) mapped.add('injection');
    else if (/capsula/.test(f)) mapped.add('capsule');
    else if (/tableta|comprimido|gragea/.test(f)) mapped.add('tablet');
    else if (/gotas|oftalmica|otica/.test(f)) mapped.add('drops');
    else mapped.add('other');
  }
  return mapped.size === 1 ? [...mapped][0] : null;
}

/** Form fields a picked suggestion fills. A brand keeps the ingredient as the name. */
export function applySuggestion(s: DrugSuggestion): { name: string; brand: string; form: MedForm | null } {
  if (s.kind === 'brand') {
    return { name: s.ingredient || s.name, brand: s.name, form: formFromSource(s.forms) };
  }
  return { name: s.name, brand: '', form: formFromSource(s.forms) };
}
