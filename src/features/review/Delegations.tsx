import { useState } from 'react'
import { Badge, Button, Card, Modal } from '../../components/ui'
import { supabase } from '../../lib/account'
import { dateRange, LoadState, today, useLoad } from '../leave/shared'
import { read, rpc, type Delegation, type Person } from './api'
import { formValue, FormInput, FormTextArea, SaveForm, SelectField, useMutation } from './fields'

export function Delegations() {
  const [editing, setEditing] = useState(false)
  const [ending, setEnding] = useState<Delegation | null>(null)
  const [notice, setNotice] = useState('')
  const mutation = useMutation()
  const { data, error, reload } = useLoad('delegations', signal =>
    rpc<{ candidates: Person[]; delegations: Delegation[] }>('fn_delegation_workspace', {}, signal))
  return <Card className="settings-card review-card">
    <div className="review-line"><h2>Delegasi persetujuan</h2>
      <Button variant="secondary" disabled={!data?.candidates.length} onClick={() => setEditing(true)}>Tambah delegasi</Button></div>
    {notice && <p role="status">{notice}</p>}
    {!data ? <LoadState error={error} reload={reload} /> : <>
      {data.candidates.length === 0 && <p>Belum ada pengganti aktif dengan peran yang sama.</p>}
      {data.delegations.length === 0 ? <p>Belum ada delegasi aktif atau terjadwal.</p> : <ul className="review-timeline">
        {data.delegations.map(row => <li key={row.id}><div className="review-line"><strong>{row.full_name}</strong>
          <Badge tone={row.active_now ? 'success' : 'accent'}>{!row.eligible ? 'Pengganti tidak tersedia' : row.active_now ? 'Aktif' : 'Terjadwal'}</Badge></div>
          <p>{dateRange(row.start_date, row.end_date)}</p>{row.note && <p>{row.note}</p>}
          <Button variant="secondary" onClick={() => setEnding(row)}>Akhiri delegasi</Button>
        </li>)}</ul>}
    </>}
    {editing && data && <Modal title="Tambah delegasi" onClose={() => { if (!mutation.busy) setEditing(false) }}>
      <SaveForm mutation={mutation} onSaved={() => { setEditing(false); setNotice('Delegasi tersimpan.'); reload() }}
        save={values => rpc('fn_set_delegation', {
          p_delegate: formValue(values, 'delegate'), p_start: formValue(values, 'start'),
          p_end: formValue(values, 'end'), p_note: formValue(values, 'note') || null,
        })}>
        <SelectField label="Penyetuju pengganti" name="delegate" required defaultValue="">
          <option value="">Pilih pengganti</option>
          {data.candidates.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
        </SelectField>
        <div className="review-grid">
          <FormInput label="Tanggal mulai" name="start" type="date" min={today()} required />
          <FormInput label="Tanggal selesai" name="end" type="date" min={today()} required />
        </div>
        <FormTextArea label="Catatan" name="note" id="delegation-note" />
      </SaveForm>
    </Modal>}
    {ending && <Modal title="Akhiri delegasi" onClose={() => { if (!mutation.busy) setEnding(null) }}>
      <div className="account-form">
        <p>Delegasi kepada {ending.full_name} akan berakhir.</p>
        {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
        <Button disabled={mutation.busy} onClick={async () => {
          if (await mutation.run(async () => read(await supabase!.from('approver_delegations')
            .update({ is_active: false }).eq('id', ending.id).select('id').single()))) {
            setEnding(null); setNotice('Delegasi diakhiri.'); reload()
          }
        }}>Akhiri delegasi</Button>
      </div>
    </Modal>}
  </Card>
}
