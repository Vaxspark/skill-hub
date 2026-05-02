import { useEffect } from 'react'

interface Props {
  open: boolean
  onClose: () => void
  stats: { total: number; global: number; project: number }
  conflictCount: number
}

const VERSION = '0.3.0'

export function AboutModal({ open, onClose, stats, conflictCount }: Props) {
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-all flex items-center justify-center"
          aria-label="关闭"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {/* Logo + title */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-20 h-20 rounded-2xl bg-indigo-500 flex items-center justify-center text-white font-bold text-3xl shadow-lg shadow-indigo-500/30 mb-4">
            S
          </div>
          <h2 className="text-xl font-bold text-slate-100 mb-1">Skill Hub</h2>
          <div className="text-xs text-slate-500 mb-3">v{VERSION}</div>
          <p className="text-sm text-slate-400 leading-relaxed max-w-xs">
            Claude Agent Skill & MCP 可视化管理器
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-2 mb-6">
          <StatCell label="管理中" value={stats.total} />
          <StatCell label="全局" value={stats.global} />
          <StatCell label="项目级" value={stats.project} />
          <StatCell label="冲突" value={conflictCount} warn={conflictCount > 0} />
        </div>

        <p className="text-[10px] text-slate-600 text-center mt-4">
          MIT License · 开源免费 · 欢迎 PR
        </p>
      </div>
    </div>
  )
}

function StatCell({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div
      className={`p-2.5 rounded-lg border text-center ${
        warn ? 'bg-amber-500/10 border-amber-500/30' : 'bg-slate-800/50 border-slate-800'
      }`}
    >
      <div className={`text-lg font-bold tabular-nums ${warn ? 'text-amber-300' : 'text-slate-200'}`}>
        {value}
      </div>
      <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
    </div>
  )
}
