import { useState, useCallback, useEffect } from 'react'

// ─── Types mirroring server/skills/types.ts ──────────────────────────────────

export type SkillSourceType = 'github' | 'local' | 'discovered' | 'manual'

export interface SkillSource {
  type: SkillSourceType
  owner?: string
  repo?: string
  ref?: string
  subdir?: string
  commit?: string
  url?: string
  path?: string
  agent?: string
  scope?: 'global' | 'project'
  projectPath?: string
}

export interface SkillDeployment {
  agent: string
  scope: 'global' | 'project'
  root: string
  projectPath?: string
  deployedPath: string
  deployedAt: string
  mode: 'copy' | 'symlink' | 'junction'
  enabled: boolean
}

export interface SkillHealth {
  score: number
  level: 'green' | 'yellow' | 'red'
  issues: { severity: string; code: string; message: string; suggestion?: string }[]
  lastCheckedAt?: string
}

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

export interface SkillTarget {
  id: string
  displayName: string
  skillsDir: string
  defaultScope: 'global' | 'project'
  supportsGlobal: boolean
  supportsProject: boolean
}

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

export interface SkillConflict {
  code: string
  severity: 'warning' | 'error'
  message: string
  skills: string[]
  paths?: string[]
}

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useManagedSkills() {
  const [skills, setSkills] = useState<ManagedSkill[]>([])
  const [targets, setTargets] = useState<SkillTarget[]>([])
  const [discovered, setDiscovered] = useState<DiscoveredSkill[]>([])
  const [conflicts, setConflicts] = useState<SkillConflict[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchSkills = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/managed-skills')
      const data = await res.json()
      if (data.ok) setSkills(data.skills || [])
      else setError(data.error)
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchTargets = useCallback(async () => {
    try {
      const res = await fetch('/api/managed-skills/targets')
      const data = await res.json()
      if (data.ok) setTargets(data.targets || [])
    } catch {}
  }, [])

  const fetchConflicts = useCallback(async () => {
    try {
      const res = await fetch('/api/managed-skills/conflicts')
      const data = await res.json()
      if (data.ok) setConflicts(data.conflicts || [])
    } catch {}
  }, [])

  const installFromGithub = useCallback(async (source: string, name?: string, overwrite?: boolean) => {
    const res = await fetch('/api/managed-skills/install/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, name, overwrite }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const importLocal = useCallback(async (path: string, name?: string, copyToManaged = true) => {
    const res = await fetch('/api/managed-skills/import/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, name, copyToManagedDir: copyToManaged }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const discoverUnmanaged = useCallback(async (extraDirs?: string[], projectDirs?: string[]) => {
    const res = await fetch('/api/managed-skills/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraDirs, projectDirs }),
    })
    const data = await res.json()
    if (data.ok) setDiscovered(data.data || [])
    return data
  }, [])

  const importDiscovered = useCallback(async (path: string, name?: string, copy = false) => {
    const res = await fetch('/api/managed-skills/import/discovered', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, name, copyToManagedDir: copy }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const deploy = useCallback(async (
    skillId: string, agent: string, scope: 'global' | 'project' = 'global',
    projectPath?: string, mode?: string, overwrite?: boolean,
  ) => {
    const res = await fetch(`/api/managed-skills/${skillId}/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, scope, projectPath, mode, overwrite }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const undeploy = useCallback(async (
    skillId: string, agent: string, scope: 'global' | 'project' = 'global',
    projectPath?: string,
  ) => {
    const res = await fetch(`/api/managed-skills/${skillId}/undeploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, scope, projectPath }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const updateSkill = useCallback(async (skillId: string, autoRedeploy = false) => {
    const res = await fetch(`/api/managed-skills/${skillId}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoRedeploy }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const syncGithubGroup = useCallback(async (owner: string, repo: string, ref?: string, autoInstallNew = false) => {
    const res = await fetch('/api/managed-skills/github-group/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, repo, ref, autoInstallNew }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const removeSkill = useCallback(async (skillId: string, undeployAll = true) => {
    const res = await fetch(`/api/managed-skills/${skillId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ undeployAll }),
    })
    const data = await res.json()
    if (data.ok) await fetchSkills()
    return data
  }, [fetchSkills])

  const checkHealth = useCallback(async (skillId: string) => {
    const res = await fetch(`/api/managed-skills/${skillId}/health`)
    return await res.json()
  }, [])

  useEffect(() => {
    fetchSkills()
    fetchTargets()
  }, [fetchSkills, fetchTargets])

  return {
    skills, targets, discovered, conflicts, loading, error,
    fetchSkills, fetchTargets, fetchConflicts,
    installFromGithub, importLocal, discoverUnmanaged, importDiscovered,
    deploy, undeploy, updateSkill, syncGithubGroup,
    removeSkill, checkHealth,
  }
}
