import type { FastifyInstance } from 'fastify'
import type { McpDeployTargetInput, McpServer, McpTarget } from '../mcp/types.js'
import {
  getMcpServer,
  listMcpServers,
  mergeMcpTarget,
  newMcpId,
  removeMcpServer,
  upsertMcpServer,
} from '../mcp/registry.js'
import { scanMcpServers } from '../mcp/discovery.js'
import { detectMcpConflicts, fingerprintMcpServer } from '../mcp/conflicts.js'
import { computeMcpHealth } from '../mcp/health.js'
import { parseNativeTransport } from '../mcp/adapters/jsonHelpers.js'
import { buildDeployPlan, buildRetractPlan, buildSyncPlan, normalizeDeployTarget } from '../mcp/planner.js'
import { applyMcpDeploy, applyMcpRetract, applyMcpSync } from '../mcp/deploy.js'
import { listMcpSecretPublic, scanMcpSecrets, scanMcpServerSecrets } from '../mcp/secrets.js'

function now(): string {
  return new Date().toISOString()
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out = value.filter((item): item is string => typeof item === 'string')
  return out.length ? out : undefined
}

function normalizeServerInput(input: any, existing?: McpServer): McpServer {
  const at = now()
  const id = existing?.id || newMcpId()
  const createdAt = existing?.createdAt || at
  const transport = input?.transport || parseNativeTransport(input)
  return {
    id,
    name: String(input?.name || existing?.name || '').trim(),
    description: input?.description ?? existing?.description,
    tags: asStringArray(input?.tags) ?? existing?.tags,
    transport,
    targets: Array.isArray(input?.targets) ? input.targets.map(normalizeDeployTarget) : existing?.targets || [],
    disabled: input?.disabled ?? existing?.disabled ?? false,
    sourceType: input?.sourceType || existing?.sourceType || 'manual',
    source: input?.source ?? existing?.source,
    bundle: input?.bundle ?? existing?.bundle,
    authMode: input?.authMode ?? existing?.authMode,
    createdAt,
    updatedAt: at,
    raw: input?.raw ?? existing?.raw,
  }
}

async function enrichRegistryServers(servers: McpServer[]) {
  const conflicts = detectMcpConflicts(servers)
  const enriched = []
  for (const server of servers) {
    enriched.push({
      ...server,
      health: await computeMcpHealth(server, conflicts),
      secretFindings: await scanMcpServerSecrets(server),
    })
  }
  return { servers: enriched, conflicts }
}

function registryStats(servers: McpServer[], conflicts: number) {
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
    registry: servers.length,
    discovered: 0,
    disabled: servers.filter((server) => server.disabled).length,
    byAgent,
    byScope,
    byTransport,
    conflicts,
  }
}

function parseJsonServers(input: string): McpServer[] {
  const parsed = JSON.parse(input)
  const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  if (!root) throw new Error('Expected a JSON object')

  const entries: [string, unknown][] = []
  const wrapped = root.mcpServers || root.servers
  if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) {
    entries.push(...Object.entries(wrapped as Record<string, unknown>))
  } else if ('command' in root || 'url' in root || 'serverUrl' in root) {
    entries.push([String(root.name || 'mcp-server'), root])
  } else {
    entries.push(...Object.entries(root))
  }

  const at = now()
  return entries
    .filter(([, raw]) => raw && typeof raw === 'object')
    .map(([name, raw]) => ({
      id: newMcpId(`json:${name}:${fingerprintMcpServer({ transport: parseNativeTransport(raw) })}:${Date.now()}`),
      name,
      transport: parseNativeTransport(raw),
      targets: [],
      disabled: false,
      sourceType: 'imported' as const,
      createdAt: at,
      updatedAt: at,
      raw,
    }))
    .filter((server) => server.name.trim())
}

function applyTargetsToServer(server: McpServer, targets: McpDeployTargetInput[], deployedAt?: string): McpServer {
  const next: McpServer = { ...server, targets: [...server.targets] }
  for (const input of targets) {
    const target: McpTarget = {
      ...normalizeDeployTarget(input),
      configPath: normalizeDeployTarget(input).configPath,
      deployedAt,
      enabled: input.enabled !== false,
    }
    mergeMcpTarget(next.targets, target)
  }
  next.updatedAt = now()
  return next
}

function removeTargetsFromServer(server: McpServer, targets: McpDeployTargetInput[]): McpServer {
  const normalized = targets.map(normalizeDeployTarget)
  return {
    ...server,
    targets: server.targets.map((target) => {
      if (normalized.some((item) => item.agent === target.agent && item.scope === target.scope && (item.projectPath || '') === (target.projectPath || ''))) {
        return { ...target, enabled: false, deployedAt: undefined }
      }
      return target
    }),
    updatedAt: now(),
  }
}

export async function mcpRoutes(app: FastifyInstance) {
  app.get('/api/mcps', async () => {
    const base = await listMcpServers()
    const { servers, conflicts } = await enrichRegistryServers(base)
    return {
      mcps: servers,
      conflicts,
      stats: registryStats(servers, conflicts.length),
    }
  })

  app.get<{ Params: { id: string } }>('/api/mcps/:id', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ error: 'MCP not found' })
    const conflicts = detectMcpConflicts(await listMcpServers())
    return { ...server, health: await computeMcpHealth(server, conflicts) }
  })

  app.post<{ Body: any }>('/api/mcps', async (req, reply) => {
    const server = normalizeServerInput(req.body || {})
    if (!server.name) return reply.status(400).send({ ok: false, error: 'MCP name is required' })
    await upsertMcpServer(server)
    return { ok: true, mcp: server }
  })

  app.patch<{ Params: { id: string }; Body: any }>('/api/mcps/:id', async (req, reply) => {
    const existing = await getMcpServer(req.params.id)
    if (!existing) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const server = normalizeServerInput({ ...existing, ...(req.body || {}), id: existing.id, createdAt: existing.createdAt }, existing)
    if (!server.name) return reply.status(400).send({ ok: false, error: 'MCP name is required' })
    await upsertMcpServer(server)
    return { ok: true, mcp: server }
  })

  app.delete<{ Params: { id: string }; Body: { retract?: boolean } }>('/api/mcps/:id', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const deployed = server.targets.filter((target) => target.enabled && target.deployedAt)
    if (deployed.length > 0 && !req.body?.retract) {
      const plan = await buildRetractPlan(server, deployed)
      return reply.status(409).send({ ok: false, error: 'MCP is deployed; retract before deleting', plan })
    }
    if (deployed.length > 0) await applyMcpRetract(server, deployed)
    await removeMcpServer(server.id)
    return { ok: true }
  })

  app.post('/api/mcps/scan', async () => {
    const scan = await scanMcpServers()
    return { ok: true, ...scan }
  })

  app.post<{ Body: { ids?: string[] } }>('/api/mcps/adopt', async (req, reply) => {
    const ids = new Set(req.body?.ids || [])
    if (ids.size === 0) return reply.status(400).send({ ok: false, error: 'No MCP ids provided' })
    const scan = await scanMcpServers()
    const adopted: McpServer[] = []
    for (const server of scan.servers.filter((item) => ids.has(item.id))) {
      const next: McpServer = {
        ...server,
        sourceType: 'imported',
        createdAt: now(),
        updatedAt: now(),
      }
      await upsertMcpServer(next)
      adopted.push(next)
    }
    return { ok: true, adopted }
  })

  app.post<{ Body: { json?: string } }>('/api/mcps/import-json/preview', async (req, reply) => {
    try {
      const servers = parseJsonServers(req.body?.json || '')
      const conflicts = detectMcpConflicts([...(await listMcpServers()), ...servers])
      return { ok: true, servers, conflicts, canApply: conflicts.length === 0 }
    } catch (err: any) {
      return reply.status(400).send({ ok: false, error: err?.message || 'Invalid MCP JSON' })
    }
  })

  app.post<{ Body: { json?: string } }>('/api/mcps/import-json/apply', async (req, reply) => {
    try {
      const servers = parseJsonServers(req.body?.json || '')
      for (const server of servers) await upsertMcpServer(server)
      return { ok: true, imported: servers }
    } catch (err: any) {
      return reply.status(400).send({ ok: false, error: err?.message || 'Invalid MCP JSON' })
    }
  })

  app.post<{ Params: { id: string }; Body: { targets?: McpDeployTargetInput[] } }>('/api/mcps/:id/deploy/preview', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const targets = req.body?.targets || server.targets
    const plan = await buildDeployPlan(server, targets, await listMcpServers())
    return { ok: true, plan }
  })

  app.post<{ Params: { id: string }; Body: { targets?: McpDeployTargetInput[] } }>('/api/mcps/:id/deploy/apply', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const targets = req.body?.targets || server.targets
    const all = await listMcpServers()
    const plan = await buildDeployPlan(server, targets, all)
    if (!plan.canApply) return reply.status(400).send({ ok: false, error: 'Deploy plan has conflicts', plan })
    const results = await applyMcpDeploy(server, targets, all)
    const deployedAt = now()
    const updated = applyTargetsToServer({ ...server, disabled: false }, targets, deployedAt)
    for (const target of updated.targets) {
      if (!target.configPath) {
        const matched = targets.map(normalizeDeployTarget).find((item) => item.agent === target.agent && item.scope === target.scope && (item.projectPath || '') === (target.projectPath || ''))
        if (matched) target.configPath = plan.entries.find((entry) => entry.agent === target.agent && entry.scope === target.scope && (entry.projectPath || '') === (target.projectPath || ''))?.configPath
      }
    }
    await upsertMcpServer(updated)
    return { ok: true, plan, results, mcp: updated }
  })

  app.post<{ Params: { id: string }; Body: { targets?: McpDeployTargetInput[] } }>('/api/mcps/:id/retract/preview', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const plan = await buildRetractPlan(server, req.body?.targets || server.targets)
    return { ok: true, plan }
  })

  app.post<{ Params: { id: string }; Body: { targets?: McpDeployTargetInput[] } }>('/api/mcps/:id/retract/apply', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const targets = req.body?.targets || server.targets
    const plan = await buildRetractPlan(server, targets)
    if (!plan.canApply) return reply.status(400).send({ ok: false, error: 'Retract plan has conflicts', plan })
    const results = await applyMcpRetract(server, targets)
    const updated = removeTargetsFromServer(server, targets)
    await upsertMcpServer(updated)
    return { ok: true, plan, results, mcp: updated }
  })

  app.post<{ Params: { id: string } }>('/api/mcps/:id/disable', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const results = await applyMcpRetract(server, server.targets.filter((target) => target.enabled))
    const updated: McpServer = {
      ...server,
      disabled: true,
      targets: server.targets.map((target) => ({ ...target, enabled: false })),
      updatedAt: now(),
    }
    await upsertMcpServer(updated)
    return { ok: true, results, mcp: updated }
  })

  app.post<{ Params: { id: string } }>('/api/mcps/:id/enable', async (req, reply) => {
    const server = await getMcpServer(req.params.id)
    if (!server) return reply.status(404).send({ ok: false, error: 'MCP not found' })
    const historical = server.targets.length ? server.targets : []
    const targets = historical.map((target) => ({ ...target, enabled: true }))
    const enabled: McpServer = { ...server, disabled: false, targets, updatedAt: now() }
    const all = (await listMcpServers()).map((item) => item.id === enabled.id ? enabled : item)
    const results = targets.length ? await applyMcpDeploy(enabled, targets, all) : []
    await upsertMcpServer({ ...enabled, targets: targets.map((target) => ({ ...target, deployedAt: now() })) })
    return { ok: true, results, mcp: enabled }
  })

  app.post('/api/mcps/sync/preview', async () => {
    const servers = await listMcpServers()
    const plan = await buildSyncPlan(servers)
    return { ok: true, plan }
  })

  app.post('/api/mcps/sync/apply', async (req, reply) => {
    const servers = await listMcpServers()
    const plan = await buildSyncPlan(servers)
    if (!plan.canApply) return reply.status(400).send({ ok: false, error: 'Sync plan has conflicts', plan })
    const results = await applyMcpSync(servers)
    const syncedAt = now()
    for (const server of servers) {
      let changed = false
      const targets = server.targets.map((target) => {
        if (!target.enabled || server.disabled) return target
        const entry = plan.entries.find(
          (item) =>
            item.agent === target.agent &&
            item.scope === target.scope &&
            (item.projectPath || '') === (target.projectPath || '') &&
            item.serverNames.includes(server.name),
        )
        if (!entry) return target
        changed = true
        return { ...target, configPath: entry.configPath, deployedAt: syncedAt }
      })
      if (changed) await upsertMcpServer({ ...server, targets, updatedAt: syncedAt })
    }
    return { ok: true, plan, results }
  })

  app.get('/api/mcp/secrets', async () => {
    return { ok: true, secrets: await listMcpSecretPublic() }
  })

  app.post('/api/mcp/secrets/scan', async () => {
    return { ok: true, findings: await scanMcpSecrets(await listMcpServers()) }
  })

  // GitHub import: two-phase preview -> apply
  app.post<{ Body: { url?: string; ref?: string; subdir?: string } }>('/api/mcps/import-github/preview', async (req, reply) => {
    const { previewGithubMcp } = await import('../mcp/github.js')
    const url = req.body?.url
    if (!url) return reply.status(400).send({ ok: false, error: 'GitHub URL or owner/repo is required' })
    try {
      const preview = await previewGithubMcp(url, req.body.ref, req.body.subdir)
      return { ok: true, preview }
    } catch (err: any) {
      return reply.status(400).send({ ok: false, error: err?.message || 'Failed to preview GitHub MCP' })
    }
  })

  app.post<{ Body: { preview?: any; selected?: string[] } }>('/api/mcps/import-github/apply', async (req, reply) => {
    const { importGithubMcp } = await import('../mcp/github.js')
    const preview = req.body?.preview
    if (!preview) return reply.status(400).send({ ok: false, error: 'Preview data is required' })
    try {
      const result = await importGithubMcp(preview, req.body.selected)
      return { ok: true, ...result }
    } catch (err: any) {
      return reply.status(400).send({ ok: false, error: err?.message || 'Failed to import GitHub MCP' })
    }
  })
}
