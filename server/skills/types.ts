/**
 * Core types for the Managed Skill system.
 *
 * Key concept: Skills have three separate aspects:
 * 1. Source (where it came from)
 * 2. Managed content (stored in skill-hub's own directory)
 * 3. Deployment targets (IDE-specific skill directories)
 */

// ─── Skill Source ────────────────────────────────────────────────────────────

export type SkillSource =
  | {
      type: 'github'
      owner: string
      repo: string
      ref?: string
      subdir?: string
      commit?: string
      url?: string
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
  | {
      type: 'manual'
    }

// ─── Skill Deployment ────────────────────────────────────────────────────────

export interface SkillDeployment {
  agent: string
  scope: 'global' | 'project'
  root: '~' | string
  projectPath?: string
  deployedPath: string
  deployedAt: string
  mode: 'copy' | 'symlink' | 'junction'
  enabled: boolean
}

// ─── Skill Health ────────────────────────────────────────────────────────────

export interface SkillHealth {
  score: number
  level: 'green' | 'yellow' | 'red'
  issues: SkillHealthIssue[]
  lastCheckedAt?: string
}

export interface SkillHealthIssue {
  severity: 'info' | 'warning' | 'error'
  code: string
  message: string
  suggestion?: string
}

// ─── Managed Skill ───────────────────────────────────────────────────────────

export interface ManagedSkill {
  id: string
  name: string
  description?: string
  tags?: string[]
  category?: string

  source: SkillSource

  version: string
  path: string

  installedAt: string
  updatedAt: string

  deployments: Record<string, SkillDeployment[]>

  fileHashes: Record<string, string>

  disabled?: boolean

  health?: SkillHealth

  metadata?: Record<string, unknown>
}

// ─── Skill Registry File ─────────────────────────────────────────────────────

export interface SkillRegistryFile {
  version: 1
  skills: ManagedSkill[]
}

// ─── Skill Conflict ──────────────────────────────────────────────────────────

export type SkillConflictCode =
  | 'same-name-different-path'
  | 'same-id-different-source'
  | 'same-deployment-path'
  | 'stale-deployment'
  | 'unmanaged-duplicate'

export interface SkillConflictGroup {
  code: SkillConflictCode
  severity: 'warning' | 'error'
  message: string
  skills: string[]
  paths?: string[]
}

// ─── Copy/Filter Result ──────────────────────────────────────────────────────

export interface CopySkillResult {
  copiedFiles: string[]
  skippedFiles: { path: string; reason: string }[]
  totalSize: number
}

// ─── Discovered Skill ────────────────────────────────────────────────────────

export interface DiscoveredSkill {
  name: string
  path: string
  realPath: string
  agent?: string
  scope?: 'global' | 'project'
  projectPath?: string
  hasSkillMd: boolean
  isSymlink: boolean
  alreadyManaged: boolean
}

// ─── Skill Directory (from collectSkillDirs) ─────────────────────────────────

export interface SkillDir {
  absolutePath: string
  relativePath: string
  name: string
}

// ─── Deploy Target ───────────────────────────────────────────────────────────

export interface SkillTarget {
  id: string
  displayName: string
  skillsDir: string
  defaultScope: 'global' | 'project'
  supportsGlobal: boolean
  supportsProject: boolean
}

// ─── Service Result ──────────────────────────────────────────────────────────

export interface ServiceResult<T = unknown> {
  ok: boolean
  data?: T
  error?: string
  warnings?: string[]
}

// ─── Smart Merge Result ──────────────────────────────────────────────────────

export interface SmartMergeResult {
  added: string[]
  updated: string[]
  removed: string[]
  skippedModified: string[]
  unchanged: string[]
}

// ─── Downloaded Repo ─────────────────────────────────────────────────────────

export interface DownloadedRepo {
  tempDir: string
  rootDir: string
  owner: string
  repo: string
  ref?: string
  commit?: string
}
