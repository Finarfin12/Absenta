import { CalendarDays, ClipboardCheck, FileBarChart, FileText, History, Settings2 } from 'lucide-react'
import type { EmployeeRole } from '../lib/leave'

export const reviewTitles = {
  reviews: 'Antrean persetujuan', admin: 'Administrasi', cancellations: 'Permintaan pembatalan', reports: 'Laporan',
}
export type ReviewPage = keyof typeof reviewTitles
const links = [
  ['account', '#/beranda', 'Beranda', CalendarDays],
  ['requests', '#/cuti-saya', 'Cuti saya', FileText],
  ['balance', '#/riwayat-saldo', 'Riwayat saldo', History],
  ['reviews', '#/persetujuan', reviewTitles.reviews, ClipboardCheck],
  ['admin', '#/administrasi', reviewTitles.admin, Settings2],
  ['reports', '#/laporan', reviewTitles.reports, FileBarChart],
] as const

export function canOpenReview(page: ReviewPage, role: EmployeeRole, canManageAdmin: boolean) {
  return page === 'reviews' ? role !== 'staff' : canManageAdmin
}

export function LeaveNav({ page, role, canManageAdmin }: { page: string; role: EmployeeRole; canManageAdmin: boolean }) {
  return <nav aria-label="Navigasi cuti" className="leave-nav">
    {links.map(([id, href, label, Icon]) => {
      if ((id === 'reviews' || id === 'admin' || id === 'reports') && !canOpenReview(id, role, canManageAdmin)) return null
      return <a key={id} href={href} aria-current={page === id || (page === 'cancellations' && id === 'admin') ? 'page' : undefined}>
        <Icon size={17} aria-hidden="true" />{label}
      </a>
    })}
  </nav>
}
