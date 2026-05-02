import { Edit3, Power, PowerOff, Rocket, Trash2, Undo2 } from 'lucide-react'
import type { McpConflictGroup, McpServer } from '../../hooks/useMcps'
import { McpHealthBadge } from './McpHealthBadge'

interface McpListProps {
  servers: McpServer[]
  conflicts: McpConflictGroup[]
  onSelect: (server: McpServer) => void
  onEdit: (server: McpServer) => void
  onDeploy: (server: McpServer) => void
  onRetract: (server: McpServer) => void
  onToggle: (server: McpServer) => void
  onDelete: (server: McpServer) => void
}

function transportText(server: McpServer): string {
  if (server.transport.type === 'stdio') return `${server.transport.command} ${(server.transport.args || []).join(' ')}`.trim()
  return server.transport.url
}

function agents(server: McpServer): string {
  const values = [...new Set(server.targets.map((target) => target.agent))]
  return values.length ? values.join(', ') : '-'
}

function scopes(server: McpServer): string {
  const values = [...new Set(server.targets.map((target) => target.scope))]
  return values.length ? values.join(', ') : '-'
}

function project(server: McpServer): string {
  const value = server.targets.find((target) => target.projectPath)?.projectPath
  return value || '-'
}

export function McpList({ servers, conflicts, onSelect, onEdit, onDeploy, onRetract, onToggle, onDelete }: McpListProps) {
  if (servers.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/40">
        <div className="text-center">
          <div className="text-sm font-medium text-slate-300">No MCP servers yet</div>
          <div className="mt-1 text-xs text-slate-500">Add one manually or scan existing IDE configs.</div>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Transport</th>
              <th className="px-3 py-2">Agent</th>
              <th className="px-3 py-2">Scope</th>
              <th className="px-3 py-2">Command / URL</th>
              <th className="px-3 py-2">Project</th>
              <th className="px-3 py-2">Health</th>
              <th className="px-3 py-2">Conflict</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {servers.map((server) => {
              const hasConflict = conflicts.some((conflict) => conflict.serverIds.includes(server.id))
              return (
                <tr key={server.id} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2">
                    <span className={`rounded-md px-2 py-0.5 text-xs ${server.disabled ? 'bg-red-500/15 text-red-300' : server.sourceType === 'discovered' ? 'bg-cyan-500/15 text-cyan-300' : 'bg-green-500/15 text-green-300'}`}>
                      {server.disabled ? 'disabled' : server.sourceType}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <button onClick={() => onSelect(server)} className="max-w-[180px] truncate font-medium text-slate-100 hover:text-indigo-300">
                      {server.name}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-slate-300">{server.transport.type}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{agents(server)}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{scopes(server)}</td>
                  <td className="max-w-[280px] truncate px-3 py-2 font-mono text-xs text-slate-400" title={transportText(server)}>{transportText(server)}</td>
                  <td className="max-w-[180px] truncate px-3 py-2 text-xs text-slate-500" title={project(server)}>{project(server)}</td>
                  <td className="px-3 py-2"><McpHealthBadge health={server.health} /></td>
                  <td className="px-3 py-2">
                    {hasConflict ? <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">conflict</span> : <span className="text-xs text-slate-600">-</span>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <IconButton title="Deploy" onClick={() => onDeploy(server)}><Rocket size={14} /></IconButton>
                      <IconButton title="Retract" onClick={() => onRetract(server)}><Undo2 size={14} /></IconButton>
                      <IconButton title="Edit" onClick={() => onEdit(server)}><Edit3 size={14} /></IconButton>
                      <IconButton title={server.disabled ? 'Enable' : 'Disable'} onClick={() => onToggle(server)}>{server.disabled ? <Power size={14} /> : <PowerOff size={14} />}</IconButton>
                      <IconButton title="Delete" danger onClick={() => onDelete(server)}><Trash2 size={14} /></IconButton>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function IconButton({ title, onClick, children, danger }: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`rounded-md p-1.5 transition-colors ${danger ? 'text-red-400 hover:bg-red-500/10' : 'text-slate-400 hover:bg-slate-700 hover:text-slate-100'}`}
    >
      {children}
    </button>
  )
}
