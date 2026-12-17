import { describe, expect, it } from 'vitest'
import { gapMinutes, mergeDay, mergeTarget } from './merge'
import { SIDE_JOB_ID } from './employers'
import type { Place, TimeEntry } from './types'

const A: Place = { lat: 42.1, lon: -71.1, label: '1 Elm St, Boston, MA' }
const B: Place = { lat: 42.2, lon: -71.2, label: '2 Oak Ave, Quincy, MA' }
const C: Place = { lat: 42.3, lon: -71.3, label: '3 Pine Rd, Revere, MA' }
const e = (id: string, start: string, end: string, extra: Partial<TimeEntry> = {}): TimeEntry =>
  ({ id, employerId: 'acme', start: `2026-10-05T${start}`, end: `2026-10-05T${end}`, breakMin: 0, rateCents: 3000, ...extra }) as TimeEntry

describe('gapMinutes', () => {
  it('is the time between the two jobs, whichever comes first, and 0 when they touch or overlap', () => {
    expect(gapMinutes(e('a', '07:00', '10:00'), e('b', '13:00', '17:00'))).toBe(180)
    expect(gapMinutes(e('a', '13:00', '17:00'), e('b', '07:00', '10:00'))).toBe(180)
    expect(gapMinutes(e('a', '07:00', '10:00'), e('b', '10:00', '12:00'))).toBe(0)
    expect(gapMinutes(e('a', '07:00', '11:00'), e('b', '10:00', '12:00'))).toBe(0)
  })
  it('works across midnight', () => {
    const night = e('a', '20:00', '20:00', { end: '2026-10-06T02:00' })
    expect(gapMinutes(night, { start: '2026-10-06T03:30', end: '2026-10-06T05:00' })).toBe(90)
  })
})

describe('mergeTarget', () => {
  const none = new Set<string>()
  it('picks the same employer, day and rate', () => {
    expect(mergeTarget([e('a', '07:00', '10:00')], e('n', '13:00', '17:00'), none)?.id).toBe('a')
  })
  it('never a side job, another employer, another rate, another day, or one a payment touched', () => {
    const inc = e('n', '13:00', '17:00')
    expect(mergeTarget([e('a', '07:00', '10:00')], { ...inc, employerId: SIDE_JOB_ID }, none)).toBeUndefined()
    expect(mergeTarget([e('a', '07:00', '10:00', { employerId: 'bay' })], inc, none)).toBeUndefined()
    expect(mergeTarget([e('a', '07:00', '10:00', { rateCents: 3200 })], inc, none)).toBeUndefined()
    expect(mergeTarget([{ ...e('a', '07:00', '10:00'), start: '2026-10-04T07:00', end: '2026-10-04T10:00' }], inc, none)).toBeUndefined()
    expect(mergeTarget([e('a', '07:00', '10:00')], inc, new Set(['a']))).toBeUndefined()
  })
  it('with several the one that ends last, and never itself', () => {
    const day = [e('a', '07:00', '09:00'), e('b', '09:30', '11:00')]
    expect(mergeTarget(day, e('n', '13:00', '15:00'), none)?.id).toBe('b')
    expect(mergeTarget([e('n', '07:00', '09:00')], e('n', '07:00', '09:00'), none)).toBeUndefined()
  })
})

describe('mergeDay', () => {
  it('starts with the first job, ends with the last, addresses in order, the gap counted as work', () => {
    const m = mergeDay(e('a', '07:00', '10:00', { place: A, breakMin: 15 }), e('n', '13:00', '17:00', { place: B, breakMin: 30 }), 'work')
    expect(m).toMatchObject({ id: 'a', start: '2026-10-05T07:00', end: '2026-10-05T17:00', breakMin: 45, place: A, morePlaces: [B], rateCents: 3000 })
  })
  it('the gap can be added to the break instead', () => {
    const m = mergeDay(e('a', '07:00', '10:00'), e('n', '13:00', '17:00'), 'break')
    expect(m.breakMin).toBe(180)
  })
  it('an earlier job put in later goes first; the same address twice in a row shows once; a third adds on', () => {
    const day = mergeDay(e('a', '13:00', '17:00', { place: B }), e('n', '07:00', '10:00', { place: A }), 'work')
    expect(day).toMatchObject({ start: '2026-10-05T07:00', end: '2026-10-05T17:00', place: A, morePlaces: [B] })
    const same = mergeDay(e('a', '07:00', '10:00', { place: A }), e('n', '10:00', '12:00', { place: A }), 'work')
    expect(same.place).toEqual(A)
    expect(same.morePlaces).toBeUndefined()
    const three = mergeDay(mergeDay(e('a', '07:00', '10:00', { place: A }), e('n', '10:00', '12:00', { place: B }), 'work'), e('m', '12:00', '15:00', { place: C }), 'work')
    expect([three.place, ...(three.morePlaces ?? [])]).toEqual([A, B, C])
  })
  it('overlap keeps only the earlier entry\'s break, so the day is never shorter than it was', () => {
    const m = mergeDay(e('a', '07:00', '15:30', { breakMin: 30 }), e('n', '12:00', '13:00', { breakMin: 30 }), 'work')
    expect(m).toMatchObject({ start: '2026-10-05T07:00', end: '2026-10-05T15:30', breakMin: 30 })
  })
  it('overlapping jobs are counted once (union), and an entry without addresses stays without', () => {
    const m = mergeDay(e('a', '07:00', '11:00'), e('n', '10:00', '12:00'), 'work')
    expect(m).toMatchObject({ start: '2026-10-05T07:00', end: '2026-10-05T12:00', breakMin: 0 })
    expect(m.place).toBeUndefined()
    expect(m.morePlaces).toBeUndefined()
  })
})
