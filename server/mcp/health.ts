import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { McpConflictGroup, McpHealth, McpHealthIssue, McpServer } from './types.js'
import { configuredSecretNames, scanTransportSecrets } from './secrets.js'

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function commandExists(command: string): Promise<boolean> {
  if (!command.trim()) return false
  if (command.includes('/') || command.includes('\\')) return pathExists(command)

  const paths = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const extensions =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
      : ['']
  for (const dir of paths) {
    for (const ext of extensions) {
      if (await pathExists(path.join(dir, command + ext))) return true
    }
  }
  return false
}

function add(issues: McpHealthIssue[], severity: McpHealthIssue['severity'], code: string, message: string, suggestion?: string) {
  issues.push({ severity, code, message, suggestion })
}

function hasUnresolvedVariable(value: string): boolean {
  return /\$\{[^}]+\}/.test(value) && !/\$\{(?:secret|env):[^}]+\}/.test(value)
}

export async function computeMcpHealth(
  server: McpServer,
  conflicts: McpConflictGroup[] = [],
): Promise<McpHealth> {
  const issues: McpHealthIssue[] = []

  if (!server.name.trim()) add(issues, 'error', 'missing-name', 'MCP name is required')
  if (!server.description?.trim()) add(issues, 'info', 'missing-description', 'Description is missing')
  if (server.disabled) add(issues, 'info', 'disabled', 'MCP is disabled')
  if (server.targets.length === 0) add(issues, 'warning', 'no-targets', 'No deployment targets configured')

  if (server.transport.type === 'stdio') {
    const { command, args, cwd } = server.transport
    if (!command.trim()) {
      add(issues, 'error', 'missing-command', 'stdio command is required')
    } else if (!(await commandExists(command))) {
      add(issues, 'warning', 'command-not-found', `Command not found on PATH: ${command}`)
    }
    if (cwd && !(await pathExists(cwd.replace(/^~/, os.homedir())))) {
      add(issues, 'warning', 'cwd-missing', `Working directory does not exist: ${cwd}`)
    }
    for (const arg of args || []) {
      if (hasUnresolvedVariable(arg)) {
        add(issues, 'warning', 'unresolved-variable', `Argument contains unresolved variable: ${arg}`)
      }
    }
    if (server.bundle && !(await pathExists(server.bundle.localPath))) {
      add(issues, 'error', 'bundle-missing', `Bundle directory does not exist: ${server.bundle.localPath}`)
    }
    if (server.bundle?.entrypoint && !(await pathExists(path.join(server.bundle.localPath, server.bundle.entrypoint)))) {
      add(issues, 'error', 'bundle-entrypoint-missing', `Bundle entrypoint is missing: ${server.bundle.entrypoint}`)
    }
  } else {
    try {
      const url = new URL(server.transport.url)
      if (url.protocol === 'http:') {
        add(issues, 'warning', 'insecure-url', 'MCP URL uses http instead of https')
      }
    } catch {
      add(issues, 'error', 'invalid-url', `Invalid MCP URL: ${server.transport.url}`)
    }
  }

  const secretNames = await configuredSecretNames()
  for (const finding of scanTransportSecrets(server.transport, secretNames)) {
    if (finding.kind === 'missing-secret') {
      add(issues, 'error', 'missing-secret', finding.message)
    } else if (finding.kind === 'inline-secret-risk') {
      add(issues, 'error', 'inline-secret-risk', finding.message, 'Replace raw tokens with ${secret:NAME} or ${env:NAME}')
    } else if (finding.severity === 'warning') {
      add(issues, 'warning', finding.kind, finding.message)
    }
  }

  if (conflicts.some((conflict) => conflict.serverIds.includes(server.id))) {
    add(issues, 'error', 'conflict', 'This MCP has a deployment or config conflict')
  }

  let score = 100
  for (const issue of issues) {
    if (issue.severity === 'error') score -= issue.code === 'conflict' ? 25 : 30
    else if (issue.severity === 'warning') score -= 12
    else score -= 3
  }
  score = Math.max(0, Math.min(100, score))
  const level = score >= 80 ? 'green' : score >= 50 ? 'yellow' : 'red'
  return { score, level, issues, lastCheckedAt: new Date().toISOString() }
}
