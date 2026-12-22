import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { navigate } from '../router'

export const inputCls =
  'min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface px-3 text-base text-fg placeholder:text-muted'

/** Title centred, with the way out as a pill on the right. */
export function SheetHeader({ title, action, onAction, level: H = 'h1' }: { title: string; action?: string; onAction?: () => void; level?: 'h1' | 'h2' }) {
  return (
    <header className="relative flex min-h-16 items-center justify-center">
      <H className="px-22 text-center text-[1.0625rem] leading-[1.375rem] font-bold">{title}</H>
      {action && (
        <button type="button" onClick={onAction} className="pill absolute right-0">
          {action}
        </button>
      )}
    </header>
  )
}

export function Screen({
  title,
  back,
  backLabel = 'Done',
  swipe,
  children,
}: {
  title: string
  back?: string
  /** "Cancel" where leaving throws away what was typed. */
  backLabel?: 'Done' | 'Cancel'
  /** Horizontal-drag behaviour (see useWeekSwipe): handlers go on the whole screen, the motion on the content. */
  swipe?: { bind: HTMLAttributes<HTMLElement>; style: CSSProperties }
  children: ReactNode
}) {
  return (
    <main aria-label={title} {...swipe?.bind} className="relative mx-auto min-h-dvh max-w-md bg-canvas pt-[max(0.5rem,env(safe-area-inset-top))]">
      <div className="min-h-[calc(100dvh-max(0.5rem,env(safe-area-inset-top)))] rounded-t-3xl bg-bg px-3.5 pb-16">
        <SheetHeader title={title} action={back ? backLabel : undefined} onAction={() => back && navigate(back)} />
        <div style={swipe?.style}>{children}</div>
      </div>
    </main>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0" aria-label={title}>
      <h2 className="label">{title}</h2>
      <div className="card list">{children}</div>
    </section>
  )
}

export function Field({
  label,
  error,
  children,
  htmlFor,
}: {
  label: string
  error?: string
  children: ReactNode
  htmlFor?: string
}) {
  return (
    <div className="mt-5">
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="grid h-11 w-14 shrink-0 place-items-center disabled:opacity-40"
    >
      <span className={`relative block h-[25px] w-14 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-switch-off'}`}>
        <span className={`absolute top-0.5 h-[21px] w-8 rounded-full shadow transition-all ${checked ? 'left-[22px] bg-accent-fg' : 'left-0.5 bg-white'}`} />
      </span>
    </button>
  )
}

export function PrimaryButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`min-h-10 w-full rounded-full bg-accent px-6 text-base font-semibold text-accent-fg disabled:opacity-70 ${props.className ?? ''}`}
    />
  )
}
