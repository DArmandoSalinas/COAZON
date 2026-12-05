import { formatTimeInput, padTime } from '../services/timeInput';

describe('formatTimeInput', () => {
  it.each([
    ['2100', '21:00'],
    ['210', '2:10'],
    ['800', '8:00'],
    ['21:00? ', '21:00'],
    ['08:30', '08:30'],
    ['8', '8'],
    ['12:345', '12:34'],
    ['ab', ''],
  ])('%s -> %s', (raw, out) => {
    expect(formatTimeInput(raw)).toBe(out);
  });
});

describe('padTime', () => {
  it('pads the hour', () => {
    expect(padTime('8:00')).toBe('08:00');
    expect(padTime(' 21:30 ')).toBe('21:30');
    expect(padTime('bad')).toBe('bad');
  });
});
