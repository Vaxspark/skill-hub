/**
 * Unified Deployment Store.
 *
 * Persisted at ~/.config/skill-hub/deployments.json
 * Single source of truth for all resource deployment records.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import type { Deployment, DeploymentStoreFile, ResourceType } from './types.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

function getDeploymentsPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'deployments.json')
}

// ─── Atomic I/O ──────────────────────────────────────────────────────────────

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function atomicWrite(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const data = JSON.stringify(value, null, 2) + '\n'
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )
  await fs.writeFile(tmp, data, 'utf-8')
  try {
    await fs.rename(tmp, filePath)
  } catch {
    await fs.writeFile(filePath, data, 'utf-8')
    await fs.rm(tmp, { force: true }).catch(() => {})
  }
}

// ─── CRUD ────────────────────────────────────────────────────────────────────

export async function loadDeployments(): Promise<DeploymentStoreFile> {
  try {
    const raw = stripBom(await fs.readFile(getDeploymentsPath(), 'utf-8')).trim()
    if (!raw) return { version: 1, deployments: [] }
    const parsed = JSON.parse(raw)
    if (parsed && Array.isArray(parsed.deployments)) {
      return { version: 1, deployments: parsed.deployments }
    }
    return { version: 1, deployments: [] }
  } catch {
    return { version: 1, deployments: [] }
  }
}

export async function saveDeployments(store: DeploymentStoreFile): Promise<void> {
  await atomicWrite(getDeploymentsPath(), { version: 1, deployments: store.deployments })
}

export interface DeploymentFilter {
  resourceId?: string
  resourceType?: ResourceType
  agent?: string
  scope?: 'global' | 'project'
  projectPath?: string
  status?: Deployment['status']
  enabled?: boolean
}

export async function listDeployments(filter?: DeploymentFilter): Promise<Deployment[]> {
  const store = await loadDeployments()
  if (!filter) return store.deployments
  return store.deployments.filter((d) => {
    if (filter.resourceId && d.resourceId !== filter.resourceId) return false
    if (filter.resourceType && d.resourceType !== filter.resourceType) return false
    if (filter.agent && d.agent !== filter.agent) return false
    if (filter.scope && d.scope !== filter.scope) return false
    if (filter.projectPath && d.projectPath !== filter.projectPath) return false
    if (filter.status && d.status !== filter.status) return false
    if (filter.enabled !== undefined && d.enabled !== filter.enabled) return false
    return true
  })
}

export async function getDeploymentsForResource(resourceId: string): Promise<Deployment[]> {
  return listDeployments({ resourceId })
}

export function generateDeploymentId(): string {
  return crypto.randomUUID()
}

export async function upsertDeployment(deployment: Deployment): Promise<Deployment> {
  const store = await loadDeployments()
  const idx = store.deployments.findIndex((d) => d.id === deployment.id)
  if (idx >= 0) {
    store.deployments[idx] = deployment
  } else {
    store.deployments.push(deployment)
  }
  await saveDeployments(store)
  return deployment
}

export async function removeDeployment(id: string): Promise<Deployment | undefined> {
  const store = await loadDeployments()
  const idx = store.deployments.findIndex((d) => d.id === id)
  if (idx < 0) return undefined
  const [removed] = store.deployments.splice(idx, 1)
  await saveDeployments(store)
  return removed
}

export async function removeDeploymentsForResource(resourceId: string): Promise<Deployment[]> {
  const store = await loadDeployments()
  const removed: Deployment[] = []
  store.deployments = store.deployments.filter((d) => {
    if (d.resourceId === resourceId) {
      removed.push(d)
      return false
    }
    return true
  })
  if (removed.length > 0) {
    await saveDeployments(store)
  }
  return removed
}
