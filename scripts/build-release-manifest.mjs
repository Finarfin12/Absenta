import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = new Map(process.argv.slice(2).map(arg => {
  const [key, ...rest] = arg.replace(/^--/, '').split('=')
  return [key, rest.join('=')]
}))

const version = args.get('version')
const windowsUrl = args.get('windows-url')
const sigPath = args.get('sig-file')
const androidUrl = args.get('android-url')
const notes = args.get('notes') ?? 'Pembaruan Absenta.'
const outPath = args.get('out') ?? 'latest.json'

if (!version || !windowsUrl || !sigPath) {
  console.error('Usage: node scripts/build-release-manifest.mjs --version=0.1.0 --windows-url=... --sig-file=... [--android-url=...] [--notes=...] [--out=latest.json]')
  process.exit(1)
}

const signature = readFileSync(resolve(sigPath), 'utf8').trim()
const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  ...(androidUrl ? { android_apk_url: androidUrl } : {}),
  platforms: {
    'windows-x86_64': {
      signature,
      url: windowsUrl,
    },
  },
}

writeFileSync(resolve(outPath), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(`Wrote ${resolve(outPath)} for v${version}`)
