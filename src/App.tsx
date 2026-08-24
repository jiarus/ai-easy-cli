import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type {
  FallbackRule,
  Gateway,
  Memory,
  Message,
  Model,
  Project,
  RouteEvent,
  Session,
  Vendor,
  View,
} from "./types";
import ModelsView from "./ModelsView";

const demoVendors: Vendor[] = [
  { id: "openai", name: "OpenAI", mark: "O", accent: "#111827" },
  { id: "anthropic", name: "Anthropic", mark: "A", accent: "#bd6b42" },
  { id: "self-hosted", name: "自建网关", mark: "↗", accent: "#4461d7" },
];

const demoGateways: Gateway[] = [
  {
    id: "openai-main",
    vendorId: "openai",
    name: "官方网关",
    baseUrl: "https://api.openai.com/v1",
    enabled: true,
    secretConfigured: true,
  },
  {
    id: "anthropic-proxy",
    vendorId: "anthropic",
    name: "兼容代理",
    baseUrl: "https://gateway.example.com/v1",
    enabled: true,
    secretConfigured: true,
  },
  {
    id: "local-gateway",
    vendorId: "self-hosted",
    name: "本地代理",
    baseUrl: "http://localhost:8080/v1",
    enabled: false,
    secretConfigured: false,
  },
];

const demoModels: Model[] = [
  {
    id: "gpt-41",
    gatewayId: "openai-main",
    apiModel: "gpt-4.1",
    displayName: "GPT-4.1",
    version: "旗舰",
    contextWindow: 128000,
    capabilities: ["代码", "工具", "流式"],
    enabled: true,
  },
  {
    id: "gpt-41-mini",
    gatewayId: "openai-main",
    apiModel: "gpt-4.1-mini",
    displayName: "GPT-4.1 mini",
    version: "轻量",
    contextWindow: 128000,
    capabilities: ["代码", "流式"],
    enabled: true,
  },
  {
    id: "claude-sonnet",
    gatewayId: "anthropic-proxy",
    apiModel: "claude-sonnet-4",
    displayName: "Claude Sonnet",
    version: "平衡",
    contextWindow: 200000,
    capabilities: ["代码", "视觉", "流式"],
    enabled: true,
  },
  {
    id: "deepseek-v3",
    gatewayId: "local-gateway",
    apiModel: "deepseek-chat",
    displayName: "DeepSeek V3",
    version: "自建",
    contextWindow: 64000,
    capabilities: ["代码", "流式"],
    enabled: true,
  },
];

const demoProjects: Project[] = [
  {
    id: "project-clear",
    name: "ClearAI 客户端",
    description: "桌面客户端产品与体验",
    color: "#4f63d9",
    sessionCount: 8,
    updatedAt: "刚刚",
  },
  {
    id: "project-lab",
    name: "实验室",
    description: "临时验证、接口测试和想法",
    color: "#d9913d",
    sessionCount: 4,
    updatedAt: "昨天",
  },
];

const demoSessions: Session[] = [
  {
    id: "s1",
    projectId: "project-clear",
    title: "设计自动路由的失败状态",
    preview: "把切换过程做得更安静，只把关键原因暴露出来…",
    status: "active",
    pinned: true,
    modelId: "gpt-41",
    updatedAt: "3 分钟前",
    tokens: 4320,
  },
  {
    id: "s2",
    projectId: "project-clear",
    title: "SQLite 会话索引方案",
    preview: "如何让归档会话仍然可搜索，同时不干扰收件箱…",
    status: "active",
    pinned: false,
    modelId: "claude-sonnet",
    updatedAt: "今天",
    tokens: 8120,
  },
  {
    id: "s3",
    projectId: "project-lab",
    title: "解析 SSE 断流",
    preview: "模拟一个 5xx 后切换备用模型的请求…",
    status: "inbox",
    pinned: false,
    modelId: "gpt-41-mini",
    updatedAt: "昨天",
    tokens: 2190,
  },
  {
    id: "s4",
    title: "随手记录：模型上下文窗口",
    preview: "Context window、压缩和可视化的想法",
    status: "inbox",
    pinned: false,
    modelId: "gpt-41",
    updatedAt: "周一",
    tokens: 1220,
  },
  {
    id: "s5",
    title: "从旧项目导入配置",
    preview: "检查兼容的 base URL 和 API key 格式",
    status: "archived",
    pinned: false,
    modelId: "deepseek-v3",
    updatedAt: "上周",
    tokens: 6320,
  },
];

const demoMessages: Message[] = [
  {
    id: "m1",
    role: "user",
    content: "我想让失败自动路由成为一个可控的开关，而不是默认接管模型选择。",
    timestamp: "10:24",
  },
  {
    id: "m2",
    role: "assistant",
    content:
      "可以。当前路由保持关闭，主模型仍由你选择。打开后，我只会按照你为这个模型配置的备用顺序切换，并把原因压缩成一条清晰的状态。",
    timestamp: "10:24",
  },
  {
    id: "m3",
    role: "user",
    content: "那上下文和 Memory 也要能看见，最好知道这次请求到底带了什么。",
    timestamp: "10:25",
  },
  {
    id: "m4",
    role: "assistant",
    content:
      "右侧检查器会展示上下文占用、启用的 Memory 和文件片段。接近上限时先给出压缩建议，确认后才会生成摘要，原始对话仍然保留。",
    timestamp: "10:25",
  },
];

const demoMemories: Memory[] = [
  {
    id: "mem1",
    scope: "global",
    content: "回答优先使用简洁中文，代码示例需要说明关键取舍。",
    source: "来自 3 个会话的建议",
    enabled: true,
    updatedAt: "今天",
  },
  {
    id: "mem2",
    scope: "project",
    projectId: "project-clear",
    content: "ClearAI 使用 Tauri + React，敏感信息由 Rust 侧处理。",
    source: "ClearAI 客户端 / 架构讨论",
    enabled: true,
    updatedAt: "昨天",
  },
  {
    id: "mem3",
    scope: "project",
    projectId: "project-clear",
    content: "界面采用浅色、低噪声、可展开诊断时间线。",
    source: "ClearAI 客户端 / 视觉方向",
    enabled: false,
    updatedAt: "上周",
  },
];

const demoRules: FallbackRule[] = [
  {
    sourceModelId: "gpt-41",
    fallbackModelIds: ["claude-sonnet", "gpt-41-mini"],
    enabled: true,
  },
  {
    sourceModelId: "claude-sonnet",
    fallbackModelIds: ["gpt-41", "deepseek-v3"],
    enabled: false,
  },
  {
    sourceModelId: "gpt-41-mini",
    fallbackModelIds: ["deepseek-v3"],
    enabled: false,
  },
];

const demoRouteEvents: RouteEvent[] = [
  { modelId: "gpt-41", result: "success", latency: "1.8s" },
  { modelId: "claude-sonnet", result: "failed", reason: "429 · 速率限制" },
  { modelId: "gpt-41-mini", result: "active" },
];

// Runtime state starts empty. Data is created by the user and loaded from persistence.
const vendors: Vendor[] = [];
const gateways: Gateway[] = [];
const models: Model[] = [];
const projects: Project[] = [];
const sessions: Session[] = [];
const initialMessages: Message[] = [];
const memories: Memory[] = [];
const defaultRules: FallbackRule[] = [];
const routeEvents: RouteEvent[] = [];
const emptyModel: Model = { id: "", gatewayId: "", apiModel: "", displayName: "未配置模型", version: "", contextWindow: 0, capabilities: [], enabled: false };
const emptySession: Session = { id: "", title: "新会话", preview: "暂无消息", status: "inbox", pinned: false, modelId: "", updatedAt: "", tokens: 0 };

function App() {
  const [view, setView] = useState<View>("inbox");
  const [selectedSession, setSelectedSession] = useState("");
  const [activeModel, setActiveModel] = useState("");
  const [autoRouting, setAutoRouting] = useState(false);
  const [composer, setComposer] = useState("");
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [showInspector, setShowInspector] = useState(true);
  const [showRouteDetails, setShowRouteDetails] = useState(false);
  const [ruleState, setRuleState] = useState<FallbackRule[]>(defaultRules);
  const [memoryState, setMemoryState] = useState(memories);
  const [toast, setToast] = useState("");
  const [sessionSearch, setSessionSearch] = useState("");
  const [projectState, setProjectState] = useState<Project[]>(() => {
    try { return JSON.parse(localStorage.getItem("clearai.projects") ?? "[]") as Project[]; } catch { return []; }
  });

  const currentModel = models.find((model) => model.id === activeModel) ?? emptyModel;
  const currentSession = sessions.find((session) => session.id === selectedSession) ?? emptySession;
  const selectedProject = projectState.find(
    (project) => project.id === currentSession.projectId,
  );
  const visibleSessions = useMemo(() => {
    const query = sessionSearch.trim().toLowerCase();
    const filtered = sessions.filter(
      (session) =>
        !query ||
        `${session.title} ${session.preview}`.toLowerCase().includes(query),
    );
    return filtered
      .filter((session) => session.status !== "trash")
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [sessionSearch]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  };

  const sendMessage = (event: FormEvent) => {
    event.preventDefault();
    const content = composer.trim();
    if (!content) return;
    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      timestamp: "现在",
    };
    setMessages((current) => [...current, userMessage]);
    setComposer("");
    /* Real provider execution is handled by the Tauri command; never synthesize assistant output here. */
    notify("消息已加入会话；请先配置可用网关和模型");
    return;
    window.setTimeout(() => {
      const answer = autoRouting
        ? `已收到。我会先使用 ${currentModel.displayName}，失败时仅按你配置的备用链切换。`
        : `已收到。当前使用 ${currentModel.displayName}，失败自动路由处于关闭状态。`;
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: answer,
          timestamp: "现在",
        },
      ]);
    }, 520);
  };

  const updateRule = (sourceModelId: string, fallbackModelId: string) => {
    setRuleState((rules) =>
      rules.map((rule) => {
        if (rule.sourceModelId !== sourceModelId) return rule;
        const has = rule.fallbackModelIds.includes(fallbackModelId);
        return {
          ...rule,
          fallbackModelIds: has
            ? rule.fallbackModelIds.filter((id) => id !== fallbackModelId)
            : [...rule.fallbackModelIds, fallbackModelId],
        };
      }),
    );
  };

  const toggleMemory = (id: string) => {
    setMemoryState((current) =>
      current.map((memory) =>
        memory.id === id ? { ...memory, enabled: !memory.enabled } : memory,
      ),
    );
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">✦</div>
          <div>
            <strong>ClearAI</strong>
            <span>developer workspace</span>
          </div>
        </div>
        <button
          className="new-session"
          onClick={() => {
            setSelectedSession("s1");
            setMessages([]);
            notify("已创建新会话草稿");
          }}
        >
          <span>＋</span> 新建会话 <kbd>⌘ K</kbd>
        </button>
        <div className="nav-group">
          <div className="nav-label">工作区</div>
          <NavItem
            active={view === "inbox"}
            icon="▱"
            label="收件箱"
            count="5"
            onClick={() => setView("inbox")}
          />
          <NavItem
            active={view === "projects"}
            icon="⌘"
            label="项目"
            count="2"
            onClick={() => setView("projects")}
          />
        </div>
        <div className="nav-group">
          <div className="nav-label">控制中心</div>
          <NavItem
            active={view === "models"}
            icon="◈"
            label="厂商与模型"
            onClick={() => setView("models")}
          />
          <NavItem
            active={view === "memory"}
            icon="✧"
            label="Memory"
            count="2"
            onClick={() => setView("memory")}
          />
          <NavItem
            active={view === "settings"}
            icon="⚙"
            label="设置"
            onClick={() => setView("settings")}
          />
        </div>
        <div className="sidebar-bottom">
          <div className="user-card">
            <div className="avatar">Z</div>
            <div>
              <strong>本地工作区</strong>
              <span>未连接云端</span>
            </div>
            <span className="dot online" />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>ClearAI</span>
            <i>/</i>
            <strong>
              {view === "inbox"
                ? "收件箱"
                : view === "projects"
                  ? "项目"
                  : view === "models"
                    ? "厂商与模型"
                    : view === "memory"
                      ? "Memory"
                      : "设置"}
            </strong>
          </div>
          <div className="top-actions">
            <button className="icon-button" title="搜索">
              ⌕
            </button>
            <button className="icon-button" title="帮助">
              ?
            </button>
            <div className="status-chip">
              <span className="dot online" />
              本地模式
            </div>
          </div>
        </header>

        {view === "inbox" && (
          <div className="workspace-grid">
            <section className="chat-column">
              <div className="session-header">
                <div>
                  <div className="eyebrow">
                    {selectedProject?.name ?? "收件箱"}
                  </div>
                  <h1>{currentSession.title}</h1>
                </div>
                <div className="session-actions">
                  <button
                    className="ghost-button"
                    onClick={() => notify("会话已归档")}
                  >
                    归档
                  </button>
                  <button className="icon-button">···</button>
                </div>
              </div>
              <div className="model-bar">
                <div className="model-picker">
                  <span
                    className="vendor-dot"
                    style={{
                      background: vendors.find(
                        (vendor) =>
                          vendor.id ===
                          gateways.find(
                            (gateway) =>
                              gateway.id ===
                              models.find((model) => model.id === activeModel)
                                ?.gatewayId,
                          )?.vendorId,
                      )?.accent,
                    }}
                  />
                  <select
                    value={activeModel}
                    onChange={(event) => setActiveModel(event.target.value)}
                  >
                    {models
                      .filter((model) => model.enabled)
                      .map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.displayName} ·{" "}
                          {
                            vendors.find(
                              (vendor) =>
                                vendor.id ===
                                gateways.find(
                                  (gateway) => gateway.id === model.gatewayId,
                                )?.vendorId,
                            )?.name
                          }
                        </option>
                      ))}
                  </select>
                  <span className="chevron">⌄</span>
                </div>
                <div
                  className={`route-toggle ${autoRouting ? "is-on" : ""}`}
                  onClick={() => setAutoRouting((value) => !value)}
                >
                  <span className="toggle">
                    <span />
                  </span>
                  失败自动路由
                </div>
                <button
                  className="context-meter"
                  onClick={() => setShowInspector(true)}
                >
                  <span>上下文</span>
                  <strong>
                    3.4k / {(currentModel.contextWindow / 1000).toFixed(0)}k
                  </strong>
                  <span className="meter">
                    <i style={{ width: "11%" }} />
                  </span>
                </button>
              </div>
              <div className="messages" aria-live="polite">
                {messages.length === 0 && (
                  <div className="empty-chat">
                    <div className="empty-orb">✦</div>
                    <h2>从一个清晰的问题开始</h2>
                    <p>配置模型、查看上下文，并让每一次切换都由你掌控。</p>
                  </div>
                )}
                {messages.map((message) => (
                  <MessageBubble key={message.id} message={message} />
                ))}
                {autoRouting && messages.length > 0 && (
                  <button
                    className="route-notice"
                    onClick={() => setShowRouteDetails(true)}
                  >
                    <span className="route-icon">↗</span>
                    <span>
                      <strong>备用链已就绪</strong>
                      <small>仅在请求失败时切换 · 点击查看规则</small>
                    </span>
                    <span className="route-arrow">→</span>
                  </button>
                )}
              </div>
              <form className="composer" onSubmit={sendMessage}>
                <textarea
                  value={composer}
                  onChange={(event) => setComposer(event.target.value)}
                  placeholder="描述你正在构建的东西…"
                  rows={2}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      sendMessage(event);
                    }
                  }}
                />
                <div className="composer-footer">
                  <div className="composer-tools">
                    <button
                      type="button"
                      onClick={() => notify("文件预览将在下一步接入")}
                    >
                      ＋ 文件
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowInspector(true)}
                    >
                      ◌ 检查器
                    </button>
                    <span>Enter 发送 · Shift + Enter 换行</span>
                  </div>
                  <button className="send-button" type="submit">
                    ↑
                  </button>
                </div>
              </form>
            </section>
            <aside className={`inspector ${showInspector ? "" : "collapsed"}`}>
              <div className="inspector-head">
                <div>
                  <div className="eyebrow">可视化控制</div>
                  <h2>请求检查器</h2>
                </div>
                <button
                  className="icon-button"
                  onClick={() => setShowInspector(false)}
                >
                  ×
                </button>
              </div>
              <InspectorSection title="当前路由">
                <div className="inspector-model">
                  <span className="model-symbol">
                    {currentModel.displayName.slice(0, 1)}
                  </span>
                  <div>
                    <strong>{currentModel.displayName}</strong>
                    <span>
                      {
                        vendors.find(
                          (vendor) =>
                            vendor.id ===
                            gateways.find(
                              (gateway) =>
                                gateway.id === currentModel.gatewayId,
                            )?.vendorId,
                        )?.name
                      }{" "}
                      · {currentModel.apiModel}
                    </span>
                  </div>
                  <span className="dot online" />
                </div>
                <div className="route-summary">
                  <div>
                    <span>状态</span>
                    <strong className="green-text">就绪</strong>
                  </div>
                  <div>
                    <span>上下文</span>
                    <strong>11%</strong>
                  </div>
                  <div>
                    <span>自动路由</span>
                    <strong>{autoRouting ? "已开启" : "已关闭"}</strong>
                  </div>
                </div>
              </InspectorSection>
              <InspectorSection
                title="上下文占用"
                action={
                  <button
                    className="text-button"
                    onClick={() => notify("压缩建议：可释放约 2.1k tokens")}
                  >
                    压缩建议
                  </button>
                }
              >
                <div className="context-ring">
                  <div>
                    <strong>3.4k</strong>
                    <span>
                      / {(currentModel.contextWindow / 1000).toFixed(0)}k tokens
                    </span>
                  </div>
                  <svg viewBox="0 0 100 100">
                    <circle className="ring-bg" cx="50" cy="50" r="42" />
                    <circle className="ring-value" cx="50" cy="50" r="42" />
                  </svg>
                </div>
                <div className="usage-list">
                  <UsageRow
                    label="对话消息"
                    value="2.6k"
                    percent="8%"
                    color="#5367dc"
                  />
                  <UsageRow
                    label="系统指令"
                    value="420"
                    percent="1%"
                    color="#96a1e8"
                  />
                  <UsageRow
                    label="Memory"
                    value="180"
                    percent="1%"
                    color="#e2a054"
                  />
                  <UsageRow
                    label="文件片段"
                    value="0"
                    percent="0%"
                    color="#cbd0da"
                  />
                </div>
              </InspectorSection>
              <InspectorSection
                title="已启用 Memory"
                action={
                  <button
                    className="text-button"
                    onClick={() => setView("memory")}
                  >
                    管理
                  </button>
                }
              >
                {memoryState
                  .filter((memory) => memory.enabled)
                  .map((memory) => (
                    <div className="memory-row" key={memory.id}>
                      <span className="memory-dot">✧</span>
                      <span>{memory.content}</span>
                      <button onClick={() => toggleMemory(memory.id)}>×</button>
                    </div>
                  ))}
              </InspectorSection>
              <InspectorSection
                title="路由诊断"
                action={
                  <button
                    className="text-button"
                    onClick={() => setShowRouteDetails((value) => !value)}
                  >
                    {showRouteDetails ? "收起" : "查看详情"}
                  </button>
                }
              >
                {showRouteDetails ? (
                  <div className="route-timeline">
                    {routeEvents.map((event, index) => (
                      <div
                        className="timeline-row"
                        key={`${event.modelId}-${index}`}
                      >
                        <span className={`timeline-dot ${event.result}`} />
                        <div>
                          <strong>
                            {
                              models.find((model) => model.id === event.modelId)
                                ?.displayName
                            }
                          </strong>
                          <span>
                            {event.result === "success"
                              ? `完成 · ${event.latency}`
                              : event.result === "failed"
                                ? event.reason
                                : "当前请求"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="diagnostic-compact">
                    <span className="dot online" />
                    <span>最近一次请求正常完成</span>
                    <button onClick={() => setShowRouteDetails(true)}>
                      展开
                    </button>
                  </div>
                )}
              </InspectorSection>
            </aside>
          </div>
        )}

        {view === "projects" && (
          <ProjectsView
            projects={projectState}
            onCreate={(project) => {
              const next = [...projectState, project];
              setProjectState(next);
              localStorage.setItem("clearai.projects", JSON.stringify(next));
              notify("项目已创建");
            }}
            onOpen={(id) => {
              setSelectedSession(id);
              setView("inbox");
            }}
          />
        )}
        {view === "models" && <ModelsView />}
        {view === "memory" && (
          <MemoryView memories={memoryState} onToggle={toggleMemory} />
        )}
        {view === "settings" && (
          <SettingsView
            autoRouting={autoRouting}
            setAutoRouting={setAutoRouting}
            notify={notify}
          />
        )}
        {toast && <div className="toast">{toast}</div>}
      </main>

      {view === "inbox" && (
        <aside className="session-rail">
          <div className="rail-head">
            <div>
              <div className="eyebrow">最近访问</div>
              <h2>会话</h2>
            </div>
            <button className="icon-button">＋</button>
          </div>
          <div className="search-box">
            <span>⌕</span>
            <input
              value={sessionSearch}
              onChange={(event) => setSessionSearch(event.target.value)}
              placeholder="搜索会话…"
            />
            <kbd>⌘ P</kbd>
          </div>
          <div className="session-list">
            {visibleSessions.map((session) => (
              <button
                className={`session-item ${selectedSession === session.id ? "selected" : ""}`}
                key={session.id}
                onClick={() => {
                  setSelectedSession(session.id);
                  setMessages(initialMessages);
                }}
              >
                <div className="session-item-top">
                  <span className={`session-status ${session.status}`} />
                  {session.pinned && <span className="pin">•</span>}
                  <time>{session.updatedAt}</time>
                </div>
                <strong>{session.title}</strong>
                <span>{session.preview}</span>
                <small>
                  {
                    models.find((model) => model.id === session.modelId)
                      ?.displayName
                  }{" "}
                  · {session.tokens.toLocaleString()} tokens
                </small>
              </button>
            ))}
          </div>
          <div className="rail-footer">
            <button onClick={() => notify("已打开归档视图")}>
              归档 <span>12</span>
            </button>
            <button onClick={() => notify("回收站将在持久化存储接入后开放")}>
              回收站 <span>0</span>
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}

function NavItem({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: string;
  label: string;
  count?: string;
  onClick: () => void;
}) {
  return (
    <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span>{label}</span>
      {count && <em>{count}</em>}
    </button>
  );
}

function MessageBubble({ message }: { message: Message }) {
  return (
    <article className={`message ${message.role}`}>
      <div className="message-avatar">
        {message.role === "user" ? "Z" : "✦"}
      </div>
      <div className="message-body">
        <div className="message-meta">
          <strong>{message.role === "user" ? "你" : "ClearAI"}</strong>
          <time>{message.timestamp}</time>
        </div>
        <div className="message-content">{message.content}</div>
      </div>
    </article>
  );
}

function InspectorSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="inspector-section">
      <div className="section-title">
        <span>{title}</span>
        {action}
      </div>
      {children}
    </section>
  );
}

function UsageRow({
  label,
  value,
  percent,
  color,
}: {
  label: string;
  value: string;
  percent: string;
  color: string;
}) {
  return (
    <div className="usage-row">
      <span className="usage-label">
        <i style={{ background: color }} />
        {label}
      </span>
      <span>{value}</span>
      <strong>{percent}</strong>
    </div>
  );
}

function ProjectsView({ projects, onCreate, onOpen }: { projects: Project[]; onCreate: (project: Project) => void; onOpen: (id: string) => void }) {
  const createProject = () => {
    const name = window.prompt("项目名称");
    if (!name?.trim()) return;
    onCreate({ id: crypto.randomUUID(), name: name.trim(), description: "", color: "#5367dc", sessionCount: 0, updatedAt: "刚刚" });
  };
  return (
    <div className="page-view">
      <div className="page-heading">
        <div>
          <div className="eyebrow">组织你的工作</div>
          <h1>项目</h1>
          <p>每个项目都有自己的会话、Memory 和上下文。</p>
        </div>
        <button className="primary-button">＋ 新建项目</button>
      </div>
      <button className="primary-button" onClick={createProject}>＋ 新建项目</button>
      <div className="project-grid">
        {projects.map((project) => (
          <button
            className="project-card"
            key={project.id}
            onClick={() => onOpen("s1")}
          >
            <div className="project-card-top">
              <span
                className="project-color"
                style={{ background: project.color }}
              />
              <span>{project.updatedAt}</span>
            </div>
            <h2>{project.name}</h2>
            <p>{project.description}</p>
            <div className="project-card-bottom">
              <span>{project.sessionCount} 个会话</span>
              <span>打开项目 →</span>
            </div>
          </button>
        ))}
        <button className="project-card new-project">
          <span>＋</span>
          <strong>创建一个新项目</strong>
          <small>从本地文件夹开始</small>
        </button>
      </div>
      <div className="archive-panel">
        <div>
          <div className="eyebrow">自动整理</div>
          <h2>归档会话不会消失</h2>
          <p>30 天未访问的非置顶会话会自动进入归档，仍可搜索和恢复。</p>
        </div>
        <button className="ghost-button">查看归档 →</button>
      </div>
    </div>
  );
}

function LegacyModelsView() {
  const [selectedVendor, setSelectedVendor] = useState("all");
  const [expanded, setExpanded] = useState<string | null>("openai");
  const [showAdd, setShowAdd] = useState(false);
  const [localGateways, setLocalGateways] = useState(gateways);
  const [localModels, setLocalModels] = useState(models);
  const [localRules, setLocalRules] = useState(defaultRules);
  const [auto, setAuto] = useState(false);
  const filteredVendors =
    selectedVendor === "all"
      ? vendors
      : vendors.filter((vendor) => vendor.id === selectedVendor);
  return (
    <div className="page-view models-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">你的模型目录</div>
          <h1>厂商与模型</h1>
          <p>直接连接网关，不需要额外的代理工具。</p>
        </div>
        <button className="primary-button" onClick={() => setShowAdd(true)}>
          ＋ 添加网关
        </button>
      </div>
      <div className="model-toolbar">
        <div className="segmented">
          <button
            className={selectedVendor === "all" ? "active" : ""}
            onClick={() => setSelectedVendor("all")}
          >
            全部
          </button>
          {vendors.map((vendor) => (
            <button
              key={vendor.id}
              className={selectedVendor === vendor.id ? "active" : ""}
              onClick={() => setSelectedVendor(vendor.id)}
            >
              {vendor.name}
            </button>
          ))}
        </div>
        <div className="model-toolbar-right">
          <span className="muted">
            {localModels.length} 个模型 ·{" "}
            {localGateways.filter((gateway) => gateway.enabled).length}{" "}
            个活动网关
          </span>
          <label className="inline-toggle">
            <input
              type="checkbox"
              checked={auto}
              onChange={(event) => setAuto(event.target.checked)}
            />
            <span className="toggle small">
              <span />
            </span>
            失败自动路由
          </label>
        </div>
      </div>
      <div className="vendor-stack">
        {filteredVendors.map((vendor) => {
          const vendorGateways = localGateways.filter(
            (gateway) => gateway.vendorId === vendor.id,
          );
          return (
            <section className="vendor-card" key={vendor.id}>
              <button
                className="vendor-heading"
                onClick={() =>
                  setExpanded(expanded === vendor.id ? null : vendor.id)
                }
              >
                <span
                  className="vendor-mark"
                  style={{ background: vendor.accent }}
                >
                  {vendor.mark}
                </span>
                <div>
                  <h2>{vendor.name}</h2>
                  <span>
                    {vendorGateways.length} 个网关 ·{" "}
                    {
                      localModels.filter((model) =>
                        vendorGateways.some(
                          (gateway) => gateway.id === model.gatewayId,
                        ),
                      ).length
                    }{" "}
                    个模型
                  </span>
                </div>
                <span className="vendor-chevron">
                  {expanded === vendor.id ? "⌃" : "⌄"}
                </span>
              </button>
              {expanded === vendor.id && (
                <div className="gateway-list">
                  {vendorGateways.map((gateway) => (
                    <div className="gateway-block" key={gateway.id}>
                      <div className="gateway-heading">
                        <div>
                          <strong>{gateway.name}</strong>
                          <span>{gateway.baseUrl}</span>
                        </div>
                        <div className="gateway-actions">
                          <span
                            className={`gateway-status ${gateway.enabled ? "on" : ""}`}
                          >
                            <i />
                            {gateway.enabled ? "已连接" : "未启用"}
                          </span>
                          <button className="icon-button">···</button>
                        </div>
                      </div>
                      <div className="model-list">
                        {localModels
                          .filter((model) => model.gatewayId === gateway.id)
                          .map((model) => (
                            <div className="model-row" key={model.id}>
                              <div className="model-name">
                                <span className="model-icon">◈</span>
                                <div>
                                  <strong>{model.displayName}</strong>
                                  <span>
                                    {model.apiModel} · {model.version}
                                  </span>
                                </div>
                              </div>
                              <div className="model-tags">
                                {model.capabilities.map((capability) => (
                                  <span key={capability}>{capability}</span>
                                ))}
                                <span>
                                  {Math.round(model.contextWindow / 1000)}k
                                  context
                                </span>
                              </div>
                              <button
                                className="model-enable"
                                onClick={() =>
                                  setLocalModels((current) =>
                                    current.map((item) =>
                                      item.id === model.id
                                        ? { ...item, enabled: !item.enabled }
                                        : item,
                                    ),
                                  )
                                }
                              >
                                <span
                                  className={`toggle small ${model.enabled ? "is-on" : ""}`}
                                >
                                  <span />
                                </span>
                              </button>
                            </div>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <section className="routing-card">
        <div>
          <div className="eyebrow">可控的备用链</div>
          <h2>失败时，才切换</h2>
          <p>为每个模型指定明确的备用模型，不会自动扫描整个目录。</p>
        </div>
        <div className="routing-preview">
          <div className="routing-preview-head">
            <span className={`toggle ${auto ? "is-on" : ""}`}>
              <span />
            </span>
            <strong>{auto ? "已开启" : "已关闭"}</strong>
          </div>
          {localRules.slice(0, 2).map((rule) => (
            <div className="mini-rule" key={rule.sourceModelId}>
              <span>
                {
                  localModels.find((model) => model.id === rule.sourceModelId)
                    ?.displayName
                }
              </span>
              <b>→</b>
              <span>
                {rule.fallbackModelIds
                  .map(
                    (id) =>
                      localModels.find((model) => model.id === id)?.displayName,
                  )
                  .join(" · ") || "未配置"}
              </span>
            </div>
          ))}
          <button className="text-button" onClick={() => setAuto(!auto)}>
            在设置中配置 →
          </button>
        </div>
      </section>
      {showAdd && (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">连接一个服务</div>
                <h2>添加网关</h2>
              </div>
              <button className="icon-button" onClick={() => setShowAdd(false)}>
                ×
              </button>
            </div>
            <label>
              网关名称
              <input placeholder="例如：我的代理" />
            </label>
            <label>
              Base URL
              <input placeholder="https://api.example.com/v1" />
            </label>
            <label>
              API Key
              <input type="password" placeholder="只保存在 Windows 凭据库" />
            </label>
            <div className="modal-actions">
              <button
                className="ghost-button"
                onClick={() => setShowAdd(false)}
              >
                取消
              </button>
              <button
                className="primary-button"
                onClick={() => setShowAdd(false)}
              >
                保存并测试
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MemoryView({
  memories: memoryItems,
  onToggle,
}: {
  memories: Memory[];
  onToggle: (id: string) => void;
}) {
  const [scope, setScope] = useState<"all" | "global" | "project">("all");
  const [showSuggest, setShowSuggest] = useState(false);
  const filtered = memoryItems.filter(
    (memory) => scope === "all" || memory.scope === scope,
  );
  return (
    <div className="page-view">
      <div className="page-heading">
        <div>
          <div className="eyebrow">让偏好可见、可控</div>
          <h1>Memory</h1>
          <p>AI 只提出建议，只有你确认后才会进入上下文。</p>
        </div>
        <button className="primary-button" onClick={() => setShowSuggest(true)}>
          ✦ 查看 AI 建议 <span className="badge">2</span>
        </button>
      </div>
      <div className="memory-toolbar">
        <div className="segmented">
          <button
            className={scope === "all" ? "active" : ""}
            onClick={() => setScope("all")}
          >
            全部
          </button>
          <button
            className={scope === "global" ? "active" : ""}
            onClick={() => setScope("global")}
          >
            全局
          </button>
          <button
            className={scope === "project" ? "active" : ""}
            onClick={() => setScope("project")}
          >
            项目级
          </button>
        </div>
        <span className="muted">
          {filtered.filter((memory) => memory.enabled).length} 条已启用
        </span>
      </div>
      <div className="memory-list">
        {filtered.map((memory) => (
          <div
            className={`memory-card ${memory.enabled ? "" : "disabled"}`}
            key={memory.id}
          >
            <div className="memory-card-icon">✧</div>
            <div className="memory-card-body">
              <div className="memory-card-meta">
                <span className={`scope-pill ${memory.scope}`}>
                  {memory.scope === "global" ? "全局" : "ClearAI 客户端"}
                </span>
                <time>{memory.updatedAt}</time>
              </div>
              <p>{memory.content}</p>
              <span className="memory-source">来源 · {memory.source}</span>
            </div>
            <div className="memory-card-actions">
              <button
                className={`toggle ${memory.enabled ? "is-on" : ""}`}
                onClick={() => onToggle(memory.id)}
              >
                <span />
              </button>
              <button className="icon-button">···</button>
            </div>
          </div>
        ))}
      </div>
      {showSuggest && (
        <div className="suggestion-banner">
          <div className="suggestion-icon">✦</div>
          <div>
            <strong>AI 建议 2 条新 Memory</strong>
            <p>“偏好短小的变更说明” · “项目使用 Rust 处理敏感数据”</p>
          </div>
          <button
            className="primary-button"
            onClick={() => setShowSuggest(false)}
          >
            逐条确认
          </button>
          <button className="icon-button" onClick={() => setShowSuggest(false)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function SettingsView({
  autoRouting,
  setAutoRouting,
  notify,
}: {
  autoRouting: boolean;
  setAutoRouting: (value: boolean) => void;
  notify: (value: string) => void;
}) {
  return (
    <div className="page-view settings-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">应用偏好</div>
          <h1>设置</h1>
          <p>把重要的行为放在你能看见的地方。</p>
        </div>
      </div>
      <div className="settings-layout">
        <div className="settings-nav">
          <button className="active">请求与路由</button>
          <button>外观</button>
          <button>数据与隐私</button>
          <button>快捷键</button>
          <button>更新</button>
        </div>
        <div className="settings-content">
          <section className="settings-section">
            <div className="setting-row">
              <div>
                <strong>失败自动路由</strong>
                <p>请求失败时，按模型备用链切换。默认关闭。</p>
              </div>
              <button
                className={`toggle large ${autoRouting ? "is-on" : ""}`}
                onClick={() => setAutoRouting(!autoRouting)}
              >
                <span />
              </button>
            </div>
            <div className="setting-row">
              <div>
                <strong>最大尝试次数</strong>
                <p>包含首选模型，避免在多个服务之间循环。</p>
              </div>
              <select defaultValue="3">
                <option>1 次</option>
                <option>2 次</option>
                <option>3 次</option>
                <option>4 次</option>
              </select>
            </div>
            <div className="setting-row">
              <div>
                <strong>可切换的失败类型</strong>
                <p>鉴权失败和参数错误不会自动切换。</p>
              </div>
              <button
                className="ghost-button"
                onClick={() => notify("已打开失败类型配置")}
              >
                配置 →
              </button>
            </div>
          </section>
          <section className="settings-section">
            <div className="section-heading">
              <div>
                <div className="eyebrow">本地数据</div>
                <h2>隐私与存储</h2>
              </div>
            </div>
            <div className="privacy-note">
              <span className="privacy-icon">⌁</span>
              <div>
                <strong>你的数据留在这台电脑上</strong>
                <p>
                  会话、Memory 和路由健康度只保存在本地。API Key 使用 Windows
                  Credential Manager 保存。
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default App;
