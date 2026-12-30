export const holidayLabels = {
  national: 'Libur nasional',
  joint: 'Cuti bersama',
  observance: 'Hari peringatan',
}

export function holidayCategory(joint: boolean, observance: boolean): keyof typeof holidayLabels {
  if (observance) return 'observance'
  return joint ? 'joint' : 'national'
}
