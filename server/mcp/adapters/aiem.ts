import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { McpAdapter, McpReadContext } from './types.js'
import type { McpServer, McpTransport, McpTarget, McpSource, McpSourceType } from '../types.js'
import { newMcpId } from '../registry.js'

function getAiemMcpConfigPath(): string {
  return path.join(os.homedir(), '.aiem', 'mcp', 'servers.json')
}

function getAiemBundleDir(): string {
  return path.join(os.homedir(), '.aiem', 'mcp', 'bundles')
}

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

interface AiemServerEntry {
  name?: string
  type?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  serverUrl?: string
  bundle?: string
  targets?: string[]
  description?: string | null
  tags?: string[]
  disabled?: boolean
  source?: {
    type?: string
    owner?: string
    repo?: string
    ref?: string
    commit?: string
    subdir?: string
    url?: string
  }
  runtime?: string
  auth_mode?: string
}

function resolveBundlePlaceholder(value: string | undefined, bundleName?: string): string | undefined {
  if (!value || !bundleName) return value
  const bundleDir = path.join(getAiemBundleDir(), bundleName)
  return value.replace(/\{BUNDLE\}/g, bundleDir)
}

function parseAiemTransport(raw: AiemServerEntry): McpTransport {
  const url = raw.url || raw.serverUrl
  if (url) {
    return {
      type: raw.type === 'sse' ? 'sse' : 'http',
      url,
      headers: raw.headers,
    }
  }
  const resolvedArgs = raw.args?.map((a) => resolveBundlePlaceholder(a, raw.bundle) || a)
  const resolvedEnv: Record<string, string> | undefined = raw.env
    ? Object.fromEntries(
        Object.entries(raw.env).map(([k, v]) => [k, resolveBundlePlaceholder(v, raw.bundle) || v])
      )
    : undefined
  return {
    type: 'stdio',
    command: raw.command || '',
    args: resolvedArgs,
    env: resolvedEnv,
    cwd: resolveBundlePlaceholder(raw.cwd, raw.bundle),
  }
}

function convertAiemServer(name: string, raw: AiemServerEntry): McpServer {
  const now = new Date().toISOString()
  const transport = parseAiemTransport(raw)
  const targets: McpTarget[] = (raw.targets || []).map((t) => ({
    agent: t,
    scope: 'global' as const,
    enabled: !raw.disabled,
  }))

  let sourceType: McpSourceType = 'imported'
  let source: McpSource | undefined
  if (raw.source) {
    sourceType = 'github' as McpSourceType
    source = {
      type: (raw.source.type as 'github' | 'local' | 'manual') || 'github',
      owner: raw.source.owner,
      repo: raw.source.repo,
      ref: raw.source.ref,
      subdir: raw.source.subdir,
      commit: raw.source.commit,
      url: raw.source.url,
    }
  }

  return {
    id: newMcpId(`aiem:${name}`),
    name: raw.name || name,
    description: raw.description || undefined,
    tags: raw.tags || undefined,
    transport,
    targets,
    disabled: Boolean(raw.disabled),
    sourceType,
    source,
    authMode: raw.auth_mode === 'none' ? undefined : (raw.auth_mode as any),
    createdAt: now,
    updatedAt: now,
    raw,
  }
}

export const aiemAdapter: McpAdapter = {
  id: 'aiem',
  label: 'AIEM',
  supportsGlobal: true,
  supportsProject: false,

  getGlobalConfigPath: () => getAiemMcpConfigPath(),
  getProjectConfigPath: () => null,

  readConfig: async (_configPath: string): Promise<McpServer[]> => {
    const filePath = getAiemMcpConfigPath()
    try {
      const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
      if (!raw) return []
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return []

      const serversObj = parsed.servers || parsed.mcpServers
      if (!serversObj || typeof serversObj !== 'object' || Array.isArray(serversObj)) return []

      const context: McpReadContext = {
        agent: 'aiem',
        scope: 'global',
        configPath: filePath,
      }

      return Object.entries(serversObj as Record<string, unknown>)
        .filter(([, v]) => v && typeof v === 'object')
        .map(([name, v]) => convertAiemServer(name, v as AiemServerEntry))
    } catch (err: any) {
      if (err?.code === 'ENOENT') return []
      throw err
    }
  },

  applyServers: async () => ({ ok: true, configPath: getAiemMcpConfigPath(), added: [], updated: [], removed: [], unchanged: [] }),
  retractServers: async () => ({ ok: true, configPath: getAiemMcpConfigPath(), added: [], updated: [], removed: [], unchanged: [] }),

  toNativeServer: (server: McpServer) => {
    if (server.transport.type === 'stdio') {
      return {
        command: server.transport.command,
        args: server.transport.args,
        env: server.transport.env,
      }
    }
    return { url: server.transport.url, headers: server.transport.headers }
  },

  fromNativeServer: (name: string, raw: unknown, context: McpReadContext) => convertAiemServer(name, raw as AiemServerEntry),
}
