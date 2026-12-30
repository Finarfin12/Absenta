import { invoke, isTauri } from '@tauri-apps/api/core'

export async function downloadBlob(blob: Blob, filename: string) {
  if (isTauri()) {
    if (/android/i.test(navigator.userAgent)) {
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()))
      await invoke('save_android_download', { filename, bytes })
      return
    }
    const [{ save }, { writeFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs'),
    ])
    const extension = filename.split('.').pop()!
    const destination = await save({ defaultPath: filename, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] })
    if (destination) await writeFile(destination, new Uint8Array(await blob.arrayBuffer()))
    return
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
