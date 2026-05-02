import { useEffect, useState, useCallback } from 'react'
import { useSkillRegistry, type SkillRegistryEntry } from '../../hooks/useSkillRegistry'
import { DeployDialog } from './DeployDialog'
import { UpdatePanel } from './UpdatePanel'
import { CreateSkillDialog } from './CreateSkillDialog'

export function SkillRegistryPage() {
  const {
    entries, loading, error, fetchEntries, removeEntry, toggleDisabled,
    deploy, undeploy, checkUpdate, applyUpdate, batchCheckUpdates, createLocal,
  } = useSkillRegistry()

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'github' | 'local'>('all')
  const [deployEntry, setDeployEntry] = useState<SkillRegistryEntry | null>(null)
  const [updateEntry, setUpdateEntry] = useState<SkillRegistryEntry | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [checkingAll, setCheckingAll] = useState(false)
  const [actionBusy, setActionBusy] = useState<Set<string>>(new Set())

  useEffect(() => { fetchEntries() }, [fetchEntries])

  const filtered = entries.filter((e) => {
    if (typeFilter !== 'all' && e.source.type !== typeFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q)
    }
    return true
  })

  const setBusy = (id: string, busy: boolean) => {
    setActionBusy((prev) => {
      const next = new Set(prev)
      busy ? next.add(id) : next.delete(id)
      return next
    })
  }

  const handleRemove = useCallback(async (entry: SkillRegistryEntry) => {
    if (!confirm(`Remove "${entry.name}" and all its deployments?\n\nDeployment files will be moved to trash.`)) return
    setBusy(entry.id, true)
    try {
      await removeEntry(entry.id)
    } finally {
      setBusy(entry.id, false)
    }
  }, [removeEntry])

  const handleToggle = useCallback(async (entry: SkillRegistryEntry) => {
    setBusy(entry.id, true)
    try {
      await toggleDisabled(entry.id, !entry.disabled)
    } finally {
      setBusy(entry.id, false)
    }
  }, [toggleDisabled])

  const handleBatchCheck = useCallback(async () => {
    setCheckingAll(true)
    try {
      await batchCheckUpdates()
    } finally {
      setCheckingAll(false)
    }
  }, [batchCheckUpdates])

  const githubCount = entries.filter((e) => e.source.type === 'github').length
  const localCount = entries.filter((e) => e.source.type === 'local').length
  const updateCount = entries.filter((e) => e.availableUpdate).length

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Skill Registry</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {entries.length} registered &middot; {githubCount} GitHub &middot; {localCount} local
            {updateCount > 0 && <span className="text-amber-400 ml-2">&middot; {updateCount} updates available</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleBatchCheck}
            disabled={checkingAll || githubCount === 0}
            className="px-3 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-300
                       hover:bg-slate-700 disabled:opacity-40 transition-all flex items-center gap-1.5"
          >
            {checkingAll ? <Spinner /> : <RefreshIcon />}
            Check Updates
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white
                       transition-all flex items-center gap-1.5"
          >
            <PlusIcon /> Create Skill
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <SearchIcon />
          <input
            type="text"
            placeholder="Search registry..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-sm text-slate-200
                       placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/50 transition-all"
          />
        </div>
        <div className="flex gap-1 bg-slate-900 rounded-lg border border-slate-800 p-0.5">
          {(['all', 'github', 'local'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTypeFilter(t)}
              className={`px-2.5 py-1 rounded-md text-xs transition-all ${
                typeFilter === t ? 'bg-slate-700 text-slate-200' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {t === 'all' ? 'All' : t === 'github' ? 'GitHub' : 'Local'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
      )}

      {loading && entries.length === 0 && (
        <div className="text-center py-12 text-slate-500 text-sm">Loading registry...</div>
      )}

      {!loading && entries.length === 0 && (
        <div className="text-center py-16">
          <p className="text-slate-500 text-sm mb-3">No skills registered yet.</p>
          <p className="text-slate-600 text-xs">Import skills from GitHub or create new ones locally.</p>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800/60">
                <th className="text-left px-4 py-2.5 text-slate-500 font-medium text-xs">Name</th>
                <th className="text-left px-4 py-2.5 text-slate-500 font-medium text-xs">Source</th>
                <th className="text-left px-4 py-2.5 text-slate-500 font-medium text-xs">Deployments</th>
                <th className="text-left px-4 py-2.5 text-slate-500 font-medium text-xs">Version</th>
                <th className="text-left px-4 py-2.5 text-slate-500 font-medium text-xs">Status</th>
                <th className="text-right px-4 py-2.5 text-slate-500 font-medium text-xs">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => (
                <RegistryRow
                  key={entry.id}
                  entry={entry}
                  busy={actionBusy.has(entry.id)}
                  onDeploy={() => setDeployEntry(entry)}
                  onUpdate={() => setUpdateEntry(entry)}
                  onRemove={() => handleRemove(entry)}
                  onToggle={() => handleToggle(entry)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deployEntry && (
        <DeployDialog
          entry={deployEntry}
          onDeploy={deploy}
          onUndeploy={undeploy}
          onClose={() => { setDeployEntry(null); fetchEntries() }}
        />
      )}
      {updateEntry && (
        <UpdatePanel
          entry={updateEntry}
          onCheckUpdate={checkUpdate}
          onApplyUpdate={applyUpdate}
          onClose={() => { setUpdateEntry(null); fetchEntries() }}
        />
      )}
      {createOpen && (
        <CreateSkillDialog
          onCreate={createLocal}
          onClose={() => { setCreateOpen(false); fetchEntries() }}
        />
      )}
    </div>
  )
}

function RegistryRow({ entry, busy, onDeploy, onUpdate, onRemove, onToggle }: {
  entry: SkillRegistryEntry; busy: boolean
  onDeploy: () => void; onUpdate: () => void; onRemove: () => void; onToggle: () => void
}) {
  const src = entry.source
  const sourceLabel = src.type === 'github'
    ? `${(src as any).owner}/${(src as any).repo}`
    : src.type === 'local' ? 'Local' : 'Imported'

  return (
    <tr className="border-b border-slate-800/40 hover:bg-slate-800/30 transition-colors">
      <td className="px-4 py-2.5">
        <div className="font-medium text-slate-200">{entry.name}</div>
        {entry.description && <div className="text-xs text-slate-500 mt-0.5 truncate max-w-[240px]">{entry.description}</div>}
      </td>
      <td className="px-4 py-2.5">
        <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
          src.type === 'github' ? 'bg-purple-500/10 text-purple-400' : 'bg-blue-500/10 text-blue-400'
        }`}>
          {sourceLabel}
        </span>
      </td>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-1 flex-wrap">
          {entry.deployments.length === 0 ? (
            <span className="text-xs text-slate-600">Not deployed</span>
          ) : entry.deployments.map((d, i) => (
            <span key={i} className="text-xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-400" title={d.path}>
              {d.agent}/{d.scope}
            </span>
          ))}
        </div>
      </td>
      <td className="px-4 py-2.5 text-slate-400 text-xs">v{entry.version}</td>
      <td className="px-4 py-2.5">
        {entry.disabled ? (
          <span className="text-xs text-slate-600">Disabled</span>
        ) : entry.availableUpdate ? (
          <span className="text-xs text-amber-400 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Update
          </span>
        ) : (
          <span className="text-xs text-green-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500" /> OK
          </span>
        )}
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex items-center justify-end gap-1">
          {busy ? <Spinner /> : (
            <>
              <button onClick={onDeploy} className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-all" title="Deploy">
                <DeployIcon />
              </button>
              {entry.source.type === 'github' && (
                <button onClick={onUpdate} className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-all" title="Update">
                  <RefreshIcon />
                </button>
              )}
              <button onClick={onToggle} className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-all" title={entry.disabled ? 'Enable' : 'Disable'}>
                {entry.disabled ? <EyeOffIcon /> : <EyeIcon />}
              </button>
              <button onClick={onRemove} className="p-1 rounded hover:bg-red-900/50 text-slate-500 hover:text-red-400 transition-all" title="Remove">
                <TrashIcon />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

function SearchIcon() {
  return <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
}
function Spinner() {
  return <div className="w-4 h-4 border-2 border-slate-600 border-t-slate-300 rounded-full animate-spin" />
}
function PlusIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12h14" /></svg>
}
function RefreshIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
}
function DeployIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 7-7 7 7M12 5v14" /></svg>
}
function EyeIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
}
function EyeOffIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
}
function TrashIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
}
