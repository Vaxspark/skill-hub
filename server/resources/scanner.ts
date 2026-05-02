/**
 * Unified Resource Scanner.
 *
 * Aggregates results from:
 *  1. Existing Skill scanner (fullScan)
 *  2. MCP config scanner (scanMcpServers)
 *  3. Resource registry
 *  4. Deployment store
 *
 * Returns a unified ResourceScanResult that the /api/resources endpoint serves.
 */
import type {
  Resource,
  SkillResource,
  McpResource,
  ResourceScanResult,
  Deployment,
  ResourceConflict,
  DiscoveredLocation,
  ResourceSource,
} from './types.js'
import { loadResourceRegistry, mergeScannedWithRegistry } from './registry.js'
import { loadDeployments } from './deployments.js'
import { listProjects } from './projects.js'
import { fullScan } from '../scanner/discovery.js'
import { scanMcpServers } from '../mcp/discovery.js'
import type { Skill } from '../types.js'
import type { McpServer } from '../mcp/types.js'

// ─── Skill → SkillResource Conversion ───────────────────────────────────────

function skillToResource(skill: Skill): SkillResource {
  const source = inferSkillSource(skill)
  const now = skill.lastModified || new Date().toISOString()

  const discoveredLocations: DiscoveredLocation[] = [{
    agent: skill.agent,
    scope: skill.scope === 'plugin' ? 'global' : skill.scope,
    path: skill.path,
    realPath: skill.realPath,
    projectPath: skill.projectPath,
    sourceKind: 'skill-dir',
  }]

  return {
    id: `scanned-skill-${skill.id}`,
    type: 'skill',
    name: skill.name,
    description: skill.description || undefined,
    tags: skill.frontmatter?.paths as string[] | undefined,
    category: skill.category || undefined,

    source,

    managed: false,
    managedPath: undefined,

    discoveredLocations,

    createdAt: now,
    updatedAt: now,

    health: undefined,
    conflicts: undefined,

    metadata: {
      originalId: skill.id,
      agent: skill.agent,
      scope: skill.scope,
      enabled: skill.enabled,
      hasConflict: skill.hasConflict,
      projectName: skill.projectName,
      frontmatter: skill.frontmatter,
    },

    skill: {
      skillMdPath: skill.path,
      files: skill.files,
      frontmatter: skill.frontmatter as Record<string, unknown> | undefined,
      contentHash: undefined,
      fileHashes: undefined,
    },
  }
}

function inferSkillSource(skill: Skill): ResourceSource {
  if (skill.source === 'symlink' && skill.symlinkTarget) {
    return { type: 'discovered', path: skill.realPath, agent: skill.agent, scope: skill.scope === 'plugin' ? 'global' : skill.scope }
  }
  return {
    type: 'discovered',
    path: skill.realPath,
    agent: skill.agent,
    scope: skill.scope === 'plugin' ? 'global' : skill.scope,
    projectPath: skill.projectPath,
  }
}

// ─── McpServer → McpResource Conversion ─────────────────────────────────────

function mcpToResource(server: McpServer): McpResource {
  const source = inferMcpSource(server)
  const now = server.updatedAt || server.createdAt || new Date().toISOString()

  const discoveredLocations: DiscoveredLocation[] = server.targets.map((t) => ({
    agent: t.agent,
    scope: (t.scope === 'workspace' || t.scope === 'local') ? 'project' as const : t.scope as 'global' | 'project',
    path: t.configPath || '',
    projectPath: t.projectPath,
    sourceKind: 'mcp-config' as const,
  }))

  return {
    id: `scanned-mcp-${server.id}`,
    type: 'mcp',
    name: server.name,
    description: server.description || undefined,
    tags: server.tags,
    category: undefined,

    source,

    managed: server.sourceType !== 'discovered',
    managedPath: server.bundle?.localPath,

    discoveredLocations,

    createdAt: server.createdAt || now,
    updatedAt: now,

    health: server.health ? {
      score: server.health.score,
      level: server.health.level,
      issues: server.health.issues.map((i) => ({
        severity: i.severity,
        code: i.code,
        message: i.message,
        suggestion: i.suggestion,
      })),
      lastCheckedAt: server.health.lastCheckedAt,
    } : undefined,

    conflicts: undefined,

    metadata: {
      originalId: server.id,
      sourceType: server.sourceType,
      disabled: server.disabled,
      secretFindings: server.secretFindings,
      raw: server.raw,
    },

    mcp: {
      transport: server.transport,
      authMode: server.authMode || 'none',
      bundlePath: server.bundle?.localPath,
      raw: server.raw,
    },
  }
}

function inferMcpSource(server: McpServer): ResourceSource {
  if (server.source) {
    if (server.source.type === 'github' && server.source.owner && server.source.repo) {
      return {
        type: 'github',
        owner: server.source.owner,
        repo: server.source.repo,
        ref: server.source.ref,
        subdir: server.source.subdir,
        commit: server.source.commit,
        url: server.source.url,
      }
    }
    if (server.source.type === 'local') {
      return { type: 'local', path: server.bundle?.localPath || '' }
    }
  }
  if (server.sourceType === 'discovered') {
    const firstTarget = server.targets[0]
    return {
      type: 'discovered',
      path: firstTarget?.configPath || '',
      agent: firstTarget?.agent,
      scope: firstTarget?.scope === 'global' ? 'global' : 'project',
    }
  }
  if (server.sourceType === 'manual') return { type: 'manual' }
  if (server.sourceType === 'sync') return { type: 'sync' }
  return { type: 'manual' }
}

// ─── McpServer targets → Deployment Conversion ──────────────────────────────

function mcpTargetsToDeployments(server: McpServer, resourceId: string): Deployment[] {
  return server.targets.map((t, i) => ({
    id: `legacy-mcp-${server.id}-${i}`,
    resourceId,
    resourceType: 'mcp' as const,
    agent: t.agent,
    scope: (t.scope === 'workspace' || t.scope === 'local') ? 'project' as const : t.scope as 'global' | 'project',
    projectPath: t.projectPath,
    targetPath: undefined,
    configPath: t.configPath,
    mode: 'json-config' as const,
    status: t.enabled ? 'deployed' as const : 'disabled' as const,
    enabled: t.enabled,
    deployedAt: t.deployedAt,
    updatedAt: t.deployedAt,
  }))
}

// ─── Conflict Detection ──────────────────────────────────────────────────────

function detectUnifiedConflicts(resources: Resource[]): ResourceConflict[] {
  const conflicts: ResourceConflict[] = []

  // Same name, different resource
  const byName = new Map<string, Resource[]>()
  for (const r of resources) {
    const key = `${r.type}:${r.name.toLowerCase()}`
    const list = byName.get(key) || []
    list.push(r)
    byName.set(key, list)
  }
  for (const [, group] of byName) {
    if (group.length <= 1) continue
    const ids = group.map((r) => r.id)
    // Different real paths → real conflict
    const paths = new Set(group.flatMap((r) => r.discoveredLocations?.map((l) => l.realPath || l.path) || []))
    if (paths.size > 1) {
      conflicts.push({
        code: 'same-name-different-resource',
        severity: 'warning',
        message: `Multiple resources named "${group[0].name}" (${group[0].type})`,
        relatedResourceIds: ids,
        paths: Array.from(paths),
      })
    }
  }

  return conflicts
}

// ─── Main Scan ───────────────────────────────────────────────────────────────

export interface ScanOptions {
  includeSkills?: boolean
  includeMcps?: boolean
  skipFullScan?: boolean
}

export async function scanResources(options?: ScanOptions): Promise<ResourceScanResult> {
  const includeSkills = options?.includeSkills !== false
  const includeMcps = options?.includeMcps !== false

  // Load existing registry and deployments
  const registry = await loadResourceRegistry()
  const deploymentStore = await loadDeployments()
  const projects = await listProjects()

  const scannedResources: Resource[] = []
  const scannedDeployments: Deployment[] = []

  // 1. Scan skills via existing fullScan
  if (includeSkills && !options?.skipFullScan) {
    try {
      const scanResult = await fullScan()
      for (const skill of scanResult.skills) {
        scannedResources.push(skillToResource(skill))
      }
    } catch (err) {
      // Don't fail the whole scan if skill scanning fails
      console.error('[resource-scanner] Skill scan failed:', err)
    }
  }

  // 2. Scan MCPs via existing scanner
  if (includeMcps) {
    try {
      const mcpResult = await scanMcpServers()
      for (const server of mcpResult.servers) {
        const resource = mcpToResource(server)
        scannedResources.push(resource)
        scannedDeployments.push(...mcpTargetsToDeployments(server, resource.id))
      }
    } catch (err) {
      console.error('[resource-scanner] MCP scan failed:', err)
    }
  }

  // 3. Merge registry + scanned
  const merged = mergeScannedWithRegistry(registry.resources, scannedResources)

  // 4. Merge deployments: registry deployments + scanned deployments
  const allDeployments = [...deploymentStore.deployments]
  for (const sd of scannedDeployments) {
    const exists = allDeployments.some(
      (d) => d.resourceId === sd.resourceId && d.agent === sd.agent && d.scope === sd.scope && d.projectPath === sd.projectPath,
    )
    if (!exists) {
      allDeployments.push(sd)
    }
  }

  // 5. Detect unified conflicts
  const conflicts = detectUnifiedConflicts(merged)

  // 6. Attach conflicts to individual resources
  for (const conflict of conflicts) {
    for (const rId of conflict.relatedResourceIds || []) {
      const r = merged.find((res) => res.id === rId)
      if (r) {
        r.conflicts = r.conflicts || []
        r.conflicts.push(conflict)
      }
    }
  }

  // 7. Compute stats
  const stats = {
    total: merged.length,
    skills: merged.filter((r) => r.type === 'skill').length,
    mcps: merged.filter((r) => r.type === 'mcp').length,
    managed: merged.filter((r) => r.managed).length,
    discovered: merged.filter((r) => !r.managed).length,
    deployed: allDeployments.filter((d) => d.status === 'deployed').length,
    conflicts: conflicts.length,
  }

  return {
    resources: merged,
    deployments: allDeployments,
    projects,
    conflicts,
    stats,
  }
}
