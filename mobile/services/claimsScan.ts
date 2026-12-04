/** Scan user-facing strings. Disclaimer lines that negate a claim are skipped. */

const BANNED: Array<[string, RegExp]> = [
  ['diagnose', /\b(diagnose[sd]?|diagnosis|diagnostic|diagnostics)\b/i],
  ['diagnostico', /\bdiagn[oó]stic[oa]s?\b/i],
  ['detect', /\bdetect(s|ed|ing)?\b/i],
  ['detecta', /\bdetecta(r|n|do|ron|ste)?\b/i],
  ['predict', /\bpredict(s|ed|ing|ion)?\b/i],
  ['predice', /\bpredic(e|en|ir|ci[oó]n|ciones)\b/i],
  ['monitor-disease', /monitorea(r)? tu enfermedad|monitor your (disease|condition)/i],
  ['treat', /\btreat\b/i],
  ['trata', /\btrata\b/i],
  ['cure', /\bcure[sd]?\b/i],
  ['cura', /\bcura\b/i],
  ['prevent-attack', /prevent(s|ing)? (a )?(heart attack|stroke)|previene( un)? (infarto|derrame)/i],
  ['clinically-proven', /clinically proven|cl[ií]nicamente comprobado/i],
  ['doctor-approved', /doctor-approved|aprobado por (los )?m[eé]dicos/i],
  ['hipaa', /hipaa compliant|cumple con hipaa/i],
  ['bank', /secure as a bank|seguro como un banco/i],
  ['private-100', /100\s*%\s*(private|privado)/i],
];

const ALLOW = /(no diagnostica|does not diagnose|never diagnos|not a diagnosis|no es un diagn|not a medical device|no es un dispositivo|no prescribe|does not prescribe)/i;

export function findBannedClaims(text: string): string[] {
  const cleaned = text.replace(/\bse trata\b/gi, '');
  if (ALLOW.test(cleaned)) return [];
  const hits: string[] = [];
  for (const [name, pattern] of BANNED) {
    if (pattern.test(cleaned)) hits.push(name);
  }
  return hits;
}

export function findBannedInTree(value: unknown): string[] {
  const hits: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === 'string') hits.push(...findBannedClaims(node));
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') Object.values(node as Record<string, unknown>).forEach(walk);
  };
  walk(value);
  return hits;
}
