/**
 * Unified Resource API Routes.
 *
 * GET /api/resources         — returns all resources (skills + MCPs, merged)
 * GET /api/resources/:id     — returns a single resource by id
 * GET /api/resources/stats   — returns aggregate stats
 */
import type { FastifyInstance } from 'fastify'
import { scanResources } from '../resources/scanner.js'
import { getResource } from '../resources/registry.js'
import { getDeploymentsForResource } from '../resources/deployments.js'
import type { ResourceType } from '../resources/types.js'

export async function resourceRoutes(app: FastifyInstance) {
  // GET /api/resources — unified view of all resources
  app.get('/api/resources', async (req) => {
    const query = req.query as { type?: string; managed?: string; agent?: string; q?: string }

    const options = {
      includeSkills: !query.type || query.type === 'skill',
      includeMcps: !query.type || query.type === 'mcp',
    }

    const result = await scanResources(options)

    let resources = result.resources

    // Filter by managed status
    if (query.managed === 'true') {
      resources = resources.filter((r) => r.managed)
    } else if (query.managed === 'false') {
      resources = resources.filter((r) => !r.managed)
    }

    // Filter by agent
    if (query.agent) {
      const agent = query.agent.toLowerCase()
      resources = resources.filter((r) =>
        r.discoveredLocations?.some((l) => l.agent === agent),
      )
    }

    // Text search
    if (query.q) {
      const q = query.q.toLowerCase()
      resources = resources.filter((r) =>
        r.name.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q) ||
        r.tags?.some((t) => t.toLowerCase().includes(q)) ||
        r.category?.toLowerCase().includes(q),
      )
    }

    return {
      resources,
      deployments: result.deployments,
      projects: result.projects,
      conflicts: result.conflicts,
      stats: result.stats,
    }
  })

  // GET /api/resources/stats — lightweight stats only
  app.get('/api/resources/stats', async () => {
    const result = await scanResources({ skipFullScan: false })
    return result.stats
  })

  // GET /api/resources/:id — single resource with deployments
  app.get('/api/resources/:id', async (req, reply) => {
    const { id } = req.params as { id: string }

    // Check registry first
    const registered = await getResource(id)
    if (registered) {
      const deployments = await getDeploymentsForResource(id)
      return { resource: registered, deployments }
    }

    // Fall back to scan to find scanned resources
    const result = await scanResources()
    const found = result.resources.find((r) => r.id === id)
    if (!found) {
      return reply.status(404).send({ error: 'Resource not found' })
    }
    const deployments = result.deployments.filter((d) => d.resourceId === id)
    return { resource: found, deployments }
  })
}
