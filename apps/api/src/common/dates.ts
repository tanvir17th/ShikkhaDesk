/** `YYYY-MM-DD` ⇄ Date for Postgres DATE columns (always UTC midnight, never shifted). */
export const toDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const fromDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const todayIso = (timeZone = "Asia/Dhaka") => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
