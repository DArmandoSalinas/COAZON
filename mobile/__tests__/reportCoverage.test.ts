import { diaryHeadlinePercent } from '../services/reportCoverage';

describe('diaryHeadlinePercent', () => {
  it('uses the weakest track', () => {
    expect(diaryHeadlinePercent({
      adherence: { coverage_percent: 100, percent: 100 },
      readiness: { blood_pressure: { coverage_percent: 50 } },
    })).toBe(50);
  });
  it('works with only one track', () => {
    expect(diaryHeadlinePercent({ adherence: { coverage_percent: null }, readiness: { blood_pressure: { coverage_percent: 75 } } })).toBe(75);
    expect(diaryHeadlinePercent({ adherence: { coverage_percent: 80 } })).toBe(80);
  });
  it('falls back to percent, then null', () => {
    expect(diaryHeadlinePercent({ adherence: { coverage_percent: null, percent: 40 } })).toBe(40);
    expect(diaryHeadlinePercent({ adherence: {} })).toBeNull();
  });
});
