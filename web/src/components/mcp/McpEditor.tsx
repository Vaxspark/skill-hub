import { useMemo, useState } from 'react'
import { Code2, Save, X } from 'lucide-react'
import type { McpServer, McpTarget, McpTransport } from '../../hooks/useMcps'

interface McpEditorProps {
  server?: McpServer | null
  initialTab?: 'stdio' | 'url' | 'json'
  onClose: () => void
  onSave: (input: Partial<McpServer>) => Promise<void>
  onImportJson?: (json: string) => Promise<void>
}

function splitWords(value: string): string[] {
  return value.split(/\s+/).map((item) => item.trim()).filter(Boolean)
}

function parseMap(value: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const idx = trimmed.indexOf('=')
    if (idx < 0) continue
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim()
  }
  return Object.keys(out).length ? out : undefined
}

function stringifyMap(value?: Record<string, string>): string {
  return Object.entries(value || {}).map(([key, item]) => `${key}=${item}`).join('\n')
}

function defaultTargets(): McpTarget[] {
  return [{ agent: 'claude-code', scope: 'global', enabled: true }]
}

export function McpEditor({ server, initialTab, onClose, onSave, onImportJson }: McpEditorProps) {
  const [tab, setTab] = useState<'stdio' | 'url' | 'json'>(initialTab || (server ? 'json' : 'stdio'))
  const [name, setName] = useState(server?.name || '')
  const [description, setDescription] = useState(server?.description || '')
  const [command, setCommand] = useState(server?.transport.type === 'stdio' ? server.transport.command : '')
  const [args, setArgs] = useState(server?.transport.type === 'stdio' ? (server.transport.args || []).join(' ') : '')
  const [env, setEnv] = useState(server?.transport.type === 'stdio' ? stringifyMap(server.transport.env) : '')
  const [cwd, setCwd] = useState(server?.transport.type === 'stdio' ? server.transport.cwd || '' : '')
  const [urlType, setUrlType] = useState<'http' | 'sse'>(server?.transport.type === 'sse' ? 'sse' : 'http')
  const [url, setUrl] = useState(server?.transport.type === 'http' || server?.transport.type === 'sse' ? server.transport.url : '')
  const [headers, setHeaders] = useState(server?.transport.type === 'http' || server?.transport.type === 'sse' ? stringifyMap(server.transport.headers) : '')
  const [json, setJson] = useState(() => JSON.stringify(server || { name: 'filesystem', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'] }, null, 2))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const title = useMemo(() => server ? `Edit ${server.name}` : 'Add MCP server', [server])

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      if (tab === 'json') {
        if (!server && onImportJson) {
          await onImportJson(json)
          onClose()
          return
        }
        const parsed = JSON.parse(json)
        await onSave(parsed)
        onClose()
        return
      }

      const transport: McpTransport = tab === 'stdio'
        ? {
            type: 'stdio',
            command: command.trim(),
            args: splitWords(args),
            env: parseMap(env),
            cwd: cwd.trim() || undefined,
          }
        : {
            type: urlType,
            url: url.trim(),
            headers: parseMap(headers),
          }
      await onSave({
        name: name.trim(),
        description: description.trim() || undefined,
        transport,
        targets: server?.targets || defaultTargets(),
        sourceType: server?.sourceType || 'manual',
      })
      onClose()
    } catch (e: any) {
      setError(e.message || 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[7vh] backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">{title}</h2>
            <p className="text-xs text-slate-500">Quick form or native JSON import.</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-slate-200" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="border-b border-slate-800 px-5 py-3">
          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
            {(['stdio', 'url', 'json'] as const).map((item) => (
              <button
                key={item}
                onClick={() => setTab(item)}
                className={`rounded-md px-3 py-1.5 text-xs ${tab === item ? 'bg-slate-700 text-slate-100' : 'text-slate-500 hover:text-slate-300'}`}
              >
                {item === 'url' ? 'HTTP / SSE' : item.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[65vh] overflow-y-auto px-5 py-4">
          {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}

          {tab !== 'json' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Name" value={name} onChange={setName} required />
              <Field label="Description" value={description} onChange={setDescription} />

              {tab === 'stdio' ? (
                <>
                  <Field label="Command" value={command} onChange={setCommand} required placeholder="npx" />
                  <Field label="Args" value={args} onChange={setArgs} placeholder="-y @scope/server" />
                  <Field label="CWD" value={cwd} onChange={setCwd} placeholder="/path/to/project" />
                  <TextField label="Env" value={env} onChange={setEnv} placeholder={'TOKEN=${secret:GITHUB_TOKEN}\nMODE=local'} />
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Transport</label>
                    <select value={urlType} onChange={(e) => setUrlType(e.target.value as 'http' | 'sse')} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-indigo-500/60">
                      <option value="http">HTTP</option>
                      <option value="sse">SSE</option>
                    </select>
                  </div>
                  <Field label="URL" value={url} onChange={setUrl} required placeholder="https://example.com/mcp" />
                  <div className="md:col-span-2">
                    <TextField label="Headers" value={headers} onChange={setHeaders} placeholder={'Authorization=Bearer ${secret:API_TOKEN}'} />
                  </div>
                </>
              )}
            </div>
          ) : (
            <textarea
              value={json}
              onChange={(e) => setJson(e.target.value)}
              className="min-h-[360px] w-full rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-indigo-500/60"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-4">
          <button onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700">Cancel</button>
          <button onClick={submit} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
            {tab === 'json' ? <Code2 size={15} /> : <Save size={15} />}
            {busy ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Field({ label, value, onChange, placeholder, required }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; required?: boolean }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-500">{label}{required && <span className="text-red-400"> *</span>}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
      />
    </div>
  )
}

function TextField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-500">{label}</label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={5}
        className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
      />
    </div>
  )
}
