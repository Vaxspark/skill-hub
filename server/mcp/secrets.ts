import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { McpSecretFinding, McpServer, McpTransport } from './types.js'

interface SecretIndex {
  schemaVersion: 1
  secrets: Record<string, { configured: boolean; updatedAt?: string; description?: string }>
}

export function getMcpSecretsPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'mcp', 'secrets.json')
}

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function saveSecretIndex(index: SecretIndex): Promise<void> {
  const filePath = getMcpSecretsPath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(index, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 })
  try {
    await fs.chmod(filePath, 0o600)
  } catch {}
}

export async function loadSecretIndex(): Promise<SecretIndex> {
  const filePath = getMcpSecretsPath()
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return { schemaVersion: 1, secrets: {} }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && parsed.secrets && typeof parsed.secrets === 'object') {
      return { schemaVersion: 1, secrets: parsed.secrets }
    }
  } catch (err: any) {
    if (err?.code !== 'ENOENT') throw err
  }
  const index: SecretIndex = { schemaVersion: 1, secrets: {} }
  await saveSecretIndex(index)
  return index
}

export async function listMcpSecretPublic() {
  const index = await loadSecretIndex()
  return Object.entries(index.secrets).map(([name, meta]) => ({
    name,
    configured: Boolean(meta.configured),
    updatedAt: meta.updatedAt,
    description: meta.description,
  }))
}

export async function configuredSecretNames(): Promise<Set<string>> {
  const index = await loadSecretIndex()
  return new Set(
    Object.entries(index.secrets)
      .filter(([, meta]) => meta.configured)
      .map(([name]) => name),
  )
}

const SECRET_REF_RE = /\$\{secret:([A-Za-z0-9_.-]+)\}/g
const ENV_REF_RE = /\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g
const TOKEN_RES = [
  /\bsk-(?!ant-)[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  /\bghp_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
]

function preview(value: string): string {
  if (value.length <= 16) return value
  return value.slice(0, 8) + '...' + value.slice(-4)
}

function scanValue(field: string, value: string, secretNames: Set<string>): McpSecretFinding[] {
  const findings: McpSecretFinding[] = []

  SECRET_REF_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = SECRET_REF_RE.exec(value)) !== null) {
    const name = match[1]
    const missing = !secretNames.has(name)
    findings.push({
      field,
      kind: missing ? 'missing-secret' : 'secret-ref',
      name,
      severity: missing ? 'error' : 'info',
      message: missing ? `Missing secret ${name}` : `Uses secret ${name}`,
    })
  }

  ENV_REF_RE.lastIndex = 0
  while ((match = ENV_REF_RE.exec(value)) !== null) {
    const name = match[1]
    findings.push({
      field,
      kind: 'env-ref',
      name,
      severity: process.env[name] ? 'info' : 'warning',
      message: process.env[name] ? `Uses env ${name}` : `Env ${name} is not set`,
    })
  }

  if (!value.includes('${secret:') && !value.includes('${env:')) {
    for (const re of TOKEN_RES) {
      re.lastIndex = 0
      if (re.test(value)) {
        findings.push({
          field,
          kind: 'inline-secret-risk',
          valuePreview: preview(value),
          severity: 'error',
          message: 'Possible inline secret',
        })
        break
      }
    }
  }

  return findings
}

export function scanTransportSecrets(
  transport: McpTransport,
  secretNames: Set<string>,
): McpSecretFinding[] {
  const findings: McpSecretFinding[] = []
  if (transport.type === 'stdio') {
    transport.args?.forEach((arg, index) => findings.push(...scanValue(`args[${index}]`, arg, secretNames)))
    for (const [key, value] of Object.entries(transport.env || {})) {
      findings.push(...scanValue(`env.${key}`, value, secretNames))
    }
  } else {
    findings.push(...scanValue('url', transport.url, secretNames))
    for (const [key, value] of Object.entries(transport.headers || {})) {
      findings.push(...scanValue(`headers.${key}`, value, secretNames))
    }
  }
  return findings
}

export async function scanMcpServerSecrets(server: McpServer): Promise<McpSecretFinding[]> {
  return scanTransportSecrets(server.transport, await configuredSecretNames())
}

export async function scanMcpSecrets(servers: McpServer[]) {
  const secretNames = await configuredSecretNames()
  return servers.flatMap((server) =>
    scanTransportSecrets(server.transport, secretNames).map((finding) => ({
      serverId: server.id,
      serverName: server.name,
      ...finding,
    })),
  )
}
