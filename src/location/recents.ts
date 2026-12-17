import type { Place, Settings, TimeEntry } from '../domain/types'
import { placeKey, shortAddress } from './address'

export const DEFAULT_RECENT_ADDRESSES = 2
export const MAX_RECENT_ADDRESSES = 10

/** How many recent addresses the entry form lists: a whole number from 0 to 10, 2 when unset or unreadable. */
export function recentAddressCount(s: Pick<Settings, 'recentAddressCount'>): number {
  const n = s.recentAddressCount
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_RECENT_ADDRESSES ? n : DEFAULT_RECENT_ADDRESSES
}

/**
 * The addresses he actually worked at, most recent day first, without duplicates and without the ones he removed
 * from the address book. An address the book also knows keeps the book's details.
 */
export function lastWorkedPlaces(entries: TimeEntry[], settings: Pick<Settings, 'recentPlaces' | 'hiddenPlaces'>): Place[] {
  const hidden = new Set(settings.hiddenPlaces ?? [])
  const book = new Map(settings.recentPlaces.map((p) => [placeKey(p.label), p]))
  const seen = new Set<string>()
  const out: Place[] = []
  const newestFirst = [...entries].sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0))
  for (const e of newestFirst) {
    // Within a several-job day the last address is the one he worked most recently.
    for (const p of [...placesOf(e)].reverse()) {
      const key = placeKey(p.label)
      if (hidden.has(key) || seen.has(key)) continue
      seen.add(key)
      out.push({ ...(book.get(key) ?? p), label: shortAddress((book.get(key) ?? p).label) })
    }
  }
  return out
}

/** Every address worked in one entry, in order: the first one, then the others of a several-job day. */
export function placesOf(e: Pick<TimeEntry, 'place' | 'morePlaces'>): Place[] {
  return [e.place, ...(e.morePlaces ?? [])].filter((p): p is Place => Boolean(p))
}
