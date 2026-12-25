import { describe, expect, it } from 'vitest'
import { formatBytes, formatDateTime } from './format'

describe('Grösse einer Datei', () => {
  it('rundet auf ganze Kilobyte, mindestens eines', () => {
    expect(formatBytes(0)).toBe('1 KB')
    expect(formatBytes(500)).toBe('1 KB')
    expect(formatBytes(48_600)).toBe('49 KB')
  })

  it('zeigt ab einer Million Megabyte mit einer Stelle', () => {
    expect(formatBytes(1_000_000)).toBe('1.0 MB')
    expect(formatBytes(2_540_000)).toBe('2.5 MB')
  })
})

describe('Datum mit Uhrzeit', () => {
  it('schreibt Tag, Monat, Jahr und die Zeit zweistellig', () => {
    expect(formatDateTime(new Date(2026, 11, 3, 9, 5))).toBe('03.12.2026 09:05')
  })
})
