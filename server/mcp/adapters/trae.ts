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

function globalConfigPath(): string {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Trae', 'User', 'mcp.json')
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'Trae', 'User', 'mcp.json')
  }
  return path.join(os.homedir(), '.config', 'Trae', 'User', 'mcp.json')
}

function contextFor(configPath: string): McpReadContext {
  const gp = globalConfigPath()
  const projectPath = path.normalize(configPath) === path.normalize(gp)
    ? undefined
    : inferProjectFromConfig(configPath, ['.trae', 'mcp.json'])
  return {
    agent: 'trae',
    scope: projectPath ? 'project' : 'global',
    projectPath,
    configPath,
  }
}

export const traeAdapter: McpAdapter = {
  id: 'trae',
  label: 'Trae',
  supportsGlobal: true,
  supportsProject: true,
  getGlobalConfigPath: globalConfigPath,
  getProjectConfigPath: (projectPath: string) => path.join(projectPath, '.trae', 'mcp.json'),
  readConfig: (configPath: string) => readSectionServers(configPath, 'mcpServers', contextFor(configPath)),
  applyServers: (configPath: string, servers: McpServer[]) =>
    applySectionServers(configPath, 'mcpServers', servers, traeAdapter.toNativeServer),
  retractServers: (configPath: string, serverNames: string[]) =>
    retractSectionServers(configPath, 'mcpServers', serverNames),
  toNativeServer: (server: McpServer) => nativeFromServer(server, true),
  fromNativeServer: (name: string, raw: unknown, context: McpReadContext) =>
    serverFromNative(name, raw, { ...context, agent: 'trae' }),
}
