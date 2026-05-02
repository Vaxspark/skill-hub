/**
 * Deploy and undeploy skills to/from IDE targets.
 *
 * Global deployments use symlink (junction on Windows fallback to copy).
 * Project deployments use copy.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { ManagedSkill, SkillDeployment, ServiceResult } from './types.js'
import { getSkillTarget } from './targets.js'
import { getManagedSkill, upsertManagedSkill } from './registry.js'

// ─── Deploy ──────────────────────────────────────────────────────────────────

interface DeployInput {
  skillId: string
  agent: string
  scope: 'global' | 'project'
  projectPath?: string
  mode?: 'auto' | 'copy' | 'symlink'
  overwrite?: boolean
}

interface DeployResult {
  deployment: SkillDeployment
  action: 'created' | 'updated' | 'already-exists'
}

export async function deploySkill(input: DeployInput): Promise<ServiceResult<DeployResult>> {
  try {
    const skill = await getManagedSkill(input.skillId)
    if (!skill) return { ok: false, error: `Skill not found: ${input.skillId}` }

    const target = getSkillTarget(input.agent)
    if (!target) return { ok: false, error: `Unknown agent target: ${input.agent}` }

    // Validate scope
    if (input.scope === 'global' && !target.supportsGlobal) {
      return { ok: false, error: `${target.displayName} does not support global deployment` }
    }
    if (input.scope === 'project') {
      if (!target.supportsProject) return { ok: false, error: `${target.displayName} does not support project deployment` }
      if (!input.projectPath) return { ok: false, error: 'projectPath required for project deployment' }
    }

    // Compute target directory
    const rootDir = input.scope === 'global' ? os.homedir() : input.projectPath!
    const skillsDir = path.join(rootDir, target.skillsDir)
    const deployedPath = path.join(skillsDir, skill.name)

    // Check if target exists
    let targetExists = false
    try {
      await fs.lstat(deployedPath)
      targetExists = true
    } catch {}

    if (targetExists && !input.overwrite) {
      // Check if it's already our deployment
      const existingDep = findDeployment(skill, input.agent, input.scope, input.projectPath)
      if (existingDep && existingDep.deployedPath === deployedPath) {
        return { ok: true, data: { deployment: existingDep, action: 'already-exists' } }
      }
      return { ok: false, error: `Target path already exists: ${deployedPath}. Use overwrite=true to replace.` }
    }

    // Remove existing target if overwriting
    if (targetExists) {
      await fs.rm(deployedPath, { recursive: true, force: true })
    }

    // Ensure parent directory exists
    await fs.mkdir(skillsDir, { recursive: true })

    // Determine deployment mode
    const mode = resolveMode(input.mode || 'auto', input.scope)
    let actualMode: 'symlink' | 'junction' | 'copy' = mode === 'symlink' ? 'symlink' : 'copy'

    if (mode === 'symlink') {
      try {
        if (process.platform === 'win32') {
          // Windows: try junction first (doesn't need admin privileges)
          await fs.symlink(skill.path, deployedPath, 'junction')
          actualMode = 'junction'
        } else {
          await fs.symlink(skill.path, deployedPath)
          actualMode = 'symlink'
        }
      } catch {
        // Fallback to copy
        await copyDir(skill.path, deployedPath)
        actualMode = 'copy'
      }
    } else {
      await copyDir(skill.path, deployedPath)
      actualMode = 'copy'
    }

    // Record deployment
    const deployment: SkillDeployment = {
      agent: input.agent,
      scope: input.scope,
      root: input.scope === 'global' ? '~' : input.projectPath!,
      projectPath: input.projectPath,
      deployedPath,
      deployedAt: new Date().toISOString(),
      mode: actualMode,
      enabled: true,
    }

    if (!skill.deployments[input.agent]) {
      skill.deployments[input.agent] = []
    }

    // Remove old deployment for same scope/project, add new one
    skill.deployments[input.agent] = skill.deployments[input.agent].filter(
      (d) => !(d.scope === input.scope && (d.projectPath || '') === (input.projectPath || '')),
    )
    skill.deployments[input.agent].push(deployment)
    skill.updatedAt = new Date().toISOString()
    await upsertManagedSkill(skill)

    return { ok: true, data: { deployment, action: targetExists ? 'updated' : 'created' } }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Deploy failed' }
  }
}

// ─── Undeploy ────────────────────────────────────────────────────────────────

interface UndeployInput {
  skillId: string
  agent: string
  scope: 'global' | 'project'
  projectPath?: string
}

export async function undeploySkill(input: UndeployInput): Promise<ServiceResult<{ changed: boolean }>> {
  try {
    const skill = await getManagedSkill(input.skillId)
    if (!skill) return { ok: false, error: `Skill not found: ${input.skillId}` }

    const target = getSkillTarget(input.agent)
    if (!target) return { ok: false, error: `Unknown agent target: ${input.agent}` }

    // Compute expected paths
    const rootDir = input.scope === 'global' ? os.homedir() : (input.projectPath || '')
    const skillsDir = path.join(rootDir, target.skillsDir)
    const pathByName = path.join(skillsDir, skill.name)
    const pathById = path.join(skillsDir, skill.id)

    // Remove deployed directory (check both name and id paths)
    let changed = false
    for (const p of [pathByName, pathById]) {
      try {
        const st = await fs.lstat(p)
        if (st.isSymbolicLink() || st.isDirectory()) {
          if (st.isSymbolicLink()) {
            await fs.unlink(p)
          } else {
            await fs.rm(p, { recursive: true, force: true })
          }
          changed = true
        }
      } catch { /* path doesn't exist - ok */ }
    }

    // Also check deployment record for a custom path
    const dep = findDeployment(skill, input.agent, input.scope, input.projectPath)
    if (dep && dep.deployedPath !== pathByName && dep.deployedPath !== pathById) {
      try {
        const st = await fs.lstat(dep.deployedPath)
        if (st.isSymbolicLink()) await fs.unlink(dep.deployedPath)
        else await fs.rm(dep.deployedPath, { recursive: true, force: true })
        changed = true
      } catch {}
    }

    // Update registry
    if (skill.deployments[input.agent]) {
      skill.deployments[input.agent] = skill.deployments[input.agent].filter(
        (d) => !(d.scope === input.scope && (d.projectPath || '') === (input.projectPath || '')),
      )
      if (skill.deployments[input.agent].length === 0) {
        delete skill.deployments[input.agent]
      }
    }
    skill.updatedAt = new Date().toISOString()
    await upsertManagedSkill(skill)

    return { ok: true, data: { changed } }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Undeploy failed' }
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function findDeployment(
  skill: ManagedSkill,
  agent: string,
  scope: string,
  projectPath?: string,
): SkillDeployment | undefined {
  const agentDeps = skill.deployments[agent]
  if (!agentDeps) return undefined
  return agentDeps.find(
    (d) => d.scope === scope && (d.projectPath || '') === (projectPath || ''),
  )
}

function resolveMode(mode: 'auto' | 'copy' | 'symlink', scope: 'global' | 'project'): 'symlink' | 'copy' {
  if (mode === 'copy') return 'copy'
  if (mode === 'symlink') return 'symlink'
  // Auto: global -> symlink, project -> copy
  return scope === 'global' ? 'symlink' : 'copy'
}

async function copyDir(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true })
  const entries = await fs.readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isSymbolicLink()) {
      const target = await fs.readlink(s)
      try { await fs.symlink(target, d) } catch {}
    } else if (entry.isDirectory()) {
      await copyDir(s, d)
    } else if (entry.isFile()) {
      await fs.copyFile(s, d)
    }
  }
}
