import { readFileSync } from 'node:fs'
import path from 'node:path'

const profile = process.env.DSH_PROFILE_DIR ?? path.join(process.env.USERPROFILE ?? '', '.dsh', 'profiles', 'desktop')
const file = path.join(profile, 'node_modules', 'dsh-media-desk', 'dist', 'client.js')
const text = readFileSync(file, 'utf8')
for (const pattern of [/\bxt\s*=/g, /const [A-Za-z_$]+\s*=\s*"\/media-desk[^"]*"/g, /location[^;]{0,120}/g, /window\.__[A-Z_]+__/g]) {
  const re = new RegExp(pattern.source, pattern.flags)
  let match
  let count = 0
  while ((match = re.exec(text)) && count < 12) {
    const start = Math.max(0, match.index - 100)
    console.log(`[${pattern.source}] @${match.index}: …${text.slice(start, match.index + 180).replace(/\s+/g, ' ')}…`)
    count += 1
  }
  if (!count) console.log(`[${pattern.source}] no match`)
}
