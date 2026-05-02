import type {
  McpConflictGroup,
  McpDeployTargetInput,
  McpDeploymentPlan,
  McpDeploymentPlanEntry,
  McpServer,
  McpTarget,
} from './types.js'
import { detectMcpConflicts, fingerprintMcpServer } from './conflicts.js'
import { getMcpAdapter, canonicalMcpAgentId } from './adapters/index.js'
import { configuredSecretNames, scanTransportSecrets } from './secrets.js'

export function normalizeDeployTarget(input: McpDeployTargetInput): McpTarget {
  return {
    agent: canonicalMcpAgentId(input.agent),
    scope: input.scope,
    projectPath: input.projectPath,
    enabled: input.enabled !== false,
  }
}

export function sameTarget(a: Pick<McpTarget, 'agent' | 'scope' | 'projectPath'>, b: Pick<McpTarget, 'agent' | 'scope' | 'projectPath'>): boolean {
  return (
    canonicalMcpAgentId(a.agent) === canonicalMcpAgentId(b.agent) &&
    a.scope === b.scope &&
    (a.projectPath || '') === (b.projectPath || '')
  )
}

export function targetKey(target: Pick<McpTarget, 'agent' | 'scope' | 'projectPath'>): string {
  return `${canonicalMcpAgentId(target.agent)}|${target.scope}|${target.projectPath || ''}`
}

export function configPathForTarget(target: McpTarget): string | null {
  const adapter = getMcpAdapter(target.agent)
  if (!adapter) return null
  if (target.scope === 'global') return adapter.getGlobalConfigPath()
  if (target.scope === 'project' && target.projectPath) return adapter.getProjectConfigPath(target.projectPath)
  return null
}

function planConflict(message: string, key: string, servers: McpServer[]): McpConflictGroup {
  return {
    type: 'same-name-different-config',
    key,
    message,
    serverIds: servers.map((server) => server.id),
    serverNames: servers.map((server) => server.name),
  }
}

async function entryForDeploy(
  server: McpServer,
  target: McpTarget,
  registryServers: McpServer[],
): Promise<McpDeploymentPlanEntry> {
  const adapter = getMcpAdapter(target.agent)
  const configPath = configPathForTarget(target)
  const secretNames = await configuredSecretNames()
  const secretFindings = scanTransportSecrets(server.transport, secretNames)

  if (!adapter || !configPath) {
    return {
      agent: target.agent,
      scope: target.scope,
      projectPath: target.projectPath,
      configPath: configPath || '',
      action: 'skip',
      serverNames: [server.name],
      conflicts: [],
      secretFindings,
      message: 'Unsupported MCP target or missing project path',
    }
  }

  const conflicts: McpConflictGroup[] = []
  for (const other of registryServers) {
    if (other.id === server.id) continue
    if (other.name !== server.name) continue
    if (!other.targets.some((item) => sameTarget(item, target))) continue
    if (fingerprintMcpServer(other) !== fingerprintMcpServer(server)) {
      conflicts.push(planConflict(`Registry has another ${server.name} with different config for this target`, targetKey(target), [server, other]))
    }
  }

  let action: McpDeploymentPlanEntry['action'] = 'create'
  let message: string | undefined
  try {
    const current = await adapter.readConfig(configPath)
    const existing = current.find((item) => item.name === server.name)
    if (existing) {
      action = fingerprintMcpServer(existing) === fingerprintMcpServer(server) ? 'noop' : 'update'
      const targetWasPreviouslyManaged = server.targets.some((item) => sameTarget(item, target) && item.deployedAt)
      if (action === 'update' && existing.sourceType === 'discovered' && !targetWasPreviouslyManaged) {
        conflicts.push(planConflict(`Native config already contains ${server.name} with different config`, targetKey(target), [server, existing]))
        action = 'conflict'
      }
    }
  } catch (err: any) {
    action = 'skip'
    message = err?.message || 'Could not read config'
  }

  return {
    agent: target.agent,
    scope: target.scope,
    projectPath: target.projectPath,
    configPath,
    action: conflicts.length > 0 ? 'conflict' : action,
    serverNames: [server.name],
    conflicts,
    secretFindings,
    message,
  }
}

async function entryForRetract(server: McpServer, target: McpTarget): Promise<McpDeploymentPlanEntry> {
  const adapter = getMcpAdapter(target.agent)
  const configPath = configPathForTarget(target)
  if (!adapter || !configPath) {
    return {
      agent: target.agent,
      scope: target.scope,
      projectPath: target.projectPath,
      configPath: configPath || '',
      action: 'skip',
      serverNames: [server.name],
      conflicts: [],
      secretFindings: [],
      message: 'Unsupported MCP target or missing project path',
    }
  }

  let action: McpDeploymentPlanEntry['action'] = 'remove'
  let message: string | undefined
  try {
    const current = await adapter.readConfig(configPath)
    if (!current.some((item) => item.name === server.name)) action = 'noop'
  } catch (err: any) {
    action = 'skip'
    message = err?.message || 'Could not read config'
  }

  return {
    agent: target.agent,
    scope: target.scope,
    projectPath: target.projectPath,
    configPath,
    action,
    serverNames: [server.name],
    conflicts: [],
    secretFindings: [],
    message,
  }
}

function finishPlan(mode: McpDeploymentPlan['mode'], serverIds: string[], entries: McpDeploymentPlanEntry[]): McpDeploymentPlan {
  const conflicts = entries.flatMap((entry) => entry.conflicts)
  const secretFindings = entries.flatMap((entry) => entry.secretFindings)
  return {
    mode,
    serverIds,
    entries,
    conflicts,
    secretFindings,
    canApply: conflicts.length === 0 && entries.every((entry) => entry.action !== 'skip'),
  }
}

export async function buildDeployPlan(
  server: McpServer,
  targets: McpDeployTargetInput[],
  registryServers: McpServer[] = [],
): Promise<McpDeploymentPlan> {
  const normalized = targets.map(normalizeDeployTarget)
  const entries = []
  for (const target of normalized) {
    entries.push(await entryForDeploy(server, target, registryServers))
  }
  return finishPlan('deploy', [server.id], entries)
}

export async function buildRetractPlan(
  server: McpServer,
  targets: McpDeployTargetInput[] = server.targets,
): Promise<McpDeploymentPlan> {
  const normalized = targets.map(normalizeDeployTarget)
  const entries = []
  for (const target of normalized) {
    entries.push(await entryForRetract(server, target))
  }
  return finishPlan('retract', [server.id], entries)
}

export async function buildSyncPlan(servers: McpServer[]): Promise<McpDeploymentPlan> {
  const entries: McpDeploymentPlanEntry[] = []
  const conflicts = detectMcpConflicts(servers)
  const grouped = new Map<string, { target: McpTarget; names: string[] }>()

  for (const server of servers) {
    if (server.disabled) continue
    for (const target of server.targets.filter((item) => item.enabled)) {
      const normalized = normalizeDeployTarget(target)
      const configPath = configPathForTarget(normalized)
      if (!configPath) continue
      const key = targetKey(normalized)
      const existing = grouped.get(key) || { target: { ...normalized, configPath }, names: [] }
      existing.names.push(server.name)
      grouped.set(key, existing)
    }
  }

  for (const item of grouped.values()) {
    entries.push({
      agent: item.target.agent,
      scope: item.target.scope,
      projectPath: item.target.projectPath,
      configPath: item.target.configPath || '',
      action: 'update',
      serverNames: item.names,
      conflicts: conflicts.filter((conflict) => item.names.some((name) => conflict.serverNames.includes(name))),
      secretFindings: [],
    })
  }

  return finishPlan('sync', servers.map((server) => server.id), entries)
}
