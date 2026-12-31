import { lazy, Suspense, useState } from 'react'
import { GitPullRequest, LogOut, UserRound } from 'lucide-react'
import { Button, Card } from '../../components/ui'
import { roleLabel, type Profile as EmployeeProfile } from '../../lib/account'
import { buildApprovalChain, type Approver } from '../../lib/leave'

const Delegations = lazy(() => import('../review/Delegations').then(module => ({ default: module.Delegations })))

const approverLabels: Record<Approver, string> = { am: 'AM', pm: 'PM Unit', hr: 'HR', gm: 'GM' }

export function Profile({ employee, signOut }: { employee: EmployeeProfile; signOut: () => Promise<void> }) {
  const [signingOut, setSigningOut] = useState(false)
  const isAdmin = employee.role === 'staff' && !!employee.job_titles?.requires_am_approval
  const chain = buildApprovalChain(employee.role, isAdmin)
  const identity = [
    ['Nama', employee.full_name],
    ['ID Karyawan', employee.employee_code],
    ['Jabatan', employee.job_titles?.name ?? 'Belum tercatat'],
    ['Bisnis Unit / Departemen', employee.business_units?.name ?? 'Belum tercatat'],
    ['Peran', isAdmin ? 'Staf Admin' : roleLabel[employee.role]],
  ]
  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }
  return <main id="main" className="settings-shell" tabIndex={-1}>
    <div className="settings-heading"><h1>Profil</h1></div>
    <div className="settings-grid">
      <Card className="settings-card" aria-labelledby="identity-title">
        <h2 id="identity-title"><span className="section-icon" aria-hidden="true"><UserRound size={19} /></span>Identitas</h2>
        <dl className="identity-list">
          {identity.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </Card>
      <Card className="settings-card" aria-labelledby="approvers-title">
        <h2 id="approvers-title"><span className="section-icon" aria-hidden="true"><GitPullRequest size={19} /></span>Jalur Penyetuju Saya</h2>
        {chain.isFormality ? <p>Info &amp; catatan formalitas</p> :
          <ul className="approval-list">{chain.approvers.map(approver => <li key={approver}>
            {approverLabels[approver]}
          </li>)}</ul>}
      </Card>
      {(employee.role === 'pm' || employee.role === 'am') && <Suspense fallback={<p role="status">Memuat delegasi…</p>}>
        <Delegations key={employee.id} />
      </Suspense>}
    </div>
    <div style={{ marginTop: 16 }}>
      <Button variant="secondary" disabled={signingOut} onClick={() => void handleSignOut()}>
        <LogOut size={17} aria-hidden="true" />{signingOut ? 'Keluar…' : 'Keluar'}
      </Button>
    </div>
  </main>
}
