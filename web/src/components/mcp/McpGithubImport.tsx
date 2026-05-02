import { useState } from 'react'
import { Github, Loader2, X, Check, AlertTriangle, FileCode2 } from 'lucide-react'

interface McpGithubImportProps {
  onClose: () => void
  onPreview: (url: string, ref?: string, subdir?: string) => Promise<any>
  onApply: (preview: any, selected?: string[]) => Promise<any>
}

interface PreviewServer {
  server: { name: string; transport: { type: string; command?: string; url?: string } }
  keptFiles: string[]
  droppedFiles: string[]
  entrypoint: string | null
  detectedSecrets: Array<{ name: string }>
  warnings: string[]
}

interface Preview {
  owner: string
  repo: string
  ref: string
  commit: string
  servers: PreviewServer[]
  warnings: string[]
}

export function McpGithubImport({ onClose, onPreview, onApply }: McpGithubImportProps) {
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [subdir, setSubdir] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<'input' | 'preview' | 'done'>('input')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ imported: string[] } | null>(null)

  const runPreview = async () => {
    if (!url.trim()) return
    setBusy(true)
    setError(null)
    try {
      const data = await onPreview(url.trim(), ref.trim() || undefined, subdir.trim() || undefined)
      const p = data.preview as Preview
      setPreview(p)
      setSelected(new Set(p.servers.map(s => s.server.name)))
      setPhase('preview')
    } catch (e: any) {
      setError(e.message || 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const runApply = async () => {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      const data = await onApply(preview, [...selected])
      setResult({ imported: data.imported || [] })
      setPhase('done')
    } catch (e: any) {
      setError(e.message || 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (name: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[7vh] backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <Github size={20} className="text-slate-300" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">Import from GitHub</h2>
              <p className="text-xs text-slate-500">Two-phase: preview detected MCP servers, then import selected ones.</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-slate-200" aria-label="Close"><X size={16} /></button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}

          {phase === 'input' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Repository URL or owner/repo</label>
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo or owner/repo"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  onKeyDown={(e) => e.key === 'Enter' && runPreview()}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">Branch / Tag (optional)</label>
                  <input
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="main"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">Subdirectory (optional)</label>
                  <input
                    value={subdir}
                    onChange={(e) => setSubdir(e.target.value)}
                    placeholder="packages/mcp-server"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Supported formats: <code className="text-slate-400">owner/repo</code>, <code className="text-slate-400">https://github.com/owner/repo</code>, <code className="text-slate-400">https://github.com/owner/repo/tree/branch/subdir</code>
              </p>
            </div>
          )}

          {phase === 'preview' && preview && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                <div className="flex items-center gap-2 text-sm text-slate-200">
                  <Github size={14} />
                  <span className="font-medium">{preview.owner}/{preview.repo}</span>
                  <span className="text-xs text-slate-500">@{preview.ref}</span>
                  <span className="ml-auto font-mono text-[10px] text-slate-600">{preview.commit.slice(0, 8)}</span>
                </div>
              </div>

              {preview.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}

              {preview.servers.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No MCP servers detected in this repository.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-medium text-slate-400">{preview.servers.length} server(s) detected — select which to import:</div>
                  {preview.servers.map((ps) => (
                    <label
                      key={ps.server.name}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-all ${selected.has(ps.server.name) ? 'border-indigo-500/40 bg-indigo-500/5' : 'border-slate-800 bg-slate-950/30 opacity-60'}`}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(ps.server.name)}
                        onChange={() => toggle(ps.server.name)}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-100">{ps.server.name}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">{ps.server.transport.type}</span>
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
                          {ps.server.transport.type === 'stdio' ? ps.server.transport.command : ps.server.transport.url}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                          <span className="text-slate-500"><FileCode2 size={10} className="mr-0.5 inline" />{ps.keptFiles.length} files</span>
                          {ps.entrypoint && <span className="text-green-400">entry: {ps.entrypoint}</span>}
                          {ps.detectedSecrets.length > 0 && <span className="text-amber-300">{ps.detectedSecrets.length} secret(s)</span>}
                        </div>
                        {ps.warnings.map((w, i) => (
                          <div key={i} className="mt-1 text-[10px] text-amber-300/80">{w}</div>
                        ))}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {phase === 'done' && result && (
            <div className="py-6 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-500/15">
                <Check size={24} className="text-green-400" />
              </div>
              <h3 className="text-base font-semibold text-slate-100">Import complete</h3>
              <p className="mt-1 text-sm text-slate-400">
                {result.imported.length} server(s) added to registry: {result.imported.join(', ')}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-4">
          {phase === 'input' && (
            <>
              <button onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700">Cancel</button>
              <button onClick={runPreview} disabled={busy || !url.trim()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Github size={15} />}
                {busy ? 'Analyzing...' : 'Preview'}
              </button>
            </>
          )}
          {phase === 'preview' && (
            <>
              <button onClick={() => { setPhase('input'); setPreview(null) }} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700">Back</button>
              <button onClick={runApply} disabled={busy || selected.size === 0} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                {busy ? 'Importing...' : `Import ${selected.size} server(s)`}
              </button>
            </>
          )}
          {phase === 'done' && (
            <button onClick={onClose} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500">Done</button>
          )}
        </div>
      </div>
    </div>
  )
}
