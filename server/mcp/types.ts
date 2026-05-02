export type McpTransportType = 'stdio' | 'http' | 'sse'

export type McpScope = 'global' | 'project' | 'workspace' | 'local'

export type McpSourceType =
  | 'manual'
  | 'discovered'
  | 'github'
  | 'imported'
  | 'sync'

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

export interface McpTarget {
  agent: string
  scope: McpScope
  projectPath?: string
  enabled: boolean
  configPath?: string
  deployedAt?: string
}

export interface McpBundle {
  name: string
  localPath: string
  sourceRepo?: string
  sourceRef?: string
  sourceCommit?: string
  sourceSubdir?: string
  runtime?: 'node' | 'python' | 'other'
  entrypoint?: string
  dependencyFiles?: string[]
}

export interface McpSource {
  type: 'github' | 'local' | 'manual'
  owner?: string
  repo?: string
  ref?: string
  subdir?: string
  commit?: string
  url?: string
}

export type McpAuthMode =
  | 'none'
  | 'secret-ref'
  | 'env-ref'
  | 'external-login'
  | 'missing-secret'
  | 'inline-secret-risk'

export interface McpHealth {
  score: number
  level: 'green' | 'yellow' | 'red'
  issues: McpHealthIssue[]
  lastCheckedAt?: string
}

export interface McpHealthIssue {
  severity: 'info' | 'warning' | 'error'
  code: string
  message: string
  suggestion?: string
}

export interface McpSecretFinding {
  field: string
  kind: 'secret-ref' | 'env-ref' | 'missing-secret' | 'inline-secret-risk'
  name?: string
  valuePreview?: string
  severity: 'info' | 'warning' | 'error'
  message: string
}

export interface McpServer {
  id: string
  name: string
  description?: string
  tags?: string[]
  transport: McpTransport
  targets: McpTarget[]
  disabled: boolean
  sourceType: McpSourceType
  source?: McpSource
  bundle?: McpBundle
  authMode?: McpAuthMode
  createdAt: string
  updatedAt: string
  health?: McpHealth
  secretFindings?: McpSecretFinding[]
  raw?: unknown
}

export interface McpRegistryFile {
  schemaVersion: 1
  servers: McpServer[]
}

export interface McpConfigLocation {
  agent: string
  scope: McpScope
  configPath: string
  exists: boolean
  projectPath?: string
  serverCount: number
  error?: string
}

export type McpConflictType =
  | 'same-name-different-config'
  | 'same-config-different-name'
  | 'duplicate-deployment'
  | 'inline-secret-risk'

export interface McpConflictGroup {
  type: McpConflictType
  key: string
  message: string
  serverIds: string[]
  serverNames: string[]
}

export interface McpHealthSummary {
  green: number
  yellow: number
  red: number
  issues: number
}

export interface McpStats {
  total: number
  registry: number
  discovered: number
  disabled: number
  byAgent: Record<string, number>
  byScope: Record<string, number>
  byTransport: Record<string, number>
  conflicts: number
}

export interface McpScanResult {
  servers: McpServer[]
  configs: McpConfigLocation[]
  conflicts: McpConflictGroup[]
  health: McpHealthSummary
  stats: McpStats
}

export interface McpApplyOptions {
  dryRun?: boolean
}

export interface McpApplyResult {
  ok: boolean
  configPath: string
  added: string[]
  updated: string[]
  removed: string[]
  unchanged: string[]
  backupPath?: string
  error?: string
}

export interface McpDeployTargetInput {
  agent: string
  scope: McpScope
  projectPath?: string
  enabled?: boolean
}

export interface McpDeploymentPlanEntry {
  agent: string
  scope: McpScope
  projectPath?: string
  configPath: string
  action: 'create' | 'update' | 'noop' | 'remove' | 'conflict' | 'skip'
  serverNames: string[]
  conflicts: McpConflictGroup[]
  secretFindings: McpSecretFinding[]
  message?: string
}

export interface McpDeploymentPlan {
  mode: 'deploy' | 'retract' | 'sync'
  serverIds: string[]
  entries: McpDeploymentPlanEntry[]
  conflicts: McpConflictGroup[]
  secretFindings: McpSecretFinding[]
  canApply: boolean
}
