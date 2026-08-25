export type View = 'inbox' | 'projects' | 'models' | 'memory'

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
  /** 模型级厂商归类；未设置时回退到网关厂商 */
  vendorId?: string
  apiModel: string
  displayName: string
  version: string
  contextWindow: number
  /** 达到上下文窗口的该比例时提示/压缩，默认 0.8 */
  compressionThreshold?: number
  /** 是否支持思考；null/undefined 表示自动匹配或尚未确认 */
  thinkingSupported?: boolean
  /** 模型支持的思考强度，常见为 low / medium / high */
  thinkingLevels?: string[]
  capabilities: string[]
  enabled: boolean
  /** 协议类型：auto | chat-completions | responses | anthropic | images */
  protocol?: string
  /** USD per 1M input/output tokens; user-editable, zero means not configured. */
  inputPricePerMillion?: number
  outputPricePerMillion?: number
}

/** 模型组：一组网关的集合（如「公司」「个人」），用于组织模型 */
export type ModelGroup = {
  id: string
  name: string
  gatewayIds: string[]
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

export type RouteEvent = {
  modelId: string
  result: 'success' | 'failed' | 'active'
  reason?: string
  latency?: string
  protocol?: string
}

/** 失败路由列表中的一条记录 */
export type RouteFailure = {
  id: string
  time: string
  apiModel: string
  gatewayName: string
  reason: string
  latencyMs?: number | null
  protocol?: string | null
  /** 该次请求最终是否由备用模型恢复（true = 已自动切换成功） */
  recovered: boolean
}

// ---------------------------------------------------------------------------
// Chat attempt / route result (used by send_chat_with_fallback)
// ---------------------------------------------------------------------------

export type ChatAttempt = {
  gatewayId: string
  baseUrl: string
  model: string
  /** 已探测出的协议；auto/undefined 走自动探测 */
  protocol?: string
  /** 通用思考强度；仅在模型明确支持时发送 */
  thinkingLevel?: string
}

export type RouteResult = {
  model: string
  gatewayId: string
  result: 'success' | 'failed'
  reason?: string | null
  latencyMs?: number | null
  protocol?: string | null
}

/** 请求详情历史，类似 Harness 的单次运行记录 */
export type RequestRecord = {
  id: string
  sessionId: string
  time: string
  model: string
  gatewayName: string
  status: 'success' | 'failed' | 'recovered'
  latencyMs?: number | null
  inputTokens?: number | null
  outputTokens?: number | null
  inputCost?: number | null
  outputCost?: number | null
  totalCost?: number | null
  promptPreview: string
  routeResults: RouteResult[]
  error?: string
}

export type ChatWithFallbackReply = {
  content: string
  model: string
  gatewayId: string
  routeResults: RouteResult[]
  /** 成功那次尝试的真实 token 用量（网关返回 usage 时才有，否则为 null） */
  inputTokens?: number | null
  outputTokens?: number | null
}

/** Token 花费统计（持久化在 token_stats 分区） */
export type TokenBucket = {
  inputTokens: number
  outputTokens: number
}

export type TokenStats = {
  total: TokenBucket
  /** key: 模型 apiModel 名 */
  byModel: Record<string, TokenBucket>
  /** key: YYYY-MM-DD，只保留最近 30 天 */
  byDate: Record<string, TokenBucket>
}

export type GatewayTestResult = {
  ok: boolean
  status: number
  message: string
  models: string[]
}

/** 单个模型的连通测试结果（test_model 命令） */
export type ModelTestResult = {
  ok: boolean
  latencyMs: number | null
  protocol: string | null
  message: string
}
