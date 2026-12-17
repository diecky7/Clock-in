import { beforeEach, describe, expect, it } from 'vitest'
import type { Place, TimeEntry } from '../domain/types'
import { resetDbForTests } from './db'
import * as repo from './repo'

const A: Place = { lat: 42.1, lon: -71.1, label: '1 Elm St, Boston, MA' }
const B: Place = { lat: 42.2, lon: -71.2, label: '2 Oak Ave, Quincy, MA' }
const e = (id: string, start: string, end: string, extra: Partial<TimeEntry> = {}): TimeEntry =>
  ({ id, employerId: 'acme', start: `2026-10-05T${start}`, end: `2026-10-05T${end}`, breakMin: 0, rateCents: 3000, ...extra }) as TimeEntry
const day = () => repo.listEntriesBetween('2026-10-05', '2026-10-05')

beforeEach(async () => {
  await resetDbForTests()
})

describe('saveNewEntry', () => {
  it('without join it just saves', async () => {
    await repo.saveEntry(e('a', '07:00', '10:00'))
    expect(await repo.saveNewEntry(e('n', '10:00', '12:00'), { join: false })).toEqual({ kind: 'saved' })
    expect(await day()).toHaveLength(2)
  })

  it('with nothing else that day it saves', async () => {
    expect((await repo.saveNewEntry(e('n', '10:00', '12:00'), { join: true })).kind).toBe('saved')
    expect(await day()).toHaveLength(1)
  })

  it('asks (and writes nothing) when there is time between, then joins with the answer', async () => {
    const first = e('a', '07:00', '10:00', { place: A })
    await repo.saveEntry(first)
    const asked = await repo.saveNewEntry(e('n', '13:00', '17:00', { place: B }), { join: true })
    expect(asked).toMatchObject({ kind: 'ask', gap: 180 })
    expect(await day()).toEqual([first])
    const joined = await repo.saveNewEntry(e('n', '13:00', '17:00', { place: B }), { join: true, gap: 'work' })
    expect(joined.kind).toBe('merged')
    expect(await day()).toEqual([expect.objectContaining({ id: 'a', start: '2026-10-05T07:00', end: '2026-10-05T17:00', breakMin: 0, place: A, morePlaces: [B] })])
  })

  it('touching jobs join without asking, and Undo gives back exactly the earlier record', async () => {
    const first = e('a', '07:00', '10:00', { place: A, breakMin: 15 })
    await repo.saveEntry(first)
    const r = await repo.saveNewEntry(e('n', '10:00', '12:00', { breakMin: 15 }), { join: true })
    if (r.kind !== 'merged') throw new Error('expected a merge')
    expect(r.prev).toEqual(first)
    expect(await day()).toEqual([expect.objectContaining({ end: '2026-10-05T12:00', breakMin: 30 })])
    await repo.saveEntry(r.prev) // what Undo does
    expect(await day()).toEqual([first])
  })

  it('with older same-day duplicates it joins the one that ends last and leaves the other alone', async () => {
    const early = e('x', '05:00', '06:00')
    const late = e('y', '07:00', '09:00')
    await repo.saveEntry(early)
    await repo.saveEntry(late)
    await repo.saveNewEntry(e('n', '09:00', '11:00'), { join: true })
    const all = await day()
    expect(all).toHaveLength(2)
    expect(all.find((x) => x.id === 'x')).toEqual(early)
    expect(all.find((x) => x.id === 'y')).toMatchObject({ end: '2026-10-05T11:00' })
  })

  it('never joins a side job, a paid entry (by id or by allocation), another rate or employer', async () => {
    await repo.saveEntry(e('p1', '04:00', '05:00'))
    await repo.saveEntry(e('p2', '05:00', '06:00'))
    await repo.savePayment({ id: 'pay1', date: '2026-10-05', entryIds: ['p1'], expenseIds: [], expectedCents: 3000, receivedCents: 3000, method: 'cash', keepShortfall: false, createdAt: 1 })
    await repo.savePayment({ id: 'pay2', date: '2026-10-05', entryIds: [], expenseIds: [], expectedCents: 3000, receivedCents: 3000, method: 'cash', keepShortfall: false, kind: 'full', allocations: { p2: 3000 }, createdAt: 2 })
    await repo.saveEntry(e('r', '06:00', '07:00', { rateCents: 3500 }))
    await repo.saveEntry(e('o', '07:00', '08:00', { employerId: 'bay' }))
    expect((await repo.saveNewEntry(e('n', '08:00', '09:00'), { join: true })).kind).toBe('saved')
    expect((await repo.saveNewEntry(e('s', '09:00', '10:00', { employerId: 'side-job' }), { join: true })).kind).toBe('saved')
    expect(await day()).toHaveLength(6)
  })

  it('two at once cannot both read the old day: the second sees the first', async () => {
    await repo.saveEntry(e('a', '07:00', '10:00'))
    const [r1, r2] = await Promise.all([
      repo.saveNewEntry(e('n1', '10:00', '12:00'), { join: true }),
      repo.saveNewEntry(e('n2', '12:00', '14:00'), { join: true }),
    ])
    expect([r1.kind, r2.kind]).toEqual(['merged', 'merged'])
    expect(await day()).toEqual([expect.objectContaining({ id: 'a', start: '2026-10-05T07:00', end: '2026-10-05T14:00' })])
  })
})

describe('several addresses in a day', () => {
  const two = e('m', '07:00', '17:00', { place: A, morePlaces: [B] })

  it('the address book and Places know every address of the day', async () => {
    await repo.saveEntry(two)
    expect((await repo.listAllPlaces()).map((p) => p.label)).toEqual([A.label, B.label])
    // Recent addresses: the one worked last comes first.
    expect((await repo.listPlacesAndServices()).lastWorked.map((p) => p.label)).toEqual([B.label, A.label])
  })

  it("a visit counts for each address but the day's hours for none", async () => {
    await repo.saveEntry(two)
    await repo.saveEntry(e('s', '07:00', '09:00', { id: 's', place: B, start: '2026-10-06T07:00', end: '2026-10-06T09:00' }))
    expect(await repo.placeHistory(A.label)).toMatchObject({ times: 1, minutes: 0 })
    expect(await repo.placeHistory(B.label)).toMatchObject({ times: 2, minutes: 120 })
  })
})
