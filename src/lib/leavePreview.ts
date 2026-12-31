import type { Preview } from './leave-api'

export type LeaveYearProjection = {
  year: number
  days: number
  availableBefore: number
  projectedRemaining: number
  insufficient: boolean
}

export type LeavePreviewSummary = {
  totalDays: number
  projections: LeaveYearProjection[]
  insufficient: boolean
  conflictNames: string[]
}

export type PeerLeaveRange = {
  name: string
  unit: string | null
  start: string
  end: string
  status: 'pending' | 'approved'
  mine?: boolean
}

export function findUnitConflicts(
  entries: readonly PeerLeaveRange[],
  unit: string | null,
  startDate: string,
  endDate: string,
): string[] {
  if (!unit || !startDate || !endDate || endDate < startDate) return []
  const seen = new Set<string>()
  const names: string[] = []
  for (const entry of entries) {
    if (entry.mine) continue
    if (entry.unit !== unit) continue
    if (entry.status !== 'approved' && entry.status !== 'pending') continue
    const overlaps = entry.start <= endDate && entry.end >= startDate
    if (!overlaps) continue
    const cleanName = entry.name.trim()
    if (!cleanName || seen.has(cleanName)) continue
    seen.add(cleanName)
    names.push(cleanName)
  }
  return names.sort((a, b) => a.localeCompare(b, 'id'))
}

export function summarizeLeavePreview(preview: Preview): LeavePreviewSummary {
  const projections: LeaveYearProjection[] = preview.years.map(item => {
    const projectedRemaining = Number((item.available - item.days).toFixed(1))
    return {
      year: item.year,
      days: item.days,
      availableBefore: item.available,
      projectedRemaining,
      insufficient: projectedRemaining < 0,
    }
  })

  const totalDays = Number(projections.reduce((sum, item) => sum + item.days, 0).toFixed(1))
  const seen = new Set<string>()
  const conflictNames: string[] = []
  for (const rawName of preview.conflicts) {
    const name = rawName.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    conflictNames.push(name)
  }
  conflictNames.sort((a, b) => a.localeCompare(b, 'id'))

  return {
    totalDays,
    projections,
    insufficient: projections.some(item => item.insufficient),
    conflictNames,
  }
}

const dayNumberFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

export function formatInsufficientBalanceMessage(
  projections: readonly LeaveYearProjection[],
): string | null {
  const short = projections.filter(item => item.projectedRemaining < 0)
  if (short.length === 0) return null
  return short
    .map(
      item =>
        `Saldo cuti tahun ${item.year} tidak mencukupi (tersedia ${dayNumberFormat.format(item.availableBefore)} hari, butuh ${dayNumberFormat.format(item.days)} hari).`,
    )
    .join(' ')
}
