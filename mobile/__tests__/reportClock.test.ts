jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../services/secureStore', () => ({
  setItemAsync: jest.fn(),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(),
}));
jest.mock('expo-localization', () => ({
  getCalendars: () => [{ timeZone: 'America/Monterrey' }],
  getLocales: () => [{ languageCode: 'es' }],
}));

import { reportClockQuery } from '../services/api';

describe('reportClockQuery', () => {
  it('sends the local day, hour, IANA zone and offset', () => {
    const now = new Date(2026, 11, 4, 20, 15);
    const q = reportClockQuery(30, now, 'America/Monterrey');
    expect(q).toContain('days=30&local_date=2026-12-04&local_hour=20');
    expect(q).toContain('&tz=America%2FMonterrey');
    expect(q).toContain(`&tz_offset=${-now.getTimezoneOffset()}`);
  });

  it('falls back to the offset when the zone is unknown', () => {
    const q = reportClockQuery(7, new Date(2026, 0, 2, 7), null);
    expect(q).not.toContain('tz=');
    expect(q).toMatch(/&tz_offset=-?\d+$/);
  });

  it('reads the device zone by default', () => {
    expect(reportClockQuery(1)).toContain('tz=America%2FMonterrey');
  });
});
