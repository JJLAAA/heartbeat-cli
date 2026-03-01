import { join } from 'path'
import { appendLog } from './logs.ts'

export interface RunResult {
  status: 'ok' | 'attention' | 'error'
  message: string
  durationMs: number
  raw: string
}

export async function runHeartbeat(
  workspacePath: string,
  prompt: string,
  taskId: string,
  name: string,
  timeout = 120
): Promise<RunResult> {
  const abs = workspacePath.startsWith('/') ? workspacePath : join(process.cwd(), workspacePath)
  const start = Date.now()

  const proc = Bun.spawn(
    ['claude', '--output-format', 'stream-json', '--verbose', '--print', '--dangerously-skip-permissions', '-'],
    {
      cwd: abs,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    }
  )

  proc.stdin.write(prompt)
  proc.stdin.end()

  const timeoutMs = timeout * 1000
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill()
  }, timeoutMs)

  let rawOutput = ''
  const decoder = new TextDecoder()

  try {
    for await (const chunk of proc.stdout) {
      rawOutput += decoder.decode(chunk)
    }
  } catch {}

  clearTimeout(timer)
  await proc.exited

  const durationMs = Date.now() - start

  if (timedOut) {
    const entry = { ts: new Date().toISOString(), taskId, name, workspacePath: abs, status: 'error' as const, message: 'timeout', durationMs, raw: rawOutput.slice(0, 2000) }
    await appendLog(entry)
    return entry
  }

  const finalText = extractFinalText(rawOutput)
  const { status, message } = classify(finalText)
  const raw = rawOutput.slice(0, 2000)

  const entry = { ts: new Date().toISOString(), taskId, name, workspacePath: abs, status, message, durationMs, raw }
  await appendLog(entry)
  return entry
}

function extractFinalText(rawOutput: string): string {
  const lines = rawOutput.trim().split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(lines[i])
      if (obj.type === 'result' && typeof obj.result === 'string') return obj.result
    } catch {}
  }
  // fallback: concatenate all text deltas
  let text = ''
  for (const line of lines) {
    try {
      const obj = JSON.parse(line)
      if (obj.type === 'assistant' && obj.message?.content) {
        for (const block of obj.message.content) {
          if (block.type === 'text') text += block.text
        }
      }
    } catch {}
  }
  return text.trim()
}

function classify(text: string): { status: 'ok' | 'attention' | 'error'; message: string } {
  if (!text) return { status: 'error', message: 'empty response' }
  if (/HEARTBEAT_OK/i.test(text)) return { status: 'ok', message: 'ok' }
  const m = /ATTENTION:\s*(.+)/i.exec(text)
  if (m) return { status: 'attention', message: m[1].trim() }
  return { status: 'attention', message: text.slice(0, 200) }
}
