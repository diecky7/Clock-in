import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDbForTests } from '../data/db'
import * as repo from '../data/repo'
import { directionLinks } from '../location/directions'
import * as geo from '../location/geocode'
import Home from '../screens/Home'
import Places from '../screens/Places'
import { dismissUndo, runUndo } from '../undo'

vi.mock('../location/geocode', () => ({ searchAddress: vi.fn(), reverseGeocode: vi.fn(), getCurrentPosition: vi.fn() }))

beforeEach(async () => {
  await resetDbForTests()
  dismissUndo()
  vi.mocked(geo.searchAddress).mockReset().mockResolvedValue([])
  vi.mocked(geo.reverseGeocode).mockRejectedValue(new Error('offline'))
})

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /^Tomorrow's job/ }))
  return screen.findByRole('dialog', { name: "Tomorrow's job" })
}

describe("tomorrow's job on Home", () => {
  it('a pasted address is saved, opens in the map apps, is edited and deleted; there is only one', async () => {
    const user = userEvent.setup()
    render(<Home />)
    let dialog = await open(user)
    await user.type(within(dialog).getByLabelText('Job address'), '  12 Main St,   Lynn, MA ')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await repo.getSettings()).nextJob).toEqual({ label: '12 Main St, Lynn, MA' }))
    expect((await repo.getSettings()).recentPlaces).toEqual([]) // the schedule is not the address book

    dialog = await open(user)
    expect(within(dialog).getByRole('link', { name: 'Google Maps' })).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=12%20Main%20St%2C%20Lynn%2C%20MA')
    expect(within(dialog).getByRole('link', { name: 'Waze' })).toHaveAttribute('href', 'https://waze.com/ul?q=12%20Main%20St%2C%20Lynn%2C%20MA&navigate=yes')
    expect(within(dialog).getByRole('link', { name: 'Apple Maps' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Edit' }))
    const field = within(dialog).getByLabelText('Job address')
    await user.clear(field)
    await user.type(field, '9 Oak Ave, Revere, MA')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await repo.getSettings()).nextJob?.label).toBe('9 Oak Ave, Revere, MA'))

    dialog = await open(user)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await repo.getSettings()).nextJob).toBeUndefined())
    await runUndo()
    expect((await repo.getSettings()).nextJob?.label).toBe('9 Oak Ave, Revere, MA')
  })

  it('a picked suggestion keeps the exact point', async () => {
    vi.mocked(geo.searchAddress).mockResolvedValue([{ lat: 42.5, lon: -70.9, label: '7 Sea St, Salem, MA' }])
    const user = userEvent.setup()
    render(<Home />)
    const dialog = await open(user)
    await user.type(within(dialog).getByLabelText('Job address'), '7 Sea')
    await user.click(await within(dialog).findByRole('button', { name: '7 Sea St, Salem, MA' }, { timeout: 3000 }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await repo.getSettings()).nextJob).toEqual({ label: '7 Sea St, Salem, MA', lat: 42.5, lon: -70.9 }))
  })

  it('links drive to the point when there is one', () => {
    const [, google, waze] = directionLinks({ label: '7 Sea St', lat: 42.5, lon: -70.9 })
    expect(google.href).toContain('destination=42.5,-70.9')
    expect(waze.href).toBe('https://waze.com/ul?ll=42.5,-70.9&navigate=yes')
  })
})

describe('Places', () => {
  const at = (n: number) => ({ lat: 42 + n / 100, lon: -71, label: `${n} Elm St, Boston, MA` })

  it('shows the last 2 addresses worked first, each address once', async () => {
    for (const n of [1, 2, 3])
      await repo.saveEntry({ id: `w${n}`, employerId: 'e', start: `2026-10-0${n}T07:00`, end: `2026-10-0${n}T15:00`, breakMin: 0, rateCents: 1, place: at(n) })
    render(<Places />)
    const last = await screen.findByRole('list', { name: 'Last jobs' })
    const names = (list: HTMLElement) => within(list).getAllByRole('button', { name: /^Directions to/ }).map((b) => b.textContent)
    expect(names(last)).toEqual([at(3).label, at(2).label])
    expect(names(screen.getByRole('list', { name: 'Addresses' }))).toEqual([at(1).label])
  })
})
