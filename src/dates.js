// Date helpers.
//
// Book dates (finished, started, lent, due, session dates) are stored as plain calendar
// days in "YYYY-MM-DD" form. They must be created and read in the reader's own time zone:
// building them with toISOString() or parsing them with new Date('YYYY-MM-DD') uses UTC,
// which shifts evening entries to the next day and 1 January entries to the previous year.

const pad = (n) => String(n).padStart(2, '0');

/** Today's calendar date in the reader's time zone, as "YYYY-MM-DD". */
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Converts a stored value (calendar day, ISO timestamp, Firestore Timestamp, Date) to a Date, or null. */
export function toDate(value) {
  if (!value) return null;
  let d;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(trimmed);
  } else if (typeof value.toDate === 'function') {
    d = value.toDate();
  } else {
    d = new Date(value);
  }
  return isNaN(d.getTime()) ? null : d;
}

/** Calendar year of a stored date, or NaN when it cannot be read. */
export function yearOf(value) {
  const d = toDate(value);
  return d ? d.getFullYear() : NaN;
}

/** Sortable number for a stored date (0 when missing). */
export function dateValue(value) {
  const d = toDate(value);
  return d ? d.getTime() : 0;
}

/** One display format everywhere: "Dec 28, 2026" unless other Intl options are given. */
export function formatDate(value, options) {
  if (!value) return '';
  const d = toDate(value);
  if (!d) return String(value);
  const opts = { ...(options || { month: 'short', day: 'numeric', year: 'numeric' }) };
  delete opts.timeZone; // dates are already local calendar days
  if (Object.keys(opts).length === 0) Object.assign(opts, { month: 'short', day: 'numeric', year: 'numeric' });
  return d.toLocaleDateString('en-US', opts);
}
