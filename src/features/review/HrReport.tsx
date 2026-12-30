import { useState, type FormEvent } from 'react'
import { Button, Card, InputField } from '../../components/ui'
import type { LeaveStatus } from '../../lib/leave-api'
import { formatDays, LoadState, statusLabels, today, useLoad } from '../leave/shared'
import { listUnits, rpc, type Report } from './api'
import { formValue, SelectField, useMutation } from './fields'
import { exportReport, reportCells, reportHeaders } from './report-export'

type Filters = { p_start: string; p_end: string; p_unit: string | null; p_status: LeaveStatus | null }

export function HrReport() {
  const date = today()
  const [filters, setFilters] = useState<Filters>({ p_start: date.slice(0, 7) + '-01', p_end: date, p_unit: null, p_status: null })
  const [filterError, setFilterError] = useState('')
  const [page, setPage] = useState(0)
  const [run, setRun] = useState(0)
  const units = useLoad('report-units', listUnits)
  const { data, error, reload } = useLoad(JSON.stringify(filters) + run, signal => rpc<Report>('fn_hr_leave_report', filters, signal))
  const mutation = useMutation()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const p_start = formValue(values, 'start')
    const p_end = formValue(values, 'end')
    if (!p_start || !p_end || p_start > p_end) {
      setFilterError('Pilih tanggal mulai dan selesai dalam urutan yang benar.')
      return
    }
    setFilterError('')
    setPage(0)
    setFilters({ p_start, p_end, p_unit: formValue(values, 'unit') || null,
      p_status: (formValue(values, 'status') || null) as Filters['p_status'] })
    setRun(value => value + 1)
  }
  async function download(format: 'xlsx' | 'csv' | 'pdf') {
    if (!data) return
    await mutation.run(async () => {
      try {
        const { downloadBlob } = await import('./download')
        await downloadBlob(await exportReport(data, format), 'absenta-laporan-' + filters.p_start + '-' + filters.p_end + '.' + format)
      } catch { throw new Error('Laporan belum bisa diunduh. Coba lagi.') }
    })
  }
  return <>
    <div className="leave-heading"><h1>Laporan</h1></div>
    <Card className="review-card">
      <form className="account-form review-form" onSubmit={submit} noValidate>
        <fieldset className="review-fieldset"><legend>Periode berdasarkan tanggal mulai cuti</legend>
          <div className="review-grid">
            <InputField type="date" name="start" label="Tanggal mulai" defaultValue={filters.p_start} required />
            <InputField type="date" name="end" label="Tanggal selesai" defaultValue={filters.p_end} required error={filterError || undefined} />
          </div>
          <div className="review-grid">
            <SelectField label="Bisnis Unit" name="unit" disabled={!units.data}>
              <option value="">Semua unit</option>
              {units.data?.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
            </SelectField>
            <SelectField label="Status" name="status">
              <option value="">Semua status</option>
              {Object.entries(statusLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </SelectField>
          </div>
          {units.error && <LoadState error reload={units.reload} />}
          <div className="form-actions"><Button type="submit">Terapkan filter</Button></div>
        </fieldset>
      </form>
    </Card>
    <Card className="review-card leave-ledger">
      <h2>Pratinjau laporan</h2>
      {data ? <>
        <dl className="review-metrics">
          <div><dt>Total pengajuan</dt><dd>{data.count}</dd></div>
          <div><dt>Total hari kerja</dt><dd>{formatDays(data.days)}</dd></div>
        </dl>
        <div className="form-actions">
          <Button variant="secondary" disabled={mutation.busy} onClick={() => void download('xlsx')}>Unduh Excel</Button>
          <Button variant="secondary" disabled={mutation.busy} onClick={() => void download('csv')}>Unduh CSV</Button>
          <Button variant="secondary" disabled={mutation.busy} onClick={() => void download('pdf')}>Unduh PDF</Button>
        </div>
        {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
        {data.rows.length ? <table role="table">
          <caption className="sr-only">Pengajuan cuti hasil filter</caption>
          <thead role="rowgroup"><tr role="row">{reportHeaders.map(header => <th key={header} scope="col" role="columnheader">{header}</th>)}</tr></thead>
          <tbody role="rowgroup">{data.rows.slice(page * 25, (page + 1) * 25).map(row => <tr key={row.request_code} role="row">
            {reportCells(row).map((cell, index) => <td key={reportHeaders[index]} role="cell">
              <span className="ledger-mobile-label" aria-hidden="true">{reportHeaders[index]}</span>
              <span>{index === 5 ? formatDays(Number(cell)) : cell}</span></td>)}
          </tr>)}</tbody>
        </table> : <p>Belum ada pengajuan yang cocok dengan filter.</p>}
        {data.rows.length > 25 && <nav className="leave-pages" aria-label="Halaman laporan">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Sebelumnya</Button>
          <span>Halaman {page + 1}</span>
          <Button variant="secondary" disabled={(page + 1) * 25 >= data.count} onClick={() => setPage(value => value + 1)}>Berikutnya</Button>
        </nav>}
      </> : <LoadState error={error} reload={reload} />}
    </Card>
  </>
}
