import { describe, expect, it } from 'vitest'
import { compareSemver, getLatestManifestUrl, isTrustedReleaseUrl, LATEST_MANIFEST_URL, parseAndroidUpdateManifest } from './updater'

describe('updater semver & release manifest', () => {
  it('compares semver versions accurately', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBe(1)
    expect(compareSemver('v1.0.0', '0.9.9')).toBe(1)
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0)
    expect(compareSemver('0.1.0', '0.1.1')).toBe(-1)
  })

  it('accepts only HTTPS GitHub release hosts', () => {
    expect(isTrustedReleaseUrl('https://github.com/Finarfin12/Absenta/releases/download/v0.2.0/Absenta.apk')).toBe(true)
    expect(isTrustedReleaseUrl('https://objects.githubusercontent.com/github-production-release-asset-123/Absenta.apk')).toBe(true)
    expect(isTrustedReleaseUrl('http://github.com/Finarfin12/Absenta/releases/download/v0.2.0/Absenta.apk')).toBe(false)
    expect(isTrustedReleaseUrl('https://evil.example/Absenta.apk')).toBe(false)
    expect(isTrustedReleaseUrl(undefined)).toBe(false)
  })

  it('parses newer Android release manifest and rejects same/untrusted manifests', () => {
    const newer = parseAndroidUpdateManifest({
      version: '0.2.0',
      notes: 'Perbaikan navigasi & hari peringatan.',
      android_apk_url: 'https://github.com/Finarfin12/Absenta/releases/download/v0.2.0/Absenta.apk',
    }, '0.1.0')
    expect(newer).toEqual({
      version: '0.2.0',
      notes: 'Perbaikan navigasi & hari peringatan.',
      mode: 'android',
      downloadUrl: 'https://github.com/Finarfin12/Absenta/releases/download/v0.2.0/Absenta.apk',
    })

    expect(parseAndroidUpdateManifest({
      version: '0.1.0',
      android_apk_url: 'https://github.com/Finarfin12/Absenta/releases/download/v0.1.0/Absenta.apk',
    }, '0.1.0')).toBeNull()

    expect(parseAndroidUpdateManifest({
      version: '0.2.0',
      android_apk_url: 'https://untrusted.example/Absenta.apk',
    }, '0.1.0')).toBeNull()
  })

  it('resolves the CORS-free app-update manifest URL with fallback', () => {
    expect(getLatestManifestUrl('https://contoh.supabase.co/')).toBe('https://contoh.supabase.co/functions/v1/app-update')
    expect(getLatestManifestUrl('  ')).toBe('https://ergirrjijqalrgpdudct.supabase.co/functions/v1/app-update')
    expect(LATEST_MANIFEST_URL).toMatch(/\/functions\/v1\/app-update$/)
  })
})
