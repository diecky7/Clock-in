import { useEffect, useState } from 'react'
import Modal from './Modal'
import { FoldedMapIcon, NavArrowIcon, RoutePinIcon } from './icons'
import { inputCls, PrimaryButton } from './ui'
import type { NextJob } from '../domain/types'
import { copyText, placeKey, shortAddress } from '../location/address'
import { directionLinks } from '../location/directions'
import { searchAddress } from '../location/geocode'

const APP_ICON = { 'Apple Maps': FoldedMapIcon, 'Google Maps': RoutePinIcon, Waze: NavArrowIcon } as const

/**
 * The one address of the next job, from the schedule he gets the day before: open it in a map app, change it or
 * delete it. Typing or pasting the address is enough; picking a suggestion also keeps the exact point.
 */
export default function NextJobDialog({
  job,
  known,
  onSave,
  onDelete,
  onClose,
}: {
  job: NextJob | undefined
  /** Addresses he already has, offered while he types. */
  known: NextJob[]
  onSave: (job: NextJob) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [editing, setEditing] = useState(!job)
  const [text, setText] = useState(job?.label ?? '')
  const [picked, setPicked] = useState<NextJob | undefined>(job)
  const [found, setFound] = useState<NextJob[]>([])
  const [copied, setCopied] = useState(false)

  const q = text.trim().replace(/\s+/g, ' ')
  const chosen = picked && picked.label === q ? picked : undefined

  useEffect(() => {
    setFound([])
    if (!editing || q.length < 4 || chosen) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      searchAddress(q, ctl.signal)
        .then((r) => setFound(r.map((p) => ({ label: shortAddress(p.label), lat: p.lat, lon: p.lon }))))
        .catch(() => undefined) // offline: the typed address still opens in the map apps
    }, 500)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [q, editing, chosen])

  const lower = q.toLowerCase()
  const seen = new Set<string>()
  const suggestions = chosen
    ? []
    : [...known.filter((p) => !lower || p.label.toLowerCase().includes(lower)).slice(0, 3), ...found.slice(0, 5)].filter((p) => {
        const key = placeKey(p.label)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

  const btn = 'min-h-12 rounded-full border border-border bg-bg px-4 text-base font-medium'

  return (
    <Modal label="Tomorrow's job" onClose={onClose}>
      <h2 className="px-2 pt-1 text-center text-xl font-semibold">Tomorrow's job</h2>
      {editing || !job ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (q) onSave(chosen ?? { label: q })
          }}
        >
          <input
            aria-label="Job address"
            placeholder="Type or paste the address"
            autoComplete="off"
            className={inputCls}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {suggestions.length > 0 && (
            <ul aria-label="Suggestions" className="mt-2 divide-y divide-border overflow-hidden rounded-2xl bg-bg">
              {suggestions.map((p) => (
                <li key={p.label}>
                  <button
                    type="button"
                    className="min-h-12 w-full px-4 py-2 text-left text-base"
                    onClick={() => {
                      setText(p.label)
                      setPicked(p)
                    }}
                  >
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <PrimaryButton type="submit" disabled={!q}>
              Save
            </PrimaryButton>
          </div>
        </form>
      ) : (
        <>
          <p data-testid="next-job-address" className="px-2 py-4 text-center text-lg">
            {job.label}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {directionLinks(job).map((l) => {
              const Icon = APP_ICON[l.name]
              return (
                <a key={l.name} href={l.href} onClick={onClose} aria-label={l.name} className="grid h-16 place-content-center justify-items-center gap-1 rounded-2xl bg-bg">
                  <Icon />
                  <span className="text-[11px] leading-none text-muted">{l.name.split(' ')[0]}</span>
                </a>
              )
            })}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              className={btn}
              onClick={async () => {
                if (await copyText(job.label)) {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1800)
                }
              }}
            >
              {copied ? 'Copied' : 'Copy address'}
            </button>
            <button type="button" className={btn} onClick={() => setEditing(true)}>
              Edit
            </button>
          </div>
          <button type="button" className="mt-4 min-h-12 w-full text-base font-medium text-danger" onClick={onDelete}>
            Delete
          </button>
        </>
      )}
      <button type="button" className="min-h-12 w-full text-base text-muted" onClick={onClose}>
        Close
      </button>
    </Modal>
  )
}
