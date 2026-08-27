/**
 * Deterministic natural-language metric parser for elders.
 *
 * Runs on-device (no network) so phrases like "130", "130/80", "glucosa 110",
 * or "pesé 78" fill the form instantly. AI is only a fallback when this
 * returns null — never the only path.
 */

export type NlMetricKey = 'blood_pressure' | 'heart_rate' | 'weight' | 'glucose';

export interface NlParseResult {
  metric_key: NlMetricKey;
  value: number | null;
  value_secondary: number | null;
  heart_rate: number | null;
  /** True when we filled systolic but still need diastolic from the patient. */
  needsDiastolic?: boolean;
}

function normalize(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents: presión → presion
    .replace(/,/g, '.')
    .replace(/\s+/g, ' ');
}

function num(s: string): number | null {
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse free text into a structured metric. `hint` is the metric currently
 * selected on the form — used when the patient types a bare number.
 */
export function parseMetricText(raw: string, hint?: NlMetricKey | string | null): NlParseResult | null {
  const text = normalize(raw);
  if (!text) return null;

  // Blood pressure: "130/80", "130-80", "130 sobre 80", "presion 130 80"
  const bpPair =
    text.match(/(\d{2,3})\s*[\/\-]\s*(\d{2,3})/)
    || text.match(/(\d{2,3})\s*(?:sobre|over|y|and)\s*(\d{2,3})/)
    || text.match(/(?:presion|pressure|pa|bp|tas|tad|sis(?:tolica)?|sys)\D{0,12}(\d{2,3})\D+(\d{2,3})/);
  if (bpPair) {
    const sys = num(bpPair[1]);
    const dia = num(bpPair[2]);
    if (sys != null && dia != null && sys >= 70 && sys <= 260 && dia >= 40 && dia <= 160) {
      const hrMatch = text.match(/(?:pulso|fc|hr|heart\s*rate|lpm|bpm)\D{0,6}(\d{2,3})/)
        || text.match(/(\d{2,3})\s*(?:lpm|bpm)/);
      const hr = hrMatch ? num(hrMatch[1]) : null;
      return {
        metric_key: 'blood_pressure',
        value: sys,
        value_secondary: dia,
        heart_rate: hr != null && hr >= 30 && hr <= 220 ? Math.round(hr) : null,
      };
    }
  }

  // Glucose: "glucosa 110", "azucar 95", "glucose 110 mg"
  const glu = text.match(/(?:glucosa|glucose|azucar|sugar|glu)\D{0,10}(\d{2,3}(?:\.\d)?)/)
    || text.match(/(\d{2,3}(?:\.\d)?)\s*(?:mg\/?dl|mg)/);
  if (glu) {
    const v = num(glu[1]);
    if (v != null && v >= 40 && v <= 600) {
      return { metric_key: 'glucose', value: v, value_secondary: null, heart_rate: null };
    }
  }

  // Weight: "78 kg", "pesé 78", "weight 78"
  const wt = text.match(/(?:peso|pese|pesé|weight|kg)\D{0,10}(\d{2,3}(?:\.\d)?)/)
    || text.match(/(\d{2,3}(?:\.\d)?)\s*kg/);
  if (wt) {
    const v = num(wt[1]);
    if (v != null && v >= 25 && v <= 400) {
      return { metric_key: 'weight', value: v, value_secondary: null, heart_rate: null };
    }
  }

  // Heart rate: "pulso 72", "fc 72", "72 lpm"
  const hrNamed = text.match(/(?:pulso|fc|hr|heart\s*rate|frecuencia)\D{0,10}(\d{2,3})/)
    || text.match(/(\d{2,3})\s*(?:lpm|bpm)/);
  if (hrNamed) {
    const v = num(hrNamed[1]);
    if (v != null && v >= 30 && v <= 220) {
      return { metric_key: 'heart_rate', value: v, value_secondary: null, heart_rate: Math.round(v) };
    }
  }

  // Bare number — interpret using the form's current metric (elder-friendly).
  const bare = text.match(/^(\d{2,3}(?:\.\d)?)$/);
  if (bare) {
    const v = num(bare[1]);
    if (v == null) return null;
    const h = (hint || 'blood_pressure') as NlMetricKey;

    if (h === 'blood_pressure' && v >= 70 && v <= 260) {
      return {
        metric_key: 'blood_pressure',
        value: Math.round(v),
        value_secondary: null,
        heart_rate: null,
        needsDiastolic: true,
      };
    }
    if (h === 'heart_rate' && v >= 30 && v <= 220) {
      return { metric_key: 'heart_rate', value: Math.round(v), value_secondary: null, heart_rate: Math.round(v) };
    }
    if (h === 'weight' && v >= 25 && v <= 400) {
      return { metric_key: 'weight', value: v, value_secondary: null, heart_rate: null };
    }
    if (h === 'glucose' && v >= 40 && v <= 600) {
      return { metric_key: 'glucose', value: v, value_secondary: null, heart_rate: null };
    }

    // No useful hint — guess from plausible ranges (BP first: most common diary entry).
    if (v >= 90 && v <= 200) {
      return {
        metric_key: 'blood_pressure',
        value: Math.round(v),
        value_secondary: null,
        heart_rate: null,
        needsDiastolic: true,
      };
    }
    if (v >= 40 && v <= 89) {
      return { metric_key: 'heart_rate', value: Math.round(v), value_secondary: null, heart_rate: Math.round(v) };
    }
  }

  // "sys 130" / "sistolica 130" alone
  const sysOnly = text.match(/(?:sis(?:tolica)?|sys|tas)\D{0,8}(\d{2,3})/);
  if (sysOnly) {
    const v = num(sysOnly[1]);
    if (v != null && v >= 70 && v <= 260) {
      return {
        metric_key: 'blood_pressure',
        value: Math.round(v),
        value_secondary: null,
        heart_rate: null,
        needsDiastolic: true,
      };
    }
  }

  return null;
}
