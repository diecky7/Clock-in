import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import DateTimeField from '../components/DateTimeField'
import EmployerPicker from '../components/EmployerPicker'
import Modal from '../components/Modal'
import MoneyInput from '../components/MoneyInput'
import { formatUSD } from '../domain/money'
import { Field, PrimaryButton, Screen, inputCls } from '../components/ui'
import * as repo from '../data/repo'
import { ALL_EMPLOYERS, activeEmployers, SIDE_JOB_ID, defaultEmployerId, homeEmployerFor, isSideJob } from '../domain/employers'
import { rateOn } from '../domain/rates'
import { formatClock, formatDuration, shiftMinutes, validateShift } from '../domain/time'
import type { GapChoice } from '../domain/merge'
import { roundedNow, today } from '../domain/today'
import type { Employer, Place, Settings, TimeEntry } from '../domain/types'
import { addDays } from '../domain/weeks'
import { getCurrentPosition, reverseGeocode, searchAddress } from '../location/geocode'
import { copyText, placeKey, shortAddress } from '../location/address'
import { DEFAULT_NEARBY_FT, formatDistance, nearestWithin } from '../location/distance'
import { recentAddressCount } from '../location/recents'
import { navigate } from '../router'
import { offerUndo } from '../undo'

// The map library is large; load it only when this form opens.
const MapPicker = lazy(() => import('../location/MapPicker'))

const MAX_SERVICE = 80
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

function parseBreak(text: string): number {
  const n = Math.floor(Number(text))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function defaultsFor(date: string, settings: Settings) {
  const [y, m, d] = date.split('-').map(Number)
  const day = settings.schedule[new Date(y, m - 1, d).getDay()] ?? settings.schedule.find(Boolean) ?? repo.DEFAULT_DAY
  const start = `${date}T${day.in}`
  const sameDayEnd = `${date}T${day.out}`
  let end = sameDayEnd > start ? sameDayEnd : `${addDays(date, 1)}T${day.out}`
  // Logging today: Out is the time it is now, to the nearest 30 minutes (when that is after In).
  if (date === today()) {
    const now = roundedNow()
    if (now > start) end = now
  }
  return { start, end, breakMin: day.breakMin }
}

export default function EntryForm({ id, initialDate }: { id?: string; initialDate?: string }) {
  const editing = id !== undefined && id !== 'new'
  const [ready, setReady] = useState(false)
  const [missing, setMissing] = useState(false)
  const [employers, setEmployers] = useState<Employer[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [allPlaces, setAllPlaces] = useState<Place[]>([])
  // Where he worked most recently, newest day first (the "Recent addresses" list).
  const [lastWorked, setLastWorked] = useState<Place[]>([])
  const [existing, setExisting] = useState<TimeEntry | null>(null)

  const [employerId, setEmployerId] = useState('')
  // A new one goes to the employer chosen on the home screen; the choice is only offered under "All employers".
  const [fixedEmployer, setFixedEmployer] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [breakText, setBreakText] = useState('0')
  const [place, setPlace] = useState<Place | null>(null)
  // The other addresses of a day at several jobs (the first one is `place`).
  const [more, setMore] = useState<Place[]>([])
  const [outTouched, setOutTouched] = useState(false)
  const [service, setService] = useState('')
  const [rateCents, setRateCents] = useState<number | null>(null)
  const [services, setServices] = useState<string[]>([])
  // With no real employer, "Log a side job" skips the "Add an employer first" screen.
  const [sideChosen, setSideChosen] = useState(false)
  // Generated once, so a retry after a failed save cannot create a second entry.
  const newId = useRef(crypto.randomUUID())
  const busy = useRef(false)

  const [errors, setErrors] = useState<{ start?: string; end?: string; brk?: string; rate?: string }>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // A second job today with time between it and the earlier one: he says how that time counts.
  const [ask, setAsk] = useState<{ gap: number; target: TimeEntry; before: boolean } | null>(null)

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [suggestions, setSuggestions] = useState<Place[]>([])
  const [locNote, setLocNote] = useState('')
  const [gpsBusy, setGpsBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [nearby, setNearby] = useState<{ existing: Place; found: Place; ft: number } | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      const [all, s, lists] = await Promise.all([repo.listEmployers(), repo.getSettings(), repo.listPlacesAndServices()])
      const { places, lastWorked: worked, services: svc } = lists
      const entry = editing ? ((await repo.getEntry(id)) ?? null) : null
      if (!alive) return
      if (editing && !entry) {
        setMissing(true)
        setReady(true)
        return
      }
      const choices = all.filter((e) => !e.archived || e.id === entry?.employerId)
      setEmployers(choices)
      setSettings(s)
      setAllPlaces(places)
      setLastWorked(worked)
      setServices(svc)
      setExisting(entry)
      setRateCents(entry && isSideJob(entry.employerId) ? entry.rateCents : (s.sideJobRateCents ?? null))
      if (entry) {
        setEmployerId(entry.employerId)
        setStart(entry.start)
        setEnd(entry.end)
        setBreakText(String(entry.breakMin))
        setPlace(entry.place ?? null)
        setMore(entry.morePlaces ?? [])
        setService(entry.service ?? '')
        setOutTouched(true)
      } else {
        const d = defaultsFor(initialDate ?? today(), s)
        const home = homeEmployerFor(all, s)
        setFixedEmployer(home !== ALL_EMPLOYERS)
        setEmployerId(home !== ALL_EMPLOYERS ? home : defaultEmployerId(all, s.lastEmployerId))
        setStart(d.start)
        setEnd(d.end)
        setBreakText(String(d.breakMin))
      }
      setReady(true)
    })()
    return () => {
      alive = false
    }
  }, [id, editing, initialDate])

  // Coming back to the app later in the day: an Out nobody touched follows the clock.
  useEffect(() => {
    if (!ready || editing || missing || outTouched) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !DATETIME.test(start) || start.slice(0, 10) !== today()) return
      const now = roundedNow()
      if (now > start) setEnd(now)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [ready, editing, missing, outTouched, start])

  // Once the user picks, drags or clears the address, the automatic GPS fix must not overwrite it.
  const userChose = useRef(false)
  function setPlaceByUser(p: Place | null) {
    userChose.current = true
    setNearby(null)
    setPlace(p)
  }

  async function useGps(auto = false) {
    setGpsBusy(true)
    setLocNote('')
    try {
      const pos = await getCurrentPosition()
      let p: Place
      try {
        p = await reverseGeocode(pos.lat, pos.lon)
      } catch {
        p = { lat: pos.lat, lon: pos.lon, label: `${pos.lat.toFixed(5)}, ${pos.lon.toFixed(5)}` }
      }
      p = { ...p, detail: { ...p.detail, accuracyM: Math.round(pos.accuracyM) } }
      if (auto && userChose.current) return
      setPlace(p)
      const near = nearestWithin(pos, allPlaces, settings?.nearbyFeet ?? DEFAULT_NEARBY_FT)
      setNearby(near && placeKey(near.place.label) !== placeKey(p.label) ? { existing: near.place, found: p, ft: near.ft } : null)
    } catch {
      if (!(auto && userChose.current)) setLocNote("Couldn't get your location. Search for an address instead.")
    } finally {
      setGpsBusy(false)
    }
  }

  // New entries start on the current GPS position.
  const askedGps = useRef(false)
  useEffect(() => {
    if (!ready || editing || missing || askedGps.current) return
    askedGps.current = true
    void useGps(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, editing, missing])

  // Debounced address search; a newer keystroke aborts the previous request.
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setSuggestions([])
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      searchAddress(q, ctl.signal)
        .then((r) => {
          setSuggestions(r)
          setLocNote('')
        })
        .catch((err: unknown) => {
          if ((err as { name?: string }).name === 'AbortError') return
          setSuggestions([])
          setLocNote('Address search needs a connection. You can still save without one.')
        })
    }, 400)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [query])

  function changeStart(v: string) {
    const before = start
    setStart(v)
    if (outTouched || !DATETIME.test(v)) return
    const date = v.slice(0, 10)
    if (settings && date !== before.slice(0, 10)) {
      // Another day: Out follows that day's schedule (only today gets the current time).
      setEnd(defaultsFor(date, settings).end)
    } else if (DATETIME.test(end)) {
      // Same day, another In: keep Out's time of day.
      const time = end.slice(11)
      setEnd(`${date}T${time}` > v ? `${date}T${time}` : `${addDays(date, 1)}T${time}`)
    }
  }

  function choose(p: Place) {
    setPlaceByUser(p)
    setQuery('')
    setOpen(false)
    setLocNote('')
  }

  const brk = parseBreak(breakText)
  const shift = { start, end, breakMin: brk }
  const valid = DATETIME.test(start) && DATETIME.test(end) && validateShift(shift) === null
  const sideJob = isSideJob(employerId)
  const rateOk = rateCents !== null && rateCents > 0
  const saveLabel = valid
    ? `Save · ${formatDuration(shiftMinutes(shift))}${sideJob && rateOk ? ` · ${formatUSD(Math.round((shiftMinutes(shift) * rateCents) / 60))}` : ''}`
    : 'Save'

  async function save(gap?: GapChoice) {
    const next: typeof errors = {}
    if (!DATETIME.test(start)) next.start = 'Enter a date and time'
    if (!DATETIME.test(end)) next.end = 'Enter a date and time'
    if (!next.start && !next.end) {
      const v = validateShift(shift)
      if (v === 'OUT_BEFORE_IN') next.end = 'Out must be after In'
      if (v === 'BREAK_TOO_LONG') next.brk = 'Break is longer than the shift'
    }
    if (sideJob && !rateOk) next.rate = 'Enter a valid rate'
    setErrors(next)
    const employer = employers.find((e) => e.id === employerId)
    // One save at a time: `saving` is state, so a very fast second tap can still see the old value.
    if (next.start || next.end || next.brk || next.rate || !employer || saving || busy.current) return

    busy.current = true
    setSaving(true)
    setSaveError('')
    const date = start.slice(0, 10)
    const keepRate = existing && existing.employerId === employerId
    // The rate is remembered for the next side job only from a new entry or from the latest side-job entry.
    const latest = sideJob ? await repo.latestSideJobEntry().catch(() => undefined) : undefined
    const remember = sideJob && (!existing || !isSideJob(existing.employerId) || latest?.id === existing.id)
    const cleanService = service.trim().slice(0, MAX_SERVICE)
    // Removing the first address of a several-job day makes the next one the first.
    const main = place ?? more[0] ?? null
    const rest = place ? more : more.slice(1)
    const entry: TimeEntry = {
      id: existing?.id ?? newId.current,
      employerId,
      start,
      end,
      breakMin: brk,
      rateCents: sideJob ? rateCents! : keepRate ? existing.rateCents : rateOn(employer, date),
      ...(sideJob && cleanService ? { service: cleanService } : {}),
      ...(main ? { place: { ...main, label: shortAddress(main.label) } } : {}),
      ...(rest.length ? { morePlaces: rest } : {}),
    }
    try {
      // A new entry for today joins the day's earlier one of the same employer: one record per day.
      const join = !existing && !sideJob && date === today()
      let result: repo.NewEntryResult = { kind: 'saved' }
      if (existing) await repo.saveEntry(entry)
      else result = await repo.saveNewEntry(entry, { join, gap })
      if (result.kind === 'ask') {
        setAsk({ gap: result.gap, target: result.target, before: entry.end <= result.target.start })
        return
      }
      setAsk(null)
      await repo.rememberEmployer(employerId)
      if (remember) await repo.saveSettings({ ...(await repo.getSettings()), sideJobRateCents: rateCents! }).catch(() => undefined)
      if (place) await repo.addRecentPlace(place).catch(() => undefined)
      const prev = existing
      if (result.kind === 'merged') {
        const before = result.prev
        offerUndo("Added to today's entry", () => repo.saveEntry(before))
      } else offerUndo(prev ? 'Entry updated' : 'Entry added', () => (prev ? repo.saveEntry(prev) : repo.deleteEntry(entry.id)))
      navigate('/')
    } catch {
      setSaveError("Couldn't save. Free some space on your iPhone and try again.")
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const title = editing ? 'Edit entry' : 'New entry'
  if (!ready) return <Screen title={title} back="/" backLabel="Cancel">{null}</Screen>
  if (missing) {
    return (
      <Screen title={title} back="/" backLabel="Cancel">
        <p className="mt-2 text-muted">This entry no longer exists.</p>
      </Screen>
    )
  }

  const noRealEmployer = !employers.some((e) => !isSideJob(e.id))
  if (noRealEmployer && !existing && !fixedEmployer && !sideChosen) {
    return (
      <Screen title={title} back="/" backLabel="Cancel">
        <p className="mt-2 text-muted">Add an employer first.</p>
        <button type="button" onClick={() => navigate('/settings/employer/new')} className="mt-2 min-h-11 w-full rounded-full bg-accent font-semibold text-accent-fg">
          Add employer
        </button>
        <button
          type="button"
          onClick={() => {
            setEmployerId(SIDE_JOB_ID)
            setSideChosen(true)
          }}
          className="mt-2 min-h-11 w-full rounded-full border border-border font-semibold"
        >
          Log a side job
        </button>
      </Screen>
    )
  }

  const recents = lastWorked.slice(0, settings ? recentAddressCount(settings) : 0)
  const q = query.trim().toLowerCase()
  const saved = q ? allPlaces.filter((p) => p.label.toLowerCase().includes(q)).slice(0, 4) : []
  const list = q ? [...saved, ...suggestions.filter((s) => !saved.some((p) => placeKey(p.label) === placeKey(s.label)))] : recents

  return (
    <Screen title={title} back="/" backLabel="Cancel">
      {fixedEmployer ? (
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-base text-muted">
            For <span className="font-semibold text-fg">{employers.find((e) => e.id === employerId)?.name ?? 'Employer'}</span>
          </p>
          {activeEmployers(employers).length > 1 && (
            <button type="button" className="-my-2 min-h-11 shrink-0 rounded-full px-3 text-base font-semibold text-soft" onClick={() => setFixedEmployer(false)}>
              Change
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2">
          <EmployerPicker employers={employers} value={employerId} onChange={setEmployerId} />
        </div>
      )}

      {sideJob && (
        <>
          <Field label="Service" htmlFor="service">
            <input
              id="service"
              className={inputCls}
              placeholder="What you did, for whom"
              autoComplete="off"
              maxLength={MAX_SERVICE}
              list="service-suggestions"
              value={service}
              onChange={(e) => setService(e.target.value)}
            />
            <datalist id="service-suggestions">
              {services.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="Hourly rate" htmlFor="side-rate" error={errors.rate}>
            <MoneyInput id="side-rate" cents={rateCents} onChange={setRateCents} />
          </Field>
        </>
      )}

      <DateTimeField label="In" value={start} onChange={changeStart} error={errors.start} />
      <DateTimeField
        label="Out"
        value={end}
        onChange={(v) => {
          setOutTouched(true)
          setEnd(v)
        }}
        error={errors.end}
      />

      <Field label="Break (min)" htmlFor="break" error={errors.brk}>
        <input
          id="break"
          type="number"
          inputMode="numeric"
          min={0}
          className={inputCls}
          value={breakText}
          onChange={(e) => setBreakText(e.target.value)}
        />
      </Field>

      <div className="mt-5">
        <span className="label">Location</span>
        <div className="relative">
          <input
            aria-label="Address"
            className={inputCls}
            placeholder="Search an address"
            autoComplete="off"
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
            }}
          />
          {open && list.length > 0 && (
            <ul
              aria-label={query.trim() ? 'Suggestions' : 'Recent addresses'}
              className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-border bg-bg shadow-lg"
              onMouseDown={(e) => e.preventDefault()}
            >
              {list.map((p) => (
                <li key={`${p.label}-${p.lat}-${p.lon}`} className="border-t border-border first:border-t-0">
                  <button type="button" onClick={() => choose(p)} className="min-h-11 w-full px-3 py-1 text-left">
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => void useGps()}
          disabled={gpsBusy}
          className="pill mt-2 disabled:opacity-50"
        >
          {gpsBusy ? 'Finding you…' : 'Use my location'}
        </button>
        {locNote && (
          <p role="status" className="mt-2 text-sm text-muted">
            {locNote}
          </p>
        )}
        <div className="mt-2">
          <Suspense fallback={<div className="h-60 w-full rounded-2xl bg-surface" />}>
            <MapPicker value={place} onChange={setPlaceByUser} fallback={lastWorked[0] ?? allPlaces[0] ?? null} />
          </Suspense>
        </div>
        {place && (
          <div className="mt-2 flex items-center justify-between gap-3">
            <p data-testid="chosen-place" className="text-sm">
              {shortAddress(place.label)}
            </p>
            <div className="flex shrink-0">
              <button
                type="button"
                onClick={async () => {
                  if (await copyText(shortAddress(place.label))) {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1800)
                  }
                }}
                className="min-h-11 px-2 text-sm text-muted"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button type="button" onClick={() => setPlaceByUser(null)} className="min-h-11 px-2 text-sm text-muted">
                Remove
              </button>
            </div>
          </div>
        )}
        {more.length > 0 && (
          <div className="mt-2">
            <p className="text-sm text-muted">Also worked at</p>
            <ul aria-label="Other addresses" className="mt-1">
              {more.map((p, i) => (
                <li key={`${p.label}-${i}`} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm">{shortAddress(p.label)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${shortAddress(p.label)}`}
                    onClick={() => setMore((all) => all.filter((_, n) => n !== i))}
                    className="min-h-11 shrink-0 px-2 text-sm text-muted"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {saveError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {saveError}
        </p>
      )}
      <div className="mt-2">
        <PrimaryButton type="button" disabled={saving} onClick={() => void save()}>
          {saveLabel}
        </PrimaryButton>
      </div>
      {ask && (
        <Modal label="Time between jobs" onClose={() => setAsk(null)}>
          <h2 className="px-2 pt-1 text-center text-xl font-semibold">Time between jobs</h2>
          <p className="mt-2 px-2 text-center text-base text-muted">
            Today's entry is {formatClock(ask.target.start.slice(11))} – {formatClock(ask.target.end.slice(11))}. This job {ask.before ? 'ends' : 'starts'}{' '}
            {formatDuration(ask.gap)} {ask.before ? 'before it' : 'later'}. How should that time count?
          </p>
          <div className="mt-2 grid gap-2">
            <button type="button" disabled={saving} className="min-h-11 rounded-full bg-accent px-4 font-semibold text-accent-fg" onClick={() => void save('work')}>
              Count as work
            </button>
            <button type="button" disabled={saving} className="min-h-11 rounded-full border border-border px-4 font-semibold" onClick={() => void save('break')}>
              Count as break
            </button>
            <button type="button" className="min-h-11 px-4 text-base text-muted" onClick={() => setAsk(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
      {nearby && (
        <Modal label="Saved address nearby" onClose={() => setNearby(null)}>
          <h2 className="px-2 pt-1 text-center text-xl font-semibold">Saved address nearby</h2>
          <p className="mt-2 px-2 text-center text-base text-muted">
            You're about {formatDistance(nearby.ft)} from an address you already have. Which one should this entry use?
          </p>
          <div className="mt-2 overflow-hidden rounded-2xl bg-bg">
            <div className="border-b border-border px-4 py-1">
              <p className="text-sm text-muted">Saved</p>
              <p className="text-base font-medium">{shortAddress(nearby.existing.label)}</p>
            </div>
            <div className="px-4 py-1">
              <p className="text-sm text-muted">Found here</p>
              <p className="text-base">{shortAddress(nearby.found.label)}</p>
            </div>
          </div>
          <div className="mt-2 grid gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full bg-accent px-4 font-semibold text-accent-fg"
              onClick={() => setPlaceByUser(nearby.existing)}
            >
              Use saved address
            </button>
            <button
              type="button"
              className="min-h-11 rounded-full border border-border bg-bg px-4 font-medium"
              onClick={() => setPlaceByUser(nearby.found)}
            >
              Use new address
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  )
}
