const LIMA_TIMEZONE = 'America/Lima';

/**
 * Returns the current calendar date in America/Lima as YYYY-MM-DD.
 */
export function todayInLima(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LIMA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Returns the current UTC timestamp in ISO 8601 format.
 */
export function nowIsoUtc(now: Date = new Date()): string {
  return now.toISOString();
}

/**
 * Adds `days` to a YYYY-MM-DD date string and returns YYYY-MM-DD.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

export interface CampaignCalendarLike {
  fechaInicio: string;
  totalDias: number;
}

/**
 * Last campaign day (`YYYY-MM-DD`): day `totalDias` starting at `fechaInicio`.
 * `totalDias` is clamped to at least 1, so a campaign always ends on or after
 * its start date.
 */
export function campaignEndISO(calendario: CampaignCalendarLike): string {
  return addDaysToIsoDate(calendario.fechaInicio, Math.max(1, calendario.totalDias) - 1);
}

/**
 * Compares `validUntil` (YYYY-MM-DD) against today in America/Lima.
 */
export function isExpiredInLima(
  validUntil?: string | null,
  now: Date = new Date(),
): boolean {
  if (!validUntil) {
    return false;
  }
  return todayInLima(now) > validUntil;
}
