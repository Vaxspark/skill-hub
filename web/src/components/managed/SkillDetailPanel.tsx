import { useState } from 'react'
import type { ManagedSkill, SkillHealth } from '../../hooks/useManagedSkills'

interface Props {
  skill: ManagedSkill
  onClose: () => void
  onCheckHealth: (id: string) => Promise<any>
  onDeploy: (agent: string, scope: 'global' | 'project', projectPath?: string) => void
  onUndeploy: (agent: string, scope: 'global' | 'project', projectPath?: string) => void
}

export function SkillDetailPanel({ skill, onClose, onCheckHealth, onDeploy, onUndeploy }: Props) {
  const [health, setHealth] = useState<SkillHealth | null>(skill.health || null)
  const [checkingHealth, setCheckingHealth] = useState(false)

  const handleCheckHealth = async () => {
    setCheckingHealth(true)
    const result = await onCheckHealth(skill.id)
    if (result.ok) setHealth(result.health)
    setCheckingHealth(false)
  }

  const deployments = Object.entries(skill.deployments).flatMap(([agentId, deps]) =>
    deps.map((dep) => ({ agentId, ...dep })),
  )

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-lg w-[600px] max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-slate-200">{skill.name}</h3>
            <button onClick={onClose} className="text-slate-500 hover:text-slate-300 text-lg">&times;</button>
          </div>
          {skill.description && <p className="text-xs text-slate-400 mt-1">{skill.description}</p>}
          <div className="flex gap-2 mt-2">
            <span className="text-[10px] px-1.5 py-0.5 bg-slate-800 rounded text-slate-400">{skill.id}</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded ${
              skill.source.type === 'github' ? 'bg-purple-900/40 text-purple-300' : 'bg-blue-900/40 text-blue-300'
            }`}>{skill.source.type}</span>
          </div>
        </div>

        {/* Source */}
        <div className="p-4 border-b border-slate-800">
          <h4 className="text-xs font-medium text-slate-400 mb-2">Source</h4>
          <div className="text-xs text-slate-300 space-y-1">
            {skill.source.type === 'github' && (
              <>
                <p>Repository: <a href={skill.source.url} target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline">{skill.source.owner}/{skill.source.repo}</a></p>
                {skill.source.subdir && <p>Subdirectory: {skill.source.subdir}</p>}
                {skill.source.ref && <p>Branch: {skill.source.ref}</p>}
                {skill.source.commit && <p>Commit: <span className="font-mono text-[10px]">{skill.source.commit?.slice(0, 12)}</span></p>}
              </>
            )}
            {skill.source.type === 'local' && <p>Path: {skill.source.path}</p>}
            <p>Managed at: <span className="text-[10px] text-slate-500 font-mono">{skill.path}</span></p>
          </div>
        </div>

        {/* Deployments */}
        <div className="p-4 border-b border-slate-800">
          <h4 className="text-xs font-medium text-slate-400 mb-2">Deployments ({deployments.length})</h4>
          {deployments.length === 0 && <p className="text-xs text-slate-600">Not deployed</p>}
          {deployments.map((dep, i) => (
            <div key={i} className="flex items-center justify-between bg-slate-800/50 rounded px-2 py-1.5 mb-1 text-xs">
              <div>
                <span className="text-slate-200">{dep.agentId}</span>
                <span className="text-slate-500 mx-1">/</span>
                <span className="text-slate-400">{dep.scope}</span>
                <span className="text-slate-600 text-[10px] ml-2">{dep.mode}</span>
                <div className="text-[10px] text-slate-600 truncate max-w-[300px]">{dep.deployedPath}</div>
              </div>
              <button
                onClick={() => onUndeploy(dep.agentId, dep.scope, dep.projectPath)}
                className="text-red-400 hover:text-red-300 text-[10px]"
              >
                Undeploy
              </button>
            </div>
          ))}
        </div>

        {/* Health */}
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-medium text-slate-400">Health</h4>
            <button
              onClick={handleCheckHealth}
              disabled={checkingHealth}
              className="px-2 py-0.5 text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
            >
              {checkingHealth ? 'Checking...' : 'Check'}
            </button>
          </div>
          {health ? (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className={`w-2 h-2 rounded-full ${
                  health.level === 'green' ? 'bg-emerald-400' :
                  health.level === 'yellow' ? 'bg-yellow-400' : 'bg-red-400'
                }`} />
                <span className="text-xs text-slate-300">Score: {health.score}/100</span>
              </div>
              {health.issues.length > 0 && (
                <div className="space-y-1">
                  {health.issues.map((issue, i) => (
                    <div key={i} className={`text-[10px] px-2 py-1 rounded ${
                      issue.severity === 'error' ? 'bg-red-900/30 text-red-300' :
                      issue.severity === 'warning' ? 'bg-yellow-900/30 text-yellow-300' :
                      'bg-slate-800 text-slate-400'
                    }`}>
                      [{issue.code}] {issue.message}
                      {issue.suggestion && <span className="text-slate-500 ml-1">- {issue.suggestion}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-600">Not checked yet</p>
          )}
        </div>

        {/* Files */}
        <div className="p-4">
          <h4 className="text-xs font-medium text-slate-400 mb-2">Files ({Object.keys(skill.fileHashes).length})</h4>
          <div className="max-h-[200px] overflow-y-auto space-y-0.5">
            {Object.keys(skill.fileHashes).sort().map((file) => (
              <div key={file} className="text-[10px] text-slate-500 font-mono py-0.5">{file}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
