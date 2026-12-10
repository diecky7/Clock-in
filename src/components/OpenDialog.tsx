import { formatUSD } from '../domain/money'
import ItemRows, { type ListedItem } from './ItemRows'
import Modal from './Modal'

/** What is still owed in all (every date), the open items of the period on screen, and a shortcut to receive. */
export default function OpenDialog({
  items,
  toReceiveCents,
  whoLabel,
  periodLabel,
  onReceive,
  onClose,
}: {
  items: ListedItem[]
  toReceiveCents: number
  whoLabel: string
  periodLabel: string
  onReceive: () => void
  onClose: () => void
}) {
  return (
    <Modal label="Still to receive" onClose={onClose}>
      <h2 className="px-2 pt-1 text-center text-xl font-semibold">Still to receive</h2>
      <p className="mt-1 text-center text-base text-muted">{whoLabel}</p>
      <p className="mt-3 text-center text-3xl font-semibold tabular-nums">{formatUSD(toReceiveCents)}</p>
      {items.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 px-2 text-sm text-muted">Open in {periodLabel}</p>
          <ItemRows items={items} label="Open" />
        </div>
      )}
      {toReceiveCents > 0 && (
        <button type="button" className="mt-4 min-h-12 w-full rounded-full bg-accent text-base font-semibold text-accent-fg" onClick={onReceive}>
          Receive payment
        </button>
      )}
      <button type="button" className="min-h-12 w-full text-base text-muted" onClick={onClose}>
        Close
      </button>
    </Modal>
  )
}
