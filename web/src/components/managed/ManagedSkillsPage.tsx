import { useState, useMemo } from 'react'
import { useManagedSkills, type ManagedSkill, type SkillTarget, type DiscoveredSkill } from '../../hooks/useManagedSkills'
import { DeployDialog } from './DeployDialog'
import { GithubInstallDialog } from './GithubInstallDialog'
import { DiscoverDialog } from './DiscoverDialog'
import { SkillDetailPanel } from './SkillDetailPanel'

type FilterType = 'all' | 'github' | 'local' | 'discovered' | 'manual'

export function ManagedSkillsPage() {
  const {
    skills, targets, discovered, conflicts, loading, error,
    fetchSkills, fetchConflicts,
    installFromGithub, importLocal, discoverUnmanaged, importDiscovered,
    deploy, undeploy, updateSkill, syncGithubGroup, removeSkill, checkHealth,
  } = useManagedSkills()

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<FilterType>('all')
  const [deployDialog, setDeployDialog] = useState<{ skill: ManagedSkill } | null>(null)
  const [githubDialog, setGithubDialog] = useState(false)
  const [discoverDialog, setDiscoverDialog] = useState(false)
  const [detailPanel, setDetailPanel] = useState<ManagedSkill | null>(null)
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const filtered = useMemo(() => {
    let list = skills
    if (typeFilter !== 'all') {
      list = list.filter((s) => s.source.type === typeFilter)
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          (s.description || '').toLowerCase().includes(q),
      )
    }
    return list
  }, [skills, search, typeFilter])

  const showMsg = (type: 'success' | 'error', text: string) => {
    setActionMsg({ type, text })
    setTimeout(() => setActionMsg(null), 4000)
  }

  const handleDeploy = async (skillId: string, agent: string, scope: 'global' | 'project', projectPath?: string) => {
    const result = await deploy(skillId, agent, scope, projectPath, 'auto', true)
    if (result.ok) showMsg('success', `Deployed to ${agent}/${scope}`)
    else showMsg('error', result.error || 'Deploy failed')
    setDeployDialog(null)
  }

  const handleUndeploy = async (skillId: string, agent: string, scope: 'global' | 'project', projectPath?: string) => {
    const result = await undeploy(skillId, agent, scope, projectPath)
    if (result.ok) showMsg('success', 'Undeployed successfully')
    else showMsg('error', result.error || 'Undeploy failed')
  }

  const handleUpdate = async (skillId: string) => {
    showMsg('success', 'Updating...')
    const result = await updateSkill(skillId, true)
    if (result.ok) {
      const merge = result.data?.merge
      showMsg('success', `Updated: +${merge?.added?.length || 0} files, ~${merge?.updated?.length || 0}, -${merge?.removed?.length || 0}`)
    } else {
      showMsg('error', result.error || 'Update failed')
    }
  }

  const handleRemove = async (skill: ManagedSkill) => {
    if (!confirm(`Remove "${skill.name}"? Content will be moved to trash.`)) return
    const result = await removeSkill(skill.id)
    if (result.ok) showMsg('success', `Removed "${skill.name}"`)
    else showMsg('error', result.error || 'Remove failed')
  }

  const handleGithubInstall = async (source: string) => {
    showMsg('success', 'Installing from GitHub...')
    const result = await installFromGithub(source)
    if (result.ok) {
      const count = result.data?.installed?.length || 0
      showMsg('success', `Installed ${count} skill(s) from GitHub`)
    } else {
      showMsg('error', result.error || 'Install failed')
    }
    setGithubDialog(false)
  }

  const handleDiscover = async () => {
    const result = await discoverUnmanaged()
    if (!result.ok) showMsg('error', result.error || 'Discovery failed')
  }

  const handleImportDiscovered = async (d: DiscoveredSkill) => {
    const result = await importDiscovered(d.path, d.name, false)
    if (result.ok) showMsg('success', `Imported "${d.name}"`)
    else showMsg('error', result.error || 'Import failed')
  }

  const handleSyncGroup = async (owner: string, repo: string) => {
    showMsg('success', `Syncing ${owner}/${repo}...`)
    const result = await syncGithubGroup(owner, repo, undefined, false)
    if (result.ok) showMsg('success', `Synced ${result.data?.updated?.length || 0} skill(s)`)
    else showMsg('error', result.error || 'Sync failed')
  }

  const deploymentCount = (skill: ManagedSkill) =>
    Object.values(skill.deployments).reduce((sum, deps) => sum + deps.length, 0)

  const sourceLabel = (skill: ManagedSkill) => {
    const src = skill.source
    if (src.type === 'github') return `${src.owner}/${src.repo}${src.subdir ? '/' + src.subdir : ''}`
    if (src.type === 'local') return 'Local'
    if (src.type === 'discovered') return `Discovered (${src.agent || 'unknown'})`
    return 'Manual'
  }

  // Group GitHub skills by owner/repo for sync button
  const githubGroups = useMemo(() => {
    const groups = new Map<string, ManagedSkill[]>()
    for (const s of skills) {
      if (s.source.type !== 'github') continue
      const key = `${s.source.owner}/${s.source.repo}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(s)
    }
    return groups
  }, [skills])

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-200">Managed Skills</h2>
          <p className="text-xs text-slate-500">{skills.length} skill(s) in registry</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setGithubDialog(true)} className="px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-md transition">
            + GitHub
          </button>
          <button onClick={() => { handleDiscover(); setDiscoverDialog(true) }} className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-md transition">
            Discover
          </button>
          <button onClick={fetchSkills} className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-md transition">
            Refresh
          </button>
        </div>
      </div>

      {/* Toast message */}
      {actionMsg && (
        <div className={`p-2 rounded text-xs ${actionMsg.type === 'success' ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-800' : 'bg-red-900/50 text-red-300 border border-red-800'}`}>
          {actionMsg.text}
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-2 items-center">
        <input
          type="text"
          placeholder="Search skills..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-md text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
        />
        <div className="flex gap-1">
          {(['all', 'github', 'local', 'discovered'] as FilterType[]).map((f) => (
            <button
              key={f}
              onClick={() => setTypeFilter(f)}
              className={`px-2 py-1 text-xs rounded ${
                typeFilter === f ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* GitHub Group Sync Buttons */}
      {githubGroups.size > 0 && (
        <div className="flex flex-wrap gap-1">
          {Array.from(githubGroups.entries()).map(([key, group]) => (
            <button
              key={key}
              onClick={() => {
                const [owner, repo] = key.split('/')
                handleSyncGroup(owner, repo)
              }}
              className="px-2 py-0.5 text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded border border-slate-700 transition"
              title={`Sync ${group.length} skill(s) from ${key}`}
            >
              ↻ {key} ({group.length})
            </button>
          ))}
        </div>
      )}

      {/* Error */}
      {error && <div className="p-2 bg-red-900/30 border border-red-800 rounded text-xs text-red-300">{error}</div>}

      {/* Loading */}
      {loading && <div className="text-xs text-slate-500 text-center py-4">Loading...</div>}

      {/* Table */}
      {!loading && filtered.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-800">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Version</th>
                <th className="py-2 pr-3 text-center">Deployments</th>
                <th className="py-2 pr-3">Updated</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((skill) => (
                <tr
                  key={skill.id}
                  className="border-b border-slate-800/50 hover:bg-slate-800/30 cursor-pointer"
                  onClick={() => setDetailPanel(skill)}
                >
                  <td className="py-2 pr-3">
                    <div className="font-medium text-slate-200">{skill.name}</div>
                    {skill.description && (
                      <div className="text-[10px] text-slate-500 truncate max-w-[300px]">{skill.description}</div>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                      skill.source.type === 'github' ? 'bg-purple-900/40 text-purple-300' :
                      skill.source.type === 'local' ? 'bg-blue-900/40 text-blue-300' :
                      'bg-slate-700 text-slate-300'
                    }`}>
                      {sourceLabel(skill)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-slate-400 font-mono text-[10px]">
                    {skill.version?.length > 12 ? skill.version.slice(0, 8) + '...' : skill.version}
                  </td>
                  <td className="py-2 pr-3 text-center">
                    {deploymentCount(skill) > 0 ? (
                      <span className="text-emerald-400">{deploymentCount(skill)}</span>
                    ) : (
                      <span className="text-slate-600">0</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-500">
                    {new Date(skill.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex gap-1 justify-end">
                      <button
                        onClick={() => setDeployDialog({ skill })}
                        className="px-2 py-0.5 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 rounded text-[10px] transition"
                      >
                        Deploy
                      </button>
                      {skill.source.type === 'github' && (
                        <button
                          onClick={() => handleUpdate(skill.id)}
                          className="px-2 py-0.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 rounded text-[10px] transition"
                        >
                          Update
                        </button>
                      )}
                      <button
                        onClick={() => handleRemove(skill)}
                        className="px-2 py-0.5 bg-red-600/20 hover:bg-red-600/40 text-red-300 rounded text-[10px] transition"
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && filtered.length === 0 && skills.length === 0 && (
        <div className="text-center py-8 text-slate-500 text-sm">
          <p className="mb-2">No managed skills yet.</p>
          <p className="text-xs">Install from GitHub or discover unmanaged skills to get started.</p>
        </div>
      )}

      {/* Dialogs */}
      {deployDialog && (
        <DeployDialog
          skill={deployDialog.skill}
          targets={targets}
          onDeploy={handleDeploy}
          onUndeploy={handleUndeploy}
          onClose={() => setDeployDialog(null)}
        />
      )}

      {githubDialog && (
        <GithubInstallDialog
          onInstall={handleGithubInstall}
          onClose={() => setGithubDialog(false)}
        />
      )}

      {discoverDialog && (
        <DiscoverDialog
          discovered={discovered}
          onImport={handleImportDiscovered}
          onRefresh={handleDiscover}
          onClose={() => setDiscoverDialog(false)}
        />
      )}

      {detailPanel && (
        <SkillDetailPanel
          skill={detailPanel}
          onClose={() => setDetailPanel(null)}
          onCheckHealth={checkHealth}
          onDeploy={(agent, scope, pp) => handleDeploy(detailPanel.id, agent, scope, pp)}
          onUndeploy={(agent, scope, pp) => handleUndeploy(detailPanel.id, agent, scope, pp)}
        />
      )}
    </div>
  )
}
