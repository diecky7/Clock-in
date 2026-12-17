/** Today's local date as YYYY-MM-DD. */
export function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * The current time as YYYY-MM-DDTHH:MM, rounded to the nearest 30 minutes (:00–:14 → :00, :15–:44 → :30,
 * :45–:59 → the next hour). Wall-clock minutes only, so a daylight-saving change never shifts it; 11:45 PM becomes
 * 12:00 AM of the next day.
 */
export function roundedNow(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const rounded = Math.floor((now.getHours() * 60 + now.getMinutes() + 15) / 30) * 30
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (rounded >= 1440 ? 1 : 0))
  const inDay = rounded % 1440
  return `${day.getFullYear()}-${p(day.getMonth() + 1)}-${p(day.getDate())}T${p(Math.floor(inDay / 60))}:${p(inDay % 60)}`
}
