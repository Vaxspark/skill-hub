/**
 * Unified Resource types for the AI Capability Hub.
 *
 * Skills and MCPs are both "Resources" with a shared base model.
 * Deployments, Projects, and Groups are orthogonal concerns.
 */

// ─── Resource Type ───────────────────────────────────────────────────────────

export type ResourceType = 'skill' | 'mcp'

// ─── Resource Source ─────────────────────────────────────────────────────────

export type ResourceSource =
  | {
      type: 'github'
      owner: string
      repo: string
      ref?: string
      subdir?: string
      commit?: string
      url?: string
      cachePath?: string
    }
  | {
      type: 'local'
      path: string
    }
  | {
      type: 'discovered'
      path: string
      agent?: string
      scope?: 'global' | 'project'
      projectPath?: string
    }
  | { type: 'manual' }
  | { type: 'sync' }

// ─── Discovered Location ─────────────────────────────────────────────────────

export interface DiscoveredLocation {
  agent?: string
  scope: 'global' | 'project'
  path: string
  realPath?: string
  projectPath?: string
  sourceKind: 'skill-dir' | 'mcp-config'
}

// ─── Health ──────────────────────────────────────────────────────────────────

export interface ResourceHealth {
  score: number
  level: 'green' | 'yellow' | 'red'
  issues: ResourceHealthIssue[]
  lastCheckedAt?: string
}

export interface ResourceHealthIssue {
  severity: 'info' | 'warning' | 'error'
  code: string
  message: string
  suggestion?: string
}

// ─── Conflict ────────────────────────────────────────────────────────────────

export type ConflictCode =
  | 'same-name-different-resource'
  | 'same-resource-different-source'
  | 'same-deployment-target'
  | 'stale-deployment'
  | 'inline-secret-risk'
  | 'unmanaged-duplicate'
  | 'config-drift'

export interface ResourceConflict {
  code: ConflictCode
  severity: 'warning' | 'error'
  message: string
  relatedResourceIds?: string[]
  paths?: string[]
}

// ─── Base Resource ───────────────────────────────────────────────────────────

export interface BaseResource {
  id: string
  type: ResourceType
  name: string
  description?: string
  tags?: string[]
  category?: string

  source: ResourceSource

  managed: boolean
  managedPath?: string

  discoveredLocations?: DiscoveredLocation[]

  createdAt: string
  updatedAt: string

  health?: ResourceHealth
  conflicts?: ResourceConflict[]

  metadata?: Record<string, unknown>
}

// ─── Skill Resource ──────────────────────────────────────────────────────────

export interface SkillResource extends BaseResource {
  type: 'skill'
  skill: {
    skillMdPath?: string
    files?: string[]
    frontmatter?: Record<string, unknown>
    contentHash?: string
    fileHashes?: Record<string, string>
  }
}

// ─── MCP Transport ───────────────────────────────────────────────────────────

export type McpTransport =
  | {
      type: 'stdio'
      command: string
      args?: string[]
      env?: Record<string, string>
      cwd?: string
    }
  | {
      type: 'http'
      url: string
      headers?: Record<string, string>
    }
  | {
      type: 'sse'
      url: string
      headers?: Record<string, string>
    }

// ─── MCP Resource ────────────────────────────────────────────────────────────

export interface McpResource extends BaseResource {
  type: 'mcp'
  mcp: {
    transport: McpTransport
    authMode?: 'none' | 'secret-ref' | 'env-ref' | 'external-login' | 'missing-secret' | 'inline-secret-risk'
    bundlePath?: string
    raw?: unknown
  }
}

// ─── Union ───────────────────────────────────────────────────────────────────

export type Resource = SkillResource | McpResource

// ─── Resource Registry File ──────────────────────────────────────────────────

export interface ResourceRegistryFile {
  version: 1
  resources: Resource[]
}

// ─── Deployment ──────────────────────────────────────────────────────────────

export type DeployMode =
  | 'copy'
  | 'symlink'
  | 'junction'
  | 'json-config'
  | 'toml-config'
  | 'native'

export type DeployStatus =
  | 'deployed'
  | 'disabled'
  | 'stale'
  | 'conflict'
  | 'failed'

export interface Deployment {
  id: string
  resourceId: string
  resourceType: ResourceType

  agent: string
  scope: 'global' | 'project'
  projectPath?: string

  targetPath?: string
  configPath?: string

  mode: DeployMode

  status: DeployStatus

  enabled: boolean
  deployedAt?: string
  updatedAt?: string

  metadata?: Record<string, unknown>
}

export interface DeploymentStoreFile {
  version: 1
  deployments: Deployment[]
}

// ─── Project Profile ─────────────────────────────────────────────────────────

export interface ProjectProfile {
  id: string
  name: string
  path: string

  agents: string[]

  resources: Array<{
    resourceId: string
    type: ResourceType
    enabled: boolean
  }>

  groups?: string[]

  createdAt: string
  updatedAt: string
}

export interface ProjectStoreFile {
  version: 1
  projects: ProjectProfile[]
}

// ─── Capability Group ────────────────────────────────────────────────────────

export interface CapabilityGroup {
  id: string
  name: string
  description?: string
  tags?: string[]

  resources: Array<{
    resourceId: string
    type: ResourceType
    enabled: boolean
  }>

  recommendedTargets?: Array<{
    agent: string
    scope: 'global' | 'project'
    projectPath?: string
  }>

  source?: ResourceSource

  createdAt: string
  updatedAt: string
}

export interface GroupStoreFile {
  version: 1
  groups: CapabilityGroup[]
}

// ─── Scan Result ─────────────────────────────────────────────────────────────

export interface ResourceScanResult {
  resources: Resource[]
  deployments: Deployment[]
  projects: ProjectProfile[]
  conflicts: ResourceConflict[]
  stats: {
    total: number
    skills: number
    mcps: number
    managed: number
    discovered: number
    deployed: number
    conflicts: number
  }
}
