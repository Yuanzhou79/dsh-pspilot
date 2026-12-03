import { readFileSync } from 'node:fs'
import path from 'node:path'

const profile = process.env.DSH_PROFILE_DIR ?? path.join(process.env.USERPROFILE ?? '', '.dsh', 'profiles', 'desktop')
const file = path.join(profile, 'node_modules', 'dshmarket', 'client', 'client.js')
const text = readFileSync(file, 'utf8')
for (const pattern of [/panelHost/g, /overflow:\s*auto/g, /height:\s*100%/g]) {
  let match
  let count = 0
  while ((match = pattern.exec(text)) && count < 6) {
    const start = Math.max(0, match.index - 160)
    console.log(`[${pattern.source}] …${text.slice(start, match.index + 220).replace(/\s+/g, ' ')}…\n`)
    count += 1
  }
  if (!count) console.log(`[${pattern.source}] no match\n`)
}
