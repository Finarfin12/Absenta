import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef } from 'react'
import { supabase } from '../../lib/account'
import { notificationRoute } from './routes'

export const androidNative = isTauri() && /android/i.test(navigator.userAgent)
export const windowsNative = isTauri() && /windows/i.test(navigator.userAgent)

type NativeTarget = { request_id: string; type: string }

export function useNativeNotifications(device: string | undefined, androidEnabled: boolean, onOpen: (route: string) => void) {
  const open = useRef(onOpen)
  open.current = onOpen

  useEffect(() => {
    if (!windowsNative && !androidNative) return
    let disposed = false
    const navigate = (target: NativeTarget | null) => {
      if (disposed || !target) return
      const route = notificationRoute(target.request_id, target.type)
      if (route) open.current(route)
    }
    const takePending = () => { void invoke<NativeTarget | null>('take_android_notification').then(navigate).catch(() => {}) }
    if (androidNative) {
      window.addEventListener('absenta-android-intent', takePending)
      takePending()
      return () => {
        disposed = true
        window.removeEventListener('absenta-android-intent', takePending)
      }
    }
    const listener = listen<NativeTarget>('absenta-notification-open', event => navigate(event.payload))
    return () => { disposed = true; void listener.then(unlisten => unlisten()).catch(() => {}) }
  }, [])

  useEffect(() => {
    if (!androidNative || !device || !supabase) return
    const client = supabase
    let disposed = false
    let running = false
    async function sync() {
      if (running) return
      running = true
      try {
        const token = androidEnabled ? await invoke<string | null>('android_push_token') : null
        if (!disposed && (!androidEnabled || token)) {
          await client.rpc('fn_register_android_push', { p_token: token })
        }
      } catch {
        // Try again when the app returns to the foreground or the retry interval fires.
      } finally {
        running = false
      }
    }
    const refresh = () => { if (document.visibilityState === 'visible') void sync() }
    void sync()
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 60_000)
    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [device, androidEnabled])
}
