import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadBlob } from './download'

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), save: vi.fn(), writeFile: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: mocks.invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: mocks.save }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: mocks.writeFile }))

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })

describe('Tujuan unduhan Tauri', () => {
  const file = new Blob([new Uint8Array([65, 66, 67])])

  it.each(['xlsx', 'csv', 'pdf'])('membuka dialog Windows dan menyimpan byte ekspor %s', async extension => {
    vi.stubGlobal('navigator', { userAgent: 'Windows' })
    const filename = 'absenta.' + extension
    const destination = 'C:/Downloads/' + filename
    mocks.save.mockResolvedValue(destination)
    await downloadBlob(file, filename)
    expect(mocks.save).toHaveBeenCalledWith({
      defaultPath: filename, filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    })
    expect(mocks.writeFile).toHaveBeenCalledWith(destination, new Uint8Array([65, 66, 67]))
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('menghormati pembatalan dialog simpan', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Windows' })
    mocks.save.mockResolvedValue(null)
    await downloadBlob(file, 'absenta.csv')
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })

  it('mengirim nama dan seluruh byte ke jalur native Android', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Android 15' })
    await downloadBlob(file, 'absenta.pdf')
    expect(mocks.invoke).toHaveBeenCalledWith('save_android_download', { filename: 'absenta.pdf', bytes: [65, 66, 67] })
    expect(mocks.save).not.toHaveBeenCalled()
  })
})
