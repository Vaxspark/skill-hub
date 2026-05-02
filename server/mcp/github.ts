/**
 * GitHub-based MCP import: two-phase preview -> confirm flow.
 *
 * 1. `previewGithubMcp(owner, repo, ref?, subdir?)` downloads and analyzes
 *    the repo, returning a McpGithubPreview that describes detected servers,
 *    bundle files, auth requirements, and warnings — without writing anything.
 *
 * 2. `importGithubMcp(preview, selected?)` materialises the preview: writes
 *    servers to the registry, saves bundle files locally, replaces inline
 *    tokens with ${secret:NAME} references.
 */
import fs from 'fs/promises'
import { createWriteStream } from 'fs'
import path from 'path'
import os from 'os'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import { parseNativeTransport } from './adapters/jsonHelpers.js'
import { newMcpId } from './registry.js'
import type { McpServer, McpTransport, McpSecretFinding, McpSource } from './types.js'

// ─── Preview types ──────────────────────────────────────────────────────────

export interface PreviewServer {
  server: McpServer
  bundleSource: string | null
  keptFiles: string[]
  droppedFiles: string[]
  entrypoint: string | null
  detectedSecrets: Array<{ name: string; rawValue: string }>
  warnings: string[]
}

export interface McpGithubPreview {
  owner: string
  repo: string
  ref: string
  commit: string
  servers: PreviewServer[]
  warnings: string[]
}

export interface McpGithubImportResult {
  imported: string[]
  servers: McpServer[]
  bundlePaths: string[]
}

// ─── File filter ────────────────────────────────────────────────────────────

const DROP_DIRS = new Set([
  '.git', '.github', '.vscode', '.idea', 'docs', 'doc', 'tests', 'test',
  'examples', 'example', 'node_modules', '.venv', 'venv', '__pycache__',
  'dist', 'build', 'target', '.mypy_cache', '.pytest_cache', '.ruff_cache',
  'coverage', '.tox', 'egg-info',
])

const DROP_ROOT_FILES = new Set([
  'readme.md', 'readme.rst', 'readme.txt', 'readme', 'changelog.md',
  'changelog', 'contributing.md', 'contributing', 'license', 'license.md',
  'license.txt', 'agents.md', 'claude.md', '.gitignore', '.gitattributes',
  '.editorconfig', '.pre-commit-config.yaml', 'makefile', 'dockerfile',
  'docker-compose.yml', 'docker-compose.yaml', '.dockerignore',
  'jenkinsfile', '.travis.yml', 'tox.ini', 'mypy.ini', '.flake8',
  '.eslintrc', '.eslintrc.json', '.prettierrc', 'tsconfig.json',
  'jest.config.js', 'jest.config.ts', 'babel.config.js',
  'webpack.config.js', 'rollup.config.js', 'vite.config.ts', 'vitest.config.ts',
])

const KEEP_DEP_FILES = new Set([
  'requirements.txt', 'requirements-dev.txt', 'requirements-test.txt',
  'pyproject.toml', 'setup.py', 'setup.cfg', 'uv.lock', 'poetry.lock',
  'package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', '.env.example',
])

const KEEP_EXTENSIONS = new Set([
  'py', 'js', 'ts', 'mjs', 'cjs', 'jsx', 'tsx', 'json', 'toml', 'yaml', 'yml',
  'cfg', 'ini', 'sh', 'bat', 'ps1', 'sql', 'graphql', 'gql',
])

const KEEP_DATA_DIRS = new Set([
  'data', 'templates', 'assets', 'config', 'configs', 'schemas', 'schema',
  'prompts', 'migrations', 'static', 'public', 'resources', 'src', 'lib',
  'utils', 'helpers', 'core', 'models', 'api', 'services', 'middleware',
  'routes', 'handlers', 'plugins', 'tools',
])

function shouldKeepFile(rel: string): boolean {
  const parts = rel.split('/')
  if (parts.length === 0) return false

  for (const part of parts.slice(0, -1)) {
    const lower = part.toLowerCase()
    if (DROP_DIRS.has(lower) || lower.endsWith('.egg-info')) return false
  }

  const filename = parts[parts.length - 1]
  const lower = filename.toLowerCase()

  if (KEEP_DEP_FILES.has(lower)) return true
  if (lower.startsWith('requirements') && lower.endsWith('.txt')) return true
  if (parts.length === 1 && DROP_ROOT_FILES.has(lower)) return false

  if (parts.length > 1) {
    const firstDir = parts[0].toLowerCase()
    if (KEEP_DATA_DIRS.has(firstDir)) return true
  }

  const ext = lower.split('.').pop() || ''
  if (KEEP_EXTENSIONS.has(ext)) return true
  if (lower === '__init__.py') return true

  return false
}

// ─── Runtime detection ──────────────────────────────────────────────────────

type McpRuntime = 'python' | 'node' | 'other'

async function hasFile(dir: string, name: string): Promise<boolean> {
  try {
    const st = await fs.stat(path.join(dir, name))
    return st.isFile()
  } catch { return false }
}

async function hasExtension(dir: string, ext: string): Promise<boolean> {
  try {
    const entries = await fs.readdir(dir)
    return entries.some(e => e.endsWith(`.${ext}`))
  } catch { return false }
}

async function detectRuntime(dir: string): Promise<McpRuntime> {
  if (
    await hasFile(dir, 'server.py') ||
    await hasFile(dir, 'main.py') ||
    await hasFile(dir, '__init__.py') ||
    await hasFile(dir, 'pyproject.toml') ||
    await hasExtension(dir, 'py')
  ) return 'python'

  if (
    await hasFile(dir, 'index.js') ||
    await hasFile(dir, 'index.ts') ||
    await hasFile(dir, 'package.json') ||
    await hasExtension(dir, 'js') ||
    await hasExtension(dir, 'ts')
  ) return 'node'

  return 'other'
}

async function detectEntrypoint(dir: string, server: McpServer): Promise<string | null> {
  if (server.transport.type === 'stdio' && server.transport.args) {
    for (const arg of server.transport.args) {
      if (await hasFile(dir, arg)) return arg
      const base = path.basename(arg)
      if (base !== arg && await hasFile(dir, base)) return base
    }
  }

  for (const candidate of ['server.py', 'main.py', 'index.js', 'index.ts', 'app.py']) {
    if (await hasFile(dir, candidate)) return candidate
  }

  try {
    const entries = await fs.readdir(dir)
    const pyFiles = entries.filter(e => e.endsWith('.py')).sort((a, b) => {
      const aMatch = a.toLowerCase().includes('mcp') || a.toLowerCase().includes('server')
      const bMatch = b.toLowerCase().includes('mcp') || b.toLowerCase().includes('server')
      if (aMatch && !bMatch) return -1
      if (!aMatch && bMatch) return 1
      return a.localeCompare(b)
    })
    if (pyFiles.length > 0) return pyFiles[0]
  } catch {}

  return null
}

// ─── Auth detection ─────────────────────────────────────────────────────────

const TOKEN_PATTERNS = [
  /^ghp_/, /^gho_/, /^ghu_/, /^ghs_/, /^sk-/, /^xoxb-/, /^xoxp-/,
  /^key-/, /^token-/, /^Bearer /, /^Basic /, /^eyJ/,
]

function looksLikeToken(val: string): boolean {
  const v = val.trim()
  if (!v || v.startsWith('${secret:')) return false
  if (TOKEN_PATTERNS.some(re => re.test(v))) return true
  return v.length >= 32 && /^[A-Za-z0-9_-]+$/.test(v)
}

function sanitizeSecretPart(s: string): string {
  return s.replace(/[^A-Za-z0-9]/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
}

function detectSecrets(server: McpServer): Array<{ name: string; rawValue: string }> {
  const secrets: Array<{ name: string; rawValue: string }> = []
  const serverPart = sanitizeSecretPart(server.name)

  const check = (key: string, value: string) => {
    if (value.includes('${secret:')) return
    if (looksLikeToken(value)) {
      const keyPart = sanitizeSecretPart(key)
      secrets.push({ name: `MCP_${serverPart}_${keyPart}_KEY`, rawValue: value })
    }
  }

  if (server.transport.type === 'stdio') {
    for (const [k, v] of Object.entries(server.transport.env || {})) check(k, v)
  } else {
    for (const [k, v] of Object.entries(server.transport.headers || {})) check(k, v)
  }
  return secrets
}

function replaceSecretsInTransport(transport: McpTransport, secrets: Array<{ name: string; rawValue: string }>): McpTransport {
  if (secrets.length === 0) return transport
  const t = JSON.parse(JSON.stringify(transport)) as McpTransport
  for (const { name, rawValue } of secrets) {
    const placeholder = `\${secret:${name}}`
    if (t.type === 'stdio' && t.env) {
      for (const [k, v] of Object.entries(t.env)) {
        if (v === rawValue) t.env[k] = placeholder
      }
    } else if (t.type !== 'stdio' && t.headers) {
      for (const [k, v] of Object.entries(t.headers)) {
        if (v === rawValue) t.headers[k] = placeholder
      }
    }
  }
  return t
}

// ─── GitHub API helpers ─────────────────────────────────────────────────────

function parseGithubInput(input: string): { owner: string; repo: string; ref?: string; subdir?: string } | null {
  let url: URL | null = null
  try { url = new URL(input) } catch {}

  if (url && url.hostname === 'github.com') {
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').split('/')
    if (parts.length < 2) return null
    const owner = parts[0]
    const repo = parts[1]
    let ref: string | undefined
    let subdir: string | undefined
    if (parts[2] === 'tree' && parts.length >= 4) {
      ref = parts[3]
      if (parts.length > 4) subdir = parts.slice(4).join('/')
    }
    return { owner, repo, ref, subdir }
  }

  const simple = input.replace(/\.git$/, '').replace(/^github:/, '')
  const parts = simple.split('/')
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts[1], subdir: parts.length > 2 ? parts.slice(2).join('/') : undefined }
  }
  return null
}

async function resolveRef(owner: string, repo: string, ref?: string): Promise<{ ref: string; commit: string }> {
  const branch = ref || 'main'
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${branch}`, {
    headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
  })
  if (!res.ok) {
    if (!ref) {
      const res2 = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/master`, {
        headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
      })
      if (res2.ok) {
        const data = await res2.json() as { sha: string }
        return { ref: 'master', commit: data.sha }
      }
    }
    throw new Error(`Cannot resolve ref for ${owner}/${repo}@${branch}: ${res.status}`)
  }
  const data = await res.json() as { sha: string }
  return { ref: branch, commit: data.sha }
}

async function downloadAndExtractZip(owner: string, repo: string, commit: string): Promise<string> {
  const tmpBase = process.platform === 'win32'
    ? path.join(process.env.SYSTEMDRIVE || 'C:', 'temp', 'skill-hub')
    : os.tmpdir()
  const tmpDir = path.join(tmpBase, `mcp-${Date.now()}`)
  await fs.mkdir(tmpDir, { recursive: true })
  const { execSync } = await import('child_process')

  if (process.platform === 'win32') {
    const zipUrl = `https://github.com/${owner}/${repo}/archive/${commit}.zip`
    const res = await fetch(zipUrl, { headers: { 'User-Agent': 'skill-hub' } })
    if (!res.ok) throw new Error(`Failed to download: ${res.status}`)
    const zipPath = path.join(tmpDir, 'archive.zip')
    const body = res.body
    if (!body) throw new Error('Empty response body')
    await pipeline(Readable.fromWeb(body as any), createWriteStream(zipPath))
    execSync(
      `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${tmpDir}' -Force"`,
      { stdio: 'pipe', timeout: 120_000 },
    )
  } else {
    const tarUrl = `https://github.com/${owner}/${repo}/archive/${commit}.tar.gz`
    const res = await fetch(tarUrl, { headers: { 'User-Agent': 'skill-hub' } })
    if (!res.ok) throw new Error(`Failed to download: ${res.status}`)
    const tarPath = path.join(tmpDir, 'archive.tar.gz')
    const body = res.body
    if (!body) throw new Error('Empty response body')
    await pipeline(Readable.fromWeb(body as any), createWriteStream(tarPath))
    execSync(`tar -xzf "${tarPath}" -C "${tmpDir}"`, { stdio: 'pipe' })
  }

  const entries = await fs.readdir(tmpDir)
  const dirs = []
  for (const e of entries) {
    const st = await fs.stat(path.join(tmpDir, e))
    if (st.isDirectory()) dirs.push(e)
  }
  return dirs.length === 1 ? path.join(tmpDir, dirs[0]) : tmpDir
}

// ─── MCP detection from repo ────────────────────────────────────────────────

const MCP_CONFIG_CANDIDATES = [
  '.mcp.json', 'mcp.json', 'mcp-config.json', 'mcp_config.json',
]

function parseMcpJson(content: string, configPath: string): McpServer[] {
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>
    const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    if (!root) return []

    const entries: [string, unknown][] = []
    const wrapped = (root.mcpServers || root.servers) as Record<string, unknown> | undefined
    if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) {
      entries.push(...Object.entries(wrapped))
    } else if ('command' in root || 'url' in root || 'serverUrl' in root) {
      entries.push([String(root.name || path.basename(configPath, '.json')), root])
    } else {
      for (const [key, val] of Object.entries(root)) {
        if (val && typeof val === 'object' && !Array.isArray(val) && ('command' in (val as object) || 'url' in (val as object))) {
          entries.push([key, val])
        }
      }
    }

    const now = new Date().toISOString()
    return entries
      .filter(([, raw]) => raw && typeof raw === 'object')
      .map(([name, raw]) => ({
        id: newMcpId(`github:${name}:${Date.now()}`),
        name,
        transport: parseNativeTransport(raw),
        targets: [],
        disabled: false,
        sourceType: 'github' as const,
        createdAt: now,
        updatedAt: now,
      }))
  } catch { return [] }
}

async function detectMcpServersInRepo(root: string, subdir?: string): Promise<McpServer[]> {
  const analysisRoot = subdir ? path.join(root, subdir) : root
  const servers: McpServer[] = []

  for (const candidate of MCP_CONFIG_CANDIDATES) {
    const configPath = path.join(analysisRoot, candidate)
    try {
      const content = await fs.readFile(configPath, 'utf-8')
      servers.push(...parseMcpJson(content, configPath))
    } catch {}
  }

  // Check .mcp/ directory
  try {
    const mcpDir = path.join(analysisRoot, '.mcp')
    const st = await fs.stat(mcpDir)
    if (st.isDirectory()) {
      const configPath = path.join(mcpDir, 'config.json')
      try {
        const content = await fs.readFile(configPath, 'utf-8')
        servers.push(...parseMcpJson(content, configPath))
      } catch {}
    }
  } catch {}

  // Check mcp-servers/ directory pattern
  try {
    const mcpServersDir = path.join(analysisRoot, 'mcp-servers')
    const st = await fs.stat(mcpServersDir)
    if (st.isDirectory()) {
      const entries = await fs.readdir(mcpServersDir, { withFileTypes: true, encoding: 'utf8' })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const serverDir = path.join(mcpServersDir, entry.name)
        for (const cfgName of ['config.json', 'mcp.json', '.mcp.json']) {
          try {
            const content = await fs.readFile(path.join(serverDir, cfgName), 'utf-8')
            servers.push(...parseMcpJson(content, path.join(serverDir, cfgName)))
          } catch {}
        }
      }
    }
  } catch {}

  return servers
}

// ─── File classification ────────────────────────────────────────────────────

async function classifyFiles(root: string): Promise<{ kept: string[]; dropped: string[] }> {
  const kept: string[] = []
  const dropped: string[] = []

  async function walk(dir: string, prefix: string) {
    let entries: string[]
    try { entries = await fs.readdir(dir) } catch { return }
    for (const entry of entries) {
      const full = path.join(dir, entry)
      const rel = prefix ? `${prefix}/${entry}` : entry
      let st
      try { st = await fs.stat(full) } catch { continue }
      if (st.isDirectory()) {
        if (!DROP_DIRS.has(entry.toLowerCase())) await walk(full, rel)
      } else if (st.isFile()) {
        if (shouldKeepFile(rel)) kept.push(rel)
        else dropped.push(rel)
      }
    }
  }

  await walk(root, '')
  kept.sort()
  dropped.sort()
  return { kept, dropped }
}

// ─── Preview ────────────────────────────────────────────────────────────────

export async function previewGithubMcp(
  input: string,
  refOverride?: string,
  subdirOverride?: string,
): Promise<McpGithubPreview> {
  const parsed = parseGithubInput(input)
  if (!parsed) throw new Error('Invalid GitHub URL or owner/repo format')

  const { owner, repo } = parsed
  const requestedRef = refOverride || parsed.ref
  const requestedSubdir = subdirOverride || parsed.subdir

  const { ref: resolvedRef, commit } = await resolveRef(owner, repo, requestedRef)
  const root = await downloadAndExtractZip(owner, repo, commit)

  const analysisRoot = requestedSubdir ? path.join(root, requestedSubdir) : root
  try {
    await fs.stat(analysisRoot)
  } catch {
    throw new Error(`Subdirectory '${requestedSubdir}' not found in ${owner}/${repo}`)
  }

  const rawServers = await detectMcpServersInRepo(root, requestedSubdir)
  const warnings: string[] = []

  if (rawServers.length === 0) {
    warnings.push('No MCP servers detected in this repository. Looked for: .mcp.json, mcp.json, mcp-config.json, mcp_config.json, mcp-servers/')
  }

  const previewServers: PreviewServer[] = []
  for (const srv of rawServers) {
    const bundleRoot = analysisRoot
    const runtime = await detectRuntime(bundleRoot)
    const entrypoint = await detectEntrypoint(bundleRoot, srv)
    const { kept, dropped } = await classifyFiles(bundleRoot)
    const detectedSecrets = detectSecrets(srv)

    const source: McpSource = {
      type: 'github',
      owner,
      repo,
      ref: resolvedRef,
      subdir: requestedSubdir,
      commit,
    }

    srv.source = source
    srv.sourceType = 'github'

    const srvWarnings: string[] = []
    if (!entrypoint) srvWarnings.push(`Could not detect entry point for server '${srv.name}'`)
    if (detectedSecrets.length > 0) {
      srvWarnings.push(`${detectedSecrets.length} token(s) detected; will be replaced with \${secret:NAME} on import`)
    }

    previewServers.push({
      server: srv,
      bundleSource: srv.transport.type === 'stdio' ? '' : null,
      keptFiles: kept,
      droppedFiles: dropped,
      entrypoint,
      detectedSecrets,
      warnings: srvWarnings,
    })
  }

  // Cleanup temp dir in background
  fs.rm(path.dirname(root) === os.tmpdir() ? root : path.dirname(root), { recursive: true, force: true }).catch(() => {})

  return { owner, repo, ref: resolvedRef, commit, servers: previewServers, warnings }
}

// ─── Import (confirm) ───────────────────────────────────────────────────────

function getBundlesRoot(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'mcp', 'bundles')
}

export async function importGithubMcp(
  preview: McpGithubPreview,
  selectedNames?: string[],
): Promise<McpGithubImportResult> {
  const { upsertMcpServer } = await import('./registry.js')

  const { owner, repo, commit } = preview
  const root = await downloadAndExtractZip(owner, repo, commit)

  const selected = selectedNames ? new Set(selectedNames) : null
  const imported: string[] = []
  const servers: McpServer[] = []
  const bundlePaths: string[] = []

  for (const ps of preview.servers) {
    if (selected && !selected.has(ps.server.name)) continue

    const server = { ...ps.server }

    // Replace inline tokens with ${secret:NAME} references
    if (ps.detectedSecrets.length > 0) {
      server.transport = replaceSecretsInTransport(server.transport, ps.detectedSecrets)
      server.authMode = 'secret-ref'
    }

    // Copy bundle files for stdio servers
    if (server.transport.type === 'stdio' && ps.bundleSource !== null) {
      const bundleName = `${owner}__${repo}__${server.name}`.replace(/[^a-zA-Z0-9_-]/g, '_')
      const bundleDest = path.join(getBundlesRoot(), bundleName)

      try { await fs.rm(bundleDest, { recursive: true, force: true }) } catch {}
      await fs.mkdir(bundleDest, { recursive: true })

      const bundleSrc = ps.bundleSource
        ? path.join(root, ps.bundleSource)
        : root

      for (const rel of ps.keptFiles) {
        const from = path.join(bundleSrc, rel)
        const to = path.join(bundleDest, rel)
        try {
          await fs.mkdir(path.dirname(to), { recursive: true })
          await fs.copyFile(from, to)
        } catch {}
      }

      const bundleRuntime = await detectRuntime(bundleSrc)
      server.bundle = {
        name: bundleName,
        localPath: bundleDest,
        sourceRepo: `${owner}/${repo}`,
        sourceRef: preview.ref,
        sourceCommit: commit,
        sourceSubdir: ps.bundleSource || undefined,
        runtime: bundleRuntime === 'other' ? undefined : bundleRuntime as 'node' | 'python',
        entrypoint: ps.entrypoint || undefined,
        dependencyFiles: ps.keptFiles.filter(f => KEEP_DEP_FILES.has(path.basename(f).toLowerCase())),
      }

      bundlePaths.push(bundleDest)
    }

    // Assign default targets
    if (server.targets.length === 0) {
      server.targets = [{ agent: 'claude-code', scope: 'global', enabled: true }]
    }

    server.updatedAt = new Date().toISOString()
    await upsertMcpServer(server)
    imported.push(server.name)
    servers.push(server)
  }

  // Cleanup temp dir
  fs.rm(path.dirname(root) === os.tmpdir() ? root : path.dirname(root), { recursive: true, force: true }).catch(() => {})

  return { imported, servers, bundlePaths }
}
