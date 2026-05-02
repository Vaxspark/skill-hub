import type { McpSecretFinding } from '../../hooks/useMcps'

export function McpSecretPanel({ findings }: { findings?: McpSecretFinding[] }) {
  if (!findings || findings.length === 0) {
    return <p className="text-xs text-slate-500">No secret references or risks detected.</p>
  }

  return (
    <div className="space-y-2">
      {findings.map((finding, index) => (
        <div
          key={`${finding.field}:${index}`}
          className={`rounded-lg border p-3 text-xs ${
            finding.severity === 'error'
              ? 'border-red-500/25 bg-red-500/10 text-red-200'
              : finding.severity === 'warning'
                ? 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                : 'border-slate-700 bg-slate-950/50 text-slate-300'
          }`}
        >
          <div className="font-semibold">{finding.kind}</div>
          <div className="mt-1">{finding.message}</div>
          <div className="mt-1 text-slate-500">{finding.field}</div>
        </div>
      ))}
    </div>
  )
}
