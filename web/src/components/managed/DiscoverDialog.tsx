import type { DiscoveredSkill } from '../../hooks/useManagedSkills'

interface Props {
  discovered: DiscoveredSkill[]
  onImport: (d: DiscoveredSkill) => void
  onRefresh: () => void
  onClose: () => void
}

export function DiscoverDialog({ discovered, onImport, onRefresh, onClose }: Props) {
  const unmanaged = discovered.filter((d) => !d.alreadyManaged)
  const managed = discovered.filter((d) => d.alreadyManaged)

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-lg w-[600px] max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium text-slate-200">Discover Unmanaged Skills</h3>
            <p className="text-xs text-slate-500 mt-1">
              Found {discovered.length} skill(s) ({unmanaged.length} unmanaged, {managed.length} already managed)
            </p>
          </div>
          <button onClick={onRefresh} className="px-2 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 rounded">
            Refresh
          </button>
        </div>

        <div className="p-4 space-y-2">
          {unmanaged.length === 0 && (
            <p className="text-xs text-slate-500 text-center py-4">No unmanaged skills found. All detected skills are already in the registry.</p>
          )}

          {unmanaged.map((d, i) => (
            <div key={i} className="flex items-center justify-between bg-slate-800/50 rounded px-3 py-2">
              <div>
                <div className="text-xs font-medium text-slate-200">{d.name}</div>
                <div className="text-[10px] text-slate-500">
                  {d.agent && <span className="text-purple-400">{d.agent}</span>}
                  {d.scope && <span className="text-slate-600 mx-1">/ {d.scope}</span>}
                  {d.isSymlink && <span className="text-yellow-600 ml-1">(symlink)</span>}
                </div>
                <div className="text-[10px] text-slate-600 truncate max-w-[350px]">{d.path}</div>
              </div>
              <button
                onClick={() => onImport(d)}
                className="px-2 py-1 text-[10px] bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 rounded whitespace-nowrap"
              >
                Import
              </button>
            </div>
          ))}

          {managed.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-800">
              <h4 className="text-xs text-slate-500 mb-2">Already Managed ({managed.length})</h4>
              {managed.map((d, i) => (
                <div key={i} className="text-[10px] text-slate-600 py-0.5">
                  {d.name} - {d.path}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-800 flex justify-end">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200">
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
