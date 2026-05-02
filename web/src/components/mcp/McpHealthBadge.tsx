import type { McpHealth } from '../../hooks/useMcps'

export function McpHealthBadge({ health }: { health?: McpHealth }) {
  if (!health) {
    return <span className="text-xs text-slate-600">-</span>
  }

  const styles = {
    green: 'bg-green-500/15 text-green-300 border-green-500/30',
    yellow: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    red: 'bg-red-500/15 text-red-300 border-red-500/30',
  }

  return (
    <span
      title={`${health.score}/100, ${health.issues.length} issue(s)`}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${styles[health.level]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {health.score}
    </span>
  )
}
