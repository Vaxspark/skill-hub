import { useState } from 'react'

interface SkillGithubImportProps {
  onClose: () => void
  onImported: () => void
}

interface PreviewSkill {
  name: string
  subdir: string
  description: string
  files: string[]
  hasSkillMd: boolean
}

interface Preview {
  owner: string
  repo: string
  ref: string
  commit: string
  skills: PreviewSkill[]
  warnings: string[]
}

export function SkillGithubImport({ onClose, onImported }: SkillGithubImportProps) {
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [subdir, setSubdir] = useState('')
  const [agent, setAgent] = useState('claude-code')
  const [scope, setScope] = useState<'global' | 'project'>('global')
  const [projectPath, setProjectPath] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<'input' | 'preview' | 'done'>('input')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ imported: string[] } | null>(null)

  const readJson = async (res: Response) => {
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`)
    return data
  }

  const runPreview = async () => {
    if (!url.trim()) return
    setBusy(true)
    setError(null)
    try {
      const data = await readJson(await fetch('/api/skills/import-github/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim(), ref: ref.trim() || undefined, subdir: subdir.trim() || undefined }),
      }))
      const p = data.preview as Preview
      setPreview(p)
      setSelected(new Set(p.skills.map(s => s.name)))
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
      const data = await readJson(await fetch('/api/skills/import-github/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preview,
          selected: [...selected],
          agent,
          scope,
          projectPath: scope === 'project' ? projectPath.trim() : undefined,
        }),
      }))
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
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" className="text-slate-300"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
            <div>
              <h2 className="text-base font-semibold text-slate-100">从 GitHub 导入 Skill</h2>
              <p className="text-xs text-slate-500">分析仓库中的 Skill 目录，选择导入到本地。</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-slate-200" aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          {error && <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</div>}

          {phase === 'input' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">仓库 URL 或 owner/repo</label>
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo 或 owner/repo"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  onKeyDown={(e) => e.key === 'Enter' && runPreview()}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">分支/标签 (可选)</label>
                  <input
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="main"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">子目录 (可选)</label>
                  <input
                    value={subdir}
                    onChange={(e) => setSubdir(e.target.value)}
                    placeholder="skills/my-skill"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">目标 Agent</label>
                  <select value={agent} onChange={(e) => setAgent(e.target.value)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-indigo-500/60">
                    <option value="claude-code">Claude Code</option>
                    <option value="cursor">Cursor</option>
                    <option value="windsurf">Windsurf</option>
                    <option value="universal">通用</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">范围</label>
                  <select value={scope} onChange={(e) => setScope(e.target.value as 'global' | 'project')} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-indigo-500/60">
                    <option value="global">全局</option>
                    <option value="project">项目级</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">项目路径</label>
                  <input
                    disabled={scope !== 'project'}
                    value={projectPath}
                    onChange={(e) => setProjectPath(e.target.value)}
                    placeholder="/path/to/project"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-500/60 disabled:opacity-50"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                检测规则：查找包含 <code className="text-slate-400">SKILL.md</code> 的目录，包括 <code className="text-slate-400">.claude/skills/</code>、<code className="text-slate-400">skills/</code>、根目录子文件夹等位置。
              </p>
            </div>
          )}

          {phase === 'preview' && preview && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                <div className="flex items-center gap-2 text-sm text-slate-200">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-slate-400"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
                  <span className="font-medium">{preview.owner}/{preview.repo}</span>
                  <span className="text-xs text-slate-500">@{preview.ref}</span>
                  <span className="ml-auto font-mono text-[10px] text-slate-600">{preview.commit.slice(0, 8)}</span>
                </div>
              </div>

              {preview.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0"><path d="m10.29 3.86-7.51 13a2 2 0 0 0 1.73 3h15a2 2 0 0 0 1.73-3l-7.52-13a2 2 0 0 0-3.46 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  <span>{w}</span>
                </div>
              ))}

              {preview.skills.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  未检测到 Skill 目录。
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-medium text-slate-400">检测到 {preview.skills.length} 个 Skill — 选择要导入的：</div>
                  {preview.skills.map((skill) => (
                    <label
                      key={skill.name}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-all ${selected.has(skill.name) ? 'border-indigo-500/40 bg-indigo-500/5' : 'border-slate-800 bg-slate-950/30 opacity-60'}`}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(skill.name)}
                        onChange={() => toggle(skill.name)}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-100">{skill.name}</span>
                          {skill.hasSkillMd && <span className="rounded bg-green-500/15 px-1.5 py-0.5 text-[10px] text-green-300">SKILL.md</span>}
                        </div>
                        {skill.description && <div className="mt-0.5 text-xs text-slate-400">{skill.description}</div>}
                        <div className="mt-1 text-[10px] text-slate-500">
                          {skill.files.length} 文件 · {skill.subdir || '(root)'}
                        </div>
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
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-green-400"><polyline points="20 6 9 17 4 12" /></svg>
              </div>
              <h3 className="text-base font-semibold text-slate-100">导入完成</h3>
              <p className="mt-1 text-sm text-slate-400">
                已导入 {result.imported.length} 个 Skill: {result.imported.join(', ')}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-4">
          {phase === 'input' && (
            <>
              <button onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700">取消</button>
              <button onClick={runPreview} disabled={busy || !url.trim()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
                {busy && <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {busy ? '分析中...' : '预览'}
              </button>
            </>
          )}
          {phase === 'preview' && (
            <>
              <button onClick={() => { setPhase('input'); setPreview(null) }} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700">返回</button>
              <button onClick={runApply} disabled={busy || selected.size === 0} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50">
                {busy && <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {busy ? '导入中...' : `导入 ${selected.size} 个 Skill`}
              </button>
            </>
          )}
          {phase === 'done' && (
            <button onClick={onImported} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500">完成并刷新</button>
          )}
        </div>
      </div>
    </div>
  )
}
