import { X } from 'lucide-react'
import type { McpConflictGroup, McpServer } from '../../hooks/useMcps'
import { McpHealthBadge } from './McpHealthBadge'
import { McpConflictPanel } from './McpConflictPanel'
import { McpSecretPanel } from './McpSecretPanel'

export function McpDetail({ server, conflicts, onClose }: { server: McpServer; conflicts: McpConflictGroup[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[7vh] backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-semibold text-slate-100">{server.name}</h2>
              <McpHealthBadge health={server.health} />
            </div>
            <p className="mt-1 text-sm text-slate-400">{server.description || 'No description.'}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-slate-200" aria-label="Close"><X size={16} /></button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto px-5 py-4">
          <Section title="Transport">
            <pre className="max-h-56 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">{JSON.stringify(server.transport, null, 2)}</pre>
          </Section>

          <Section title="Deployment Records">
            {server.targets.length === 0 ? (
              <p className="text-xs text-slate-500">No deployment records.</p>
            ) : (
              <div className="rounded-lg border border-slate-800">
                {server.targets.map((target, index) => (
                  <div key={index} className="grid grid-cols-1 gap-2 border-b border-slate-800 px-3 py-2 text-xs last:border-b-0 md:grid-cols-4">
                    <div className="font-medium text-slate-300">{target.agent}</div>
                    <div className="text-slate-400">{target.scope}</div>
                    <div className="truncate text-slate-500" title={target.projectPath}>{target.projectPath || 'Global'}</div>
                    <div className={target.enabled ? 'text-green-300' : 'text-slate-500'}>{target.deployedAt ? 'Synced' : target.enabled ? 'Configured' : 'Disabled'}</div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Health Diagnostics">
            {server.health?.issues.length ? (
              <div className="space-y-2">
                {server.health.issues.map((issue) => (
                  <div key={`${issue.code}:${issue.message}`} className={`rounded-lg border p-3 text-xs ${issue.severity === 'error' ? 'border-red-500/25 bg-red-500/10 text-red-200' : issue.severity === 'warning' ? 'border-amber-500/25 bg-amber-500/10 text-amber-200' : 'border-slate-800 bg-slate-950/50 text-slate-300'}`}>
                    <div className="font-semibold">{issue.code}</div>
                    <div className="mt-1">{issue.message}</div>
                    {issue.suggestion && <div className="mt-1 text-slate-500">{issue.suggestion}</div>}
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-slate-500">No health issues.</p>}
          </Section>

          <Section title="Secrets">
            <McpSecretPanel findings={server.secretFindings} />
          </Section>

          <Section title="Conflicts">
            <McpConflictPanel server={server} conflicts={conflicts} />
          </Section>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500">{title}</h3>
      {children}
    </div>
  )
}
