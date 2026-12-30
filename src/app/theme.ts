import { useEffect, useLayoutEffect, useState } from 'react'

export type Theme = 'light' | 'dark' | 'system'
const storageKey = 'absenta.theme'

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const value = localStorage.getItem(storageKey)
    return value === 'light' || value === 'dark' ? value : 'system'
  })

  useLayoutEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (query.matches ? 'dark' : 'light') : theme
    }
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [theme])

  useEffect(() => {
    localStorage.setItem(storageKey, theme)
  }, [theme])

  return { theme, setTheme }
}
