import path from 'path'
import os from 'os'
import type { McpAdapter, McpReadContext } from './types.js'
import type { McpServer } from '../types.js'
import {
  applySectionServers,
  inferProjectFromConfig,
  nativeFromServer,
  readSectionServers,
  retractSectionServers,
  serverFromNative,
} from './jsonHelpers.js'

function contextFor(configPath: string): McpReadContext {
  const globalPath = path.join(os.homedir(), '.claude.json')
  const projectPath = path.normalize(configPath) === path.normalize(globalPath)
    ? undefined
    : inferProjectFromConfig(configPath, ['.mcp.json'])
  return {
    agent: 'claude-code',
    scope: projectPath ? 'project' : 'global',
    projectPath,
    configPath,
  }
}

export const claudeCodeAdapter: McpAdapter = {
  id: 'claude-code',
  label: 'Claude Code',
  supportsGlobal: true,
  supportsProject: true,
  getGlobalConfigPath: () => path.join(os.homedir(), '.claude.json'),
  getProjectConfigPath: (projectPath: string) => path.join(projectPath, '.mcp.json'),
  readConfig: (configPath: string) => readSectionServers(configPath, 'mcpServers', contextFor(configPath)),
  applyServers: (configPath: string, servers: McpServer[]) =>
    applySectionServers(configPath, 'mcpServers', servers, claudeCodeAdapter.toNativeServer),
  retractServers: (configPath: string, serverNames: string[]) =>
    retractSectionServers(configPath, 'mcpServers', serverNames),
  toNativeServer: (server: McpServer) => nativeFromServer(server, true),
  fromNativeServer: (name: string, raw: unknown, context: McpReadContext) =>
    serverFromNative(name, raw, { ...context, agent: 'claude-code' }),
}
