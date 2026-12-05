import { codeFromLink, formatInviteCode, hoursLeft, isCompleteCode, toggleScope, widensScopes } from '../services/sharing';

describe('family sharing helpers', () => {
  it('toggles scopes in a fixed order', () => {
    expect(toggleScope([], 'alerts')).toEqual(['alerts']);
    expect(toggleScope(['alerts'], 'adherence')).toEqual(['adherence', 'alerts']);
    expect(toggleScope(['adherence', 'alerts'], 'alerts')).toEqual(['adherence']);
  });
  it('knows when a change widens access', () => {
    expect(widensScopes(['adherence'], ['adherence', 'readings'])).toBe(true);
    expect(widensScopes(['adherence', 'readings'], ['readings'])).toBe(false);
  });
  it('formats and validates invite codes', () => {
    expect(formatInviteCode('abcd2345')).toBe('ABCD-2345');
    expect(formatInviteCode('ab-cd 23 45 99')).toBe('ABCD-2345');
    expect(formatInviteCode('O0I1L')).toBe('');
    expect(isCompleteCode('ABCD-234')).toBe(false);
    expect(isCompleteCode('ABCD2345')).toBe(true);
  });
  it('reads the code from a share link', () => {
    expect(codeFromLink('coazon://share?code=ABCD-2345')).toBe('ABCD-2345');
    expect(codeFromLink('coazon://share?code=ab')).toBeNull();
    expect(codeFromLink(null)).toBeNull();
  });
  it('counts hours left', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    expect(hoursLeft('2026-12-07T10:00:00Z', now)).toBe(48);
    expect(hoursLeft('2026-12-05T10:30:00Z', now)).toBe(1);
    expect(hoursLeft('2026-12-05T09:00:00Z', now)).toBe(0);
  });
});
