import { join } from 'path'
import { HEARTBEAT_DIR } from './config.ts'

export interface LogEntry {
  ts: string
  taskId: string
  name: string
  workspacePath: string
  status: 'ok' | 'attention' | 'error'
  message: string
  durationMs: number
  prompt: string
  raw: string
}

const LOGS_PATH = join(HEARTBEAT_DIR, 'heartbeats.jsonl')

export async function appendLog(entry: LogEntry): Promise<void> {
  const line = JSON.stringify(entry, null, 2) + '\n'
  const f = Bun.file(LOGS_PATH)
  const existing = (await f.exists()) ? await f.text() : ''
  await Bun.write(LOGS_PATH, existing + line)
}

export async function readLogs(taskId?: string, limit = 50): Promise<LogEntry[]> {
  const f = Bun.file(LOGS_PATH)
  if (!(await f.exists())) return []
  const text = await f.text()
  const lines = text.trim().split('\n').filter(Boolean)
  const entries: LogEntry[] = []
  for (const line of lines) {
    try {
      const e = JSON.parse(line) as LogEntry
      if (!taskId || e.taskId === taskId) entries.push(e)
    } catch {}
  }
  return entries.slice(-limit)
}
