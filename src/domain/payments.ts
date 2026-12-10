import { computeWeek } from './pay'
import type { Employer, Expense, Payment, TimeEntry } from './types'
import { weekStartOf } from './weeks'

/**
 * What each entry and expense is worth, in exact (unrounded) cents. Overtime is judged on the whole work week,
 * so pass every entry of the weeks involved.
 */
export function itemValues(entries: TimeEntry[], expenses: Expense[], employers: Employer[], weekStartsOn: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const ws of new Set(entries.map((e) => weekStartOf(e.start.slice(0, 10), weekStartsOn)))) {
    const w = computeWeek({ weekStart: ws, entries, expenses: [], employers })
    for (const g of w.byEmployer) for (const s of g.splits) out.set(s.entryId, s.regularExact + s.overtimeExact)
  }
  for (const x of expenses) out.set(x.id, x.amountCents)
  return out
}

/** Under half a cent left counts as nothing: values are exact and may carry fractions. */
const EPS = 0.5

/**
 * Exact cents a payment applied to each of its items. Payments made before allocations were stored are read as:
 * fully settling each item at its value then; or, when the rest was kept as owed, the received amount shared out
 * in proportion.
 */
export function allocationsOf(p: Payment, values: Map<string, number>): Record<string, number> {
  if (p.allocations) return p.allocations
  const ids = [...p.entryIds, ...p.expenseIds]
  const worth = (id: string) => p.itemCents?.[id] ?? values.get(id) ?? 0
  const short = p.keepShortfall && p.receivedCents < p.expectedCents && p.expectedCents > 0
  const share = short ? p.receivedCents / p.expectedCents : 1
  return Object.fromEntries(ids.map((id) => [id, worth(id) * share]))
}

export interface ItemState {
  /** Exact cents received for it so far. */
  received: number
  /** Exact cents still owed (never below zero). */
  remaining: number
  status: 'open' | 'partial' | 'paid'
  /** Payments that touched it, newest first. */
  payments: Payment[]
}

/** Where each item stands: open, partly received or received. Items with no payment are simply open. */
export function itemStates(values: Map<string, number>, payments: Payment[]): Map<string, ItemState> {
  const out = new Map<string, ItemState>()
  for (const [id, v] of values) out.set(id, { received: 0, remaining: v, status: v > EPS ? 'open' : 'paid', payments: [] })
  const newest = [...payments].sort((a, b) => b.createdAt - a.createdAt)
  for (const p of newest)
    for (const [id, cents] of Object.entries(allocationsOf(p, values))) {
      const st = out.get(id)
      if (!st) continue // outside the loaded period, or deleted
      st.received += cents
      st.payments.push(p)
    }
  for (const [id, st] of out) {
    const v = values.get(id) ?? 0
    st.remaining = Math.max(0, v - st.received)
    // Nothing owed but never paid (worth $0): no mark at all.
    st.status = st.remaining <= EPS ? (st.payments.length ? 'paid' : 'open') : st.received > EPS ? 'partial' : 'open'
    if (st.remaining <= EPS) st.remaining = 0
  }
  return out
}

/** Still owed for the given items, in whole cents. */
export function toReceiveCents(itemIds: string[], states: Map<string, ItemState>): number {
  return Math.round(itemIds.reduce((s, id) => s + (states.get(id)?.remaining ?? 0), 0))
}

/**
 * Splits money over items, oldest first: each gets what it still owes until the money runs out.
 * `items` must already be in date order.
 */
export function allocateOldestFirst(items: { id: string; owed: number }[], cents: number): Record<string, number> {
  // Money is typed in whole cents against amounts shown rounded, so compare whole cents: an item shown as $180.42
  // is fully paid by $180.42, with no fraction of a cent spilling onto the next one.
  const out: Record<string, number> = {}
  let left = cents
  for (const i of items) {
    if (left <= EPS) break
    const due = Math.round(i.owed)
    if (left >= due) {
      out[i.id] = i.owed
      left -= due
    } else {
      out[i.id] = left
      left = 0
    }
  }
  return out
}

/** One entry or expense that still has money owed on it. */
export interface OwedItem {
  kind: 'entry' | 'expense'
  id: string
  /** Day it belongs to (YYYY-MM-DD). */
  date: string
  employerId: string
  /** Exact cents still owed. */
  owed: number
  /** Exact cents it is worth in all. */
  value: number
}

/** Everything that is still owed, oldest first (same day: shifts before expenses, then by start time). */
export function owedItems(entries: TimeEntry[], expenses: Expense[], values: Map<string, number>, states: Map<string, ItemState>): OwedItem[] {
  const owed = (id: string) => states.get(id)?.remaining ?? values.get(id) ?? 0
  const rows: (OwedItem & { sort: string })[] = [
    ...entries.map((e) => ({ kind: 'entry' as const, id: e.id, date: e.start.slice(0, 10), employerId: e.employerId, owed: owed(e.id), value: values.get(e.id) ?? 0, sort: e.start })),
    ...expenses.map((x) => ({ kind: 'expense' as const, id: x.id, date: x.date, employerId: x.employerId, owed: owed(x.id), value: x.amountCents, sort: `${x.date}T~` })),
  ]
  return rows
    .filter((r) => r.owed > EPS)
    // Plain comparison, not localeCompare: collation would put the "~" that ends an expense's key before digits.
    .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ sort: _sort, ...r }) => r)
}

/** What one employer owes in all, in whole cents (rounded once, the way every screen shows it). */
export function owedCentsOf(items: OwedItem[]): number {
  return Math.round(items.reduce((s, i) => s + i.owed, 0))
}

/** What the given employer owes in all, in whole cents; with no employer, the sum over everyone who owes. */
export function balanceCents(items: OwedItem[], employerId?: string): number {
  const by = new Map<string, OwedItem[]>()
  for (const i of items) if (!employerId || i.employerId === employerId) by.set(i.employerId, [...(by.get(i.employerId) ?? []), i])
  return [...by.values()].reduce((s, list) => s + owedCentsOf(list), 0)
}

/** What one payment from one employer does to what he owes. */
export interface PaymentPlan {
  /** Exact cents applied to each item it reaches. */
  allocations: Record<string, number>
  /** The items it reaches, oldest first. */
  touched: OwedItem[]
  /** What the employer owed before this payment, in whole cents. */
  owedCents: number
  /** Still owed afterwards, as the screens will show it (0 when it settles everything). */
  left: number
  /** Money beyond everything owed: a bonus. */
  bonus: number
}

/**
 * Applies `cents` received from one employer to what he owes, oldest first, until the money runs out.
 * `items` must be that employer's open items, oldest first. Whatever is left afterwards stays owed; whatever is
 * beyond everything owed is a bonus.
 */
export function planPayment(items: OwedItem[], cents: number): PaymentPlan {
  const owedCents = owedCentsOf(items)
  if (cents >= owedCents) {
    return { allocations: Object.fromEntries(items.map((i) => [i.id, i.owed])), touched: items, owedCents, left: 0, bonus: cents - owedCents }
  }
  const allocations: Record<string, number> = {}
  let money = cents
  for (const i of items) {
    // Under half a cent of money is not worth spilling onto the next item.
    if (money <= EPS) break
    const a = Math.min(money, i.owed)
    allocations[i.id] = a
    money -= a
  }
  // Still owed afterwards, counted exactly as Home will count it: an item with half a cent or less left is paid.
  const left = Math.round(items.reduce((s, i) => {
    const r = i.owed - (allocations[i.id] ?? 0)
    return s + (r > EPS ? r : 0)
  }, 0))
  return { allocations, touched: items.filter((i) => allocations[i.id] !== undefined), owedCents, left, bonus: 0 }
}
