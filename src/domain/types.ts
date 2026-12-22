/** Everything the address lookup told us about a place; all optional because sources differ. */
export interface PlaceDetail {
  name?: string
  number?: string
  street?: string
  neighborhood?: string
  city?: string
  county?: string
  state?: string
  zip?: string
  country?: string
  kind?: string
  /** GPS accuracy in meters, when the address came from "Use my location". */
  accuracyM?: number
}
export interface Place { lat: number; lon: number; label: string; detail?: PlaceDetail }
export interface RateChange { from: string; cents: number }
export interface Employer {
  id: string
  name: string
  overtimeEnabled: boolean
  archived: boolean
  rates: RateChange[]
  /** First day of one of this employer's two-week pay periods (YYYY-MM-DD); the rest follow every 14 days. */
  biweeklyStart?: string
}
export interface TimeEntry {
  id: string
  employerId: string
  start: string
  end: string
  breakMin: number
  rateCents: number
  place?: Place
  /** Other addresses worked the same day, in order (the first one is `place`). */
  morePlaces?: Place[]
  /** Side jobs only: what was done / for whom. */
  service?: string
}
export interface Expense {
  id: string
  employerId: string
  date: string
  description: string
  amountCents: number
  photoIds: string[]
}
export type DaySchedule = { in: string; out: string; breakMin: number } | null
/** An address to drive to; without a point the map apps search its text. */
export interface NextJob {
  label: string
  lat?: number
  lon?: number
}

export interface Settings {
  weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6
  schedule: DaySchedule[]
  recentPlaces: Place[]
  /** The next job from his schedule: one address, replaced or deleted by hand. */
  nextJob?: NextJob
  /** How many recent addresses a new entry lists (0–10). Default 2. */
  recentAddressCount?: number
  /** Ask which address to use when a new entry starts this close to a saved one. 0 = off, default 500. */
  nearbyFeet?: number
  /** Employer of the last saved entry or expense; pre-selected for the next one. */
  lastEmployerId?: string
  /** Period shown on the home screen. Default week. */
  homePeriod?: 'week' | 'biweek' | 'month'
  /** Default first day of a two-week period (YYYY-MM-DD); the rest follow every 14 days. An employer's own date wins. */
  biweeklyStart?: string
  /** Employer chosen on the home screen ('all' for every employer). New entries and expenses go to it. */
  homeEmployer?: string
  /** Addresses removed from the address book (placeKey), so past entries don't bring them back. */
  hiddenPlaces?: string[]
  /** Hourly rate (cents) of the last side job; pre-fills the next one. */
  sideJobRateCents?: number
  /** Bank accounts that can receive a Zelle payment. */
  accounts?: Account[]
}

export interface Account {
  id: string
  name: string
}

/** Money received for a set of entries and expenses. */
export interface Payment {
  id: string
  /** Day it was received (YYYY-MM-DD). */
  date: string
  entryIds: string[]
  expenseIds: string[]
  /** What the chosen items were worth when the payment was logged. */
  expectedCents: number
  receivedCents: number
  /** 'marked': settled in bulk for older work, without the details of how it was paid. */
  method: 'cash' | 'zelle' | 'marked'
  /** Zelle only: the account it went to. */
  accountId?: string
  /** Older payments only: received less and the rest was kept as owed (now: kind 'partial'). */
  keepShortfall: boolean
  /** 'full' settles every chosen item (a lower amount only with "Accept less"); 'partial' leaves the rest owed. */
  kind?: 'full' | 'partial'
  /** Exact cents applied to each item. Full: what each was still owed; partial: the oldest first until the money runs out. */
  allocations?: Record<string, number>
  /** What each item was worth when paid (exact cents); an item that later grows owes the difference. */
  itemCents?: Record<string, number>
  createdAt: number
}
