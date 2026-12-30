import { canOpenReview, LeaveNav, type ReviewPage } from '../../app/LeaveNav'
import type { EmployeeRole } from '../../lib/leave'
import { HrAdmin } from './HrAdmin'
import { HrReport } from './HrReport'
import { ReviewQueue } from './ReviewQueue'

export function ReviewPages({ page, role, canManageAdmin, requestId }: {
  page: ReviewPage; role: EmployeeRole; canManageAdmin: boolean; requestId?: string
}) {
  return <main id="main" className="leave-shell review-shell" tabIndex={-1}>
    <LeaveNav page={page} role={role} canManageAdmin={canManageAdmin} />
    {!canOpenReview(page, role, canManageAdmin) ? <div className="leave-heading">
      <h1>Akses terbatas</h1><p>Akun Anda tidak memiliki akses ke halaman ini.</p>
    </div> : page === 'admin' ? <HrAdmin canManageAdmin={canManageAdmin} /> : page === 'reports' ? <HrReport /> :
      <ReviewQueue key={page + requestId} role={role} canManageAdmin={canManageAdmin} requestId={requestId} cancellations={page === 'cancellations'} />}
  </main>
}
