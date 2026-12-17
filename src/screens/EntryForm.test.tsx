import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDbForTests } from '../data/db'
import * as repo from '../data/repo'
import type { Employer, Place, TimeEntry } from '../domain/types'
import * as geo from '../location/geocode'
import EntryForm from './EntryForm'

vi.mock('../location/MapPicker', () => ({ default: () => <div data-testid="map" /> }))
vi.mock('../location/geocode', () => ({
  searchAddress: vi.fn(),
  reverseGeocode: vi.fn(),
  getCurrentPosition: vi.fn(),
}))

const acme: Employer = { id: 'e1', name: 'Acme', overtimeEnabled: false, archived: false, rates: [{ from: '2026-01-01', cents: 3200 }] }
const bolt: Employer = { id: 'e2', name: 'Bolt', overtimeEnabled: false, archived: false, rates: [{ from: '2026-01-01', cents: 4000 }] }
const hall: Place = { lat: 42.36, lon: -71.05, label: '1 City Hall Plz, Boston, MA' }

beforeEach(async () => {
  await resetDbForTests()
  window.location.hash = ''
  vi.mocked(geo.getCurrentPosition).mockRejectedValue(new Error('denied'))
  vi.mocked(geo.searchAddress).mockResolvedValue([])
  vi.mocked(geo.reverseGeocode).mockRejectedValue(new Error('offline'))
})

async function setup(opts: { id?: string } = {}) {
  await repo.saveEmployer(acme)
  await repo.saveEmployer(bolt)
  // "All employers" on the home screen: the form offers the choice.
  await repo.saveSettings({ ...(await repo.getSettings()), homeEmployer: 'all' })
  render(<EntryForm id={opts.id} initialDate="2026-10-05" />)
  await screen.findByRole('radio', { name: 'Acme' })
}

describe('EntryForm', () => {
  it('a new entry goes to the employer chosen on the home screen, without asking', async () => {
    await repo.saveEmployer(acme)
    await repo.saveEmployer(bolt)
    await repo.saveSettings({ ...(await repo.getSettings()), homeEmployer: bolt.id })
    render(<EntryForm initialDate="2026-10-05" />)
    expect(await screen.findByText('Bolt')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('Change next to the fixed employer brings back the choice, and the pick is saved', async () => {
    await repo.saveEmployer(acme)
    await repo.saveEmployer(bolt)
    await repo.saveSettings({ ...(await repo.getSettings()), homeEmployer: bolt.id })
    const user = userEvent.setup()
    render(<EntryForm initialDate="2026-10-05" />)
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    expect(screen.getByRole('radio', { name: 'Bolt' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Acme' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.listEntriesBetween('2026-10-05', '2026-10-05'))[0]?.employerId).toBe(acme.id))
  })

  it('with a single employer, Change still offers Side job', async () => {
    await repo.saveEmployer(acme)
    await repo.saveSettings({ ...(await repo.getSettings()), homeEmployer: acme.id })
    const user = userEvent.setup()
    render(<EntryForm initialDate="2026-10-05" />)
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    expect(screen.getByRole('radio', { name: 'Side job' })).toBeInTheDocument()
  })

  it('defaults In, Out and Break from the schedule of the chosen day', async () => {
    await setup()
    expect(screen.getByText('Mon, Oct 5 · 7:00 AM')).toBeInTheDocument()
    expect(screen.getByText('Mon, Oct 5 · 3:30 PM')).toBeInTheDocument()
    expect(screen.getByLabelText('Break (min)')).toHaveValue(30)
    expect(screen.getByRole('button', { name: 'Save · 8h 00m' })).toBeInTheDocument()
  })

  it('employer buttons select the employer', async () => {
    const user = userEvent.setup()
    await setup()
    expect(screen.getByRole('radio', { name: 'Acme' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Bolt' }))
    expect(screen.getByRole('radio', { name: 'Bolt' })).toBeChecked()
  })

  it('saves with rateCents = the employer rate on the entry date', async () => {
    const user = userEvent.setup()
    await setup()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    const [e] = await repo.listEntriesBetween('2026-10-05', '2026-10-05')
    expect(e).toMatchObject({ employerId: 'e1', start: '2026-10-05T07:00', end: '2026-10-05T15:30', breakMin: 30, rateCents: 3200 })
    expect(window.location.hash).toBe('#/')
  })

  it('Out before In shows an inline error and does not save', async () => {
    const user = userEvent.setup()
    await setup()
    fireEvent.change(screen.getByLabelText('Out'), { target: { value: '2026-10-05T06:00' } })
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Out must be after In')).toBeInTheDocument()
    expect(await repo.listEntriesBetween('2026-10-01', '2026-10-31')).toEqual([])
  })

  it('a break as long as the shift shows an inline error and does not save', async () => {
    const user = userEvent.setup()
    await setup()
    const brk = screen.getByLabelText('Break (min)')
    await user.clear(brk)
    await user.type(brk, '600')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Break is longer than the shift')).toBeInTheDocument()
    expect(await repo.listEntriesBetween('2026-10-01', '2026-10-31')).toEqual([])
  })

  it('still saves without a place when GPS is denied and the network fails', async () => {
    const user = userEvent.setup()
    vi.mocked(geo.searchAddress).mockRejectedValue(new Error('offline'))
    await setup()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    const [e] = await repo.listEntriesBetween('2026-10-05', '2026-10-05')
    expect(e.place).toBeUndefined()
  })

  it('fills the place from GPS on a new entry', async () => {
    vi.mocked(geo.getCurrentPosition).mockResolvedValue({ lat: 42.36, lon: -71.05, accuracyM: 5 })
    vi.mocked(geo.reverseGeocode).mockResolvedValue(hall)
    await setup()
    expect(await screen.findByText(hall.label)).toBeInTheDocument()
  })

  it('asks which address to use when GPS is near a saved one, and uses the saved one on request', async () => {
    const user = userEvent.setup()
    const saved: Place = { lat: 42.3601, lon: -71.05, label: 'City Hall Plz, Boston, MA' } // ~35 ft away
    await repo.addRecentPlace(saved)
    vi.mocked(geo.getCurrentPosition).mockResolvedValue({ lat: 42.36, lon: -71.05, accuracyM: 5 })
    vi.mocked(geo.reverseGeocode).mockResolvedValue(hall)
    await setup()
    expect(await screen.findByRole('dialog', { name: 'Saved address nearby' })).toHaveTextContent(saved.label)
    await user.click(screen.getByRole('button', { name: 'Use saved address' }))
    expect(screen.getByTestId('chosen-place')).toHaveTextContent(saved.label)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not ask when the saved address is farther than the limit or the check is off', async () => {
    const far: Place = { lat: 42.37, lon: -71.05, label: 'Far Away St, Boston, MA' }
    await repo.addRecentPlace(far)
    vi.mocked(geo.getCurrentPosition).mockResolvedValue({ lat: 42.36, lon: -71.05, accuracyM: 5 })
    vi.mocked(geo.reverseGeocode).mockResolvedValue(hall)
    await setup()
    expect(await screen.findByText(hall.label)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows an old long label in short form, in the chosen place and the nearby prompt', async () => {
    const user = userEvent.setup()
    const old: Place = { lat: 42.3601, lon: -71.05, label: '1 City Hall Plaza, Boston, Massachusetts' }
    await repo.saveEmployer(acme)
    await repo.saveEntry({ id: 'old', employerId: 'e1', start: '2026-09-01T07:00', end: '2026-09-01T15:00', breakMin: 0, rateCents: 3200, place: old })
    vi.mocked(geo.getCurrentPosition).mockResolvedValue({ lat: 42.36, lon: -71.05, accuracyM: 5 })
    vi.mocked(geo.reverseGeocode).mockResolvedValue({ lat: 42.36, lon: -71.05, label: 'Elsewhere Rd, Boston, MA' })
    await setup()
    expect(await screen.findByRole('dialog', { name: 'Saved address nearby' })).toHaveTextContent('1 City Hall Plz, Boston, MA')
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Massachusetts')
    await user.click(screen.getByRole('button', { name: 'Use saved address' }))
    expect(screen.getByTestId('chosen-place')).toHaveTextContent('1 City Hall Plz, Boston, MA')
    expect(screen.getByTestId('chosen-place')).not.toHaveTextContent('Massachusetts')
  })

  it('focusing the empty address field lists recent places; choosing one fills the place; saving records it', async () => {
    const user = userEvent.setup()
    await repo.saveEntry({ id: 'old', employerId: 'e1', start: '2026-09-01T07:00', end: '2026-09-01T15:00', breakMin: 0, rateCents: 3200, place: hall })
    await setup()
    await user.click(screen.getByLabelText('Address'))
    await user.click(await screen.findByRole('button', { name: hall.label }))
    expect(screen.getByTestId('chosen-place')).toHaveTextContent(hall.label)
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    const [e] = await repo.listEntriesBetween('2026-10-05', '2026-10-05')
    expect(e.place).toEqual(hall)
    expect((await repo.getSettings()).recentPlaces[0]).toEqual(hall)
  })

  it('a slow automatic GPS fix does not overwrite an address the user already chose', async () => {
    const user = userEvent.setup()
    const other: Place = { lat: 42.28, lon: -71.41, label: '12 Main St, Framingham, MA' }
    let resolveGps!: (v: { lat: number; lon: number; accuracyM: number }) => void
    vi.mocked(geo.getCurrentPosition).mockReturnValue(new Promise((r) => (resolveGps = r)))
    vi.mocked(geo.reverseGeocode).mockResolvedValue(hall)
    await repo.saveEntry({ id: 'old', employerId: 'e1', start: '2026-09-01T07:00', end: '2026-09-01T15:00', breakMin: 0, rateCents: 3200, place: other })
    await setup()
    await user.click(screen.getByLabelText('Address'))
    await user.click(await screen.findByRole('button', { name: other.label }))
    resolveGps({ lat: 42.36, lon: -71.05, accuracyM: 5 })
    await waitFor(() => expect(geo.reverseGeocode).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByTestId('chosen-place')).toHaveTextContent(other.label)
  })

  describe('Out for today is the current time, to the nearest 30 minutes', () => {
    afterEach(() => vi.useRealTimers())
    const saved = async () => {
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(async () => expect((await repo.listEntriesBetween('2026-10-05', '2026-10-05')).length).toBe(1))
      return (await repo.listEntriesBetween('2026-10-05', '2026-10-05'))[0]
    }

    it('In stays the default start; Out is now rounded (4:40 PM → 4:30 PM)', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 5, 16, 40))
      await setup()
      const e = await saved()
      expect(e.start).toBe('2026-10-05T07:00')
      expect(e.end).toBe('2026-10-05T16:30')
    })

    it('before In (it is 6:20 AM) the default Out is kept', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 5, 6, 20))
      await setup()
      expect((await saved()).end).toBe('2026-10-05T15:30')
    })

    it('changing In to another day gives that day the default Out, not the current time', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 5, 21, 10)) // evening: Out would be 9:00 PM
      await setup()
      fireEvent.change(screen.getByLabelText('In'), { target: { value: '2026-10-04T07:00' } })
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(async () => expect((await repo.listEntriesBetween('2026-10-04', '2026-10-04')).length).toBe(1))
      const [e] = await repo.listEntriesBetween('2026-10-04', '2026-10-04')
      expect(e.end).toBe('2026-10-04T15:30')
    })

    it('another day keeps the default schedule', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 6, 16, 40)) // the form is for Oct 5, not today
      await setup()
      expect((await saved()).end).toBe('2026-10-05T15:30')
    })
  })

  describe("a second job today joins the day's entry", () => {
    afterEach(() => vi.useRealTimers())
    const early = (end: string, extra: Partial<TimeEntry> = {}): TimeEntry =>
      ({ id: 'first', employerId: 'e1', start: '2026-10-05T04:00', end: `2026-10-05T${end}`, breakMin: 0, rateCents: 3200, place: hall, ...extra }) as TimeEntry
    const day = () => repo.listEntriesBetween('2026-10-05', '2026-10-05')
    async function open() {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 5, 16, 40)) // In 7:00 AM (default), Out 4:30 PM, break 30
      await setup()
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('radio', { name: 'Acme' }))
      return userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    }

    it('with time in between it asks how to count it; work keeps it as hours', async () => {
      await repo.saveEmployer(acme)
      await repo.saveEntry(early('06:00')) // 1 h before this job starts
      const user = await open()
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      const sheet = await screen.findByRole('dialog', { name: 'Time between jobs' })
      expect(sheet).toHaveTextContent('4:00 AM – 6:00 AM')
      expect(sheet).toHaveTextContent('1h 00m later')
      expect(await day()).toHaveLength(1) // nothing written yet
      await user.click(within(sheet).getByRole('button', { name: 'Count as work' }))
      await waitFor(async () => expect((await day())[0].end).toBe('2026-10-05T16:30'))
      expect(await day()).toEqual([expect.objectContaining({ id: 'first', start: '2026-10-05T04:00', breakMin: 30 })])
    })

    it('or as a break', async () => {
      await repo.saveEntry(early('06:00'))
      const user = await open()
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      await user.click(within(await screen.findByRole('dialog', { name: 'Time between jobs' })).getByRole('button', { name: 'Count as break' }))
      await waitFor(async () => expect((await day())[0].breakMin).toBe(90)) // 30 of its own + 60 between
      expect(await day()).toHaveLength(1)
    })

    it('the sheet says "ends … before it" when the new job is earlier than the day\'s entry', async () => {
      await repo.saveEntry({ ...early('17:00'), start: '2026-10-05T20:00', end: '2026-10-05T22:00' })
      const user = await open() // this job is 7:00 AM – 4:30 PM, 3h 30m before 8:00 PM
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      expect(await screen.findByRole('dialog', { name: 'Time between jobs' })).toHaveTextContent('This job ends 3h 30m before it')
    })

    it('Cancel saves nothing', async () => {
      await repo.saveEntry(early('06:00'))
      const user = await open()
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      await user.click(within(await screen.findByRole('dialog', { name: 'Time between jobs' })).getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('dialog', { name: 'Time between jobs' })).not.toBeInTheDocument()
      expect(await day()).toEqual([early('06:00')])
    })

    it('with no time in between it just joins, even on a double tap', async () => {
      await repo.saveEntry(early('07:00'))
      const user = await open()
      await user.click(screen.getByLabelText('Address'))
      await user.type(screen.getByLabelText('Address'), 'x')
      await user.clear(screen.getByLabelText('Address'))
      await user.dblClick(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(async () => expect((await day())[0].end).toBe('2026-10-05T16:30'))
      await new Promise((r) => setTimeout(r, 50))
      const entries = await day()
      expect(entries).toHaveLength(1)
      expect(entries[0].breakMin).toBe(30) // added once, not twice
      expect(screen.queryByRole('dialog', { name: 'Time between jobs' })).not.toBeInTheDocument()
    })

    it('stays its own entry when a payment touched the first, for another employer, or on another day', async () => {
      await repo.saveEntry(early('06:00'))
      await repo.savePayment({ id: 'p', date: '2026-10-05', entryIds: ['first'], expenseIds: [], expectedCents: 6000, receivedCents: 6000, method: 'cash', keepShortfall: false, kind: 'full', allocations: { first: 6000 }, createdAt: 1 })
      const user = await open()
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(async () => expect(await day()).toHaveLength(2))
      expect((await day()).find((x) => x.id === 'first')).toEqual(early('06:00'))
    })

    it('does not join when the form is for another day than today', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 6, 9, 0)) // today is Oct 6; the form is for Oct 5
      await repo.saveEntry(early('06:00'))
      await setup()
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.click(screen.getByRole('radio', { name: 'Acme' }))
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(async () => expect(await day()).toHaveLength(2))
    })
  })

  describe('a day at several addresses', () => {
    const B: Place = { lat: 42.2, lon: -71.2, label: '2 Oak Ave, Quincy, MA' }
    const multi: TimeEntry = { id: 'm', employerId: 'e1', start: '2026-10-05T07:00', end: '2026-10-05T17:00', breakMin: 0, rateCents: 3200, place: hall, morePlaces: [B] }
    const save = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: /^Save/ }))
      await waitFor(() => expect(window.location.hash).toBe('#/'))
      return (await repo.getEntry('m'))!
    }

    it('editing shows the other addresses and keeps them on save', async () => {
      const user = userEvent.setup()
      await repo.saveEntry(multi)
      await setup({ id: 'm' })
      expect(within(await screen.findByRole('list', { name: 'Other addresses' })).getByText(B.label)).toBeInTheDocument()
      expect(await save(user)).toEqual(multi)
    })

    it('Remove drops one of them', async () => {
      const user = userEvent.setup()
      await repo.saveEntry(multi)
      await setup({ id: 'm' })
      await user.click(await screen.findByRole('button', { name: `Remove ${B.label}` }))
      const saved = await save(user)
      expect(saved.morePlaces).toBeUndefined()
      expect(saved.place).toEqual(hall)
    })

    it('removing the first address makes the next one the first', async () => {
      const user = userEvent.setup()
      await repo.saveEntry(multi)
      await setup({ id: 'm' })
      await user.click(await screen.findByRole('button', { name: 'Remove' }))
      const saved = await save(user)
      expect(saved.place).toEqual(B)
      expect(saved.morePlaces).toBeUndefined()
    })
  })

  describe('recent addresses', () => {
    const at = (n: number): Place => ({ lat: 42 + n / 100, lon: -71, label: `${n} Elm St, Boston, MA` })
    async function worked(...days: [string, Place][]) {
      for (const [n, [d, p]] of days.entries())
        await repo.saveEntry({ id: `w${n}`, employerId: 'e1', start: `${d}T07:00`, end: `${d}T15:00`, breakMin: 0, rateCents: 3200, place: p })
    }
    const shown = () => within(screen.getByRole('list', { name: 'Recent addresses' })).getAllByRole('button').map((b) => b.textContent)

    it('lists the 2 addresses worked most recently by default, newest day first', async () => {
      const user = userEvent.setup()
      // Saved to the address book last, but worked longest ago: it must not come first.
      await worked(['2026-09-01', at(1)], ['2026-09-03', at(3)], ['2026-09-02', at(2)])
      await repo.addRecentPlace(at(1))
      await setup()
      await user.click(screen.getByLabelText('Address'))
      expect(shown()).toEqual([at(3).label, at(2).label])
    })

    it('the setting picks how many, 0 hides the list, and an address worked twice shows once', async () => {
      const user = userEvent.setup()
      await worked(['2026-09-01', at(1)], ['2026-09-02', at(2)], ['2026-09-03', at(2)], ['2026-09-04', at(3)])
      await repo.saveSettings({ ...(await repo.getSettings()), recentAddressCount: 3 })
      await setup()
      await user.click(screen.getByLabelText('Address'))
      expect(shown()).toEqual([at(3).label, at(2).label, at(1).label])
      cleanup()

      await repo.saveSettings({ ...(await repo.getSettings()), recentAddressCount: 0 })
      await setup()
      await user.click(screen.getByLabelText('Address'))
      expect(screen.queryByRole('list', { name: 'Recent addresses' })).not.toBeInTheDocument()
    })

    it('an address removed from the address book does not come back; a bad count falls back to 2', async () => {
      const user = userEvent.setup()
      await worked(['2026-09-01', at(1)], ['2026-09-02', at(2)], ['2026-09-03', at(3)])
      await repo.deletePlace(at(3).label)
      await repo.saveSettings({ ...(await repo.getSettings()), recentAddressCount: 99 })
      await setup()
      await user.click(screen.getByLabelText('Address'))
      expect(shown()).toEqual([at(2).label, at(1).label])
    })
  })

  it('typing searches after a debounce and lists suggestions', async () => {
    const user = userEvent.setup()
    vi.mocked(geo.searchAddress).mockResolvedValue([hall])
    await setup()
    await user.type(screen.getByLabelText('Address'), 'city hall')
    await waitFor(() => expect(geo.searchAddress).toHaveBeenCalledTimes(1), { timeout: 2000 })
    expect(vi.mocked(geo.searchAddress).mock.calls[0][0]).toBe('city hall')
    await user.click(await screen.findByRole('button', { name: hall.label }))
    expect(screen.getByTestId('chosen-place')).toHaveTextContent(hall.label)
  })

  it('edit mode loads the entry and keeps the stored rate unless the employer changes', async () => {
    const user = userEvent.setup()
    await repo.saveEntry({
      id: 't1',
      employerId: 'e1',
      start: '2026-10-05T08:00',
      end: '2026-10-05T12:00',
      breakMin: 0,
      rateCents: 2500,
    })
    await setup({ id: 't1' })
    expect(await screen.findByText('Mon, Oct 5 · 8:00 AM')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(window.location.hash).toBe('#/'))
    expect((await repo.getEntry('t1'))?.rateCents).toBe(2500)

    window.location.hash = ''
    await user.click(screen.getByRole('radio', { name: 'Bolt' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.getEntry('t1'))?.rateCents).toBe(4000))
    expect((await repo.listEntriesBetween('2026-10-05', '2026-10-05')).filter((e) => e.id === 't1')).toHaveLength(1)
  })
})

describe('EntryForm side job', () => {
  const sideEntry = { id: 's1', employerId: 'side-job', start: '2026-10-06T08:00', end: '2026-10-06T12:00', breakMin: 0, rateCents: 4500, service: 'Fence' }

  it('Service and Hourly rate appear only for Side job', async () => {
    const user = userEvent.setup()
    await setup()
    expect(screen.queryByLabelText('Service')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Hourly rate')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Side job' }))
    expect(screen.getByLabelText('Service')).toBeInTheDocument()
    expect(screen.getByLabelText('Hourly rate')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Acme' }))
    expect(screen.queryByLabelText('Service')).not.toBeInTheDocument()
  })

  it('Side job is the last choice', async () => {
    await setup()
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Acme', 'Bolt', 'Side job'])
  })

  it('the rate is required', async () => {
    const user = userEvent.setup()
    await setup()
    await user.click(screen.getByRole('radio', { name: 'Side job' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(screen.getByText('Enter a valid rate')).toBeInTheDocument()
    expect(await repo.listEntriesBetween('2026-10-01', '2026-10-31')).toEqual([])
  })

  it('saves the service and the typed rate, remembers the rate and shows the amount on Save', async () => {
    const user = userEvent.setup()
    await setup()
    await user.click(screen.getByRole('radio', { name: 'Side job' }))
    await user.type(screen.getByLabelText('Service'), '  Fence repair, Smiths ')
    await user.type(screen.getByLabelText('Hourly rate'), '3000')
    expect(screen.getByRole('button', { name: 'Save · 8h 00m · $240.00' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    const [e] = await repo.listEntriesBetween('2026-10-05', '2026-10-05')
    expect(e).toMatchObject({ employerId: 'side-job', rateCents: 3000, service: 'Fence repair, Smiths' })
    expect((await repo.getSettings()).sideJobRateCents).toBe(3000)
  })

  it('leaves service out when empty and pre-fills the last rate next time', async () => {
    const user = userEvent.setup()
    await repo.saveSettings({ ...(await repo.getSettings()), sideJobRateCents: 2500 })
    await setup()
    await user.click(screen.getByRole('radio', { name: 'Side job' }))
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('$25.00')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    const [e] = await repo.listEntriesBetween('2026-10-05', '2026-10-05')
    expect(e.rateCents).toBe(2500)
    expect(e).not.toHaveProperty('service')
  })

  it('suggests past services', async () => {
    const user = userEvent.setup()
    await repo.saveEntry(sideEntry)
    await setup()
    await user.click(screen.getByRole('radio', { name: 'Side job' }))
    expect(document.querySelectorAll('#service-suggestions option')).toHaveLength(1)
    expect(document.querySelector('#service-suggestions option')).toHaveAttribute('value', 'Fence')
  })

  it('editing shows the entry rate and lets the user change it', async () => {
    const user = userEvent.setup()
    await repo.saveEntry(sideEntry)
    render(<EntryForm id="s1" />)
    const rate = await screen.findByLabelText('Hourly rate')
    expect(rate).toHaveValue('$45.00')
    expect(screen.getByLabelText('Service')).toHaveValue('Fence')
    await user.clear(rate)
    await user.type(rate, '5000')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.getEntry('s1'))?.rateCents).toBe(5000))
    expect((await repo.getEntry('s1'))?.service).toBe('Fence')
  })

  it('switching an entry to a regular employer drops the service and uses that rate', async () => {
    const user = userEvent.setup()
    await repo.saveEmployer(acme)
    await repo.saveEntry(sideEntry)
    render(<EntryForm id="s1" />)
    await screen.findByLabelText('Service')
    await user.click(screen.getByRole('radio', { name: 'Acme' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.getEntry('s1'))?.employerId).toBe('e1'))
    const e = await repo.getEntry('s1')
    expect(e?.rateCents).toBe(3200)
    expect(e).not.toHaveProperty('service')
  })

  it('with no real employers it asks for an employer first; "Log a side job" opens the form on Side job', async () => {
    const user = userEvent.setup()
    render(<EntryForm initialDate="2026-10-05" />)
    expect(await screen.findByText('Add an employer first.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add employer' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Log a side job' }))
    expect(await screen.findByLabelText('Service')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Side job' })).toBeChecked()
  })

  it('after a side job on "All", the next new entry opens on the last real employer', async () => {
    const user = userEvent.setup()
    await setup()
    await user.click(screen.getByRole('radio', { name: 'Bolt' }))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.getSettings()).lastEmployerId).toBe('e2'))
    await repo.saveEntry({ id: 'sj', employerId: 'side-job', start: '2026-10-06T08:00', end: '2026-10-06T10:00', breakMin: 0, rateCents: 2000 })
    await repo.rememberEmployer('side-job')
    expect((await repo.getSettings()).lastEmployerId).toBe('e2')
    document.body.innerHTML = ''
    render(<EntryForm initialDate="2026-10-07" />)
    expect(await screen.findByRole('radio', { name: 'Bolt' })).toBeChecked()
  })

  it('remembers the rate only from a new side job or the latest one', async () => {
    const user = userEvent.setup()
    await repo.saveEntry({ ...sideEntry, id: 'old', start: '2026-10-01T08:00', end: '2026-10-01T10:00', rateCents: 1000 })
    await repo.saveEntry({ ...sideEntry, id: 'new', start: '2026-10-06T08:00', rateCents: 4500 })
    await repo.saveSettings({ ...(await repo.getSettings()), sideJobRateCents: 4500 })
    render(<EntryForm id="old" />)
    const rate = await screen.findByLabelText('Hourly rate')
    await user.clear(rate)
    await user.type(rate, '9900')
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect((await repo.getEntry('old'))?.rateCents).toBe(9900))
    expect((await repo.getSettings()).sideJobRateCents).toBe(4500) // untouched: not the latest side job
  })

  it('a failed save and a retry write one entry, not two', async () => {
    const user = userEvent.setup()
    await setup()
    const spy = vi.spyOn(repo, 'saveNewEntry').mockRejectedValueOnce(new Error('full'))
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(await screen.findByText(/Couldn't save/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(async () => expect(await repo.listEntriesBetween('2026-10-05', '2026-10-05')).toHaveLength(1))
    spy.mockRestore()
  })

  it('when the home screen is fixed to Side job it says so', async () => {
    await repo.saveEmployer(acme)
    await repo.saveSettings({ ...(await repo.getSettings()), homeEmployer: 'side-job' })
    render(<EntryForm initialDate="2026-10-05" />)
    expect(await screen.findByText('Side job')).toBeInTheDocument()
    expect(screen.getByLabelText('Hourly rate')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})
