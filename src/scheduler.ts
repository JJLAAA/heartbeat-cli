import { join } from 'path'
import { WorkspaceEntry } from './config.ts'

const LAUNCH_AGENTS = join(process.env.HOME!, 'Library/LaunchAgents')

export function plistPath(taskId: string): string {
  return join(LAUNCH_AGENTS, `com.heartbeat.scheduler.${taskId}.plist`)
}

const INTERVALS: Record<string, number> = { '15m': 900, '1h': 3600, '6h': 21600, '1d': 86400 }

function scheduleXml(schedule: string | string[]): string {
  const schedules = Array.isArray(schedule) ? schedule : [schedule]

  if (schedules.length === 1 && INTERVALS[schedules[0]]) {
    return `\t<key>StartInterval</key>\n\t<integer>${INTERVALS[schedules[0]]}</integer>`
  }

  const allDicts: string[] = []
  for (const s of schedules) {
    if (INTERVALS[s]) throw new Error(`Interval shorthand "${s}" cannot be combined with other schedules — use cron expressions instead`)
    const parts = s.split(/\s+/)
    if (parts.length !== 5) throw new Error(`Invalid schedule: ${s}`)
    const [minute, hour, dom, month, dow] = parts
    const keys = ['Minute', 'Hour', 'Day', 'Month', 'Weekday']
    const combos = [minute, hour, dom, month, dow].map((v, i) => expandField(v, keys[i]))
    const product = cartesian(combos)
    for (const combo of product) {
      allDicts.push(
        `\t\t<dict>\n${combo.map(([k, v]) => `\t\t\t<key>${k}</key>\n\t\t\t<integer>${v}</integer>`).join('\n')}\n\t\t</dict>`
      )
    }
  }
  return `\t<key>StartCalendarInterval</key>\n\t<array>\n${allDicts.join('\n')}\n\t</array>`
}

function expandField(val: string, key: string): [string, number][] {
  if (val === '*') return []  // omit = any
  const results: number[] = []
  for (const part of val.split(',')) {
    if (part.includes('/')) {
      const [range, step] = part.split('/')
      const s = parseInt(step)
      const [lo, hi] = range === '*' ? [0, 59] : range.split('-').map(Number)
      for (let i = lo; i <= hi; i += s) results.push(i)
    } else if (part.includes('-')) {
      const [lo, hi] = part.split('-').map(Number)
      for (let i = lo; i <= hi; i++) results.push(i)
    } else {
      results.push(parseInt(part))
    }
  }
  return results.map(v => [key, v] as [string, number])
}

function cartesian(arrays: [string, number][][]): [string, number][][] {
  // filter out empty (wildcard) fields
  const filtered = arrays.filter(a => a.length > 0)
  if (filtered.length === 0) return [[]]
  return filtered.reduce<[string, number][][]>(
    (acc, cur) => acc.flatMap(a => cur.map(b => [...a, b])),
    [[]]
  )
}

export function generatePlist(entry: WorkspaceEntry, selfPath: string): string {
  const schedXml = scheduleXml(entry.schedule)
  const envPath = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:' +
    join(process.env.HOME!, '.local/bin') + ':' +
    join(process.env.HOME!, '.bun/bin')

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>com.heartbeat.scheduler.${entry.taskId}</string>
\t<key>ProgramArguments</key>
\t<array>
\t\t<string>/bin/bash</string>
\t\t<string>-c</string>
\t\t<string>cd ${entry.path} && ${selfPath} run ${entry.path}</string>
\t</array>
\t<key>EnvironmentVariables</key>
\t<dict>
\t\t<key>PATH</key>
\t\t<string>${envPath}</string>
\t</dict>
${schedXml}
\t<key>StandardOutPath</key>
\t<string>${join(process.env.HOME!, '.heartbeat/logs', entry.taskId + '.stdout.log')}</string>
\t<key>StandardErrorPath</key>
\t<string>${join(process.env.HOME!, '.heartbeat/logs', entry.taskId + '.stderr.log')}</string>
\t<key>RunAtLoad</key>
\t<false/>
</dict>
</plist>
`
}

async function launchctl(args: string[]): Promise<void> {
  const proc = Bun.spawn(['launchctl', ...args], { stdout: 'pipe', stderr: 'pipe' })
  await proc.exited
}

export async function registerJob(entry: WorkspaceEntry, selfPath: string): Promise<void> {
  const plist = plistPath(entry.taskId)
  // ensure logs dir
  await Bun.write(join(process.env.HOME!, '.heartbeat/logs/.keep'), '')
  await Bun.write(plist, generatePlist(entry, selfPath))
  await launchctl(['unload', plist])  // ignore error if not loaded
  await launchctl(['load', plist])
}

export async function unregisterJob(taskId: string): Promise<void> {
  const plist = plistPath(taskId)
  await launchctl(['unload', plist])
  try { await Bun.file(plist).exists() && (await Bun.write(plist, '')) } catch {}
  // delete by writing empty then using fs
  const { unlinkSync } = await import('fs')
  try { unlinkSync(plist) } catch {}
}
