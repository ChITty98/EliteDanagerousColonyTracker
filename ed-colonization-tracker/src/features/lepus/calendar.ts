import { createContext, useContext } from 'react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A day of the run, as the page shows it. */
export type DateOf = (day: number) => string;

/**
 * The game's calendar (1.77.0): a run's day N as the date the game shows on it, "18 Nov 3312" (the real date in UTC,
 * 1,286 years on). `day0` is the date of the run's day 0, as the server works it out. Without it the day stays "day N".
 */
export function calendarFrom(day0: string | null | undefined): DateOf {
  const base = day0 ? Date.parse(`${day0}T00:00:00Z`) : NaN;
  if (!Number.isFinite(base)) return (day) => `day ${day}`;
  return (day) => {
    const d = new Date(base + day * 86400000);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 1286}`;
  };
}

/** The run's calendar, for whatever deep in the page shows a day. The page provides it; outside it, "day N". */
export const CalendarContext = createContext<DateOf>(calendarFrom(null));
export const useDateOf = (): DateOf => useContext(CalendarContext);
