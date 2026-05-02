import fs from 'fs/promises'
import path from 'path'
import type { McpApplyResult, McpServer, McpTransport } from '../types.js'
import { newMcpId } from '../registry.js'
import { safePatchJsonFile } from '../safeWrite.js'
import type { McpReadContext } from './types.js'

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

export async function loadJsonObject(filePath: string): Promise<Record<string, unknown>> {
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Expected JSON object at ${filePath}`)
    }
    return parsed as Record<string, unknown>
  } catch (err: any) {
    if (err?.code === 'ENOENT') return {}
    throw err
  }
}

function stringMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string') out[key] = item
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out = value.filter((item): item is string => typeof item === 'string')
  return out.length > 0 ? out : undefined
}

export function parseNativeTransport(raw: unknown): McpTransport {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const type = String(obj.type || '').toLowerCase()
  const url = typeof obj.url === 'string' ? obj.url : typeof obj.serverUrl === 'string' ? obj.serverUrl : undefined

  if (url) {
    return {
      type: type === 'sse' ? 'sse' : 'http',
      url,
      headers: stringMap(obj.headers),
    }
  }

  return {
    type: 'stdio',
    command: typeof obj.command === 'string' ? obj.command : '',
    args: stringArray(obj.args),
    env: stringMap(obj.env),
    cwd: typeof obj.cwd === 'string' ? obj.cwd : undefined,
  }
}

export function nativeFromServer(server: McpServer, includeStdioType = true): unknown {
  if (server.transport.type === 'stdio') {
    const out: Record<string, unknown> = {}
    if (includeStdioType) out.type = 'stdio'
    out.command = server.transport.command
    if (server.transport.args?.length) out.args = server.transport.args
    if (server.transport.env && Object.keys(server.transport.env).length) out.env = server.transport.env
    if (server.transport.cwd) out.cwd = server.transport.cwd
    return out
  }
  const out: Record<string, unknown> = {
    type: server.transport.type,
    url: server.transport.url,
  }
  if (server.transport.headers && Object.keys(server.transport.headers).length) {
    out.headers = server.transport.headers
  }
  return out
}

export function serverFromNative(name: string, raw: unknown, context: McpReadContext): McpServer {
  const now = new Date().toISOString()
  return {
    id: newMcpId(`${context.agent}:${context.configPath}:${name}`),
    name,
    transport: parseNativeTransport(raw),
    targets: [
      {
        agent: context.agent,
        scope: context.scope,
        projectPath: context.projectPath,
        enabled: true,
        configPath: context.configPath,
      },
    ],
    disabled: false,
    sourceType: 'discovered',
    createdAt: now,
    updatedAt: now,
    raw,
  }
}

export async function readSectionServers(
  configPath: string,
  sectionKey: 'mcpServers' | 'servers',
  context: McpReadContext,
): Promise<McpServer[]> {
  const root = await loadJsonObject(configPath)
  const section = root[sectionKey]
  if (!section || typeof section !== 'object' || Array.isArray(section)) return []
  return Object.entries(section as Record<string, unknown>).map(([name, raw]) =>
    serverFromNative(name, raw, context),
  )
}

export async function applySectionServers(
  configPath: string,
  sectionKey: 'mcpServers' | 'servers',
  servers: McpServer[],
  toNative: (server: McpServer) => unknown,
): Promise<McpApplyResult> {
  const added: string[] = []
  const updated: string[] = []
  const unchanged: string[] = []
  const result = await safePatchJsonFile(configPath, sectionKey, (section) => {
    for (const server of servers) {
      if (server.disabled) continue
      const native = toNative(server)
      if (!(server.name in section)) added.push(server.name)
      else if (JSON.stringify(section[server.name]) === JSON.stringify(native)) unchanged.push(server.name)
      else updated.push(server.name)
      section[server.name] = native
    }
  })
  return { ok: true, configPath, added, updated, unchanged, removed: [], backupPath: result.backupPath }
}

export async function retractSectionServers(
  configPath: string,
  sectionKey: 'mcpServers' | 'servers',
  serverNames: string[],
): Promise<McpApplyResult> {
  const removed: string[] = []
  const unchanged: string[] = []
  const result = await safePatchJsonFile(configPath, sectionKey, (section) => {
    for (const name of serverNames) {
      if (name in section) {
        delete section[name]
        removed.push(name)
      } else {
        unchanged.push(name)
      }
    }
  })
  return { ok: true, configPath, added: [], updated: [], removed, unchanged, backupPath: result.backupPath }
}

export function inferProjectFromConfig(configPath: string, suffixParts: string[]): string | undefined {
  const normalized = path.normalize(configPath)
  const suffix = path.normalize(path.join(...suffixParts))
  if (!normalized.endsWith(suffix)) return undefined
  return normalized.slice(0, normalized.length - suffix.length).replace(/[\\/]$/, '') || undefined
}
