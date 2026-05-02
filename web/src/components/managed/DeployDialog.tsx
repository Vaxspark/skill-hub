import { useState } from 'react'
import type { ManagedSkill, SkillTarget, SkillDeployment } from '../../hooks/useManagedSkills'

interface Props {
  skill: ManagedSkill
  targets: SkillTarget[]
  onDeploy: (skillId: string, agent: string, scope: 'global' | 'project', projectPath?: string) => void
  onUndeploy: (skillId: string, agent: string, scope: 'global' | 'project', projectPath?: string) => void
  onClose: () => void
}

export function DeployDialog({ skill, targets, onDeploy, onUndeploy, onClose }: Props) {
  const [selectedAgent, setSelectedAgent] = useState(targets[0]?.id || '')
  const [scope, setScope] = useState<'global' | 'project'>('global')
  const [projectPath, setProjectPath] = useState('')

  const target = targets.find((t) => t.id === selectedAgent)

  const existingDeps: { agent: string; dep: SkillDeployment }[] = []
  for (const [agent, deps] of Object.entries(skill.deployments)) {
    for (const dep of deps) {
      existingDeps.push({ agent, dep })
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-lg w-[500px] max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-800">
          <h3 className="text-sm font-medium text-slate-200">Deploy: {skill.name}</h3>
          <p className="text-xs text-slate-500 mt-1">{skill.id}</p>
        </div>

        {/* Existing deployments */}
        {existingDeps.length > 0 && (
          <div className="p-4 border-b border-slate-800">
            <h4 className="text-xs font-medium text-slate-400 mb-2">Current Deployments</h4>
            <div className="space-y-1">
              {existingDeps.map(({ agent, dep }, i) => (
                <div key={i} className="flex items-center justify-between bg-slate-800/50 rounded px-2 py-1.5 text-xs">
                  <div>
                    <span className="text-slate-200">{agent}</span>
                    <span className="text-slate-500 mx-1">/</span>
                    <span className="text-slate-400">{dep.scope}</span>
                    <span className="text-slate-600 ml-2 text-[10px]">{dep.mode}</span>
                  </div>
                  <button
                    onClick={() => onUndeploy(skill.id, agent, dep.scope, dep.projectPath)}
                    className="text-red-400 hover:text-red-300 text-[10px]"
                  >
                    Undeploy
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* New deployment */}
        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Target IDE</label>
            <select
              value={selectedAgent}
              onChange={(e) => {
                setSelectedAgent(e.target.value)
                const t = targets.find((tt) => tt.id === e.target.value)
                if (t) setScope(t.defaultScope)
              }}
              className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>{t.displayName}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Scope</label>
            <div className="flex gap-2">
              {target?.supportsGlobal && (
                <button
                  onClick={() => setScope('global')}
                  className={`px-3 py-1 text-xs rounded ${scope === 'global' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}`}
                >
                  Global
                </button>
              )}
              {target?.supportsProject && (
                <button
                  onClick={() => setScope('project')}
                  className={`px-3 py-1 text-xs rounded ${scope === 'project' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}`}
                >
                  Project
                </button>
              )}
            </div>
          </div>

          {scope === 'project' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Project Path</label>
              <input
                type="text"
                value={projectPath}
                onChange={(e) => setProjectPath(e.target.value)}
                placeholder="e.g. C:\Users\me\project or /home/me/project"
                className="w-full px-2 py-1.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-200 placeholder-slate-600"
              />
            </div>
          )}

          <div className="text-[10px] text-slate-500">
            {scope === 'global'
              ? `Will deploy to ~/${target?.skillsDir || '?'}/${skill.name} via symlink/junction`
              : `Will deploy to ${projectPath || '<project>'}/${target?.skillsDir || '?'}/${skill.name} via copy`}
          </div>
        </div>

        <div className="p-4 border-t border-slate-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200">
            Cancel
          </button>
          <button
            onClick={() => onDeploy(skill.id, selectedAgent, scope, scope === 'project' ? projectPath : undefined)}
            disabled={scope === 'project' && !projectPath}
            className="px-4 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded disabled:opacity-50"
          >
            Deploy
          </button>
        </div>
      </div>
    </div>
  )
}
