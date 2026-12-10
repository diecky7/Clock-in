import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDbForTests } from '../data/db'
import * as repo from '../data/repo'
import type { Employer } from '../domain/types'
import { dismissUndo } from '../undo'
import PaymentForm from './PaymentForm'
import { DATA_CHANGED } from '../undo'

const acme: Employer = { id: 'e1', name: 'Acme', overtimeEnabled: false, archived: false, rates: [{ from: '2026-01-01', cents: 3000 }] }
const bay: Employer = { ...acme, id: 'e2', name: 'Bay' }

async function seed() {
  await repo.saveEmployer(acme)
  await repo.saveEmployer(bay)
  // Week Oct 4 – 10: two Acme shifts of 8 h at $30 ($240 each), one Bay shift, one Acme expense, and one shift the week after.
  await repo.saveEntry({ id: 't1', employerId: 'e1', start: '2026-10-05T07:00', end: '2026-10-05T15:00', breakMin: 0, rateCents: 3000 })
  await repo.saveEntry({ id: 't2', employerId: 'e1', start: '2026-10-06T07:00', end: '2026-10-06T15:00', breakMin: 0, rateCents: 3000 })
  await repo.saveEntry({ id: 'b1', employerId: 'e2', start: '2026-10-06T07:00', end: '2026-10-06T11:00', breakMin: 0, rateCents: 3000 })
  await repo.saveEntry({ id: 't3', employerId: 'e1', start: '2026-10-12T07:00', end: '2026-10-12T15:00', breakMin: 0, rateCents: 3000 })
  await repo.saveExpense({ id: 'x1', employerId: 'e1', date: '2026-10-07', description: 'Tape', amountCents: 1500, photoIds: [] })
  await repo.saveSettings({ ...(await repo.getSettings()), accounts: [{ id: 'a1', name: 'Santander' }, { id: 'a2', name: 'Bank of America' }] })
}

beforeEach(async () => {
  await resetDbForTests()
  dismissUndo()
})

async function pay(user: ReturnType<typeof userEvent.setup>, amount: string, method: 'Cash' | 'Zelle' = 'Cash') {
  await user.type(screen.getByLabelText('Amount received'), amount)
  await user.click(screen.getByRole('button', { name: method }))
}

describe('PaymentForm', () => {
  it('asks who paid and shows what each one owes; there is nothing to tick', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm />)
    const group = await screen.findByRole('radiogroup', { name: 'Who paid' })
    // Acme: 3 shifts of $240 and a $15 expense, across two weeks. Bay: one $120 shift.
    expect(within(group).getByRole('radio', { name: /Acme/ })).toHaveTextContent('$735.00')
    expect(within(group).getByRole('radio', { name: /Bay/ })).toHaveTextContent('$120.00')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(within(group).getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true)
    await user.type(screen.getByLabelText('Amount received'), '10000')
    await user.click(screen.getByRole('button', { name: 'Cash' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Choose who paid')).toBeInTheDocument()
    expect(await repo.listPayments()).toHaveLength(0)
  })

  it('opened for one employer, that one is already chosen; with only one owing, so is he', async () => {
    await seed()
    const first = render(<PaymentForm employer="e2" />)
    expect(await screen.findByRole('radio', { name: /Bay/ })).toBeChecked()
    first.unmount()
    await repo.deleteEntry('b1')
    render(<PaymentForm />)
    expect(await screen.findByRole('radio', { name: /Acme/ })).toBeChecked()
    expect(screen.queryByRole('radio', { name: /Bay/ })).not.toBeInTheDocument()
  })

  it('less than owed pays the oldest first and the rest stays owed, with no box to tick', async () => {
    await seed()
    const user = userEvent.setup()
    const first = render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    await pay(user, '30000') // $300 of $735
    expect(screen.getByText('Left to receive').nextSibling).toHaveTextContent('$435.00')
    expect(screen.getByText('Pays off, oldest first').nextSibling).toHaveTextContent(/Oct 5.*Oct 6/)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(1))
    // Mon $240 paid, Tue gets $60 of $240; nothing else is touched.
    expect((await repo.listPayments())[0]).toMatchObject({
      kind: 'partial', method: 'cash', expectedCents: 73500, receivedCents: 30000, entryIds: ['t1', 't2'], expenseIds: [],
      allocations: { t1: 24000, t2: 6000 },
    })
    first.unmount()

    // Next time he owes $435.00 and the oldest is paid first again, across weeks.
    render(<PaymentForm employer="e1" />)
    expect(await screen.findByRole('radio', { name: /Acme/ })).toHaveTextContent('$435.00')
    await user.click(screen.getByRole('button', { name: 'Use $435.00, all of it' }))
    expect(screen.getByLabelText('Amount received')).toHaveValue('$435.00')
    await user.click(screen.getByRole('button', { name: 'Cash' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(2))
    const second = (await repo.listPayments()).find((p) => p.entryIds.includes('t3'))!
    expect(second).toMatchObject({ kind: 'full', expectedCents: 43500, receivedCents: 43500, entryIds: ['t2', 't3'], expenseIds: ['x1'] })
    expect(second.allocations).toEqual({ t2: 18000, x1: 1500, t3: 24000 })
  })

  it('more than owed is a bonus: nothing is asked and everything is settled', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    await pay(user, '80000') // $800 against $735
    expect(screen.getByText('Bonus').nextSibling).toHaveTextContent('+$65.00')
    expect(screen.queryByText('Left to receive')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(1))
    expect((await repo.listPayments())[0]).toMatchObject({
      kind: 'full', expectedCents: 73500, receivedCents: 80000, allocations: { t1: 24000, t2: 24000, x1: 1500, t3: 24000 },
    })
  })

  it('needs an amount and a way of paying', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Enter the amount received')).toBeInTheDocument()
    expect(screen.getByText('Choose how you were paid')).toBeInTheDocument()
    expect(await repo.listPayments()).toHaveLength(0)
  })

  it('what was already received is not owed any more', async () => {
    await seed()
    await repo.savePayment({ id: 'p', date: '2026-10-09', entryIds: ['t1'], expenseIds: [], expectedCents: 24000, receivedCents: 24000, method: 'cash', keepShortfall: false, kind: 'full', allocations: { t1: 24000 }, createdAt: 1 })
    render(<PaymentForm employer="e1" />)
    expect(await screen.findByRole('radio', { name: /Acme/ })).toHaveTextContent('$495.00')
  })

  it('follows what is owed when it changes under the form (an Undo of a payment)', async () => {
    await seed()
    const p = { id: 'p', date: '2026-10-09', entryIds: ['t1'], expenseIds: [], expectedCents: 24000, receivedCents: 24000, method: 'cash' as const, keepShortfall: false, kind: 'full' as const, allocations: { t1: 24000 }, createdAt: 1 }
    await repo.savePayment(p)
    render(<PaymentForm employer="e1" />)
    expect(await screen.findByRole('radio', { name: /Acme/ })).toHaveTextContent('$495.00')
    await repo.deletePayment('p')
    act(() => {
      window.dispatchEvent(new Event(DATA_CHANGED))
    })
    await waitFor(() => expect(screen.getByRole('radio', { name: /Acme/ })).toHaveTextContent('$735.00'))
  })

  it('money is planned from what is stored when saving, never onto what was received meanwhile', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    // Monday was received somewhere else after the form opened.
    await repo.savePayment({ id: 'p', date: '2026-10-09', entryIds: ['t1'], expenseIds: [], expectedCents: 24000, receivedCents: 24000, method: 'cash', keepShortfall: false, kind: 'full', allocations: { t1: 24000 }, createdAt: 1 })
    await pay(user, '10000')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(2))
    const mine = (await repo.listPayments()).find((x) => x.id !== 'p')!
    expect(mine.allocations).toEqual({ t2: 10000 })
    expect(mine.entryIds).toEqual(['t2'])
  })

  it('says so when nobody owes anything', async () => {
    render(<PaymentForm />)
    expect(await screen.findByText('Nothing left to receive')).toBeInTheDocument()
  })

  it('Zelle needs a real account; a new name asks before creating it', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    await pay(user, '49500', 'Zelle')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Choose the account')).toBeInTheDocument()

    const field = screen.getByRole('combobox')
    await user.type(field, 'san')
    const list = screen.getByRole('listbox', { name: 'Accounts' })
    expect(within(list).getByRole('option', { name: 'Santander' })).toBeInTheDocument()
    expect(within(list).queryByRole('option', { name: 'Bank of America' })).not.toBeInTheDocument()

    await user.clear(field)
    await user.type(field, 'Citizens')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    const ask = await screen.findByRole('dialog', { name: 'Create account' })
    expect(ask).toHaveTextContent('Create the account “Citizens”?')
    await user.click(within(ask).getByRole('button', { name: 'Create and save' }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(1))
    const s = await repo.getSettings()
    const citizens = s.accounts!.find((a) => a.name === 'Citizens')!
    expect((await repo.listPayments())[0]).toMatchObject({ method: 'zelle', accountId: citizens.id, receivedCents: 49500 })
  })

  it('a typed existing name (any case) is that account, never a new one', async () => {
    await seed()
    const user = userEvent.setup()
    render(<PaymentForm employer="e1" />)
    await screen.findByRole('radio', { name: /Acme/ })
    await pay(user, '10000', 'Zelle')
    await user.type(screen.getByRole('combobox'), 'bank of america')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listPayments()).toHaveLength(1))
    expect((await repo.listPayments())[0].accountId).toBe('a2')
    expect((await repo.getSettings()).accounts).toHaveLength(2)
  })

  it('two quick creates of the same name make one account', async () => {
    const [a, b] = await Promise.all([repo.createAccount('Chase'), repo.createAccount('chase')])
    expect(a.account.id).toBe(b.account.id)
    expect((await repo.getSettings()).accounts).toHaveLength(1)
  })
})
