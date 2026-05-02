/**
 * Capability Group Store.
 *
 * Persisted at ~/.config/skill-hub/groups.json
 * Groups bundle skills + MCPs together for unified deploy/retract.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import type { CapabilityGroup, GroupStoreFile, ResourceType } from './types.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

function getGroupsPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'groups.json')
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

export async function loadGroups(): Promise<GroupStoreFile> {
  try {
    const raw = stripBom(await fs.readFile(getGroupsPath(), 'utf-8')).trim()
    if (!raw) return { version: 1, groups: [] }
    const parsed = JSON.parse(raw)
    if (parsed && Array.isArray(parsed.groups)) {
      return { version: 1, groups: parsed.groups }
    }
    return { version: 1, groups: [] }
  } catch {
    return { version: 1, groups: [] }
  }
}

export async function saveGroups(store: GroupStoreFile): Promise<void> {
  await atomicWrite(getGroupsPath(), { version: 1, groups: store.groups })
}

export async function listGroups(): Promise<CapabilityGroup[]> {
  const store = await loadGroups()
  return store.groups
}

export async function getGroup(id: string): Promise<CapabilityGroup | undefined> {
  const store = await loadGroups()
  return store.groups.find((g) => g.id === id)
}

export async function upsertGroup(group: CapabilityGroup): Promise<CapabilityGroup> {
  const store = await loadGroups()
  const idx = store.groups.findIndex((g) => g.id === group.id)
  if (idx >= 0) {
    store.groups[idx] = group
  } else {
    store.groups.push(group)
  }
  await saveGroups(store)
  return group
}

export async function removeGroup(id: string): Promise<CapabilityGroup | undefined> {
  const store = await loadGroups()
  const idx = store.groups.findIndex((g) => g.id === id)
  if (idx < 0) return undefined
  const [removed] = store.groups.splice(idx, 1)
  await saveGroups(store)
  return removed
}

export async function addResourceToGroup(
  groupId: string,
  resourceId: string,
  type: ResourceType,
): Promise<CapabilityGroup | undefined> {
  const store = await loadGroups()
  const group = store.groups.find((g) => g.id === groupId)
  if (!group) return undefined

  const exists = group.resources.find((r) => r.resourceId === resourceId)
  if (!exists) {
    group.resources.push({ resourceId, type, enabled: true })
    group.updatedAt = new Date().toISOString()
    await saveGroups(store)
  }
  return group
}

export async function removeResourceFromGroup(
  groupId: string,
  resourceId: string,
): Promise<CapabilityGroup | undefined> {
  const store = await loadGroups()
  const group = store.groups.find((g) => g.id === groupId)
  if (!group) return undefined

  const before = group.resources.length
  group.resources = group.resources.filter((r) => r.resourceId !== resourceId)
  if (group.resources.length !== before) {
    group.updatedAt = new Date().toISOString()
    await saveGroups(store)
  }
  return group
}

export function createGroup(input: {
  name: string
  description?: string
  tags?: string[]
  resourceIds?: Array<{ resourceId: string; type: ResourceType }>
}): CapabilityGroup {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    name: input.name,
    description: input.description,
    tags: input.tags,
    resources: (input.resourceIds || []).map((r) => ({
      resourceId: r.resourceId,
      type: r.type,
      enabled: true,
    })),
    createdAt: now,
    updatedAt: now,
  }
}
