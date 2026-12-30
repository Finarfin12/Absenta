import { canOpenReview, LeaveNav, type ReviewPage } from '../../app/LeaveNav'
import type { EmployeeRole } from '../../lib/leave'
import { HrAdmin } from './HrAdmin'
import { HrReport } from './HrReport'
import { ReviewQueue } from './ReviewQueue'

export function ReviewPages({ page, role, requestId }: { page: ReviewPage; role: EmployeeRole; requestId?: string }) {
  return <main id="main" className="leave-shell review-shell" tabIndex={-1}>
    <LeaveNav page={page} role={role} />
    {!canOpenReview(page, role) ? <div className="leave-heading">
      <h1>Akses terbatas</h1><p>Halaman ini tidak tersedia untuk peran Anda.</p>
    </div> : page === 'admin' ? <HrAdmin /> : page === 'reports' ? <HrReport /> :
      <ReviewQueue key={page + requestId} role={role} requestId={requestId} cancellations={page === 'cancellations'} />}
  </main>
}
