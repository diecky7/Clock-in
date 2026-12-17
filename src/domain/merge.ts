import { isSideJob } from './employers'
import type { Place, TimeEntry } from './types'
import { placeKey } from '../location/address'
import { placesOf } from '../location/recents'

/** What to do with the time between two jobs of the same day. */
export type GapChoice = 'work' | 'break'

const min = (dt: string) => Number(dt.slice(11, 13)) * 60 + Number(dt.slice(14, 16))
const dayOf = (dt: string) => dt.slice(0, 10)
/** Minutes between two 'YYYY-MM-DDTHH:MM' (a day apart at most is all that matters here). */
function between(a: string, b: string): number {
  const [ya, ma, da] = dayOf(a).split('-').map(Number)
  const [yb, mb, db] = dayOf(b).split('-').map(Number)
  const days = Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000)
  return days * 1440 + min(b) - min(a)
}

/**
 * The entry a new one of the same day joins, or undefined when it stays on its own. Same employer, same day,
 * same rate, never a side job, and never one that any payment already touches (that would change what was paid).
 * With several candidates the one that ends last is used; the others are never touched.
 */
export function mergeTarget(sameDay: TimeEntry[], incoming: TimeEntry, touchedByPayment: Set<string>): TimeEntry | undefined {
  if (isSideJob(incoming.employerId)) return undefined
  return sameDay
    .filter(
      (e) =>
        e.id !== incoming.id &&
        e.employerId === incoming.employerId &&
        dayOf(e.start) === dayOf(incoming.start) &&
        e.rateCents === incoming.rateCents &&
        !touchedByPayment.has(e.id),
    )
    .sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0))[0]
}

/** Minutes between the two jobs; 0 when they touch or overlap. */
export function gapMinutes(a: Pick<TimeEntry, 'start' | 'end'>, b: Pick<TimeEntry, 'start' | 'end'>): number {
  if (b.start >= a.end) return between(a.end, b.start)
  if (a.start >= b.end) return between(b.end, a.start)
  return 0
}

/**
 * The day after adding `incoming` to `target`: starts with the first job, ends with the last, the addresses in the
 * order they were worked, both breaks added (overlapping jobs: the earlier entry's only). The gap between the jobs counts as work, or is added to the break.
 */
export function mergeDay(target: TimeEntry, incoming: TimeEntry, gap: GapChoice): TimeEntry {
  const first = incoming.start < target.start ? incoming : target
  const second = first === target ? incoming : target
  const places: Place[] = []
  for (const p of [...placesOf(first), ...placesOf(second)]) {
    const last = places.at(-1)
    if (!last || placeKey(last.label) !== placeKey(p.label)) places.push(p)
  }
  const gapMin = gap === 'break' ? gapMinutes(target, incoming) : 0
  // Jobs that overlap are one stretch of time, not two: only the earlier entry's break counts, so the day is never
  // shorter than the job it already had.
  const overlap = incoming.start < target.end && incoming.end > target.start
  const { morePlaces: _drop, place: _p, ...rest } = target
  return {
    ...rest,
    start: first.start,
    end: incoming.end > target.end ? incoming.end : target.end,
    breakMin: overlap ? target.breakMin : target.breakMin + incoming.breakMin + gapMin,
    ...(places[0] ? { place: places[0] } : {}),
    ...(places.length > 1 ? { morePlaces: places.slice(1) } : {}),
  }
}
