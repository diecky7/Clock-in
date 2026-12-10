import { describe, expect, it } from 'vitest'
import { allocateOldestFirst, balanceCents, itemStates, itemValues, owedCentsOf, owedItems, planPayment, toReceiveCents, type OwedItem } from './payments'
import type { Employer, Expense, Payment, TimeEntry } from './types'

const emp = { id: 'e', name: 'A', overtimeEnabled: true, archived: false, rates: [] } as Employer
const shift = (d: string, h = 10): TimeEntry =>
  ({ id: d, employerId: 'e', start: `${d}T07:00`, end: `${d}T${String(7 + h).padStart(2, '0')}:00`, breakMin: 0, rateCents: 2000 }) as TimeEntry
const pay = (p: Partial<Payment>): Payment => ({
  id: 'p', date: '2026-10-10', entryIds: [], expenseIds: [], expectedCents: 0, receivedCents: 0, method: 'cash', keepShortfall: false, createdAt: 1, ...p,
})

describe('payments', () => {
  // Mon–Fri 10 h at $20 = 50 h: Friday is all overtime ($300).
  const entries = ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02'].map((d) => shift(d))
  const expense = { id: 'x', employerId: 'e', date: '2026-10-01', amountCents: 1500, description: 'paint', photoIds: [] } as Expense
  const values = itemValues(entries, [expense], [emp], 0)
  const all = [...entries.map((e) => e.id), 'x']

  it('values each shift with the overtime it really earned', () => {
    expect(values.get('2026-09-28')).toBe(20000)
    expect(values.get('2026-10-02')).toBe(30000)
    expect(values.get('x')).toBe(1500)
  })

  it('a full payment settles its items, even when less was accepted', () => {
    const ids = ['2026-09-28', '2026-09-29']
    const p = pay({ kind: 'full', entryIds: ids, expectedCents: 40000, receivedCents: 39000, allocations: { '2026-09-28': 20000, '2026-09-29': 20000 } })
    const st = itemStates(values, [p])
    expect(st.get('2026-09-28')?.status).toBe('paid')
    expect(toReceiveCents(all, st)).toBe(111500 - 40000)
  })

  it('a partial payment fills the oldest first and leaves the rest owed', () => {
    const owed = all.slice(0, 3).map((id) => ({ id, owed: values.get(id)! }))
    const alloc = allocateOldestFirst(owed, 30000)
    expect(alloc).toEqual({ '2026-09-28': 20000, '2026-09-29': 10000 })
    const st = itemStates(values, [pay({ kind: 'partial', entryIds: Object.keys(alloc), expectedCents: 60000, receivedCents: 30000, allocations: alloc })])
    expect(st.get('2026-09-28')?.status).toBe('paid')
    expect(st.get('2026-09-29')).toMatchObject({ status: 'partial', received: 10000, remaining: 10000 })
    expect(st.get('2026-09-30')?.status).toBe('open')
    expect(toReceiveCents(all, st)).toBe(111500 - 30000)
  })

  it('partial money in whole cents never spills a fraction onto the next item', () => {
    const owed = [{ id: 'a', owed: 18041.67 }, { id: 'b', owed: 18041.67 }, { id: 'c', owed: 18041.67 }]
    expect(allocateOldestFirst(owed, 18042)).toEqual({ a: 18041.67 })
    expect(allocateOldestFirst(owed, 36084)).toEqual({ a: 18041.67, b: 18041.67 })
    expect(allocateOldestFirst(owed, 20000)).toEqual({ a: 18041.67, b: 1958 })
  })

  it('two payments add up on the same item', () => {
    const p1 = pay({ id: 'a', kind: 'partial', entryIds: ['2026-09-28'], allocations: { '2026-09-28': 5000 }, createdAt: 1 })
    const p2 = pay({ id: 'b', kind: 'full', entryIds: ['2026-09-28'], allocations: { '2026-09-28': 15000 }, createdAt: 2 })
    const st = itemStates(values, [p1, p2]).get('2026-09-28')!
    expect(st.status).toBe('paid')
    expect(st.payments.map((p) => p.id)).toEqual(['b', 'a'])
  })

  it('an item edited after it was paid owes what it grew by', () => {
    const p = pay({ entryIds: ['2026-09-28'], expectedCents: 20000, receivedCents: 20000, allocations: { '2026-09-28': 20000 } })
    const grown = new Map(values).set('2026-09-28', 26000)
    expect(itemStates(grown, [p]).get('2026-09-28')).toMatchObject({ status: 'partial', remaining: 6000 })
  })

  it('reads older payments: full at their value then, or kept shortfall shared in proportion', () => {
    const old = pay({ entryIds: ['2026-09-28'], expenseIds: ['x'], expectedCents: 21500, receivedCents: 20000, itemCents: { '2026-09-28': 20000, x: 1500 } })
    expect(toReceiveCents(['2026-09-28', 'x'], itemStates(values, [old]))).toBe(0)
    const kept = { ...old, keepShortfall: true }
    expect(toReceiveCents(['2026-09-28', 'x'], itemStates(values, [kept]))).toBe(1500)
  })

  describe('what an employer owes, and a payment against it', () => {
    const states = itemStates(values, [])
    const open = owedItems(entries, [expense], values, states)

    it('lists everything still owed, oldest first, shifts before expenses on the same day', () => {
      expect(open.map((i) => i.id)).toEqual(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', 'x', '2026-10-02'])
      expect(open.map((i) => i.owed)).toEqual([20000, 20000, 20000, 20000, 1500, 30000])
    })

    it('leaves out what was already received and keeps the rest of a part-paid item', () => {
      const p = pay({ id: 'a', kind: 'partial', entryIds: ['2026-09-28', '2026-09-29'], allocations: { '2026-09-28': 20000, '2026-09-29': 5000 } })
      const left = owedItems(entries, [expense], values, itemStates(values, [p]))
      expect(left.map((i) => [i.id, i.owed])).toEqual([['2026-09-29', 15000], ['2026-09-30', 20000], ['2026-10-01', 20000], ['x', 1500], ['2026-10-02', 30000]])
    })

    it('less than owed pays the oldest first and leaves the rest owed', () => {
      const plan = planPayment(open, 50000) // owed $1,115.00
      expect(plan.owedCents).toBe(111500)
      expect(plan.allocations).toEqual({ '2026-09-28': 20000, '2026-09-29': 20000, '2026-09-30': 10000 })
      expect(plan.touched.map((i) => i.id)).toEqual(['2026-09-28', '2026-09-29', '2026-09-30'])
      expect(plan).toMatchObject({ left: 61500, bonus: 0 })
    })

    it('exactly what is owed settles everything, with no bonus', () => {
      const plan = planPayment(open, 111500)
      expect(plan.touched).toHaveLength(6)
      expect(plan).toMatchObject({ left: 0, bonus: 0 })
    })

    it('more than owed settles everything and the extra is a bonus', () => {
      const plan = planPayment(open, 115000)
      expect(plan.allocations['2026-10-02']).toBe(30000)
      expect(plan).toMatchObject({ left: 0, bonus: 3500 })
    })

    it('a cent under what is owed leaves exactly one cent owed', () => {
      const plan = planPayment(open, 111499)
      expect(plan.left).toBe(1)
      expect(plan.touched).toHaveLength(6)
      expect(plan.allocations['2026-10-02']).toBe(29999)
    })

    it('what is left is what Home will show afterwards, whatever the fractions of a cent', () => {
      const mk = (owed: number[]): OwedItem[] =>
        owed.map((o, n) => ({ kind: 'entry', id: `i${n}`, date: `2026-10-0${n + 1}`, employerId: 'e', owed: o, value: o }))
      for (const owed of [[10.6, 10.6, 10.6], [10.4, 10.4, 10.4], [10040.4, 10040.4], [10.4, 10.6, 10.4, 10.6], [291.67, 291.67, 291.66, 0.7]]) {
        const items = mk(owed)
        const total = owedCentsOf(items)
        for (let cents = 1; cents < total; cents++) {
          const plan = planPayment(items, cents)
          const st = itemStates(new Map(items.map((i) => [i.id, i.owed])), [pay({ kind: 'partial', entryIds: plan.touched.map((i) => i.id), allocations: plan.allocations })])
          expect(toReceiveCents(items.map((i) => i.id), st), `${owed} paying ${cents}`).toBe(plan.left)
        }
        // Paying what is shown, or more, always settles it.
        expect(planPayment(items, total)).toMatchObject({ left: 0, bonus: 0 })
        expect(planPayment(items, total + 7)).toMatchObject({ left: 0, bonus: 7 })
      }
    })

    it('three items of 10.6¢: paying 31¢ of the 32¢ shown leaves exactly 1¢', () => {
      const items: OwedItem[] = [1, 2, 3].map((n) => ({ kind: 'entry', id: `i${n}`, date: `2026-10-0${n}`, employerId: 'e', owed: 10.6, value: 10.6 }))
      expect(planPayment(items, 31)).toMatchObject({ owedCents: 32, left: 1, bonus: 0 })
    })

    it('balances: per employer, rounded once each, then added up', () => {
      const it = (id: string, employerId: string, owed: number): OwedItem => ({ kind: 'entry', id, date: '2026-10-01', employerId, owed, value: owed })
      const items = [it('a', 'e1', 10.6), it('b', 'e2', 10.6)]
      expect(balanceCents(items, 'e1')).toBe(11)
      expect(balanceCents(items, 'nobody')).toBe(0)
      expect(balanceCents(items)).toBe(22) // each shows $0.11; not round(21.2) = 21
    })
  })
})
