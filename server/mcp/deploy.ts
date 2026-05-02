import type { McpApplyResult, McpDeployTargetInput, McpServer, McpTarget } from './types.js'
import { fingerprintMcpServer } from './conflicts.js'
import { getMcpAdapter } from './adapters/index.js'
import { configPathForTarget, normalizeDeployTarget, sameTarget, targetKey } from './planner.js'

function uniqueTargets(targets: McpTarget[]): McpTarget[] {
  const seen = new Set<string>()
  const out: McpTarget[] = []
  for (const target of targets) {
    const key = targetKey(target)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(target)
  }
  return out
}

function assertNoSameNameConflict(servers: McpServer[]): void {
  const byName = new Map<string, string>()
  for (const server of servers) {
    const fp = fingerprintMcpServer(server)
    const existing = byName.get(server.name)
    if (existing && existing !== fp) {
      throw new Error(`Cannot deploy ${server.name}: same name has different MCP configs`)
    }
    byName.set(server.name, fp)
  }
}

function serversForTarget(registryServers: McpServer[], current: McpServer, target: McpTarget): McpServer[] {
  const byId = new Map<string, McpServer>()
  for (const server of registryServers) {
    if (server.disabled) continue
    if (!server.targets.some((item) => item.enabled && sameTarget(item, target))) continue
    byId.set(server.id, server)
  }
  byId.set(current.id, {
    ...current,
    disabled: false,
    targets: [...current.targets.filter((item) => !sameTarget(item, target)), target],
  })
  return [...byId.values()]
}

function staleManagedNames(registryServers: McpServer[], allowed: McpServer[], target: McpTarget): string[] {
  const allowedNames = new Set(allowed.map((server) => server.name))
  return registryServers
    .filter((server) => server.targets.some((item) => sameTarget(item, target)))
    .map((server) => server.name)
    .filter((name) => !allowedNames.has(name))
}

export async function applyMcpDeploy(
  server: McpServer,
  targets: McpDeployTargetInput[],
  registryServers: McpServer[],
): Promise<McpApplyResult[]> {
  const normalized = uniqueTargets(targets.map(normalizeDeployTarget))
  const results: McpApplyResult[] = []

  for (const target of normalized) {
    const adapter = getMcpAdapter(target.agent)
    const configPath = configPathForTarget(target)
    if (!adapter || !configPath) throw new Error(`Unsupported MCP target: ${target.agent}/${target.scope}`)
    target.configPath = configPath
    target.enabled = true

    const allowed = serversForTarget(registryServers, server, target)
    assertNoSameNameConflict(allowed)
    const stale = staleManagedNames(registryServers, allowed, target)
    if (stale.length > 0) await adapter.retractServers(configPath, stale)
    results.push(await adapter.applyServers(configPath, allowed))
  }

  return results
}

export async function applyMcpRetract(
  server: McpServer,
  targets: McpDeployTargetInput[] = server.targets,
): Promise<McpApplyResult[]> {
  const normalized = uniqueTargets(targets.map(normalizeDeployTarget))
  const results: McpApplyResult[] = []

  for (const target of normalized) {
    const adapter = getMcpAdapter(target.agent)
    const configPath = configPathForTarget(target)
    if (!adapter || !configPath) throw new Error(`Unsupported MCP target: ${target.agent}/${target.scope}`)
    results.push(await adapter.retractServers(configPath, [server.name]))
  }

  return results
}

export async function applyMcpSync(servers: McpServer[]): Promise<McpApplyResult[]> {
  const targets = uniqueTargets(
    servers.flatMap((server) =>
      server.targets.filter((target) => target.enabled).map(normalizeDeployTarget),
    ),
  )
  const results: McpApplyResult[] = []

  for (const target of targets) {
    const adapter = getMcpAdapter(target.agent)
    const configPath = configPathForTarget(target)
    if (!adapter || !configPath) continue
    target.configPath = configPath
    const allowed = servers.filter(
      (server) => !server.disabled && server.targets.some((item) => item.enabled && sameTarget(item, target)),
    )
    assertNoSameNameConflict(allowed)
    const stale = staleManagedNames(servers, allowed, target)
    if (stale.length > 0) await adapter.retractServers(configPath, stale)
    results.push(await adapter.applyServers(configPath, allowed))
  }

  return results
}
