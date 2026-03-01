import { createHash } from 'crypto'
import { join } from 'path'

export interface WorkspaceEntry {
  taskId: string
  path: string
  name: string
  schedule: string | string[]
  enabled: boolean
  addedAt: string
}

interface Config {
  workspaces: WorkspaceEntry[]
}

export const HEARTBEAT_DIR = join(process.env.HOME!, '.heartbeat')
const CONFIG_PATH = join(HEARTBEAT_DIR, 'config.json')

export function taskId(absolutePath: string): string {
  return createHash('sha256').update(absolutePath).digest('hex').slice(0, 8)
}

async function ensureDir() {
  await Bun.write(join(HEARTBEAT_DIR, '.keep'), '')
}

export async function readConfig(): Promise<Config> {
  await ensureDir()
  const f = Bun.file(CONFIG_PATH)
  if (!(await f.exists())) return { workspaces: [] }
  return f.json()
}

export async function writeConfig(config: Config): Promise<void> {
  await Bun.write(CONFIG_PATH, JSON.stringify(config, null, 2))
}

export async function addWorkspace(entry: WorkspaceEntry): Promise<void> {
  const config = await readConfig()
  config.workspaces = config.workspaces.filter(w => w.taskId !== entry.taskId)
  config.workspaces.push(entry)
  await writeConfig(config)
}

export async function removeWorkspace(id: string): Promise<void> {
  const config = await readConfig()
  config.workspaces = config.workspaces.filter(w => w.taskId !== id)
  await writeConfig(config)
}

export async function getWorkspace(pathOrId: string): Promise<WorkspaceEntry | undefined> {
  const config = await readConfig()
  const abs = pathOrId.startsWith('/') ? pathOrId : join(process.cwd(), pathOrId)
  const id = taskId(abs)
  return config.workspaces.find(w => w.taskId === id || w.taskId === pathOrId)
}
