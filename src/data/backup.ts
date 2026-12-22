import { getDb, SETTINGS_KEY, STORES, type PhotoRecord } from './db'
import { SIDE_JOB_ID } from '../domain/employers'
import type { Employer, Expense, Payment, Settings, TimeEntry } from '../domain/types'

export class BackupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupError'
  }
}

const INVALID = "This isn't a valid backup file."
const NEWER = 'This backup was made by a newer version of the app.'
const RESTORE_FAILED = "Couldn't restore the backup. Your existing data was not changed."
const CHUNK = 0x8000

interface PhotoJson { id: string; type: string; data: string }

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[])
  }
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function exportBackup(): Promise<Blob> {
  const db = await getDb()
  const tx = db.transaction([...STORES], 'readonly')
  const [employers, entries, expenses, photoRecords, settings, payments] = await Promise.all([
    tx.objectStore('employers').getAll(),
    tx.objectStore('entries').getAll(),
    tx.objectStore('expenses').getAll(),
    tx.objectStore('photos').getAll(),
    tx.objectStore('settings').get(SETTINGS_KEY),
    tx.objectStore('payments').getAll(),
  ])
  await tx.done
  const photos: PhotoJson[] = photoRecords.map((p) => ({
    id: p.id,
    type: p.type,
    data: `data:${p.type};base64,${bytesToBase64(new Uint8Array(p.bytes))}`,
  }))
  const doc = { version: 1, exportedAt: new Date().toISOString(), employers, entries, expenses, payments, settings: settings ?? null, photos }
  return new Blob([JSON.stringify(doc)], { type: 'application/json' })
}

type Rec = Record<string, unknown>
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const isArr = (v: unknown): v is unknown[] => Array.isArray(v)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const isCents = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0
const isDate = (v: unknown): v is string => isStr(v) && DATE_RE.test(v)
const isDateTime = (v: unknown): v is string => isStr(v) && DATETIME_RE.test(v)

const validEmployer = (r: unknown): r is Employer =>
  isObj(r) && isStr(r.id) && isStr(r.name) && isBool(r.overtimeEnabled) && isBool(r.archived) &&
  isArr(r.rates) && r.rates.every((x) => isObj(x) && isDate(x.from) && isCents(x.cents)) &&
  (r.biweeklyStart === undefined || isDate(r.biweeklyStart))
const validPlace = (p: unknown): boolean =>
  isObj(p) && isNum(p.lat) && isNum(p.lon) && isStr(p.label) && (p.detail === undefined || isObj(p.detail))
const validEntry = (r: unknown): r is TimeEntry =>
  isObj(r) && isStr(r.id) && isStr(r.employerId) && r.employerId !== '' &&
  isDateTime(r.start) && isDateTime(r.end) && isCents(r.breakMin) && isCents(r.rateCents) &&
  (r.place === undefined || validPlace(r.place)) &&
  (r.morePlaces === undefined || (isArr(r.morePlaces) && r.morePlaces.every(validPlace))) &&
  (r.service === undefined || isStr(r.service))
const validExpense = (r: unknown): r is Expense =>
  isObj(r) && isStr(r.id) && isStr(r.employerId) && isDate(r.date) && isStr(r.description) &&
  isCents(r.amountCents) && isArr(r.photoIds) && r.photoIds.every(isStr)
const validDay = (d: unknown): boolean =>
  d === null || (isObj(d) && isStr(d.in) && isStr(d.out) && isNum(d.breakMin))
const validSettings = (r: unknown): r is Settings =>
  isObj(r) &&
  isNum(r.weekStartsOn) && Number.isInteger(r.weekStartsOn) && r.weekStartsOn >= 0 && r.weekStartsOn <= 6 &&
  isArr(r.schedule) && r.schedule.length === 7 && r.schedule.every(validDay) &&
  isArr(r.recentPlaces) && r.recentPlaces.every(validPlace) &&
  (r.nearbyFeet === undefined || (isNum(r.nearbyFeet) && r.nearbyFeet >= 0)) &&
  (r.lastEmployerId === undefined || isStr(r.lastEmployerId)) &&
  (r.homePeriod === undefined || r.homePeriod === 'week' || r.homePeriod === 'biweek' || r.homePeriod === 'month') &&
  (r.homeEmployer === undefined || isStr(r.homeEmployer)) &&
  (r.biweeklyStart === undefined || isDate(r.biweeklyStart)) &&
  (r.hiddenPlaces === undefined || (isArr(r.hiddenPlaces) && r.hiddenPlaces.every(isStr))) &&
  (r.sideJobRateCents === undefined || isCents(r.sideJobRateCents)) &&
  (r.nextJob === undefined ||
    (isObj(r.nextJob) && isStr(r.nextJob.label) && (r.nextJob.lat === undefined || isNum(r.nextJob.lat)) && (r.nextJob.lon === undefined || isNum(r.nextJob.lon)))) &&
  (r.accounts === undefined || (isArr(r.accounts) && r.accounts.every((a) => isObj(a) && isStr(a.id) && isStr(a.name))))
const validPayment = (r: unknown): r is Payment =>
  isObj(r) && isStr(r.id) && isDate(r.date) &&
  isArr(r.entryIds) && r.entryIds.every(isStr) && isArr(r.expenseIds) && r.expenseIds.every(isStr) &&
  isCents(r.expectedCents) && isCents(r.receivedCents) && (r.method === 'cash' || r.method === 'zelle' || r.method === 'marked') &&
  (r.accountId === undefined || isStr(r.accountId)) && isBool(r.keepShortfall) && isNum(r.createdAt) &&
  (r.itemCents === undefined || (isObj(r.itemCents) && Object.values(r.itemCents).every(isNum))) &&
  (r.kind === undefined || r.kind === 'full' || r.kind === 'partial') &&
  (r.allocations === undefined || (isObj(r.allocations) && Object.values(r.allocations).every((v) => isNum(v) && v >= 0)))
const validPhoto = (r: unknown): r is PhotoJson =>
  isObj(r) && isStr(r.id) && isStr(r.type) && isStr(r.data)

function decodePhoto(p: PhotoJson): PhotoRecord {
  const m = /^data:[^,;]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(p.data)
  if (!m) throw new BackupError(INVALID)
  try {
    const bytes = base64ToBytes(m[1])
    return { id: p.id, type: p.type, bytes: bytes.buffer as ArrayBuffer }
  } catch {
    throw new BackupError(INVALID)
  }
}

interface Parsed {
  employers: Employer[]
  entries: TimeEntry[]
  expenses: Expense[]
  settings: Settings | null
  photos: PhotoRecord[]
  payments: Payment[]
}

async function parseBackup(file: Blob): Promise<Parsed> {
  let doc: unknown
  try {
    doc = JSON.parse(await file.text())
  } catch {
    throw new BackupError(INVALID)
  }
  if (!isObj(doc) || !isNum(doc.version)) throw new BackupError(INVALID)
  if (doc.version > 1) throw new BackupError(NEWER)
  if (doc.version !== 1) throw new BackupError(INVALID)
  const { employers, entries, expenses, photos, settings } = doc
  if (!isArr(employers) || !isArr(entries) || !isArr(expenses) || !isArr(photos)) throw new BackupError(INVALID)
  if (!employers.every(validEmployer) || !entries.every(validEntry) || !expenses.every(validExpense) ||
      !photos.every(validPhoto)) throw new BackupError(INVALID)
  if (settings !== null && !validSettings(settings)) throw new BackupError(INVALID)
  // Backups made before payments existed have no list.
  const payments = doc.payments ?? []
  if (!isArr(payments) || !payments.every(validPayment)) throw new BackupError(INVALID)
  const photoIds = new Set((photos as PhotoJson[]).map((p) => p.id))
  if (!(expenses as Expense[]).every((x) => x.photoIds.every((id) => photoIds.has(id)))) {
    throw new BackupError(`${INVALID} An expense refers to a photo that is missing from the file.`)
  }
  return {
    employers, entries, expenses, settings: settings ?? null, payments,
    photos: (photos as PhotoJson[]).map(decodePhoto),
  }
}

export async function importBackup(file: Blob): Promise<void> {
  const data = await parseBackup(file)
  try {
    const db = await getDb()
    const tx = db.transaction([...STORES], 'readwrite')
    // Surface any request failure through tx.done; an abort rolls everything back.
    try {
      await Promise.all(STORES.map((s) => tx.objectStore(s).clear()))
      await Promise.all([
        ...data.employers.filter((r) => r.id !== SIDE_JOB_ID).map((r) => tx.objectStore('employers').put(r)),
        ...data.entries.map((r) => tx.objectStore('entries').put(r)),
        ...data.expenses.map((r) => tx.objectStore('expenses').put(r)),
        ...data.photos.map((r) => tx.objectStore('photos').put(r)),
        ...data.payments.map((r) => tx.objectStore('payments').put(r)),
        ...(data.settings ? [tx.objectStore('settings').put(data.settings, SETTINGS_KEY)] : []),
      ])
    } catch (e) {
      try { tx.abort() } catch { /* already finished */ }
      tx.done.catch(() => {})
      throw e
    }
    await tx.done
  } catch {
    throw new BackupError(RESTORE_FAILED)
  }
}
