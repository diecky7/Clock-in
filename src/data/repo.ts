import { shiftMinutes } from '../domain/time'
import { placeKey, shortAddress } from '../location/address'
import { lastWorkedPlaces, placesOf } from '../location/recents'
import { gapMinutes, mergeDay, mergeTarget, type GapChoice } from '../domain/merge'
import { SIDE_JOB } from '../domain/employers'
import { itemStates, itemValues, owedItems, type OwedItem } from '../domain/payments'
import type { Account, Employer, Expense, Payment, Place, Settings, TimeEntry, NextJob } from '../domain/types'
import {
  getDb,
  type PhotoRecord,
  SETTINGS_KEY,
  STORE_EMPLOYERS,
  STORE_ENTRIES,
  STORE_EXPENSES,
  STORE_PHOTOS,
  STORE_SETTINGS,
  STORE_PAYMENTS,
} from './db'

export const DEFAULT_DAY = { in: '07:00', out: '15:30', breakMin: 30 }

export function defaultSettings(): Settings {
  const day = () => ({ ...DEFAULT_DAY })
  return {
    weekStartsOn: 0,
    schedule: [null, day(), day(), day(), day(), day(), null],
    recentPlaces: [],
  }
}

/** Stored employers, then the built-in Side job (unless a stored record with that id exists). */
export async function listEmployers(): Promise<Employer[]> {
  const stored = await (await getDb()).getAll(STORE_EMPLOYERS)
  return stored.some((e) => e.id === SIDE_JOB.id) ? stored : [...stored, SIDE_JOB]
}
export async function saveEmployer(e: Employer): Promise<void> {
  if (e.id === SIDE_JOB.id) return // built in, never stored
  await (await getDb()).put(STORE_EMPLOYERS, e)
}

/** Distinct services of past side-job entries, most recent first. */
export async function listServices(limit = 20): Promise<string[]> {
  return servicesFrom(await (await getDb()).getAll(STORE_ENTRIES), limit)
}
function servicesFrom(all: TimeEntry[], limit = 20): string[] {
  const entries = all.filter((e) => e.employerId === SIDE_JOB.id && e.service?.trim())
  entries.sort((a, b) => b.start.localeCompare(a.start))
  const seen = new Set<string>()
  const out: string[] = []
  for (const e of entries) {
    const s = e.service!.trim()
    if (seen.has(s.toLowerCase())) continue
    seen.add(s.toLowerCase())
    out.push(s)
    if (out.length >= limit) break
  }
  return out
}

/** The side-job entry with the latest start, if any. */
export async function latestSideJobEntry(): Promise<TimeEntry | undefined> {
  const all = (await (await getDb()).getAll(STORE_ENTRIES)).filter((e) => e.employerId === SIDE_JOB.id)
  return all.sort((a, b) => b.start.localeCompare(a.start))[0]
}

/** Address list and service suggestions for the entry form, from one pass over the entries. */
/** Sets the next job's address, or clears it. */
export async function setNextJob(job: NextJob | undefined): Promise<void> {
  const { nextJob: _old, ...rest } = await getSettings()
  await saveSettings(job ? { ...rest, nextJob: job } : rest)
}

export async function listPlacesAndServices(): Promise<{ places: Place[]; lastWorked: Place[]; services: string[] }> {
  const [settings, entries] = await Promise.all([getSettings(), (await getDb()).getAll(STORE_ENTRIES)])
  return { places: placesFrom(settings, entries), lastWorked: lastWorkedPlaces(entries, settings), services: servicesFrom(entries) }
}

export async function listEntriesBetween(fromDate: string, toDate: string): Promise<TimeEntry[]> {
  if (fromDate > toDate) return []
  // Upper bound sorts after any `${toDate}T…` string, even with seconds.
  const range = IDBKeyRange.bound(`${fromDate}T00:00`, `${toDate}T\uffff`)
  return (await getDb()).getAllFromIndex(STORE_ENTRIES, 'start', range)
}
export async function getEntry(id: string): Promise<TimeEntry | undefined> {
  return (await getDb()).get(STORE_ENTRIES, id)
}
export async function saveEntry(e: TimeEntry): Promise<void> {
  await (await getDb()).put(STORE_ENTRIES, e)
}
export async function deleteEntry(id: string): Promise<void> {
  await (await getDb()).delete(STORE_ENTRIES, id)
}

/** What saving a new entry did. */
export type NewEntryResult =
  | { kind: 'saved' }
  /** It joined an earlier entry of the same day; `prev` is that entry as it was, for Undo. */
  | { kind: 'merged'; merged: TimeEntry; prev: TimeEntry }
  /** It would join an earlier entry with time in between: nothing was written, he must say how to count the gap. */
  | { kind: 'ask'; gap: number; target: TimeEntry }

/**
 * Saves a new entry. With `join`, one of the same employer and day (not a side job, not touched by a payment) takes
 * it in: one record per day. All in one transaction, so a double tap or a second tab cannot add it twice.
 */
export async function saveNewEntry(e: TimeEntry, opts: { join: boolean; gap?: GapChoice }): Promise<NewEntryResult> {
  const db = await getDb()
  const tx = db.transaction([STORE_ENTRIES, STORE_PAYMENTS], 'readwrite')
  const entries = tx.objectStore(STORE_ENTRIES)
  if (opts.join) {
    const date = e.start.slice(0, 10)
    const sameDay = await entries.index('start').getAll(IDBKeyRange.bound(`${date}T00:00`, `${date}T\uffff`))
    const touched = new Set<string>()
    for (const p of await tx.objectStore(STORE_PAYMENTS).getAll()) {
      p.entryIds.forEach((id) => touched.add(id))
      Object.keys(p.allocations ?? {}).forEach((id) => touched.add(id))
    }
    const target = mergeTarget(sameDay, e, touched)
    if (target) {
      const gap = gapMinutes(target, e)
      if (gap > 0 && !opts.gap) {
        await tx.done
        return { kind: 'ask', gap, target }
      }
      const merged = mergeDay(target, e, opts.gap ?? 'work')
      await entries.put(merged)
      await tx.done
      return { kind: 'merged', merged, prev: target }
    }
  }
  await entries.put(e)
  await tx.done
  return { kind: 'saved' }
}

export async function listExpensesBetween(fromDate: string, toDate: string): Promise<Expense[]> {
  if (fromDate > toDate) return []
  const range = IDBKeyRange.bound(fromDate, toDate)
  return (await getDb()).getAllFromIndex(STORE_EXPENSES, 'date', range)
}
export async function getExpense(id: string): Promise<Expense | undefined> {
  return (await getDb()).get(STORE_EXPENSES, id)
}
export async function saveExpense(e: Expense): Promise<void> {
  await (await getDb()).put(STORE_EXPENSES, e)
}
export async function deleteExpense(id: string): Promise<void> {
  const db = await getDb()
  const tx = db.transaction([STORE_EXPENSES, STORE_PHOTOS], 'readwrite')
  const expense = await tx.objectStore(STORE_EXPENSES).get(id)
  if (expense) {
    for (const photoId of expense.photoIds) await tx.objectStore(STORE_PHOTOS).delete(photoId)
  }
  await tx.objectStore(STORE_EXPENSES).delete(id)
  await tx.done
}

// Photos are stored as raw bytes + MIME type (robust across IndexedDB implementations).
export async function putPhoto(blob: Blob): Promise<string> {
  const id = crypto.randomUUID()
  const bytes = await blobToArrayBuffer(blob)
  await (await getDb()).put(STORE_PHOTOS, { id, type: blob.type, bytes })
  return id
}
export async function getPhoto(id: string): Promise<Blob | undefined> {
  const rec = await (await getDb()).get(STORE_PHOTOS, id)
  return rec ? new Blob([rec.bytes], { type: rec.type }) : undefined
}
export async function deletePhoto(id: string): Promise<void> {
  await (await getDb()).delete(STORE_PHOTOS, id)
}

function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as ArrayBuffer)
    r.onerror = () => reject(r.error)
    r.readAsArrayBuffer(blob)
  })
}

export async function getSettings(): Promise<Settings> {
  const s = await (await getDb()).get(STORE_SETTINGS, SETTINGS_KEY)
  return s ?? defaultSettings()
}
export async function rememberEmployer(id: string): Promise<void> {
  if (id === SIDE_JOB.id) return // Side job never becomes the default employer
  const s = await getSettings()
  if (s.lastEmployerId !== id) await saveSettings({ ...s, lastEmployerId: id })
}
export async function saveSettings(s: Settings): Promise<void> {
  await (await getDb()).put(STORE_SETTINGS, s, SETTINGS_KEY)
}
export async function addRecentPlace(p: Place): Promise<void> {
  const s = await getSettings()
  const key = placeKey(p.label)
  const rest = s.recentPlaces.filter((x) => placeKey(x.label) !== key)
  // Using a deleted address again brings it back.
  const hiddenPlaces = s.hiddenPlaces?.filter((k) => k !== key)
  await saveSettings({ ...s, recentPlaces: [{ ...p, label: shortAddress(p.label) }, ...rest], hiddenPlaces })
}

/**
 * Removes an address from the address book, the address search and the "near a saved address" prompt.
 * Past entries keep it, so hours and PDFs don't change.
 */
export async function deletePlace(label: string): Promise<void> {
  const s = await getSettings()
  const key = placeKey(label)
  await saveSettings({
    ...s,
    recentPlaces: s.recentPlaces.filter((x) => placeKey(x.label) !== key),
    hiddenPlaces: [...(s.hiddenPlaces ?? []).filter((k) => k !== key), key],
  })
}

/** Remembers the full lookup details of an address (also adds it to the address book if only entries knew it). */
export async function savePlaceDetail(p: Place, detail: NonNullable<Place['detail']>): Promise<void> {
  const s = await getSettings()
  const key = placeKey(p.label)
  const known = s.recentPlaces.some((x) => placeKey(x.label) === key)
  const recentPlaces = known
    ? s.recentPlaces.map((x) => (placeKey(x.label) === key ? { ...x, detail } : x))
    : [...s.recentPlaces, { ...p, label: shortAddress(p.label), detail }]
  await saveSettings({ ...s, recentPlaces })
}

/**
 * Every address ever worked, most recently used first, without duplicates.
 * Merges the saved address book with the places stored on past entries.
 */
export async function listAllPlaces(): Promise<Place[]> {
  const [settings, entries] = await Promise.all([getSettings(), (await getDb()).getAll(STORE_ENTRIES)])
  return placesFrom(settings, entries)
}
function placesFrom(settings: Settings, entries: TimeEntry[]): Place[] {
  const seen = new Set<string>(settings.hiddenPlaces ?? [])
  const all: Place[] = []
  const add = (p: Place | undefined) => {
    if (p && !seen.has(placeKey(p.label))) {
      seen.add(placeKey(p.label))
      all.push({ ...p, label: shortAddress(p.label) })
    }
  }
  settings.recentPlaces.forEach(add)
  entries.sort((a, b) => b.start.localeCompare(a.start)).forEach((e) => placesOf(e).forEach(add))
  return all
}

export interface EmployerVisits {
  employerId: string
  times: number
  minutes: number
  first: string
  last: string
}

export interface PlaceHistory extends Omit<EmployerVisits, 'employerId' | 'first' | 'last'> {
  first: string | null
  last: string | null
  /** One row per employer that worked here, most recent first. */
  byEmployer: EmployerVisits[]
}

/** How often, when and for whom you worked at an address (matched by its label). */
export async function placeHistory(label: string): Promise<PlaceHistory> {
  const entries = (await (await getDb()).getAll(STORE_ENTRIES)).filter((e) => placesOf(e).some((p) => placeKey(p.label) === placeKey(label)))
  const byId = new Map<string, EmployerVisits>()
  for (const e of entries) {
    const date = e.start.slice(0, 10)
    const v = byId.get(e.employerId) ?? { employerId: e.employerId, times: 0, minutes: 0, first: date, last: date }
    v.times += 1
    // A day at several addresses can't be split between them: it counts as a visit to each, with no hours.
    if (!e.morePlaces?.length) v.minutes += shiftMinutes(e)
    if (date < v.first) v.first = date
    if (date > v.last) v.last = date
    byId.set(e.employerId, v)
  }
  const byEmployer = [...byId.values()].sort((a, b) => b.last.localeCompare(a.last))
  return {
    times: entries.length,
    minutes: byEmployer.reduce((sum, v) => sum + v.minutes, 0),
    first: byEmployer.map((v) => v.first).sort()[0] ?? null,
    last: byEmployer[0]?.last ?? null,
    byEmployer,
  }
}

/**
 * Re-checks every saved ZIP against the USPS list (fixes wrong ZIPs that came from map data).
 * The lookups can take a while, so each fix is written onto what is stored at that moment: an edit saved in
 * the meantime is never overwritten, and a place that changed meanwhile is left alone.
 */
export async function repairZips(): Promise<number> {
  const { safeFixZip } = await import('../location/zip')
  let changed = 0

  const saved = (await getSettings()).recentPlaces
  const fixedBook = new Map<string, Place>()
  for (const p of saved) {
    const fixed = await safeFixZip(p)
    if (fixed !== p) fixedBook.set(placeKey(p.label), fixed)
  }
  if (fixedBook.size) {
    const s = await getSettings()
    let n = 0
    const recentPlaces = s.recentPlaces.map((x) => {
      const f = fixedBook.get(placeKey(x.label))
      if (!f) return x
      n++
      return f
    })
    if (n) {
      changed += n
      await saveSettings({ ...s, recentPlaces })
    }
  }

  const db = await getDb()
  for (const e of await db.getAll(STORE_ENTRIES)) {
    const fixed = new Map<string, Place>()
    for (const p of placesOf(e)) {
      const f = await safeFixZip(p)
      if (f !== p) fixed.set(placeKey(p.label), f)
    }
    if (!fixed.size) continue
    const tx = db.transaction(STORE_ENTRIES, 'readwrite')
    const now = await tx.store.get(e.id)
    if (now) {
      // Only the addresses that are still the ones that were checked; anything else was edited meanwhile.
      let n = 0
      const swap = (p: Place): Place => {
        const f = fixed.get(placeKey(p.label))
        if (!f) return p
        n++
        return f
      }
      const place = now.place ? swap(now.place) : undefined
      const morePlaces = now.morePlaces?.map(swap)
      if (n) {
        await tx.store.put({ ...now, ...(place ? { place } : {}), ...(morePlaces ? { morePlaces } : {}) })
        changed += n
      }
    }
    await tx.done
  }
  return changed
}

// ---- Payments ----------------------------------------------------------------------------------

export async function listPayments(): Promise<Payment[]> {
  return (await getDb()).getAll(STORE_PAYMENTS)
}
export async function getPayment(id: string): Promise<Payment | undefined> {
  return (await getDb()).get(STORE_PAYMENTS, id)
}
export async function savePayment(p: Payment): Promise<void> {
  await (await getDb()).put(STORE_PAYMENTS, p)
}
export async function deletePayment(id: string): Promise<void> {
  await (await getDb()).delete(STORE_PAYMENTS, id)
}

/** Adds a bank account by name; an existing one with the same name (any case) is returned instead. */
export async function createAccount(name: string): Promise<{ account: Account; created: boolean }> {
  // Find-or-create in one transaction, so two quick taps can't make two accounts or lose one.
  const db = await getDb()
  const tx = db.transaction(STORE_SETTINGS, 'readwrite')
  const s = (await tx.store.get(SETTINGS_KEY)) ?? defaultSettings()
  const clean = name.trim().replace(/\s+/g, ' ')
  const found = (s.accounts ?? []).find((a) => a.name.toLowerCase() === clean.toLowerCase())
  if (found) {
    await tx.done
    return { account: found, created: false }
  }
  const account = { id: crypto.randomUUID(), name: clean }
  await tx.store.put({ ...s, accounts: [...(s.accounts ?? []), account] }, SETTINGS_KEY)
  await tx.done
  return { account, created: true }
}
export async function deleteAccount(id: string): Promise<void> {
  const s = await getSettings()
  await saveSettings({ ...s, accounts: (s.accounts ?? []).filter((a) => a.id !== id) })
}

// ---- Undo helpers ------------------------------------------------------------------------------

export interface ExpenseSnapshot {
  id: string
  expense: Expense | undefined
  photos: PhotoRecord[]
}

/** The expense as it is now, with its photo bytes, so it can be put back exactly. */
export async function snapshotExpense(id: string): Promise<ExpenseSnapshot> {
  const db = await getDb()
  const expense = await db.get(STORE_EXPENSES, id)
  const photos = expense ? (await Promise.all(expense.photoIds.map((p) => db.get(STORE_PHOTOS, p)))).filter((p) => p !== undefined) : []
  return { id, expense, photos }
}

/** Puts an expense back as it was in the snapshot (or removes it if it didn't exist), photos included. */
export async function restoreExpense(snap: ExpenseSnapshot): Promise<void> {
  const db = await getDb()
  const tx = db.transaction([STORE_EXPENSES, STORE_PHOTOS], 'readwrite')
  const now = await tx.objectStore(STORE_EXPENSES).get(snap.id)
  const keep = new Set(snap.photos.map((p) => p.id))
  for (const p of now?.photoIds ?? []) if (!keep.has(p)) await tx.objectStore(STORE_PHOTOS).delete(p)
  for (const p of snap.photos) await tx.objectStore(STORE_PHOTOS).put(p)
  if (snap.expense) await tx.objectStore(STORE_EXPENSES).put(snap.expense)
  else await tx.objectStore(STORE_EXPENSES).delete(snap.id)
  await tx.done
}

export async function getEmployer(id: string): Promise<Employer | undefined> {
  return (await getDb()).get(STORE_EMPLOYERS, id)
}
export async function deleteEmployer(id: string): Promise<void> {
  await (await getDb()).delete(STORE_EMPLOYERS, id)
}

/** Puts the address book back as it was (after an address was deleted). */
export async function restorePlaces(prev: Pick<Settings, 'recentPlaces' | 'hiddenPlaces'>): Promise<void> {
  const s = await getSettings()
  await saveSettings({ ...s, recentPlaces: prev.recentPlaces, hiddenPlaces: prev.hiddenPlaces })
}

/**
 * Everything dated before `date` that isn't received yet, with its value. Used to settle older work in bulk.
 */
export async function unpaidBefore(date: string): Promise<{ entries: TimeEntry[]; expenses: Expense[]; itemCents: Record<string, number> }> {
  const db = await getDb()
  const [allEntries, allExpenses, employers, payments, s] = await Promise.all([
    db.getAll(STORE_ENTRIES),
    db.getAll(STORE_EXPENSES),
    listEmployers(),
    listPayments(),
    getSettings(),
  ])
  // Values use whole work weeks (overtime), so they're worked out from every entry.
  const values = itemValues(allEntries, allExpenses, employers, s.weekStartsOn)
  const states = itemStates(values, payments)
  const owed = (id: string) => states.get(id)?.remaining ?? 0
  const entries = allEntries.filter((e) => e.start.slice(0, 10) < date && owed(e.id) > 0)
  const expenses = allExpenses.filter((x) => x.date < date && owed(x.id) > 0)
  // What is still owed on each (partly received ones included).
  const itemCents = Object.fromEntries([...entries, ...expenses].map((i) => [i.id, owed(i.id)]))
  return { entries, expenses, itemCents }
}

/** Everything that is still owed to him, from every employer and every date, oldest first. */
export async function listOwedItems(): Promise<OwedItem[]> {
  const db = await getDb()
  const [entries, expenses, employers, payments, s] = await Promise.all([
    db.getAll(STORE_ENTRIES),
    db.getAll(STORE_EXPENSES),
    listEmployers(),
    listPayments(),
    getSettings(),
  ])
  // Overtime depends on the whole work week, so every entry takes part in the values.
  const values = itemValues(entries, expenses, employers, s.weekStartsOn)
  return owedItems(entries, expenses, values, itemStates(values, payments))
}

/** Last day that has an entry or expense ('' when there is nothing). */
export async function latestDataDate(): Promise<string> {
  const db = await getDb()
  const [entries, expenses] = await Promise.all([db.getAll(STORE_ENTRIES), db.getAll(STORE_EXPENSES)])
  return [...entries.map((e) => e.start.slice(0, 10)), ...expenses.map((x) => x.date)].reduce((a, b) => (b > a ? b : a), '')
}
