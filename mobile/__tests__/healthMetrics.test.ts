import {
  bmi,
  defaultGlucoseContext,
  displayWeight,
  enteredWeightToKg,
  inRange,
  kgToLb,
  lbToKg,
  normalizeTracked,
  resolveWeightUnit,
} from '../services/healthMetrics';

describe('weight units', () => {
  it('converts kg and lb both ways', () => {
    expect(kgToLb(1)).toBeCloseTo(2.2046, 3);
    expect(lbToKg(220.46226218)).toBeCloseTo(100, 5);
  });
  it('defaults to lb for US accounts and kg elsewhere, unless the person chose', () => {
    expect(resolveWeightUnit('', 'US')).toBe('lb');
    expect(resolveWeightUnit(null, 'MX')).toBe('kg');
    expect(resolveWeightUnit('kg', 'US')).toBe('kg');
    expect(resolveWeightUnit('lb', 'MX')).toBe('lb');
  });
  it('shows and reads weights in the chosen unit, storing kg', () => {
    expect(displayWeight(80, 'kg')).toBe('80.0');
    expect(displayWeight(80, 'lb')).toBe('176.4');
    expect(enteredWeightToKg('176.4', 'lb')).toBeCloseTo(80.01, 1);
    expect(enteredWeightToKg('72,5', 'kg')).toBe(72.5);
    expect(enteredWeightToKg('abc', 'kg')).toBeNull();
  });
});

describe('bmi', () => {
  it('is weight over height squared, one decimal', () => {
    expect(bmi(64, 160)).toBe(25);
    expect(bmi(80, 175)).toBe(26.1);
    expect(bmi(null, 170)).toBeNull();
    expect(bmi(70, 0)).toBeNull();
  });
});

describe('entry ranges', () => {
  it('match the server ranges', () => {
    expect(inRange('glucose', 20)).toBe(true);
    expect(inRange('glucose', 601)).toBe(false);
    expect(inRange('weight_kg', 19)).toBe(false);
    expect(inRange('diastolic', 200)).toBe(true);
    expect(inRange('systolic', NaN)).toBe(false);
  });
});

describe('tracked metrics', () => {
  it('keep known keys in a fixed order, default to blood pressure', () => {
    expect(normalizeTracked(['weight', 'glucose'])).toEqual(['glucose', 'weight']);
    expect(normalizeTracked(undefined)).toEqual(['blood_pressure']);
    expect(normalizeTracked(['spo2'])).toEqual(['blood_pressure']);
  });
});

describe('glucose context default', () => {
  it('suggests fasting early in the morning, other time otherwise', () => {
    expect(defaultGlucoseContext(new Date(2026, 0, 1, 7, 0))).toBe('fasting');
    expect(defaultGlucoseContext(new Date(2026, 0, 1, 14, 0))).toBe('random');
  });
});

describe('bodyFieldsIssue', () => {
  const { bodyFieldsIssue } = require('../services/healthMetrics');
  it('flags out-of-range height and weight, in the unit the person typed', () => {
    expect(bodyFieldsIssue('', '', 'kg')).toBeNull();
    expect(bodyFieldsIssue('162', '68.5', 'kg')).toBeNull();
    expect(bodyFieldsIssue('162068.5', '', 'kg')).toEqual({ field: 'height', min: 50, max: 280, unit: 'cm' });
    expect(bodyFieldsIssue('170', '900', 'lb')).toEqual({ field: 'weight', min: 44, max: 882, unit: 'lb' });
    expect(bodyFieldsIssue('170', '15', 'kg')?.field).toBe('weight');
  });
});
