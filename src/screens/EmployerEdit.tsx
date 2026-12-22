import { useEffect, useState } from 'react'
import * as repo from '../data/repo'
import { Field, PrimaryButton, Screen, Switch, inputCls } from '../components/ui'
import MoneyInput from '../components/MoneyInput'
import DateTimeField from '../components/DateTimeField'
import { formatUSD } from '../domain/money'
import { addRateChange, rateOn } from '../domain/rates'
import { formatDate } from '../domain/time'
import { today } from '../domain/today'
import { isSideJob } from '../domain/employers'
import type { Employer } from '../domain/types'
import { navigate } from '../router'
import { offerUndo } from '../undo'

export default function EmployerEdit({ id }: { id: string }) {
  const isNew = id === 'new'
  const [loaded, setLoaded] = useState(isNew)
  const [employer, setEmployer] = useState<Employer | null>(null)
  const [name, setName] = useState('')
  const [rate, setRate] = useState<number | null>(null)
  const [overtime, setOvertime] = useState(false)
  const [biweekly, setBiweekly] = useState('')
  const [errors, setErrors] = useState<{ name?: string; rate?: string }>({})
  const [confirmArchive, setConfirmArchive] = useState(false)

  useEffect(() => {
    if (isNew) return
    let alive = true
    void repo.listEmployers().then((all) => {
      if (!alive) return
      const e = isSideJob(id) ? null : (all.find((x) => x.id === id) ?? null)
      setEmployer(e)
      if (e) {
        setName(e.name)
        setRate(rateOn(e, today()))
        setOvertime(e.overtimeEnabled)
        setBiweekly(e.biweeklyStart ?? '')
      }
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [id, isNew])

  async function save() {
    const cents = rate && rate > 0 ? rate : null
    const next: typeof errors = {}
    if (!name.trim()) next.name = 'Enter a name'
    if (cents === null) next.rate = 'Enter a valid rate'
    setErrors(next)
    if (next.name || next.rate || cents === null) return

    let e: Employer = employer ?? {
      id: crypto.randomUUID(),
      name: name.trim(),
      overtimeEnabled: overtime,
      archived: false,
      rates: [{ from: today(), cents }],
    }
    e = { ...e, name: name.trim(), overtimeEnabled: overtime, biweeklyStart: biweekly || undefined }
    if (employer && cents !== rateOn(employer, today())) {
      e = addRateChange(e, { from: today(), cents })
    }
    const before = employer
    await repo.saveEmployer(e)
    const saved = e
    offerUndo(before ? 'Employer updated' : 'Employer added', () => (before ? repo.saveEmployer(before) : repo.deleteEmployer(saved.id)))
    navigate('/settings')
  }

  async function archive() {
    if (!employer) return
    const before = employer
    await repo.saveEmployer({ ...employer, archived: true })
    offerUndo('Employer archived', () => repo.saveEmployer(before))
    navigate('/settings')
  }

  if (!loaded) return <Screen title="Employer" back="/settings">{null}</Screen>

  return (
    <Screen title={isNew ? 'Add employer' : 'Edit employer'} back="/settings">
      <Field label="Name" htmlFor="emp-name" error={errors.name}>
        <input id="emp-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <Field label="Hourly rate" htmlFor="emp-rate" error={errors.rate}>
        <MoneyInput id="emp-rate" cents={rate} onChange={setRate} />
      </Field>
      {!isNew && <p className="mt-2 text-sm text-muted">New rate applies to new entries only</p>}

      <div className="mt-2 flex min-h-11 items-center justify-between rounded-2xl bg-surface px-4">
        <span>Overtime 1.5× after 40 h</span>
        <Switch checked={overtime} onChange={setOvertime} label="Overtime 1.5× after 40 h" />
      </div>

      <DateTimeField type="date" label="Biweekly pay period starts on" value={biweekly} onChange={setBiweekly} className="mt-2" />
      <div className="mt-2 flex items-start justify-between gap-3">
        <p className="text-sm text-muted">Only if this employer differs from the default in Settings. The next ones follow every 14 days.</p>
        {biweekly && (
          <button type="button" onClick={() => setBiweekly('')} className="-mt-2 min-h-11 shrink-0 px-2 text-sm text-muted">
            Clear
          </button>
        )}
      </div>

      {employer && (
        <section className="mt-2 overflow-hidden rounded-b-2xl rounded-t-md bg-surface" aria-label="Rate history">
          <h2 className="bg-title px-4 py-1 text-base font-semibold text-title-fg">Rate history</h2>
          <ul>
            {[...employer.rates].reverse().map((r) => (
              <li key={r.from} className="flex min-h-8 py-1 items-center justify-between border-t border-border px-4 first:border-t-0">
                <span>{formatUSD(r.cents)}</span>
                <span className="text-sm text-muted">from {formatDate(r.from)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-2">
        <PrimaryButton type="button" onClick={() => void save()}>
          Save
        </PrimaryButton>
      </div>

      {employer && !confirmArchive && (
        <button
          type="button"
          onClick={() => setConfirmArchive(true)}
          className="mt-2 min-h-11 w-full rounded-full text-base font-medium text-danger"
        >
          Delete employer
        </button>
      )}
      {employer && confirmArchive && (
        <div className="mt-2 rounded-2xl bg-surface p-4" role="group" aria-label="Confirm delete">
          <p className="text-sm">Hide this employer from new entries? Past weeks keep their data.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setConfirmArchive(false)} className="min-h-11 flex-1 rounded-full border border-border">
              Cancel
            </button>
            <button type="button" onClick={() => void archive()} className="min-h-11 flex-1 rounded-full bg-danger font-medium text-accent-fg">
              Archive
            </button>
          </div>
        </div>
      )}
    </Screen>
  )
}
