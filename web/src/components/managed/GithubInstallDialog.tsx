import { useState } from 'react'

interface Props {
  onInstall: (source: string) => void
  onClose: () => void
}

export function GithubInstallDialog({ onInstall, onClose }: Props) {
  const [source, setSource] = useState('')
  const [installing, setInstalling] = useState(false)

  const handleInstall = async () => {
    if (!source.trim()) return
    setInstalling(true)
    await onInstall(source.trim())
    setInstalling(false)
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-lg w-[500px]" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-800">
          <h3 className="text-sm font-medium text-slate-200">Install from GitHub</h3>
          <p className="text-xs text-slate-500 mt-1">Enter a GitHub repository URL or shorthand</p>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Source</label>
            <input
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="owner/repo, owner/repo//subdir, or GitHub URL"
              className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
              onKeyDown={(e) => e.key === 'Enter' && handleInstall()}
              autoFocus
            />
          </div>

          <div className="text-[10px] text-slate-500 space-y-1">
            <p>Supported formats:</p>
            <ul className="list-disc list-inside space-y-0.5 text-slate-600">
              <li>owner/repo</li>
              <li>owner/repo@branch</li>
              <li>owner/repo//subdir</li>
              <li>https://github.com/owner/repo</li>
              <li>https://github.com/owner/repo/tree/main/path/to/skill</li>
            </ul>
          </div>
        </div>

        <div className="p-4 border-t border-slate-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200">
            Cancel
          </button>
          <button
            onClick={handleInstall}
            disabled={!source.trim() || installing}
            className="px-4 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded disabled:opacity-50"
          >
            {installing ? 'Installing...' : 'Install'}
          </button>
        </div>
      </div>
    </div>
  )
}
