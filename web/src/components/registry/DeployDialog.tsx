import { useState } from 'react'
import type { SkillRegistryEntry } from '../../hooks/useSkillRegistry'

const AGENTS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'codex', label: 'Codex' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
  { id: 'trae', label: 'Trae' },
  { id: 'roo', label: 'Roo Code' },
  { id: 'kiro-cli', label: 'Kiro' },
  { id: 'universal', label: 'Universal (.agents/)' },
]

interface Props {
  entry: SkillRegistryEntry
  onDeploy: (id: string, agent: string, scope?: string, projectPath?: string) => Promise<any>
  onUndeploy: (id: string, agent: string, scope?: string, projectPath?: string) => Promise<any>
  onClose: () => void
}

export function DeployDialog({ entry, onDeploy, onUndeploy, onClose }: Props) {
  const [agent, setAgent] = useState('claude-code')
  const [scope, setScope] = useState<'global' | 'project'>('global')
  const [projectPath, setProjectPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null)

  const handleDeploy = async () => {
    setBusy(true)
    setResult(null)
    try {
      const res = await onDeploy(entry.id, agent, scope, scope === 'project' ? projectPath : undefined)
      if (res.ok) setResult({ ok: true, msg: `Deployed to ${agent}/${scope}` })
      else setResult({ ok: false, msg: res.error || 'Deploy failed' })
    } catch (err: any) {
      setResult({ ok: false, msg: err?.message || 'Error' })
    } finally {
      setBusy(false)
    }
  }

  const handleUndeploy = async (dep: typeof entry.deployments[0]) => {
    setBusy(true)
    setResult(null)
    try {
      const res = await onUndeploy(entry.id, dep.agent, dep.scope, dep.projectPath)
      if (res.ok) setResult({ ok: true, msg: `Undeployed from ${dep.agent}/${dep.scope}` })
      else setResult({ ok: false, msg: res.error || 'Undeploy failed' })
    } catch (err: any) {
      setResult({ ok: false, msg: err?.message || 'Error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-lg p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-slate-100 mb-4">Deploy: {entry.name}</h3>

        {/* Current deployments */}
        {entry.deployments.length > 0 && (
          <div className="mb-4">
            <p className="text-xs text-slate-500 mb-2">Current Deployments</p>
            <div className="space-y-1.5">
              {entry.deployments.map((dep, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-2 bg-slate-800/50 rounded-lg">
                  <div>
                    <span className="text-xs text-slate-300">{dep.agent}/{dep.scope}</span>
                    <span className="text-xs text-slate-600 ml-2">{dep.path}</span>
                  </div>
                  <button
                    onClick={() => handleUndeploy(dep)}
                    disabled={busy}
                    className="text-xs px-2 py-0.5 bg-red-500/10 text-red-400 hover:bg-red-500/20 rounded disabled:opacity-40 transition-all"
                  >
                    Undeploy
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* New deployment */}
        <div className="border-t border-slate-800 pt-4 space-y-3">
          <p className="text-xs text-slate-500">Deploy to New Target</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 block mb-1">Agent</label>
              <select
                value={agent}
                onChange={(e) => setAgent(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                {AGENTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-500 block mb-1">Scope</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as any)}
                className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="global">Global</option>
                <option value="project">Project</option>
              </select>
            </div>
          </div>
          {scope === 'project' && (
            <div>
              <label className="text-xs text-slate-500 block mb-1">Project Path</label>
              <input
                type="text"
                value={projectPath}
                onChange={(e) => setProjectPath(e.target.value)}
                placeholder="/path/to/project"
                className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-200 placeholder:text-slate-600"
              />
            </div>
          )}
        </div>

        {result && (
          <div className={`mt-3 p-2 rounded-lg text-xs ${result.ok ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'}`}>
            {result.msg}
          </div>
        )}

        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-all">
            Close
          </button>
          <button
            onClick={handleDeploy}
            disabled={busy || (scope === 'project' && !projectPath)}
            className="px-4 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 rounded-lg text-white disabled:opacity-40 transition-all"
          >
            {busy ? 'Deploying...' : 'Deploy'}
          </button>
        </div>
      </div>
    </div>
  )
}
