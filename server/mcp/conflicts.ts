import crypto from 'crypto'
import type { McpConflictGroup, McpServer } from './types.js'
import { scanTransportSecrets } from './secrets.js'

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

export function fingerprintMcpServer(server: Pick<McpServer, 'transport'>): string {
  return crypto.createHash('sha1').update(stable(server.transport)).digest('hex')
}

function targetKey(server: McpServer): string[] {
  return server.targets.map(
    (target) =>
      `${target.agent}|${target.scope}|${target.projectPath || ''}|${target.configPath || ''}|${server.name}`,
  )
}

export function detectMcpConflicts(servers: McpServer[]): McpConflictGroup[] {
  const conflicts: McpConflictGroup[] = []

  const byName = new Map<string, McpServer[]>()
  const byFingerprint = new Map<string, McpServer[]>()
  const byDeployment = new Map<string, McpServer[]>()

  for (const server of servers) {
    byName.set(server.name, [...(byName.get(server.name) || []), server])
    const fp = fingerprintMcpServer(server)
    byFingerprint.set(fp, [...(byFingerprint.get(fp) || []), server])
    for (const key of targetKey(server)) {
      byDeployment.set(key, [...(byDeployment.get(key) || []), server])
    }

    const inline = scanTransportSecrets(server.transport, new Set()).filter(
      (finding) => finding.kind === 'inline-secret-risk',
    )
    if (inline.length > 0) {
      conflicts.push({
        type: 'inline-secret-risk',
        key: server.id,
        message: `${server.name} contains possible inline secret values`,
        serverIds: [server.id],
        serverNames: [server.name],
      })
    }
  }

  for (const [name, group] of byName) {
    const fps = new Set(group.map(fingerprintMcpServer))
    if (fps.size > 1) {
      conflicts.push({
        type: 'same-name-different-config',
        key: name,
        message: `Multiple MCP servers named ${name} have different configs`,
        serverIds: group.map((server) => server.id),
        serverNames: group.map((server) => server.name),
      })
    }
  }

  for (const [fp, group] of byFingerprint) {
    const names = new Set(group.map((server) => server.name))
    if (names.size > 1) {
      conflicts.push({
        type: 'same-config-different-name',
        key: fp,
        message: 'Multiple MCP servers use the same transport config with different names',
        serverIds: group.map((server) => server.id),
        serverNames: group.map((server) => server.name),
      })
    }
  }

  for (const [key, group] of byDeployment) {
    if (group.length > 1) {
      conflicts.push({
        type: 'duplicate-deployment',
        key,
        message: 'Multiple registry entries deploy the same MCP name to one target',
        serverIds: group.map((server) => server.id),
        serverNames: group.map((server) => server.name),
      })
    }
  }

  return conflicts
}
