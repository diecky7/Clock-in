import { describe, expect, it } from 'vitest'
import { roundedNow } from './today'

const at = (y: number, mo: number, d: number, h: number, mi: number) => roundedNow(new Date(y, mo - 1, d, h, mi, 30))

describe('roundedNow (nearest 30 minutes)', () => {
  it('the examples', () => {
    expect(at(2026, 10, 5, 7, 14)).toBe('2026-10-05T07:00')
    expect(at(2026, 10, 5, 7, 16)).toBe('2026-10-05T07:30')
    expect(at(2026, 10, 5, 6, 24)).toBe('2026-10-05T06:30')
    expect(at(2026, 10, 5, 18, 35)).toBe('2026-10-05T18:30')
  })

  it('the middle of a half hour rounds up', () => {
    expect(at(2026, 10, 5, 7, 15)).toBe('2026-10-05T07:30')
    expect(at(2026, 10, 5, 7, 45)).toBe('2026-10-05T08:00')
    expect(at(2026, 10, 5, 7, 44)).toBe('2026-10-05T07:30')
    expect(at(2026, 10, 5, 7, 0)).toBe('2026-10-05T07:00')
    expect(at(2026, 10, 5, 7, 30)).toBe('2026-10-05T07:30')
  })

  it('a quarter to midnight is midnight of the next day, across a month and a year', () => {
    expect(at(2026, 10, 5, 23, 45)).toBe('2026-10-06T00:00')
    expect(at(2026, 10, 31, 23, 50)).toBe('2026-11-01T00:00')
    expect(at(2026, 12, 31, 23, 59)).toBe('2027-01-01T00:00')
    expect(at(2026, 10, 5, 23, 44)).toBe('2026-10-05T23:30')
    expect(at(2026, 10, 5, 0, 10)).toBe('2026-10-05T00:00')
  })

  it('daylight-saving days keep wall-clock time', () => {
    expect(at(2026, 3, 8, 6, 20)).toBe('2026-03-08T06:30') // spring forward
    expect(at(2026, 11, 1, 17, 40)).toBe('2026-11-01T17:30') // fall back
  })
})
