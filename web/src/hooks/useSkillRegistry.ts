import { useState, useCallback } from 'react'

export interface SkillSource {
  type: 'github' | 'local' | 'imported'
  owner?: string
  repo?: string
  ref?: string
  commit?: string
  subdir?: string
  url?: string
  createdBy?: string
  fromAgent?: string
}

export interface SkillDeployment {
  agent: string
  scope: 'global' | 'project'
  path: string
  projectPath?: string
  deployedAt: string
  updatedAt?: string
}

export interface SkillRegistryEntry {
  id: string
  name: string
  description: string
  source: SkillSource
  version: number
  fileHashes: Record<string, string>
  deployments: SkillDeployment[]
  tags?: string[]
  disabled: boolean
  createdAt: string
  updatedAt: string
  lastCheckedAt?: string
  availableUpdate?: {
    commit: string
    checkedAt: string
  }
}

export interface ProjectRecord {
  path: string
  name: string
  skills: { skillId: string; skillName: string; agent: string; deployedPath: string; deployedAt: string }[]
  mcps: { mcpId: string; mcpName: string; agent: string; deployedAt: string }[]
  lastAccessedAt: string
}

export function useSkillRegistry() {
  const [entries, setEntries] = useState<SkillRegistryEntry[]>([])
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchEntries = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/skill-registry')
      const data = await res.json()
      if (data.ok) setEntries(data.entries || [])
      else setError(data.error)
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch registry')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/skill-projects')
      const data = await res.json()
      if (data.ok) setProjects(data.projects || [])
    } catch { /* silent */ }
  }, [])

  const addFromGithub = useCallback(async (params: {
    owner: string
    repo: string
    ref: string
    commit: string
    skillName: string
    skillSubdir?: string
    description?: string
    agent?: string
    scope?: 'global' | 'project'
    projectPath?: string
  }) => {
    const res = await fetch('/api/skill-registry/add-github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const createLocal = useCallback(async (params: {
    name: string
    description?: string
    content?: string
    agent?: string
    scope?: 'global' | 'project'
    projectPath?: string
  }) => {
    const res = await fetch('/api/skill-registry/create-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const deploy = useCallback(async (id: string, agent: string, scope?: string, projectPath?: string) => {
    const res = await fetch(`/api/skill-registry/${id}/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, scope: scope || 'global', projectPath }),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const undeploy = useCallback(async (id: string, agent: string, scope?: string, projectPath?: string) => {
    const res = await fetch(`/api/skill-registry/${id}/undeploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, scope: scope || 'global', projectPath }),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const checkUpdate = useCallback(async (id: string) => {
    const res = await fetch(`/api/skill-registry/${id}/check-update`, { method: 'POST' })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const applyUpdate = useCallback(async (id: string, force = false) => {
    const res = await fetch(`/api/skill-registry/${id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const batchCheckUpdates = useCallback(async () => {
    const res = await fetch('/api/skill-registry/batch-check-updates', { method: 'POST' })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const removeEntry = useCallback(async (id: string) => {
    const res = await fetch(`/api/skill-registry/${id}`, { method: 'DELETE' })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  const toggleDisabled = useCallback(async (id: string, disabled: boolean) => {
    const res = await fetch(`/api/skill-registry/${id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled }),
    })
    const data = await res.json()
    if (data.ok) await fetchEntries()
    return data
  }, [fetchEntries])

  return {
    entries,
    projects,
    loading,
    error,
    fetchEntries,
    fetchProjects,
    addFromGithub,
    createLocal,
    deploy,
    undeploy,
    checkUpdate,
    applyUpdate,
    batchCheckUpdates,
    removeEntry,
    toggleDisabled,
  }
}
