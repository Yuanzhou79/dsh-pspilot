import { readFileSync } from 'node:fs'
import path from 'node:path'

const profile = process.env.DSH_PROFILE_DIR ?? path.join(process.env.USERPROFILE ?? '', '.dsh', 'profiles', 'desktop')

function scan(file, patterns, limit = 8) {
  const text = readFileSync(file, 'utf8')
  console.log(`\n### ${file} (${text.length} chars)`)
  for (const pattern of patterns) {
    const re = new RegExp(pattern, 'g')
    let match
    let count = 0
    while ((match = re.exec(text)) && count < limit) {
      const start = Math.max(0, match.index - 120)
      const snippet = text.slice(start, match.index + 200).replace(/\s+/g, ' ')
      console.log(`\n[${pattern}] @${match.index}: …${snippet}…`)
      count += 1
    }
    if (!count) console.log(`[${pattern}] no match`)
  }
}

scan(path.join(profile, 'node_modules', 'dshmarket', 'client', 'client.js'), [
  'dsh-market/api',
  'credentials:',
  'x-dsh',
  'getApiBase',
  'apiBase',
])
scan(path.join(profile, 'node_modules', 'dsh-media-desk', 'dist', 'client.js'), [
  '/media-desk',
  'fetch\\(',
  'credentials',
])
