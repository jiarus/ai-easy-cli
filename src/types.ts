export type View = 'inbox' | 'projects' | 'models' | 'memory' | 'settings'

export type Vendor = {
  id: string
  name: string
  mark: string
  accent: string
}

export type Gateway = {
  id: string
  vendorId: string
  name: string
  baseUrl: string
  enabled: boolean
  secretConfigured: boolean
}

export type Model = {
  id: string
  gatewayId: string
  apiModel: string
  displayName: string
  version: string
  contextWindow: number
  capabilities: string[]
  enabled: boolean
}

export type Project = {
  id: string
  name: string
  description: string
  rootPath?: string
  color: string
  sessionCount: number
  updatedAt: string
}

export type Session = {
  id: string
  projectId?: string
  title: string
  preview: string
  status: 'inbox' | 'active' | 'archived' | 'trash'
  pinned: boolean
  modelId: string
  updatedAt: string
  tokens: number
}

export type Message = {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: string
}

export type Memory = {
  id: string
  scope: 'global' | 'project'
  projectId?: string
  content: string
  source: string
  enabled: boolean
  updatedAt: string
}

export type FallbackRule = {
  sourceModelId: string
  fallbackModelIds: string[]
  enabled: boolean
}

export type RouteEvent = {
  modelId: string
  result: 'success' | 'failed' | 'active'
  reason?: string
  latency?: string
}
