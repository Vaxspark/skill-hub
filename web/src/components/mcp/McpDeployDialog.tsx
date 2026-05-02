import { useState } from 'react'
import { Rocket, X } from 'lucide-react'
import type { McpDeployTargetInput, McpServer } from '../../hooks/useMcps'

interface McpDeployDialogProps {
  server: McpServer
  mode: 'deploy' | 'retract'
  onClose: () => void
  onPreview: (targets: McpDeployTargetInput[]) => Promise<any>
  onApply: (targets: McpDeployTargetInput[]) => Promise<any>
}

const agents = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'vscode', label: 'VS Code' },
]

export function McpDeployDialog({ server, mode, onClose, onPreview, onApply }: McpDeployDialogProps) {
  const firstTarget = server.targets[0]
  const [agent, setAgent] = useState(firstTarget?.agent || 'claude-code')
  const [scope, setScope] = useState<'global' | 'project'>(firstTarget?.scope === 'project' ? 'project' : 'global')
  const [projectPath, setProjectPath] = useState(firstTarget?.projectPath || '')
  const [preview, setPreview] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const targets = (): McpDeployTargetInput[] => [{
    agent,
    scope,
    projectPath: scope === 'project' ? projectPath.trim() : undefined,
    enabled: true,
  }]

  const runPreview = async () => {
    setBusy(true)
    setError(null)
    try {
      const data = await onPreview(targets())
      setPreview(data.plan)
    } catch (e: any) {
      setError(e.message || 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const runApply = async () => {
    setBusy(true)
    setError(null)
    try {
      await onApply(targets())
      onClose()
    } catch (e: any) {
      setError(e.message || 'Apply failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[9vh] backdrop-blur-sm">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">{mode === 'deploy' ? 'Deploy' : 'Retract'} {server.name}</h2>
            <p className="text-xs text-slate-500">Preview first, then apply the config patch.</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-slate-200" aria-label="Close"><X size={16} /></button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Agent</label>
              <select value={agent} onChange={(e) => setAgent(e.target.value)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200">
                {agents.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Scope</label>
              <select value={scope} onChange={(e) => setScope(e.target.value as 'global' | 'project')} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200">
                <option value="global">Global</option>
                <option value="project">Project</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Project path</label>
              <input disabled={scope !== 'project'} value={projectPath} onChange={(e) => setProjectPath(e.target.value)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 disabled:opacity-50" />
            </div>
          </div>

          {preview && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/50">
              <div className="border-b border-slate-800 px-3 py-2 text-xs font-semibold text-slate-400">Preview</div>
              <div className="divide-y divide-slate-800/70">
                {preview.entries?.map((entry: any, index: number) => (
                  <div key={index} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-slate-300 break-all">{entry.configPath || '(no path)'}</span>
                      <span className={`rounded px-2 py-0.5 ${entry.action === 'conflict' ? 'bg-red-500/20 text-red-300' : entry.action === 'noop' ? 'bg-slate-700 text-slate-300' : 'bg-indigo-500/20 text-indigo-300'}`}>{entry.action}</span>
                    </div>
                    {entry.message && <div className="mt-1 text-amber-300">{entry.message}</div>}
                  </div>
                ))}
              </div>
              {preview.conflicts?.length > 0 && <div className="px-3 py-2 text-xs text-red-300">{preview.conflicts.length} conflict(s) must be resolved.</div>}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-4">
          <button onClick={runPreview} disabled={busy || (scope === 'project' && !projectPath.trim())} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700 disabled:opacity-50">Preview</button>
          <button onClick={runApply} disabled={busy || (scope === 'project' && !projectPath.trim())} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
            <Rocket size={15} />
            {busy ? 'Working...' : mode === 'deploy' ? 'Apply deploy' : 'Apply retract'}
          </button>
        </div>
      </div>
    </div>
  )
}
