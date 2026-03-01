import yaml from 'js-yaml'
import { join } from 'path'

export interface HeartbeatFrontmatter {
  name?: string
  schedule: string | string[]
  enabled?: boolean
  timeout?: number
}

export interface Heartbeat {
  frontmatter: HeartbeatFrontmatter
  prompt: string
}

export async function parseHeartbeat(workspacePath: string): Promise<Heartbeat> {
  const abs = workspacePath.startsWith('/') ? workspacePath : join(process.cwd(), workspacePath)
  const filePath = join(abs, 'HEARTBEAT.md')
  const f = Bun.file(filePath)
  if (!(await f.exists())) throw new Error(`HEARTBEAT.md not found at ${filePath}`)
  const raw = await f.text()
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw)
  if (!match) throw new Error('Invalid HEARTBEAT.md: missing frontmatter')
  const frontmatter = yaml.load(match[1]) as HeartbeatFrontmatter
  if (!frontmatter.schedule) throw new Error('HEARTBEAT.md missing required field: schedule')
  return { frontmatter, prompt: match[2].trim() }
}
