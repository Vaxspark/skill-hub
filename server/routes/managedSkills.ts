/**
 * Managed Skills API Routes
 *
 * Prefix: /api/managed-skills
 * Coexists with existing /api/skills (scanner-based).
 */
import type { FastifyInstance } from 'fastify'
import { listManagedSkills, getManagedSkill, removeManagedSkill } from '../skills/registry.js'
import { installSkillFromGithub } from '../skills/installGithub.js'
import { importLocalSkill } from '../skills/importLocal.js'
import { discoverUnmanagedSkills } from '../skills/discover.js'
import { deploySkill, undeploySkill } from '../skills/deploy.js'
import { updateSkill, syncGithubSkillGroup } from '../skills/update.js'
import { checkSkillHealth } from '../skills/skillHealth.js'
import { detectSkillConflicts } from '../skills/conflicts.js'
import { listSkillTargets } from '../skills/targets.js'
import { getGithubBaseUrl, testGithubConnectivity } from '../skills/githubProxy.js'
import { moveToTrash as moveToTrashFs, listTrash, restoreFromTrash, purgeOne, TrashConflictError, TrashNotFoundError } from '../trash/store.js'
import { createSnapshot, listSnapshots, restoreSnapshot, deleteSnapshot } from '../skills/snapshot.js'
import { invalidateCache } from './skills.js'

export async function managedSkillRoutes(app: FastifyInstance) {
  // ─── List & Get ────────────────────────────────────────────────────────────

  app.get('/api/managed-skills', async () => {
    const skills = await listManagedSkills()
    return { ok: true, skills, total: skills.length }
  })

  app.get<{ Params: { id: string } }>('/api/managed-skills/:id', async (req, reply) => {
    const skill = await getManagedSkill(req.params.id)
    if (!skill) { reply.status(404); return { ok: false, error: 'Not found' } }
    return { ok: true, skill }
  })

  // ─── Install from GitHub ───────────────────────────────────────────────────

  app.post<{
    Body: { source: string; name?: string; overwrite?: boolean }
  }>('/api/managed-skills/install/github', async (req, reply) => {
    const { source, name, overwrite } = req.body || {}
    if (!source) { reply.status(400); return { ok: false, error: 'source is required' } }
    const result = await installSkillFromGithub({ source, name, overwrite })
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Import Local ──────────────────────────────────────────────────────────

  app.post<{
    Body: { path: string; name?: string; copyToManagedDir?: boolean }
  }>('/api/managed-skills/import/local', async (req, reply) => {
    const { path: skillPath, name, copyToManagedDir } = req.body || {}
    if (!skillPath) { reply.status(400); return { ok: false, error: 'path is required' } }
    const result = await importLocalSkill({ path: skillPath, name, copyToManagedDir: copyToManagedDir ?? true })
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Discover Unmanaged ────────────────────────────────────────────────────

  app.post<{
    Body: { extraDirs?: string[]; projectDirs?: string[] }
  }>('/api/managed-skills/discover', async (req) => {
    const { extraDirs, projectDirs } = req.body || {}
    return await discoverUnmanagedSkills({ extraDirs, projectDirs })
  })

  // ─── Import Discovered ─────────────────────────────────────────────────────

  app.post<{
    Body: { path: string; name?: string; copyToManagedDir?: boolean }
  }>('/api/managed-skills/import/discovered', async (req, reply) => {
    const { path: skillPath, name, copyToManagedDir } = req.body || {}
    if (!skillPath) { reply.status(400); return { ok: false, error: 'path is required' } }
    const result = await importLocalSkill({ path: skillPath, name, copyToManagedDir: copyToManagedDir ?? false })
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Deploy ────────────────────────────────────────────────────────────────

  app.post<{
    Params: { id: string }
    Body: { agent: string; scope?: 'global' | 'project'; projectPath?: string; mode?: string; overwrite?: boolean }
  }>('/api/managed-skills/:id/deploy', async (req, reply) => {
    const { agent, scope, projectPath, mode, overwrite } = req.body || {}
    if (!agent) { reply.status(400); return { ok: false, error: 'agent is required' } }
    const result = await deploySkill({
      skillId: req.params.id,
      agent,
      scope: scope || 'global',
      projectPath,
      mode: (mode as any) || 'auto',
      overwrite,
    })
    if (result.ok) invalidateCache()
    return result
  })

  // Deploy preview
  app.post<{
    Params: { id: string }
    Body: { agent: string; scope?: 'global' | 'project'; projectPath?: string }
  }>('/api/managed-skills/:id/deploy/preview', async (req, reply) => {
    const { agent, scope, projectPath } = req.body || {}
    if (!agent) { reply.status(400); return { ok: false, error: 'agent is required' } }

    const skill = await getManagedSkill(req.params.id)
    if (!skill) { reply.status(404); return { ok: false, error: 'Not found' } }

    const target = (await import('../skills/targets.js')).getSkillTarget(agent)
    if (!target) return { ok: false, error: `Unknown agent: ${agent}` }

    const os = await import('os')
    const path = await import('path')
    const fs = await import('fs/promises')

    const resolvedScope = scope || 'global'
    const rootDir = resolvedScope === 'global' ? os.homedir() : (projectPath || '')
    const skillsDir = path.join(rootDir, target.skillsDir)
    const targetPath = path.join(skillsDir, skill.name)

    let existingStatus = 'empty'
    try {
      const st = await fs.lstat(targetPath)
      existingStatus = st.isSymbolicLink() ? 'symlink' : 'directory'
    } catch { /* doesn't exist */ }

    return {
      ok: true,
      preview: {
        skillId: skill.id,
        skillName: skill.name,
        target: agent,
        targetPath,
        existingPathStatus: existingStatus,
        action: existingStatus === 'empty' ? (resolvedScope === 'global' ? 'symlink' : 'copy') : 'overwrite',
        warnings: existingStatus !== 'empty' ? [`Target path already exists (${existingStatus})`] : [],
      },
    }
  })

  // ─── Undeploy ──────────────────────────────────────────────────────────────

  app.post<{
    Params: { id: string }
    Body: { agent: string; scope?: 'global' | 'project'; projectPath?: string }
  }>('/api/managed-skills/:id/undeploy', async (req, reply) => {
    const { agent, scope, projectPath } = req.body || {}
    if (!agent) { reply.status(400); return { ok: false, error: 'agent is required' } }
    const result = await undeploySkill({
      skillId: req.params.id,
      agent,
      scope: scope || 'global',
      projectPath,
    })
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Update ────────────────────────────────────────────────────────────────

  app.post<{
    Params: { id: string }
    Body: { autoRedeploy?: boolean }
  }>('/api/managed-skills/:id/update', async (req) => {
    const result = await updateSkill(req.params.id, req.body?.autoRedeploy)
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Sync GitHub Group ─────────────────────────────────────────────────────

  app.post<{
    Body: { owner: string; repo: string; ref?: string; autoInstallNew?: boolean }
  }>('/api/managed-skills/github-group/sync', async (req, reply) => {
    const { owner, repo, ref, autoInstallNew } = req.body || {}
    if (!owner || !repo) { reply.status(400); return { ok: false, error: 'owner and repo are required' } }
    const result = await syncGithubSkillGroup(owner, repo, ref, autoInstallNew)
    if (result.ok) invalidateCache()
    return result
  })

  // ─── Delete ────────────────────────────────────────────────────────────────

  app.delete<{
    Params: { id: string }
    Body?: { undeployAll?: boolean }
  }>('/api/managed-skills/:id', async (req, reply) => {
    const skill = await getManagedSkill(req.params.id)
    if (!skill) { reply.status(404); return { ok: false, error: 'Not found' } }

    const undeployAll = req.body?.undeployAll !== false

    // Undeploy all
    if (undeployAll) {
      for (const [agent, deps] of Object.entries(skill.deployments)) {
        for (const dep of deps) {
          await undeploySkill({ skillId: skill.id, agent, scope: dep.scope, projectPath: dep.projectPath }).catch(() => {})
        }
      }
    }

    // Move managed content to trash (only if it's in our managed dir)
    const { getManagedSkillsDir } = await import('../skills/registry.js')
    if (skill.path.startsWith(getManagedSkillsDir())) {
      try {
        await moveToTrashFs(skill.path, skill.name)
      } catch { /* path may not exist */ }
    }

    // Remove from registry
    await removeManagedSkill(skill.id)
    invalidateCache()
    return { ok: true }
  })

  // ─── Health ────────────────────────────────────────────────────────────────

  app.get<{ Params: { id: string } }>('/api/managed-skills/:id/health', async (req, reply) => {
    const skill = await getManagedSkill(req.params.id)
    if (!skill) { reply.status(404); return { ok: false, error: 'Not found' } }
    const health = await checkSkillHealth(skill)
    return { ok: true, health }
  })

  // ─── Conflicts ─────────────────────────────────────────────────────────────

  app.get('/api/managed-skills/conflicts', async () => {
    const conflicts = await detectSkillConflicts()
    return { ok: true, conflicts }
  })

  // ─── Targets ───────────────────────────────────────────────────────────────

  app.get('/api/managed-skills/targets', async () => {
    return { ok: true, targets: listSkillTargets() }
  })

  // ─── GitHub Proxy Status ───────────────────────────────────────────────────

  app.get('/api/managed-skills/github-status', async () => {
    const connectivity = await testGithubConnectivity()
    return { ok: true, baseUrl: getGithubBaseUrl(), connectivity }
  })

  // ─── Trash ──────────────────────────────────────────────────────────────────

  app.get('/api/managed-skills/trash', async () => {
    const items = await listTrash()
    return { ok: true, items }
  })

  app.post<{
    Params: { trashId: string }
    Querystring: { force?: string }
  }>('/api/managed-skills/trash/:trashId/restore', async (req, reply) => {
    const { trashId } = req.params
    const force = req.query.force === 'true' || req.query.force === '1'
    try {
      const meta = await restoreFromTrash(trashId, force)
      invalidateCache()
      return { ok: true, meta }
    } catch (err: any) {
      if (err instanceof TrashNotFoundError) {
        reply.status(404)
        return { ok: false, error: err.message }
      }
      if (err instanceof TrashConflictError) {
        reply.status(409)
        return { ok: false, error: err.message, hint: 'Use ?force=true to overwrite' }
      }
      reply.status(500)
      return { ok: false, error: err?.message || String(err) }
    }
  })

  app.delete<{ Params: { trashId: string } }>('/api/managed-skills/trash/:trashId', async (req, reply) => {
    const ok = await purgeOne(req.params.trashId)
    if (!ok) { reply.status(404); return { ok: false, error: 'Not found' } }
    return { ok: true }
  })

  // ─── Snapshots (Backup & Restore) ──────────────────────────────────────────

  app.get('/api/managed-skills/snapshots', async () => {
    const snapshots = await listSnapshots()
    return { ok: true, snapshots }
  })

  app.post<{
    Body?: { description?: string }
  }>('/api/managed-skills/snapshots', async (req) => {
    const snapshot = await createSnapshot(req.body?.description)
    return { ok: true, snapshot }
  })

  app.post<{
    Params: { snapshotId: string }
    Body?: { restoreDeployments?: boolean }
  }>('/api/managed-skills/snapshots/:snapshotId/restore', async (req, reply) => {
    const result = await restoreSnapshot(req.params.snapshotId, { restoreDeployments: req.body?.restoreDeployments })
    if (!result.ok) { reply.status(404) }
    invalidateCache()
    return result
  })

  app.delete<{ Params: { snapshotId: string } }>('/api/managed-skills/snapshots/:snapshotId', async (req, reply) => {
    const ok = await deleteSnapshot(req.params.snapshotId)
    if (!ok) { reply.status(404); return { ok: false, error: 'Not found' } }
    return { ok: true }
  })
}
