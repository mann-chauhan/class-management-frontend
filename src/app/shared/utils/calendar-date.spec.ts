import { addCalendarDays, calendarDateInTimeZone, formatCalendarDate, parseCalendarDate } from './calendar-date';

describe('calendarDateInTimeZone', () => {
  it('uses the configured timezone rather than the browser timezone', () => {
    const instant = new Date('2026-12-13T20:00:00Z');

    expect(calendarDateInTimeZone(instant, 'Asia/Kolkata')).toBe('2026-12-14');
    expect(calendarDateInTimeZone(instant, 'UTC')).toBe('2026-12-13');
    expect(calendarDateInTimeZone(instant, 'America/Los_Angeles')).toBe('2026-12-13');
  });

  it('keeps calendar boundaries and leap days intact', () => {
    expect(calendarDateInTimeZone(new Date('2026-12-31T18:30:00Z'), 'Asia/Kolkata'))
      .toBe('2027-01-01');
    expect(calendarDateInTimeZone(new Date('2024-02-28T18:30:00Z'), 'Asia/Kolkata'))
      .toBe('2024-02-29');
  });

  it('uses the institution calendar date at early-morning and late-evening UTC boundaries', () => {
    // 01:30 in Kolkata on June 15 is still June 14 in UTC.
    expect(calendarDateInTimeZone(new Date('2026-06-14T20:00:00Z'), 'Asia/Kolkata'))
      .toBe('2026-06-15');
    // The institution date rolls over at 18:30 UTC, not at UTC midnight.
    expect(calendarDateInTimeZone(new Date('2026-06-15T18:29:59Z'), 'Asia/Kolkata'))
      .toBe('2026-06-15');
    expect(calendarDateInTimeZone(new Date('2026-06-15T18:30:00Z'), 'Asia/Kolkata'))
      .toBe('2026-06-16');
  });

  it('returns an empty string for missing or invalid values', () => {
    expect(calendarDateInTimeZone(null, 'Asia/Kolkata')).toBe('');
    expect(calendarDateInTimeZone(undefined, 'Asia/Kolkata')).toBe('');
    expect(calendarDateInTimeZone(new Date(Number.NaN), 'Asia/Kolkata')).toBe('');
  });
});

describe('ISO calendar date operations', () => {
  it('preserves leap days and month transitions without browser-timezone conversion', () => {
    expect(addCalendarDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addCalendarDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(formatCalendarDate('2024-02-29')).toBe('29 Feb 2024');
  });

  it('rejects null-like and invalid calendar dates', () => {
    expect(parseCalendarDate('2026-02-29')).toBeNull();
    expect(parseCalendarDate('')).toBeNull();
    expect(addCalendarDays('invalid', 1)).toBe('');
    expect(formatCalendarDate('2026-02-29')).toBe('—');
  });
});
