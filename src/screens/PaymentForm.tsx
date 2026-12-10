import { useEffect, useMemo, useRef, useState } from 'react'
import AccountPicker, { findAccount } from '../components/AccountPicker'
import DateTimeField from '../components/DateTimeField'
import Modal from '../components/Modal'
import MoneyInput from '../components/MoneyInput'
import { PrimaryButton, Screen } from '../components/ui'
import * as repo from '../data/repo'
import { formatUSD } from '../domain/money'
import { owedCentsOf, planPayment, type OwedItem } from '../domain/payments'
import { today } from '../domain/today'
import type { Account, Employer, Payment } from '../domain/types'
import { navigate } from '../router'
import { DATA_CHANGED, offerUndo } from '../undo'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Oct 5", or "Oct 5, 2025" when it is not this year. */
function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}${y === Number(today().slice(0, 4)) ? '' : `, ${y}`}`
}

/**
 * Money received from one employer. It is taken off what he owes (every date, hours and expenses), oldest first,
 * until it runs out: what is left stays owed, and anything beyond what he owed is a bonus.
 */
export default function PaymentForm({ employer: only }: { employer?: string }) {
  const [employers, setEmployers] = useState<Employer[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [owed, setOwed] = useState<OwedItem[] | null>(null)
  const [who, setWho] = useState('')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState<'cash' | 'zelle' | null>(null)
  const [accountText, setAccountText] = useState('')
  const [accountId, setAccountId] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const [errors, setErrors] = useState<{ who?: string; amount?: string; method?: string; account?: string }>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      const [s, emps, items] = await Promise.all([repo.getSettings(), repo.listEmployers(), repo.listOwedItems()])
      if (!alive) return
      setEmployers(emps)
      setAccounts(s.accounts ?? [])
      setOwed(items)
      // The employer asked for, or the only one who owes anything; otherwise he picks.
      const owing = [...new Set(items.map((i) => i.employerId))]
      setWho(only && owing.includes(only) ? only : owing.length === 1 ? owing[0] : '')
    })()
    return () => {
      alive = false
    }
  }, [only])

  // What is owed changes under the form (an Undo of a payment, say): keep it current, and drop a choice that no longer owes.
  useEffect(() => {
    const refresh = () =>
      void repo.listOwedItems().then((items) => {
        setOwed(items)
        setWho((w) => (items.some((i) => i.employerId === w) ? w : ''))
      })
    window.addEventListener(DATA_CHANGED, refresh)
    return () => window.removeEventListener(DATA_CHANGED, refresh)
  }, [])

  const names = new Map(employers.map((e) => [e.id, e.name]))
  // Who owes anything, and how much.
  const payers = useMemo(() => {
    const m = new Map<string, OwedItem[]>()
    for (const i of owed ?? []) m.set(i.employerId, [...(m.get(i.employerId) ?? []), i])
    return [...m.entries()].map(([id, items]) => ({ id, items, owedCents: owedCentsOf(items) }))
  }, [owed])
  const mine = payers.find((p) => p.id === who)
  const plan = useMemo(() => (mine && amount ? planPayment(mine.items, amount) : null), [mine, amount])

  const creating = useRef(false)
  async function createAccount(name: string): Promise<Account | null> {
    if (creating.current) return null
    creating.current = true
    try {
      const { account: a, created } = await repo.createAccount(name)
      setAccounts((all) => (all.some((x) => x.id === a.id) ? all : [...all, a]))
      setAccountText(a.name)
      setAccountId(a.id)
      setErrors((e) => ({ ...e, account: undefined }))
      if (created) offerUndo(`Account “${a.name}” created`, () => repo.deleteAccount(a.id))
      return a
    } finally {
      creating.current = false
    }
  }

  // An undo elsewhere (e.g. the "Account created" toast) may remove the chosen account.
  useEffect(() => {
    const refresh = () =>
      void repo.getSettings().then((s) => {
        const list = s.accounts ?? []
        setAccounts(list)
        setAccountId((id) => (list.some((a) => a.id === id) ? id : ''))
      })
    window.addEventListener(DATA_CHANGED, refresh)
    return () => window.removeEventListener(DATA_CHANGED, refresh)
  }, [])

  const busy = useRef(false)
  async function save(createdId?: string) {
    // One save at a time: a double tap must not log the payment twice.
    if (busy.current) return
    busy.current = true
    try {
      await trySave(createdId)
    } finally {
      busy.current = false
    }
  }

  async function trySave(createdId?: string) {
    // Checked against what is stored now, so a deleted account can never be saved.
    const stored = (await repo.getSettings()).accounts ?? []
    const want = createdId ?? (accountId || findAccount(stored, accountText)?.id || '')
    const acc = stored.some((a) => a.id === want) ? want : ''
    const next: typeof errors = {}
    if (!mine) next.who = 'Choose who paid'
    if (!amount) next.amount = 'Enter the amount received'
    if (!method) next.method = 'Choose how you were paid'
    if (method === 'zelle' && !acc) {
      if (accountText.trim()) {
        // A name that isn't an account yet: ask before creating it.
        setErrors(next)
        if (!next.who && !next.amount) setAsking(accountText.trim())
        return
      }
      next.account = 'Choose the account'
    }
    setErrors(next)
    if (Object.values(next).some(Boolean) || !mine || !amount || !method || saving) return
    // Planned from what is stored right now, so money never lands on something that was received in the meantime.
    const fresh = (await repo.listOwedItems()).filter((i) => i.employerId === mine.id)
    if (fresh.length === 0) {
      setSaveError(`${names.get(mine.id) ?? 'This employer'} doesn't owe you anything any more.`)
      return
    }
    const plan = planPayment(fresh, amount)
    const payment: Payment = {
      id: crypto.randomUUID(),
      date,
      entryIds: plan.touched.filter((i) => i.kind === 'entry').map((i) => i.id),
      expenseIds: plan.touched.filter((i) => i.kind === 'expense').map((i) => i.id),
      expectedCents: plan.owedCents,
      receivedCents: amount,
      method,
      ...(method === 'zelle' ? { accountId: acc } : {}),
      keepShortfall: false,
      // Everything he owed is covered ('full', a bonus included), or part of it is ('partial').
      kind: plan.left > 0 ? 'partial' : 'full',
      allocations: plan.allocations,
      itemCents: Object.fromEntries(plan.touched.map((i) => [i.id, i.value])),
      createdAt: Date.now(),
    }
    setSaving(true)
    setSaveError('')
    try {
      await repo.savePayment(payment)
      offerUndo('Payment received', () => repo.deletePayment(payment.id))
      navigate('/')
    } catch {
      setSaveError("Couldn't save. Free some space on your iPhone and try again.")
    } finally {
      setSaving(false)
    }
  }

  const segBtn = (on: boolean) => `min-h-11 rounded-lg text-base font-medium ${on ? 'bg-accent text-accent-fg' : 'text-muted'}`
  const first = plan?.touched[0]
  const last = plan?.touched.at(-1)

  return (
    <Screen title="Receive payment" back="/">
      {owed && payers.length === 0 && <p className="mt-10 text-center text-muted">Nothing left to receive</p>}
      {owed && payers.length > 0 && (
        <>
          <h2 className="mt-4 text-lg font-semibold">Who paid</h2>
          <div
            role="radiogroup"
            aria-label="Who paid"
            aria-invalid={Boolean(errors.who)}
            aria-describedby={errors.who ? 'who-error' : undefined}
            className="mt-2 divide-y divide-border overflow-hidden rounded-2xl bg-surface"
            onKeyDown={(ev) => {
              const step = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? -1 : 0
              if (!step) return
              ev.preventDefault()
              const at = payers.findIndex((p) => p.id === who)
              const to = payers[(at + step + payers.length) % payers.length]
              setWho(to.id)
              setErrors((e) => ({ ...e, who: undefined }))
              ev.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[payers.indexOf(to)]?.focus()
            }}
          >
            {payers.map((p, n) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={who === p.id}
                tabIndex={who === p.id || (!who && n === 0) ? 0 : -1}
                className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-base"
                onClick={() => {
                  setWho(p.id)
                  setErrors((e) => ({ ...e, who: undefined }))
                }}
              >
                <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${who === p.id ? 'border-accent' : 'border-border'}`}>
                  {who === p.id && <span className="size-2.5 rounded-full bg-accent" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{names.get(p.id) ?? 'Employer'}</span>
                <span className="shrink-0 text-right">
                  <span className="block tabular-nums">{formatUSD(p.owedCents)}</span>
                  <span className="block text-sm text-muted">owes you</span>
                </span>
              </button>
            ))}
          </div>
          {errors.who && (
            <p id="who-error" role="alert" className="mt-1 text-sm text-danger">
              {errors.who}
            </p>
          )}

          <div className="mt-6">
            <label htmlFor="received" className="mb-1 block text-sm text-muted">
              Amount received
            </label>
            <MoneyInput
              id="received"
              cents={amount}
              onChange={(c) => {
                setAmount(c)
                setErrors((e) => ({ ...e, amount: undefined }))
              }}
            />
            {mine && (
              <button type="button" className="mt-1 min-h-11 px-1 text-base text-muted" onClick={() => {
                  setAmount(mine.owedCents)
                  setErrors((e) => ({ ...e, amount: undefined }))
                }}
              >
                Use {formatUSD(mine.owedCents)}, all of it
              </button>
            )}
            {errors.amount && (
              <p role="alert" className="mt-1 text-sm text-danger">
                {errors.amount}
              </p>
            )}
          </div>
          {plan && first && last && (
            <div aria-live="polite" className="mt-1 space-y-1 px-1 text-base">
              <p className="flex justify-between gap-4">
                <span className="text-muted">Pays off, oldest first</span>
                <span className="tabular-nums">{first.date === last.date ? shortDate(first.date) : `${shortDate(first.date)} – ${shortDate(last.date)}`}</span>
              </p>
              {plan.left > 0 && (
                <p className="flex justify-between gap-4">
                  <span className="text-muted">Left to receive</span>
                  <span className="font-semibold tabular-nums">{formatUSD(plan.left)}</span>
                </p>
              )}
              {plan.bonus > 0 && (
                <p className="flex justify-between gap-4">
                  <span className="text-muted">Bonus</span>
                  <span className="font-semibold tabular-nums">+{formatUSD(plan.bonus)}</span>
                </p>
              )}
            </div>
          )}

          <DateTimeField type="date" label="Received on" value={date} onChange={(v) => v && setDate(v)} />

          <div className="mt-4">
            <span className="mb-1 block text-sm text-muted">Paid by</span>
            <div role="group" aria-label="Paid by" className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
              <button type="button" aria-pressed={method === 'cash'} className={segBtn(method === 'cash')} onClick={() => setMethod('cash')}>
                Cash
              </button>
              <button type="button" aria-pressed={method === 'zelle'} className={segBtn(method === 'zelle')} onClick={() => setMethod('zelle')}>
                Zelle
              </button>
            </div>
            {errors.method && (
              <p role="alert" className="mt-1 text-sm text-danger">
                {errors.method}
              </p>
            )}
          </div>
          {method === 'zelle' && (
            <AccountPicker
              accounts={accounts}
              text={accountText}
              onText={(t) => {
                setAccountText(t)
                setErrors((e) => ({ ...e, account: undefined }))
              }}
              value={accountId}
              onPick={setAccountId}
              onCreate={(name) => void createAccount(name)}
              error={errors.account}
            />
          )}

          {saveError && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {saveError}
            </p>
          )}
          <PrimaryButton className="mt-6 w-full" disabled={saving} onClick={() => void save()}>
            Save · {formatUSD(amount ?? 0)}
          </PrimaryButton>
        </>
      )}

      {asking && (
        <Modal label="Create account" onClose={() => setAsking(null)}>
          <p className="px-2 pt-1 text-center text-lg font-semibold">Create the account “{asking}”?</p>
          <p className="mt-1 px-2 text-center text-base text-muted">There is no account with this name yet.</p>
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              className="min-h-12 rounded-full bg-accent px-4 font-semibold text-accent-fg"
              onClick={() => {
                const name = asking
                setAsking(null)
                void createAccount(name).then((a) => a && save(a.id))
              }}
            >
              Create and save
            </button>
            <button type="button" className="min-h-12 rounded-full px-4 text-muted" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  )
}
