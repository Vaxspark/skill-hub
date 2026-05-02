/**
 * Unified Resource Registry.
 *
 * Persisted at ~/.config/skill-hub/resources.json
 * Stores managed resource metadata. Unmanaged/discovered resources
 * are merged at query time, not written here.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { Resource, ResourceRegistryFile, ResourceType, ResourceSource } from './types.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

function getConfigDir(): string {
  return path.join(os.homedir(), '.config', 'skill-hub')
}

export function getRegistryPath(): string {
  return path.join(getConfigDir(), 'resources.json')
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

export async function loadResourceRegistry(): Promise<ResourceRegistryFile> {
  try {
    const raw = stripBom(await fs.readFile(getRegistryPath(), 'utf-8')).trim()
    if (!raw) return { version: 1, resources: [] }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.resources)) {
      return { version: 1, resources: parsed.resources }
    }
    return { version: 1, resources: [] }
  } catch {
    return { version: 1, resources: [] }
  }
}

export async function saveResourceRegistry(reg: ResourceRegistryFile): Promise<void> {
  await atomicWrite(getRegistryPath(), { version: 1, resources: reg.resources })
}

export async function listResources(filter?: { type?: ResourceType }): Promise<Resource[]> {
  const reg = await loadResourceRegistry()
  if (!filter?.type) return reg.resources
  return reg.resources.filter((r) => r.type === filter.type)
}

export async function getResource(id: string): Promise<Resource | undefined> {
  const reg = await loadResourceRegistry()
  return reg.resources.find((r) => r.id === id)
}

export async function upsertResource(resource: Resource): Promise<Resource> {
  const reg = await loadResourceRegistry()
  const idx = reg.resources.findIndex((r) => r.id === resource.id)
  if (idx >= 0) {
    reg.resources[idx] = resource
  } else {
    reg.resources.push(resource)
  }
  await saveResourceRegistry(reg)
  return resource
}

export async function removeResource(id: string): Promise<Resource | undefined> {
  const reg = await loadResourceRegistry()
  const idx = reg.resources.findIndex((r) => r.id === id)
  if (idx < 0) return undefined
  const [removed] = reg.resources.splice(idx, 1)
  await saveResourceRegistry(reg)
  return removed
}

/**
 * Merge scanned/discovered resources with the registry.
 * Returns a unified list where managed resources take priority,
 * and unmanaged resources that match a managed one are merged
 * rather than duplicated.
 */
export function mergeScannedWithRegistry(
  registryResources: Resource[],
  scannedResources: Resource[],
): Resource[] {
  const merged = new Map<string, Resource>()

  // Registry resources are primary
  for (const r of registryResources) {
    merged.set(r.id, r)
  }

  // Merge scanned resources
  for (const scanned of scannedResources) {
    // Check for match by ID
    if (merged.has(scanned.id)) {
      const existing = merged.get(scanned.id)!
      // Add discovered locations from scanned to existing
      if (scanned.discoveredLocations?.length) {
        existing.discoveredLocations = [
          ...(existing.discoveredLocations || []),
          ...scanned.discoveredLocations,
        ]
      }
      continue
    }

    // Check for match by managedPath
    const matchByPath = Array.from(merged.values()).find((r) => {
      if (!r.managedPath || !scanned.managedPath) return false
      return normPath(r.managedPath) === normPath(scanned.managedPath)
    })
    if (matchByPath) {
      if (scanned.discoveredLocations?.length) {
        matchByPath.discoveredLocations = [
          ...(matchByPath.discoveredLocations || []),
          ...scanned.discoveredLocations,
        ]
      }
      continue
    }

    // Check for match by GitHub source
    if (scanned.source.type === 'github') {
      const matchBySource = Array.from(merged.values()).find((r) => {
        if (r.source.type !== 'github') return false
        const rs = r.source as { owner: string; repo: string; subdir?: string }
        const ss = scanned.source as { owner: string; repo: string; subdir?: string }
        return rs.owner === ss.owner && rs.repo === ss.repo && (rs.subdir || '') === (ss.subdir || '')
      })
      if (matchBySource) {
        if (scanned.discoveredLocations?.length) {
          matchBySource.discoveredLocations = [
            ...(matchBySource.discoveredLocations || []),
            ...scanned.discoveredLocations,
          ]
        }
        continue
      }
    }

    // Check name + realpath match for skills
    if (scanned.type === 'skill') {
      const matchByName = Array.from(merged.values()).find((r) => {
        if (r.type !== 'skill') return false
        return r.name.toLowerCase() === scanned.name.toLowerCase() &&
          r.managedPath && scanned.managedPath &&
          normPath(r.managedPath) === normPath(scanned.managedPath)
      })
      if (matchByName) continue
    }

    // MCP: name + fingerprint match
    if (scanned.type === 'mcp') {
      const matchByMcp = Array.from(merged.values()).find((r) => {
        if (r.type !== 'mcp') return false
        return r.name.toLowerCase() === scanned.name.toLowerCase()
      })
      if (matchByMcp) {
        if (scanned.discoveredLocations?.length) {
          matchByMcp.discoveredLocations = [
            ...(matchByMcp.discoveredLocations || []),
            ...scanned.discoveredLocations,
          ]
        }
        continue
      }
    }

    // No match - add as discovered
    merged.set(scanned.id, scanned)
  }

  return Array.from(merged.values())
}

function normPath(p: string): string {
  return path.resolve(p).toLowerCase()
}
