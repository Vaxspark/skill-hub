/**
 * Legacy skill registry routes - thin compatibility layer.
 * The real implementation is now in managedSkills.ts (/api/managed-skills).
 * These routes forward to the new system for backward compat.
 */
import type { FastifyInstance } from 'fastify'
import { listManagedSkills, getManagedSkill } from '../skills/registry.js'
import { getGithubBaseUrl, getGithubApiUrl, testGithubConnectivity } from '../skills/githubProxy.js'
import { listProjects } from '../skills/projects.js'

export async function skillRegistryRoutes(app: FastifyInstance) {
  // Legacy endpoints that forward to the new system

  app.get('/api/skill-registry', async () => {
    const skills = await listManagedSkills()
    // Map to old format for frontend compat
    const entries = skills.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description || '',
      source: s.source,
      version: typeof s.version === 'string' ? 1 : s.version,
      fileHashes: s.fileHashes,
      deployments: flattenDeployments(s.deployments),
      disabled: s.disabled || false,
      createdAt: s.installedAt,
      updatedAt: s.updatedAt,
      availableUpdate: undefined,
    }))
    return { ok: true, entries }
  })

  app.get<{ Params: { id: string } }>('/api/skill-registry/:id', async (req, reply) => {
    const skill = await getManagedSkill(req.params.id)
    if (!skill) { reply.status(404); return { ok: false, error: 'Not found' } }
    return { ok: true, entry: skill }
  })

  // Projects compat
  app.get('/api/skill-projects', async () => {
    const projects = await listProjects()
    return { ok: true, projects }
  })

  // GitHub proxy status
  app.get('/api/github-proxy/status', async () => {
    const connectivity = await testGithubConnectivity()
    return { ok: true, baseUrl: getGithubBaseUrl(), apiUrl: getGithubApiUrl(), connectivity }
  })
}

function flattenDeployments(deps: Record<string, any[]>): any[] {
  const flat: any[] = []
  for (const agentDeps of Object.values(deps)) {
    if (Array.isArray(agentDeps)) flat.push(...agentDeps)
  }
  return flat
}
