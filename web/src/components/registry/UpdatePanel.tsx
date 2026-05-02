import { useState } from 'react'
import type { SkillRegistryEntry } from '../../hooks/useSkillRegistry'

interface Props {
  entry: SkillRegistryEntry
  onCheckUpdate: (id: string) => Promise<any>
  onApplyUpdate: (id: string, force?: boolean) => Promise<any>
  onClose: () => void
}

export function UpdatePanel({ entry, onCheckUpdate, onApplyUpdate, onClose }: Props) {
  const [checking, setChecking] = useState(false)
  const [applying, setApplying] = useState(false)
  const [checkResult, setCheckResult] = useState<any>(null)
  const [applyResult, setApplyResult] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)

  const handleCheck = async () => {
    setChecking(true)
    setError(null)
    setCheckResult(null)
    try {
      const res = await onCheckUpdate(entry.id)
      if (res.ok) setCheckResult(res.data)
      else setError(res.error)
    } catch (err: any) {
      setError(err?.message || 'Check failed')
    } finally {
      setChecking(false)
    }
  }

  const handleApply = async (force = false) => {
    setApplying(true)
    setError(null)
    setApplyResult(null)
    try {
      const res = await onApplyUpdate(entry.id, force)
      if (res.ok) setApplyResult(res.data)
      else setError(res.error)
    } catch (err: any) {
      setError(err?.message || 'Update failed')
    } finally {
      setApplying(false)
    }
  }

  const src = entry.source as any
  const hasUpdate = entry.availableUpdate || checkResult?.hasUpdate

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-slate-100 mb-1">Update: {entry.name}</h3>
        {src.type === 'github' && (
          <p className="text-xs text-slate-500 mb-4">{src.owner}/{src.repo} @ {src.ref}</p>
        )}

        {/* Current state */}
        <div className="space-y-2 mb-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Current version</span>
            <span className="text-slate-300">v{entry.version}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Current commit</span>
            <span className="text-slate-400 font-mono">{src.commit?.slice(0, 8) || 'N/A'}</span>
          </div>
          {entry.availableUpdate && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Available</span>
              <span className="text-amber-400 font-mono">{entry.availableUpdate.commit.slice(0, 8)}</span>
            </div>
          )}
        </div>

        {/* Check result */}
        {checkResult && (
          <div className={`p-3 rounded-lg mb-3 ${checkResult.hasUpdate ? 'bg-amber-500/10 border border-amber-500/20' : 'bg-green-500/10 border border-green-500/20'}`}>
            {checkResult.hasUpdate ? (
              <div className="space-y-1">
                <p className="text-xs text-amber-300 font-medium">Update available</p>
                <p className="text-xs text-slate-400">
                  {checkResult.currentCommit?.slice(0, 8)} &rarr; {checkResult.latestCommit?.slice(0, 8)}
                </p>
                {checkResult.mergePreview && (
                  <div className="text-xs text-slate-500 mt-1">
                    {checkResult.mergePreview.added > 0 && <span className="text-green-400 mr-2">+{checkResult.mergePreview.added}</span>}
                    {checkResult.mergePreview.updated > 0 && <span className="text-blue-400 mr-2">~{checkResult.mergePreview.updated}</span>}
                    {checkResult.mergePreview.deleted > 0 && <span className="text-red-400 mr-2">-{checkResult.mergePreview.deleted}</span>}
                    {checkResult.mergePreview.conflicts > 0 && <span className="text-amber-400">!{checkResult.mergePreview.conflicts} conflicts</span>}
                    {checkResult.mergePreview.canAutoMerge && <span className="text-green-400 ml-2">(auto-mergeable)</span>}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-green-400">Already up to date.</p>
            )}
          </div>
        )}

        {/* Apply result */}
        {applyResult && (
          <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20 mb-3">
            <p className="text-xs text-green-400 font-medium">Update applied successfully</p>
            <p className="text-xs text-slate-500 mt-1">
              {applyResult.applied?.length || 0} files updated
              {applyResult.skipped?.length > 0 && `, ${applyResult.skipped.length} skipped`}
            </p>
          </div>
        )}

        {error && (
          <div className="p-2 rounded-lg bg-red-500/10 text-red-400 text-xs mb-3">{error}</div>
        )}

        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-all">
            Close
          </button>
          {!hasUpdate && (
            <button
              onClick={handleCheck}
              disabled={checking}
              className="px-4 py-1.5 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg text-slate-200 disabled:opacity-40 transition-all"
            >
              {checking ? 'Checking...' : 'Check for Updates'}
            </button>
          )}
          {hasUpdate && !applyResult && (
            <>
              <button
                onClick={() => handleApply(false)}
                disabled={applying}
                className="px-4 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white disabled:opacity-40 transition-all"
              >
                {applying ? 'Updating...' : 'Smart Merge'}
              </button>
              <button
                onClick={() => handleApply(true)}
                disabled={applying}
                className="px-4 py-1.5 text-xs bg-amber-600 hover:bg-amber-500 rounded-lg text-white disabled:opacity-40 transition-all"
                title="Overwrite local changes"
              >
                Force
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
