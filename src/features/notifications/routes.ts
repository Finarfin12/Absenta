const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const ownRequestRoute = /^#\/(?:cuti-saya|leave)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/ubah)?$/i

export function notificationRoute(requestId: string | null, type: string): string | null {
  if (type === 'app_update') return '#/pengaturan'
  if (type === 'holiday_announcement') return '#/beranda'
  if (!requestId || !uuid.test(requestId)) return null
  if (type === 'approval_needed' || type === 'info_notice' || type === 'approval_reminder') return '#/persetujuan/' + requestId
  if (type === 'cancel_requested') return '#/pembatalan/' + requestId
  return '#/leave/' + requestId
}

export function hasUnreadDbUpdate(
  rows: readonly { type: string; is_read: boolean; title: string }[] | undefined,
  version: string | undefined,
): boolean {
  if (!rows?.length || !version) return false
  return rows.some(row => row.type === 'app_update' && !row.is_read && row.title.includes(version))
}
