/** Headline percentage for the report card: the weakest logged track. */
export type CoverageInput = {
  adherence: { coverage_percent?: number | null; percent?: number | null };
  readiness?: { blood_pressure: { coverage_percent?: number | null } } | null;
};

export function diaryHeadlinePercent(d: CoverageInput): number | null {
  const tracks = [d.adherence.coverage_percent, d.readiness?.blood_pressure.coverage_percent]
    .filter((v): v is number => typeof v === 'number');
  if (tracks.length) return Math.min(...tracks);
  return typeof d.adherence.percent === 'number' ? d.adherence.percent : null;
}
