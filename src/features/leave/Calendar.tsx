import { useEffect, useId, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, Info, Plus, Radio, Search } from 'lucide-react'
import { Badge, Button, Card } from '../../components/ui'
import { roleLabel, supabase } from '../../lib/account'
import { buildCalendarIcs, calendarDataToIcsEvents } from '../../lib/calendarIcs'
import { filterCalendarEntries } from '../../lib/dailySummary'
import { holidayCategory, holidayLabels } from '../../lib/holiday'
import { calendarDays, type EmployeeRole } from '../../lib/leave'
import { fetchCalendar, type CalendarData, type CalendarLeave, type Scope } from '../../lib/leave-api'
import { HolidayAnnouncementPanel } from '../notifications/HolidayAnnouncementPanel'
import { downloadBlob } from '../review/download'
import { dateValue, toDate, today } from './shared'

const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const longDay = new Intl.DateTimeFormat('id-ID', { weekday: 'long', dateStyle: undefined, day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const weekdays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const scopes: Record<Scope, string> = { all: 'Semua', unit: 'Unit saya', mine: 'Cuti saya' }

function eventDays(data: CalendarData | undefined, date: string) {
  const holiday = data?.holidays.find(item => item.date === date)
  const day = toDate(date).getUTCDay()
  const category = holiday && holidayCategory(holiday.joint, holiday.is_observance)
  const isWorkingDay = (!holiday || holiday.is_observance) && day !== 0 && day !== 6
  const leaves = isWorkingDay ? data?.leaves.filter(item => date >= item.start && date <= item.end) ?? [] : []
  return { holiday, category, leaves }
}

function leaveText(leave: CalendarLeave) {
  return (leave.status === 'pending' ? 'Menunggu' : 'Disetujui') + (leave.duration !== 'full_day' ? ' · ½ hari' : '')
}

export function Calendar({ role }: { role: EmployeeRole }) {
  const localDay = today()
  const channelId = useId()
  const [selected, setSelected] = useState(localDay)
  const [month, setMonth] = useState(localDay.slice(0, 7) + '-01')
  const [scope, setScope] = useState<Scope>('all')
  const [unitFilter, setUnitFilter] = useState('')
  const [searchFilter, setSearchFilter] = useState('')
  const [revision, setRevision] = useState(0)
  const [reconnect, setReconnect] = useState(0)
  const [connection, setConnection] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const [result, setResult] = useState<{ key: string; data: CalendarData }>()
  const [loadError, setLoadError] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const days = calendarDays(month)
  const start = days[0]
  const end = days[41]
  const key = month + scope

  useEffect(() => {
    const client = supabase!
    let disposed = false
    let refreshTimer: number | undefined
    const refresh = () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => setRevision(value => value + 1), 120)
    }
    const offline = () => setConnection('offline')
    const online = () => { setReconnect(value => value + 1) }
    const channel = client.channel('absenta-calendar-' + channelId + '-' + reconnect, {
      config: { postgres_changes_options: { wait: true } },
    })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leave_calendar_revision' }, refresh)
      .subscribe(state => {
        if (disposed) return
        if (state === 'SUBSCRIBED' && navigator.onLine) {
          setConnection('live')
          refresh()
        } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') offline()
      })
    if (!navigator.onLine) offline()
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      disposed = true
      window.clearTimeout(refreshTimer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      void client.removeChannel(channel)
    }
  }, [channelId, reconnect])

  useEffect(() => {
    const controller = new AbortController()
    fetchCalendar(start, end, scope, controller.signal).then(data => {
      if (controller.signal.aborted) return
      setResult({ key, data })
      setLoadError(false)
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true) })
    return () => controller.abort()
  }, [start, end, scope, key, revision, reconnect])

  function moveMonth(offset: number) {
    const next = toDate(month)
    next.setUTCMonth(next.getUTCMonth() + offset)
    const first = dateValue(next)
    setMonth(first)
    setSelected(first.slice(0, 7) === localDay.slice(0, 7) ? localDay : first)
  }

  const rawData = result?.key === key ? result.data : undefined
  const unitOptions = rawData
    ? Array.from(new Set(rawData.leaves.map(item => item.unit).filter((unit): unit is string => !!unit))).sort((a, b) => a.localeCompare(b, 'id'))
    : []
  const hasFilter = unitFilter !== '' || searchFilter.trim() !== ''
  const data = rawData && hasFilter
    ? {
      ...rawData,
      leaves: filterCalendarEntries(
        rawData.leaves.map(item => ({ ...item, employee_name: item.name, business_unit_name: item.unit })),
        { unit: unitFilter, search: searchFilter },
      ),
    }
    : rawData
  const { holiday, category, leaves } = eventDays(data, selected)

  async function handleExportIcs() {
    if (!rawData || exportBusy) return
    setExportBusy(true)
    setExportMessage('')
    try {
      const events = calendarDataToIcsEvents(rawData)
      const ics = buildCalendarIcs(events)
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
      await downloadBlob(blob, `absenta-kalender-${month.slice(0, 7)}.ics`)
      setExportMessage(`Berhasil mengekspor ${events.length} agenda kalender.`)
    } catch {
      setExportMessage('Kalender belum bisa diekspor. Coba lagi.')
    } finally {
      setExportBusy(false)
    }
  }

  return <>
    <div className="leave-heading">
      <div><h1>Beranda {roleLabel[role]}</h1><p>Kalender cuti, libur, dan peringatan</p></div>
      <div className="form-actions">
        <Button variant="secondary" disabled={!rawData || exportBusy} onClick={() => void handleExportIcs()}>
          <Download size={17} aria-hidden="true" />
          {exportBusy ? 'Mengekspor…' : 'Ekspor kalender (.ics)'}
        </Button>
        <a className="button button-primary" href="#/ajukan-cuti"><Plus size={18} aria-hidden="true" />Ajukan cuti</a>
      </div>
    </div>
    {exportMessage && <p className="announcement-status" role="status">{exportMessage}</p>}
    {(connection === 'offline' || loadError) && <div className="leave-banner" role="alert">
      <p>{connection === 'offline' ? 'Koneksi realtime terputus. Jadwal mungkin belum terbaru.' : 'Kalender belum bisa dimuat.'}</p>
      <Button variant="secondary" onClick={() => setReconnect(value => value + 1)}>Muat ulang</Button>
    </div>}
    <div className="calendar-layout">
      <Card className="calendar-card" aria-labelledby="month-title">
        <div className="calendar-toolbar">
          <div className="calendar-month">
            <Button variant="icon" aria-label="Bulan sebelumnya" onClick={() => moveMonth(-1)}><ChevronLeft size={20} /></Button>
            <h2 id="month-title">{monthFormat.format(toDate(month))}</h2>
            <Button variant="icon" aria-label="Bulan berikutnya" onClick={() => moveMonth(1)}><ChevronRight size={20} /></Button>
          </div>
          <div className="calendar-tools">
            {connection === 'live' && !loadError && <Badge tone="success"><Radio size={15} aria-hidden="true" />Langsung</Badge>}
            <label className="sr-only" htmlFor="calendar-scope">Cakupan kalender</label>
            <select id="calendar-scope" value={scope} onChange={event => setScope(event.target.value as Scope)}>
              {Object.entries(scopes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        <div className="calendar-filter-bar" role="search" aria-label="Filter kalender">
          <label className="sr-only" htmlFor="calendar-unit-filter">Filter bisnis unit</label>
          <select id="calendar-unit-filter" value={unitFilter} onChange={event => setUnitFilter(event.target.value)}>
            <option value="">Semua unit</option>
            {unitOptions.map(unit => <option key={unit} value={unit}>{unit}</option>)}
          </select>
          <div className="calendar-search-wrap">
            <Search size={16} aria-hidden="true" className="calendar-search-icon" />
            <label className="sr-only" htmlFor="calendar-name-search">Cari nama karyawan</label>
            <input id="calendar-name-search" type="search" placeholder="Cari nama karyawan"
              value={searchFilter} onChange={event => setSearchFilter(event.target.value)} />
          </div>
          {hasFilter && <Button variant="secondary" onClick={() => { setUnitFilter(''); setSearchFilter('') }}>Reset</Button>}
        </div>
        <div className="calendar-grid">
          {weekdays.map(day => <span className="calendar-weekday" key={day} aria-hidden="true">{day}</span>)}
          {days.map(date => {
            const { holiday: dayHoliday, category: dayCategory, leaves: entries } = eventDays(data, date)
            const count = entries.length + Number(!!dayHoliday)
            return <button type="button" key={date} className="calendar-day" data-outside={date.slice(0, 7) !== month.slice(0, 7)}
              aria-current={date === localDay ? 'date' : undefined} aria-pressed={date === selected}
              aria-label={longDay.format(toDate(date)) + (count ? ', ' + count + ' agenda' : '')
                + (dayHoliday && dayCategory ? ', ' + holidayLabels[dayCategory] + ': ' + dayHoliday.name : '')}
              onClick={() => {
                setSelected(date)
                if (date.slice(0, 7) !== month.slice(0, 7)) setMonth(date.slice(0, 7) + '-01')
              }}>
              <span className="calendar-date">{Number(date.slice(8))}</span>
              {dayHoliday && dayCategory && <span className={'calendar-event holiday-event ' + dayCategory}>
                {dayCategory === 'observance' ? 'Peringatan' : holidayLabels[dayCategory]} · {dayHoliday.name}
              </span>}
              {entries.slice(0, 2).map((entry, index) => <span key={index} className={'calendar-event ' + entry.status}>
                {entry.name}{entry.duration === 'full_day' ? '' : ' · ½ hari'}
              </span>)}
              {entries.length > 2 && <span className="calendar-more">+{entries.length - 2} lainnya</span>}
              {dayCategory === 'observance' ? <Info aria-hidden="true" className="calendar-observance-icon" size={12} />
                : count > 0 && <span aria-hidden="true" className={'calendar-dot ' + (dayCategory ?? '')} />}
            </button>
          })}
        </div>
      </Card>
      <Card className="calendar-agenda" aria-labelledby="agenda-title">
        <div className="calendar-agenda-heading"><CalendarDays size={19} aria-hidden="true" /><h2 id="agenda-title">Agenda</h2></div>
        <p className="agenda-date">{longDay.format(toDate(selected))}</p>
        <div aria-live="polite" className="agenda-list">
          {holiday && category && <div className="agenda-item"><strong>{holiday.name}</strong>
            <span className={'badge holiday-event ' + category}>{holidayLabels[category]}</span>
          </div>}
          {leaves.map((entry, index) => <div key={index} className="agenda-item">
            <strong>{entry.name}</strong>{entry.unit && <p>{entry.unit}</p>}
            <Badge tone={entry.status === 'pending' ? 'warning' : 'success'}>{leaveText(entry)}</Badge>
          </div>)}
          {!data ? <p>{loadError ? 'Agenda belum tersedia.' : 'Memuat agenda…'}</p>
            : !leaves.length && !holiday && <p>Belum ada agenda pada tanggal ini.</p>}
        </div>
      </Card>
    </div>
    {role === 'gm' && <HolidayAnnouncementPanel />}
  </>
}
