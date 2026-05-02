import { useCallback, useState } from 'react'

export type McpScope = 'global' | 'project' | 'workspace' | 'local'

export type McpTransport =
  | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
  | { type: 'http'; url: string; headers?: Record<string, string> }
  | { type: 'sse'; url: string; headers?: Record<string, string> }

export interface McpTarget {
  agent: string
  scope: McpScope
  projectPath?: string
  enabled: boolean
  configPath?: string
  deployedAt?: string
}

export interface McpHealthIssue {
  severity: 'info' | 'warning' | 'error'
  code: string
  message: string
  suggestion?: string
}

export interface McpHealth {
  score: number
  level: 'green' | 'yellow' | 'red'
  issues: McpHealthIssue[]
  lastCheckedAt?: string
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
  sourceType: 'manual' | 'discovered' | 'github' | 'imported' | 'sync'
  authMode?: string
  createdAt: string
  updatedAt: string
  health?: McpHealth
  secretFindings?: McpSecretFinding[]
}

export interface McpConflictGroup {
  type: string
  key: string
  message: string
  serverIds: string[]
  serverNames: string[]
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

export interface McpDeployTargetInput {
  agent: string
  scope: McpScope
  projectPath?: string
  enabled?: boolean
}

export function useMcps() {
  const [mcps, setMcps] = useState<McpServer[]>([])
  const [conflicts, setConflicts] = useState<McpConflictGroup[]>([])
  const [stats, setStats] = useState<McpStats>({ total: 0, registry: 0, discovered: 0, disabled: 0, byAgent: {}, byScope: {}, byTransport: {}, conflicts: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const readJson = async (res: Response) => {
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`)
    return data
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await readJson(await fetch('/api/mcps'))
      setMcps(data.mcps || [])
      setConflicts(data.conflicts || [])
      setStats(data.stats || stats)
    } catch (e: any) {
      setError(e.message || 'Failed to load MCP servers')
    } finally {
      setLoading(false)
    }
  }, [])

  const scan = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await readJson(await fetch('/api/mcps/scan', { method: 'POST' }))
      setMcps(data.servers || [])
      setConflicts(data.conflicts || [])
      setStats(data.stats || stats)
      return data
    } catch (e: any) {
      setError(e.message || 'Failed to scan MCP servers')
      throw e
    } finally {
      setLoading(false)
    }
  }, [])

  const create = useCallback(async (input: Partial<McpServer>) => {
    const data = await readJson(await fetch('/api/mcps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }))
    await load()
    return data.mcp as McpServer
  }, [load])

  const update = useCallback(async (id: string, input: Partial<McpServer>) => {
    const data = await readJson(await fetch(`/api/mcps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }))
    await load()
    return data.mcp as McpServer
  }, [load])

  const remove = useCallback(async (id: string, retract = false) => {
    const data = await readJson(await fetch(`/api/mcps/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ retract }),
    }))
    await load()
    return data
  }, [load])

  const action = useCallback(async (id: string, path: string, body?: unknown) => {
    const data = await readJson(await fetch(`/api/mcps/${id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }))
    await load()
    return data
  }, [load])

  const importJsonPreview = useCallback(async (json: string) => {
    return readJson(await fetch('/api/mcps/import-json/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json }),
    }))
  }, [])

  const importJsonApply = useCallback(async (json: string) => {
    const data = await readJson(await fetch('/api/mcps/import-json/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json }),
    }))
    await load()
    return data
  }, [load])

  const importGithubPreview = useCallback(async (url: string, ref?: string, subdir?: string) => {
    return readJson(await fetch('/api/mcps/import-github/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, ref, subdir }),
    }))
  }, [])

  const importGithubApply = useCallback(async (preview: unknown, selected?: string[]) => {
    const data = await readJson(await fetch('/api/mcps/import-github/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preview, selected }),
    }))
    await load()
    return data
  }, [load])

  return {
    mcps,
    conflicts,
    stats,
    loading,
    error,
    load,
    scan,
    create,
    update,
    remove,
    deployPreview: (id: string, targets: McpDeployTargetInput[]) => action(id, 'deploy/preview', { targets }),
    deployApply: (id: string, targets: McpDeployTargetInput[]) => action(id, 'deploy/apply', { targets }),
    retractPreview: (id: string, targets: McpDeployTargetInput[]) => action(id, 'retract/preview', { targets }),
    retractApply: (id: string, targets: McpDeployTargetInput[]) => action(id, 'retract/apply', { targets }),
    enable: (id: string) => action(id, 'enable'),
    disable: (id: string) => action(id, 'disable'),
    importJsonPreview,
    importJsonApply,
    importGithubPreview,
    importGithubApply,
  }
}
