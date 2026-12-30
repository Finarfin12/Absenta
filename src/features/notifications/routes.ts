const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const ownRequestRoute = /^#\/(?:cuti-saya|leave)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/ubah)?$/i

export function notificationRoute(requestId: string | null, type: string) {
  if (!requestId || !uuid.test(requestId)) return null
  if (type === 'approval_needed' || type === 'info_notice') return '#/persetujuan/' + requestId
  if (type === 'cancel_requested') return '#/pembatalan/' + requestId
  return '#/leave/' + requestId
}
