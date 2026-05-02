import { useEffect, useMemo, useState } from 'react'
import { Github, Plus, RefreshCw, Search, UploadCloud } from 'lucide-react'
import { useMcps, type McpDeployTargetInput, type McpServer } from '../../hooks/useMcps'
import { McpList } from './McpList'
import { McpEditor } from './McpEditor'
import { McpDeployDialog } from './McpDeployDialog'
import { McpDetail } from './McpDetail'
import { McpGithubImport } from './McpGithubImport'

type Dialog =
  | { type: 'editor'; server?: McpServer | null; initialTab?: 'stdio' | 'url' | 'json' }
  | { type: 'deploy'; server: McpServer; mode: 'deploy' | 'retract' }
  | { type: 'detail'; server: McpServer }
  | { type: 'github' }
  | null

export function McpPage() {
  const api = useMcps()
  const [query, setQuery] = useState('')
  const [agent, setAgent] = useState('all')
  const [scope, setScope] = useState('all')
  const [transport, setTransport] = useState('all')
  const [health, setHealth] = useState('all')
  const [conflictOnly, setConflictOnly] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    api.load()
  }, [api.load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return api.mcps.filter((server) => {
      if (q && !`${server.name} ${server.description || ''}`.toLowerCase().includes(q)) return false
      if (agent !== 'all' && !server.targets.some((target) => target.agent === agent)) return false
      if (scope !== 'all' && !server.targets.some((target) => target.scope === scope)) return false
      if (transport !== 'all' && server.transport.type !== transport) return false
      if (health !== 'all' && server.health?.level !== health) return false
      if (conflictOnly && !api.conflicts.some((conflict) => conflict.serverIds.includes(server.id))) return false
      return true
    })
  }, [api.mcps, api.conflicts, query, agent, scope, transport, health, conflictOnly])

  const handleDelete = async (server: McpServer) => {
    const deployed = server.targets.some((target) => target.enabled && target.deployedAt)
    if (!confirm(deployed ? `Retract and delete ${server.name}?` : `Delete ${server.name}?`)) return
    try {
      await api.remove(server.id, deployed)
      setMessage(`Deleted ${server.name}`)
    } catch (e: any) {
      setMessage(e.message || 'Delete failed')
    }
  }

  const saveServer = async (server: McpServer | null | undefined, input: Partial<McpServer>) => {
    if (server) await api.update(server.id, input)
    else await api.create(input)
  }

  const deployTarget = (server: McpServer, mode: 'deploy' | 'retract', method: 'preview' | 'apply') =>
    async (targets: McpDeployTargetInput[]) => {
      if (mode === 'deploy') return method === 'preview' ? api.deployPreview(server.id, targets) : api.deployApply(server.id, targets)
      return method === 'preview' ? api.retractPreview(server.id, targets) : api.retractApply(server.id, targets)
    }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">MCP Servers</h2>
          <p className="text-sm text-slate-500">
            {api.stats.total} total, {api.stats.registry} registry, {api.stats.discovered} discovered, {api.stats.conflicts} conflict(s)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setDialog({ type: 'editor', server: null })} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500">
            <Plus size={15} />
            Add MCP
          </button>
          <button onClick={() => setDialog({ type: 'editor', server: null, initialTab: 'json' })} className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
            <UploadCloud size={15} />
            Import JSON
          </button>
          <button onClick={() => setDialog({ type: 'github' })} className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
            <Github size={15} />
            Import GitHub
          </button>
          <button onClick={() => api.scan()} disabled={api.loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">
            <RefreshCw size={15} className={api.loading ? 'animate-spin' : ''} />
            Scan
          </button>
        </div>
      </div>

      {api.error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{api.error}</div>}
      {message && (
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300">
          <span>{message}</span>
          <button onClick={() => setMessage(null)} className="text-xs text-slate-500 hover:text-slate-300">Close</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3 md:grid-cols-6">
        <div className="relative md:col-span-2">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search MCP..." className="w-full rounded-lg border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60" />
        </div>
        <Select value={agent} onChange={setAgent} options={['all', 'claude-code', 'cursor', 'vscode']} />
        <Select value={scope} onChange={setScope} options={['all', 'global', 'project']} />
        <Select value={transport} onChange={setTransport} options={['all', 'stdio', 'http', 'sse']} />
        <Select value={health} onChange={setHealth} options={['all', 'green', 'yellow', 'red']} />
        <label className="flex items-center gap-2 text-xs text-slate-400 md:col-span-6">
          <input type="checkbox" checked={conflictOnly} onChange={(e) => setConflictOnly(e.target.checked)} />
          Conflicts only
        </label>
      </div>

      <McpList
        servers={filtered}
        conflicts={api.conflicts}
        onSelect={(server) => setDialog({ type: 'detail', server })}
        onEdit={(server) => setDialog({ type: 'editor', server })}
        onDeploy={(server) => setDialog({ type: 'deploy', server, mode: 'deploy' })}
        onRetract={(server) => setDialog({ type: 'deploy', server, mode: 'retract' })}
        onToggle={async (server) => {
          if (server.disabled) await api.enable(server.id)
          else await api.disable(server.id)
        }}
        onDelete={handleDelete}
      />

      {dialog?.type === 'editor' && (
        <McpEditor
          server={dialog.server}
          initialTab={dialog.initialTab}
          onClose={() => setDialog(null)}
          onSave={(input) => saveServer(dialog.server, input)}
          onImportJson={api.importJsonApply}
        />
      )}

      {dialog?.type === 'deploy' && (
        <McpDeployDialog
          server={dialog.server}
          mode={dialog.mode}
          onClose={() => setDialog(null)}
          onPreview={deployTarget(dialog.server, dialog.mode, 'preview')}
          onApply={deployTarget(dialog.server, dialog.mode, 'apply')}
        />
      )}

      {dialog?.type === 'detail' && (
        <McpDetail server={dialog.server} conflicts={api.conflicts} onClose={() => setDialog(null)} />
      )}

      {dialog?.type === 'github' && (
        <McpGithubImport
          onClose={() => setDialog(null)}
          onPreview={api.importGithubPreview}
          onApply={api.importGithubApply}
        />
      )}
    </div>
  )
}

function Select({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: string[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-indigo-500/60">
      {options.map((item) => <option key={item} value={item}>{item}</option>)}
    </select>
  )
}
