import type { McpConflictGroup, McpServer } from '../../hooks/useMcps'

export function McpConflictPanel({ server, conflicts }: { server?: McpServer; conflicts: McpConflictGroup[] }) {
  const items = server ? conflicts.filter((conflict) => conflict.serverIds.includes(server.id)) : conflicts

  if (items.length === 0) {
    return <p className="text-xs text-slate-500">No conflicts.</p>
  }

  return (
    <div className="space-y-2">
      {items.map((conflict) => (
        <div key={`${conflict.type}:${conflict.key}`} className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
          <div className="text-xs font-semibold text-amber-300">{conflict.type}</div>
          <div className="mt-1 text-xs text-amber-100/80">{conflict.message}</div>
          <div className="mt-2 text-[11px] text-amber-200/60">{conflict.serverNames.join(', ')}</div>
        </div>
      ))}
    </div>
  )
}
