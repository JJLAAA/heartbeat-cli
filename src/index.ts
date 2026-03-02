#!/usr/bin/env bun
import { join, resolve } from 'path'
import { readConfig, addWorkspace, removeWorkspace, taskId, HEARTBEAT_DIR } from './config.ts'
import { parseHeartbeat } from './heartbeat.ts'
import { runHeartbeat } from './runner.ts'
import { readLogs } from './logs.ts'
import { registerJob, unregisterJob, plistPath } from './scheduler.ts'

const args = process.argv.slice(2)
const cmd = args[0]

function formatLocalTime(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function cmdInit(target = '.') {
  const abs = resolve(target)
  const dest = join(abs, 'HEARTBEAT.md')
  const tmpl = Bun.file(join(import.meta.dir, '../templates/HEARTBEAT.md'))
  if (!(await tmpl.exists())) {
    console.error('Template not found')
    process.exit(1)
  }
  await Bun.write(dest, await tmpl.text())
  console.log(`Created ${dest}`)
}

async function cmdAdd(target: string) {
  const abs = resolve(target)
  const hb = await parseHeartbeat(abs)
  const id = taskId(abs)
  const name = hb.frontmatter.name ?? abs.split('/').pop()!
  const entry = {
    taskId: id,
    path: abs,
    name,
    schedule: hb.frontmatter.schedule,
    enabled: hb.frontmatter.enabled ?? true,
    addedAt: new Date().toISOString(),
  }
  const selfPath = process.argv[1]
  await registerJob(entry, selfPath)
  await addWorkspace(entry)
  console.log(`Added [${id}] ${name} — ${Array.isArray(hb.frontmatter.schedule) ? hb.frontmatter.schedule.join(', ') : hb.frontmatter.schedule}`)
  console.log(`plist: ${plistPath(id)}`)
}

async function cmdRemove(target: string) {
  const abs = resolve(target)
  const id = taskId(abs)
  await unregisterJob(id)
  await removeWorkspace(id)
  console.log(`Removed [${id}]`)
}

async function cmdList() {
  const config = await readConfig()
  if (!config.workspaces.length) { console.log('No workspaces registered.'); return }
  const logs = await readLogs(undefined, 200)
  const lastRun: Record<string, string> = {}
  for (const l of logs) lastRun[l.taskId] = l.ts

  const header = ['ID', 'Name', 'Schedule', 'Enabled', 'Last Run']
  const rows = config.workspaces.map(w => [
    w.taskId,
    w.name,
    Array.isArray(w.schedule) ? w.schedule.join(', ') : w.schedule,
    w.enabled ? 'yes' : 'no',
    lastRun[w.taskId] ? formatLocalTime(lastRun[w.taskId]) : 'never',
  ])
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)))
  const fmt = (row: string[]) => row.map((c, i) => c.padEnd(widths[i])).join('  ')
  console.log(fmt(header))
  console.log(widths.map(w => '-'.repeat(w)).join('  '))
  rows.forEach(r => console.log(fmt(r)))
}

async function cmdRun(target: string) {
  const abs = resolve(target)
  const hb = await parseHeartbeat(abs)
  const id = taskId(abs)
  const name = hb.frontmatter.name ?? abs.split('/').pop()!
  console.log(`Running [${id}] ${name}...`)
  const result = await runHeartbeat(abs, hb.prompt, id, name, hb.frontmatter.timeout)
  const icon = result.status === 'ok' ? '✓' : result.status === 'attention' ? '!' : '✗'
  console.log(`${icon} ${result.status.toUpperCase()} — ${result.message} (${result.durationMs}ms)`)
}

async function cmdLogs(target?: string) {
  let filterId: string | undefined
  if (target) {
    const abs = resolve(target)
    filterId = taskId(abs)
  }
  const entries = await readLogs(filterId, 50)
  if (!entries.length) { console.log('No logs found.'); return }
  for (const e of entries) {
    const icon = e.status === 'ok' ? '✓' : e.status === 'attention' ? '!' : '✗'
    console.log(`${formatLocalTime(e.ts)}  ${icon} [${e.taskId}] ${e.name}  ${e.message}`)
  }
}

switch (cmd) {
  case 'init':   await cmdInit(args[1]); break
  case 'add':    if (!args[1]) { console.error('Usage: heartbeat add <path>'); process.exit(1) } await cmdAdd(args[1]); break
  case 'remove': if (!args[1]) { console.error('Usage: heartbeat remove <path>'); process.exit(1) } await cmdRemove(args[1]); break
  case 'list':   await cmdList(); break
  case 'run':    if (!args[1]) { console.error('Usage: heartbeat run <path>'); process.exit(1) } await cmdRun(args[1]); break
  case 'logs':   await cmdLogs(args[1]); break
  default:
    console.log(`heartbeat <command> [path]

Commands:
  init [path]     Create HEARTBEAT.md template
  add <path>      Register workspace with launchd
  remove <path>   Unregister workspace
  list            Show all workspaces
  run <path>      Execute once immediately
  logs [path]     Show recent logs`)
}
