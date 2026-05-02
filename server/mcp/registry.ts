import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import type { McpRegistryFile, McpServer } from './types.js'

export function getMcpRegistryPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'mcp', 'registry.json')
}

export function newMcpId(seed?: string): string {
  if (seed) {
    return 'mcp_' + crypto.createHash('sha1').update(seed).digest('hex').slice(0, 16)
  }
  return 'mcp_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16)
}

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function ensureRegistryFile(): Promise<void> {
  const filePath = getMcpRegistryPath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  try {
    await fs.access(filePath)
  } catch {
    await saveMcpRegistry({ schemaVersion: 1, servers: [] })
  }
}

function normalizeRegistry(value: unknown): McpRegistryFile {
  if (Array.isArray(value)) {
    return { schemaVersion: 1, servers: value.filter(isServerLike) as McpServer[] }
  }
  if (value && typeof value === 'object') {
    const maybe = value as { servers?: unknown }
    if (Array.isArray(maybe.servers)) {
      return { schemaVersion: 1, servers: maybe.servers.filter(isServerLike) as McpServer[] }
    }
  }
  return { schemaVersion: 1, servers: [] }
}

function isServerLike(value: unknown): value is McpServer {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as McpServer).id === 'string' &&
      typeof (value as McpServer).name === 'string' &&
      (value as McpServer).transport,
  )
}

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf-8')
  await fs.rename(tmp, filePath)
}

export async function loadMcpRegistry(): Promise<McpRegistryFile> {
  await ensureRegistryFile()
  const filePath = getMcpRegistryPath()
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return { schemaVersion: 1, servers: [] }
    return normalizeRegistry(JSON.parse(raw))
  } catch {
    return { schemaVersion: 1, servers: [] }
  }
}

export async function saveMcpRegistry(registry: McpRegistryFile): Promise<void> {
  await atomicWriteJson(getMcpRegistryPath(), {
    schemaVersion: 1,
    servers: registry.servers,
  })
}

export async function listMcpServers(): Promise<McpServer[]> {
  return (await loadMcpRegistry()).servers
}

export async function getMcpServer(id: string): Promise<McpServer | undefined> {
  return (await listMcpServers()).find((server) => server.id === id)
}

export async function upsertMcpServer(server: McpServer): Promise<McpServer> {
  const registry = await loadMcpRegistry()
  const index = registry.servers.findIndex((item) => item.id === server.id)
  if (index >= 0) registry.servers[index] = server
  else registry.servers.push(server)
  await saveMcpRegistry(registry)
  return server
}

export async function removeMcpServer(id: string): Promise<McpServer | undefined> {
  const registry = await loadMcpRegistry()
  const index = registry.servers.findIndex((item) => item.id === id)
  if (index < 0) return undefined
  const [removed] = registry.servers.splice(index, 1)
  await saveMcpRegistry(registry)
  return removed
}

export function mergeMcpTarget(targets: McpServer['targets'], next: McpServer['targets'][number]) {
  const index = targets.findIndex(
    (target) =>
      target.agent === next.agent &&
      target.scope === next.scope &&
      (target.projectPath || '') === (next.projectPath || ''),
  )
  if (index >= 0) targets[index] = { ...targets[index], ...next }
  else targets.push(next)
}
