import fs from 'fs/promises'
import path from 'path'
import type {
  McpConfigLocation,
  McpHealthSummary,
  McpScanResult,
  McpServer,
  McpStats,
} from './types.js'
import { loadMcpRegistry, mergeMcpTarget } from './registry.js'
import { MCP_ADAPTERS } from './adapters/index.js'
import { detectMcpConflicts, fingerprintMcpServer } from './conflicts.js'
import { computeMcpHealth } from './health.js'
import { scanMcpServerSecrets } from './secrets.js'
import { fullScan } from '../scanner/discovery.js'

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function discoverProjectPaths(): Promise<string[]> {
  const paths = new Set<string>([process.cwd()])
  try {
    const scan = await fullScan()
    for (const project of scan.projects || []) paths.add(project.path)
  } catch {}
  return [...paths].filter(Boolean)
}

function mergeDiscovered(registryServers: McpServer[], discovered: McpServer[]): McpServer[] {
  const merged = registryServers.map((server) => ({ ...server, targets: [...server.targets] }))
  for (const item of discovered) {
    const match = merged.find(
      (server) => server.name === item.name && fingerprintMcpServer(server) === fingerprintMcpServer(item),
    )
    if (!match) {
      merged.push(item)
      continue
    }
    for (const target of item.targets) mergeMcpTarget(match.targets, target)
  }
  return merged
}

function summarizeHealth(servers: McpServer[]): McpHealthSummary {
  return {
    green: servers.filter((server) => server.health?.level === 'green').length,
    yellow: servers.filter((server) => server.health?.level === 'yellow').length,
    red: servers.filter((server) => server.health?.level === 'red').length,
    issues: servers.reduce((sum, server) => sum + (server.health?.issues.length || 0), 0),
  }
}

function stats(servers: McpServer[], conflicts: number): McpStats {
  const byAgent: Record<string, number> = {}
  const byScope: Record<string, number> = {}
  const byTransport: Record<string, number> = {}
  for (const server of servers) {
    byTransport[server.transport.type] = (byTransport[server.transport.type] || 0) + 1
    for (const target of server.targets) {
      byAgent[target.agent] = (byAgent[target.agent] || 0) + 1
      byScope[target.scope] = (byScope[target.scope] || 0) + 1
    }
  }
  return {
    total: servers.length,
    registry: servers.filter((server) => server.sourceType !== 'discovered').length,
    discovered: servers.filter((server) => server.sourceType === 'discovered').length,
    disabled: servers.filter((server) => server.disabled).length,
    byAgent,
    byScope,
    byTransport,
    conflicts,
  }
}

export async function scanMcpServers(): Promise<McpScanResult> {
  const registry = await loadMcpRegistry()
  const discovered: McpServer[] = []
  const configs: McpConfigLocation[] = []
  const projectPaths = await discoverProjectPaths()

  for (const adapter of MCP_ADAPTERS) {
    const globalPath = adapter.getGlobalConfigPath()
    if (globalPath) {
      const location: McpConfigLocation = {
        agent: adapter.id,
        scope: 'global',
        configPath: globalPath,
        exists: await exists(globalPath),
        serverCount: 0,
      }
      try {
        if (location.exists) {
          const servers = await adapter.readConfig(globalPath)
          discovered.push(...servers)
          location.serverCount = servers.length
        }
      } catch (err: any) {
        location.error = err?.message || String(err)
      }
      configs.push(location)
    }

    for (const projectPath of projectPaths) {
      const configPath = adapter.getProjectConfigPath(projectPath)
      if (!configPath) continue
      const location: McpConfigLocation = {
        agent: adapter.id,
        scope: 'project',
        projectPath,
        configPath,
        exists: await exists(configPath),
        serverCount: 0,
      }
      try {
        if (location.exists) {
          const servers = await adapter.readConfig(configPath)
          discovered.push(...servers)
          location.serverCount = servers.length
        }
      } catch (err: any) {
        location.error = err?.message || String(err)
      }
      configs.push(location)
    }
  }

  const servers = mergeDiscovered(registry.servers, discovered)
  const conflicts = detectMcpConflicts(servers)
  for (const server of servers) {
    server.health = await computeMcpHealth(server, conflicts)
    server.secretFindings = await scanMcpServerSecrets(server)
  }

  return {
    servers,
    configs,
    conflicts,
    health: summarizeHealth(servers),
    stats: stats(servers, conflicts.length),
  }
}
