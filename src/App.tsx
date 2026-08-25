import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type {
  ChatAttempt,
  ChatWithFallbackReply,
  Gateway,
  Memory,
  Message,
  Model,
  ModelGroup,
  Project,
  RouteFailure,
  RouteResult,
  RequestRecord,
  Session,
  TokenBucket,
  TokenStats,
  Vendor,
  View,
} from "./types";
import {
  isTauri,
  loadSection,
  saveSection,
  sendChatWithFallback,
  setGatewaySecret,
  testGateway,
  pickProjectDirectory,
} from "./tauriStore";
import { protocolLabel } from "./labels";
import ModelsView from "./ModelsView";

// ---------------------------------------------------------------------------
// Built-in vendor templates (not user-editable, used for display only)
// ---------------------------------------------------------------------------

const builtinVendors: Vendor[] = [
  { id: "openai", name: "OpenAI", mark: "O", accent: "#111827" },
  { id: "anthropic", name: "Anthropic", mark: "A", accent: "#bd6b42" },
  { id: "google", name: "Google", mark: "G", accent: "#4285f4" },
  { id: "deepseek", name: "DeepSeek", mark: "D", accent: "#3568d4" },
  { id: "self-hosted", name: "自建网关", mark: "↗", accent: "#4461d7" },
  { id: "custom", name: "自定义", mark: "+", accent: "#5367dc" },
];

function inferVendorId(modelName: string, gatewayVendorId?: string): string {
  const name = modelName.toLowerCase();
  if (/^claude|anthropic/.test(name)) return "anthropic";
  if (/^gpt-|^o[1-9]|openai/.test(name)) return "openai";
  if (/gemini|gemma/.test(name)) return "google";
  if (/deepseek/.test(name)) return "deepseek";
  return gatewayVendorId ?? "custom";
}

function resolveModelProtocol(model: Model): string | undefined {
  const name = `${model.displayName} ${model.apiModel}`.toLowerCase();
  if (/gpt[-_]?image|dall[-_]?e|image/.test(name)) return "images";
  if (/claude|anthropic/.test(name) || model.vendorId === "anthropic") return "anthropic";
  return model.protocol && model.protocol !== "auto" ? model.protocol : undefined;
}

const emptyModel: Model = {
  id: "",
  gatewayId: "",
  apiModel: "",
  displayName: "未配置模型",
  version: "",
  contextWindow: 0,
  capabilities: [],
  enabled: false,
};

const emptySession: Session = {
  id: "",
  title: "新会话",
  preview: "暂无消息",
  status: "inbox",
  pinned: false,
  modelId: "",
  updatedAt: "",
  tokens: 0,
};

const emptyTokenStats: TokenStats = {
  total: { inputTokens: 0, outputTokens: 0 },
  byModel: {},
  byDate: {},
};

const defaultThinkingLevels = ["low", "medium", "high"];

// ---------------------------------------------------------------------------
// Timestamp & label helpers
// ---------------------------------------------------------------------------

function nowLabel(): string {
  const d = new Date();
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

function relativeTime(date: Date): string {
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 172_800_000) return "昨天";
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return date.toLocaleDateString("zh-CN");
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

function App() {
  // --- view / ui state ---
  const [view, setView] = useState<View>("inbox");
  const [selectedSession, setSelectedSession] = useState("");
  const [activeModel, setActiveModel] = useState("");
  const [defaultModelId, setDefaultModelId] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState("medium");
  const [autoRouting, setAutoRouting] = useState(false);
  const [composer, setComposer] = useState("");
  const [toast, setToast] = useState("");
  const [sessionSearch, setSessionSearch] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [bootReady, setBootReady] = useState(false);
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
  const [thinkingMenuOpen, setThinkingMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    sessionId: string;
    x: number;
    y: number;
  } | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [lastRouteResults, setLastRouteResults] = useState<RouteResult[]>([]);
  const [requestRecords, setRequestRecords] = useState<RequestRecord[]>([]);
  const [requestDetailsOpen, setRequestDetailsOpen] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set());

  // 点击页面任意位置关闭右键菜单
  useEffect(() => {
    const close = () => setContextMenu(null);
    const blockBrowserMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", blockBrowserMenu);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", blockBrowserMenu);
    };
  }, []);

  // --- persisted data state ---
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [modelGroups, setModelGroups] = useState<ModelGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [memories, setMemories] = useState<Memory[]>([]);
  const [routeFailures, setRouteFailures] = useState<RouteFailure[]>([]);
  const [tokenStats, setTokenStats] = useState<TokenStats>(emptyTokenStats);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // ---------------------------------------------------------------------------
  // Startup: load everything from Tauri
  // ---------------------------------------------------------------------------

  useEffect(() => {
    (async () => {
      const [gw, md, pr, ss, msgs, mem, failures, routing, groups, activeGroup, defaultModel, currentProjectSetting, storedRequestRecords] =
        await Promise.all([
          loadSection<Gateway[]>("gateways"),
          loadSection<Model[]>("models"),
          loadSection<Project[]>("projects"),
          loadSection<Session[]>("sessions"),
          loadSection<Record<string, Message[]>>("messages"),
          loadSection<Memory[]>("memories"),
          loadSection<RouteFailure[]>("route_failures"),
          loadSection<boolean>("auto_routing"),
          loadSection<ModelGroup[]>("model_groups"),
          loadSection<string | null>("active_group"),
          loadSection<string>("default_model"),
          loadSection<string | null>("current_project"),
          loadSection<RequestRecord[]>("request_records"),
        ]);
      if (gw) setGateways(gw);
      if (md) {
        setModels(md);
        const initialModel =
          (defaultModel && md.some((model) => model.id === defaultModel)
            ? defaultModel
            : md.find((model) => model.enabled)?.id) ?? "";
        if (initialModel) setActiveModel(initialModel);
      }
      if (pr) setProjects(pr);
      if (ss) setSessions(ss);
      if (msgs) setMessages(msgs);
      if (mem) setMemories(mem);
      if (failures) setRouteFailures(failures);
      if (routing !== null) setAutoRouting(routing);
      if (groups) setModelGroups(groups);
      if (activeGroup !== null && activeGroup !== undefined)
        setActiveGroupId(activeGroup);
      if (defaultModel) {
        setDefaultModelId(defaultModel);
        setActiveModel(defaultModel);
      }
      if (currentProjectSetting !== undefined) setCurrentProjectId(currentProjectSetting);
      if (storedRequestRecords) setRequestRecords(storedRequestRecords);
      const stats = await loadSection<TokenStats>("token_stats");
      if (stats && stats.total) setTokenStats(stats);
      setBootReady(true);
    })();
  }, []);

  // ---------------------------------------------------------------------------
  // Persistence helpers (update state + save to Tauri)
  // ---------------------------------------------------------------------------

  const persistGateways = useCallback((next: Gateway[]) => {
    setGateways(next);
    void saveSection("gateways", next);
  }, []);

  const persistModels = useCallback((next: Model[]) => {
    setModels(next);
    void saveSection("models", next);
  }, []);

  const persistProjects = useCallback((next: Project[]) => {
    setProjects(next);
    void saveSection("projects", next);
  }, []);

  const persistSessions = useCallback((next: Session[]) => {
    setSessions(next);
    void saveSection("sessions", next);
  }, []);

  const persistMessages = useCallback((next: Record<string, Message[]>) => {
    setMessages(next);
    void saveSection("messages", next);
  }, []);

  const persistMemories = useCallback((next: Memory[]) => {
    setMemories(next);
    void saveSection("memories", next);
  }, []);

  const persistAutoRouting = useCallback((value: boolean) => {
    setAutoRouting(value);
    void saveSection("auto_routing", value);
  }, []);

  const persistModelGroups = useCallback((next: ModelGroup[]) => {
    setModelGroups(next);
    void saveSection("model_groups", next);
  }, []);

  const persistActiveGroup = useCallback((id: string | null) => {
    setActiveGroupId(id);
    void saveSection("active_group", id);
  }, []);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------

  const vendors = builtinVendors;
  const normalizedModels = models.map((model) => {
    if (model.vendorId) return model;
    const gatewayVendorId = gateways.find((gateway) => gateway.id === model.gatewayId)?.vendorId;
    return { ...model, vendorId: inferVendorId(model.apiModel, gatewayVendorId) };
  });
  const currentModel = normalizedModels.find((m) => m.id === activeModel) ?? emptyModel;

  const persistDefaultModel = useCallback((id: string) => {
    setDefaultModelId(id);
    setActiveModel(id);
    void saveSection("default_model", id);
  }, []);

  const persistRequestRecords = useCallback((next: RequestRecord[]) => {
    setRequestRecords(next);
    void saveSection("request_records", next);
  }, []);

  const persistCurrentProject = useCallback((id: string | null) => {
    setCurrentProjectId(id);
    setProjectPickerOpen(false);
    void saveSection("current_project", id);
  }, []);

  // 当前激活的模型组（左下角显示其名字 + 组内网关名）
  const activeGroup =
    modelGroups.find((g) => g.id === activeGroupId) ?? null;
  const activeGroupGateways = activeGroup
    ? gateways.filter((g) => activeGroup.gatewayIds.includes(g.id))
    : [];
  const currentSession =
    sessions.find((s) => s.id === selectedSession) ?? emptySession;
  const selectedProject = projects.find(
    (p) => p.id === currentSession.projectId,
  );
  const currentProject = projects.find((p) => p.id === currentProjectId) ?? null;

  const currentMessages = useMemo(
    () => (selectedSession ? messages[selectedSession] ?? [] : []),
    [messages, selectedSession],
  );

  const visibleSessions = useMemo(() => {
    const query = sessionSearch.trim().toLowerCase();
    return sessions
      .filter(
        (s) =>
          s.status !== "trash" &&
          (currentProjectId === null || s.projectId === currentProjectId) &&
          (!query || `${s.title} ${s.preview}`.toLowerCase().includes(query)),
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [sessions, sessionSearch, currentProjectId]);

  const inboxCount = sessions.filter((s) => s.status === "inbox").length;
  const projectCount = projects.length;
  const memoryCount = memories.filter((m) => m.enabled).length;
  const archivedCount = sessions.filter((s) => s.status === "archived").length;
  const trashCount = sessions.filter((s) => s.status === "trash").length;

  const enabledModels = models.filter((m) => m.enabled);

  // 会话按工作空间（project）分组展示
  const sessionGroups = useMemo(() => {
    if (currentProjectId !== null) {
      return [{
        id: currentProjectId,
        name: currentProject?.name ?? "当前项目",
        projectId: currentProjectId,
        sessions: visibleSessions,
      }];
    }
    const workspace = {
      id: "__workspace__",
      name: "工作区",
      projectId: undefined as string | undefined,
      sessions: [] as Session[],
    };
    const projectMap = new Map<string, Session[]>();
    for (const p of projects) {
      projectMap.set(p.id, []);
    }
    for (const s of visibleSessions) {
      if (!s.projectId) {
        workspace.sessions.push(s);
      } else {
        const list = projectMap.get(s.projectId);
        if (list) list.push(s);
      }
    }
    const groups = [workspace];
    for (const p of projects) {
      groups.push({
        id: p.id,
        name: p.name,
        projectId: p.id,
        sessions: projectMap.get(p.id) ?? [],
      });
    }
    return groups;
  }, [visibleSessions, projects, currentProjectId, currentProject]);

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }, []);

  // ---------------------------------------------------------------------------
  // Session CRUD
  // ---------------------------------------------------------------------------

  const createSession = useCallback(
    (modelId?: string, projectId?: string) => {
      const id = crypto.randomUUID();
      const sessionProjectId = projectId ?? currentProjectId ?? undefined;
      const defaultModel =
        modelId ?? activeModel ?? models.find((m) => m.enabled)?.id ?? "";
      const session: Session = {
        id,
        projectId: sessionProjectId,
        title: "新会话",
        preview: "暂无消息",
        status: "active",
        pinned: false,
        modelId: defaultModel,
        updatedAt: relativeTime(new Date()),
        tokens: 0,
      };
      const next = [session, ...sessions];
      persistSessions(next);
      const nextMessages = { ...messagesRef.current, [id]: [] };
      persistMessages(nextMessages);
      setSelectedSession(id);
      if (defaultModel) setActiveModel(defaultModel);
      setView("inbox");
      return id;
    },
    [activeModel, currentProjectId, models, sessions, persistSessions, persistMessages],
  );

  const updateSession = useCallback(
    (id: string, patch: Partial<Session>) => {
      const next = sessions.map((s) =>
        s.id === id ? { ...s, ...patch, updatedAt: relativeTime(new Date()) } : s,
      );
      persistSessions(next);
    },
    [sessions, persistSessions],
  );

  const archiveSession = useCallback(
    (id: string) => {
      updateSession(id, { status: "archived" });
      notify("会话已归档");
    },
    [updateSession, notify],
  );

  const renameSession = useCallback(
    (id: string) => {
      const session = sessions.find((item) => item.id === id);
      const title = window.prompt("会话名称", session?.title ?? "");
      if (!title?.trim()) return;
      updateSession(id, { title: title.trim() });
      notify("会话已重命名");
    },
    [sessions, updateSession, notify],
  );

  const moveSessionToProject = useCallback(
    (id: string) => {
      const session = sessions.find((item) => item.id === id);
      const project = window.prompt(
        `会话「${session?.title ?? "未命名"}」归属项目名称（留空表示未归属）`,
        projects.find((item) => item.id === session?.projectId)?.name ?? "",
      );
      if (project === null) return;
      const target = projects.find((item) => item.name === project.trim());
      updateSession(id, { projectId: target?.id });
      notify(target ? `已移动到项目「${target.name}」` : "已移出项目");
    },
    [sessions, projects, updateSession, notify],
  );

  const deleteSession = useCallback(
    (id: string) => {
      updateSession(id, { status: "trash" });
      if (selectedSession === id) {
        const remaining = sessions.filter(
          (s) => s.id !== id && s.status !== "trash",
        );
        setSelectedSession(remaining[0]?.id ?? "");
      }
      notify("会话已移入回收站");
    },
    [updateSession, selectedSession, sessions, notify],
  );

  const togglePin = useCallback(
    (id: string) => {
      const next = sessions.map((s) =>
        s.id === id ? { ...s, pinned: !s.pinned } : s,
      );
      persistSessions(next);
    },
    [sessions, persistSessions],
  );

  const selectSession = useCallback(
    (id: string) => {
      setSelectedSession(id);
      const s = sessions.find((x) => x.id === id);
      if (s?.modelId) setActiveModel(s.modelId);
    },
    [sessions],
  );

  const toggleProjectExpanded = useCallback((id: string) => {
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Message persistence
  // ---------------------------------------------------------------------------

  const saveSessionMessages = useCallback(
    (sessionId: string, msgs: Message[]) => {
      const next = { ...messagesRef.current, [sessionId]: msgs };
      persistMessages(next);
    },
    [persistMessages],
  );

  // ---------------------------------------------------------------------------
  // Memory CRUD
  // ---------------------------------------------------------------------------

  const createMemory = useCallback(
    (content: string, scope: "global" | "project", projectId?: string) => {
      const memory: Memory = {
        id: crypto.randomUUID(),
        scope,
        projectId: scope === "project" ? projectId : undefined,
        content: content.trim(),
        source: "手动添加",
        enabled: true,
        updatedAt: relativeTime(new Date()),
      };
      persistMemories([...memories, memory]);
      notify("Memory 已添加");
    },
    [memories, persistMemories, notify],
  );

  const updateMemory = useCallback(
    (id: string, patch: Partial<Memory>) => {
      const next = memories.map((m) =>
        m.id === id ? { ...m, ...patch, updatedAt: relativeTime(new Date()) } : m,
      );
      persistMemories(next);
    },
    [memories, persistMemories],
  );

  const deleteMemory = useCallback(
    (id: string) => {
      persistMemories(memories.filter((m) => m.id !== id));
      notify("Memory 已删除");
    },
    [memories, persistMemories, notify],
  );

  const toggleMemory = useCallback(
    (id: string) => {
      const next = memories.map((m) =>
        m.id === id ? { ...m, enabled: !m.enabled } : m,
      );
      persistMemories(next);
    },
    [memories, persistMemories],
  );

  // ---------------------------------------------------------------------------
  // Gateway helpers (shared with ModelsView)
  // ---------------------------------------------------------------------------

  const saveGateway = useCallback(
    async (name: string, baseUrl: string, apiKey: string, vendorId: string) => {
      const gatewayId = `gateway-${Date.now()}`;
      await setGatewaySecret(gatewayId, apiKey.trim());
      const test = await testGateway(gatewayId, baseUrl.trim());
      if (!test.ok) throw new Error(test.message);
      const gw: Gateway = {
        id: gatewayId,
        vendorId,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        enabled: true,
        secretConfigured: true,
      };
      persistGateways([...gateways, gw]);
      return gw;
    },
    [gateways, persistGateways],
  );

  const deleteGateway = useCallback(
    (id: string) => {
      persistGateways(gateways.filter((g) => g.id !== id));
      persistModels(models.filter((m) => m.gatewayId !== id));
    },
    [gateways, models, persistGateways, persistModels],
  );

  const toggleGateway = useCallback(
    (id: string) => {
      persistGateways(
        gateways.map((g) => (g.id === id ? { ...g, enabled: !g.enabled } : g)),
      );
    },
    [gateways, persistGateways],
  );

  // ---------------------------------------------------------------------------
  // Model helpers (shared with ModelsView)
  // ---------------------------------------------------------------------------

  const addModel = useCallback(
    (model: Model) => {
      persistModels([...models, model]);
    },
    [models, persistModels],
  );

  const addModels = useCallback(
    (nextModels: Model[]) => {
      persistModels([...models, ...nextModels]);
    },
    [models, persistModels],
  );

  const updateModel = useCallback(
    (id: string, patch: Partial<Model>) => {
      persistModels(models.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    },
    [models, persistModels],
  );

  const toggleModel = useCallback(
    (id: string) => {
      persistModels(
        models.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)),
      );
    },
    [models, persistModels],
  );

  const deleteModel = useCallback(
    (id: string) => {
      persistModels(models.filter((m) => m.id !== id));
    },
    [models, persistModels],
  );

  // ---------------------------------------------------------------------------
  // Build chat attempt chain (primary + automatic fallbacks)
  // ---------------------------------------------------------------------------

  const buildAttempts = useCallback((): ChatAttempt[] => {
    if (!currentModel.id) return [];
    const primary = gateways.find((g) => g.id === currentModel.gatewayId);
    if (!primary) return [];
    const attempts: ChatAttempt[] = [
      {
        gatewayId: primary.id,
        baseUrl: primary.baseUrl,
        model: currentModel.apiModel,
        protocol: resolveModelProtocol(currentModel),
        thinkingLevel:
          currentModel.thinkingSupported &&
          (currentModel.thinkingLevels ?? defaultThinkingLevels).includes(thinkingLevel)
            ? thinkingLevel
            : undefined,
      },
    ];
    if (autoRouting) {
      // 自动候选：同网关其他已启用模型优先，其次是其他网关的已启用模型
      const others = models
        .filter((m) => m.enabled && m.id !== currentModel.id)
        .sort((a, b) => {
          const aSame = a.gatewayId === currentModel.gatewayId ? 0 : 1;
          const bSame = b.gatewayId === currentModel.gatewayId ? 0 : 1;
          return aSame - bSame;
        });
      for (const m of others) {
        const g = gateways.find((gw) => gw.id === m.gatewayId && gw.enabled);
        if (!g) continue;
        attempts.push({
          gatewayId: g.id,
          baseUrl: g.baseUrl,
          model: m.apiModel,
          protocol: resolveModelProtocol(m),
          thinkingLevel:
            m.thinkingSupported &&
            (m.thinkingLevels ?? defaultThinkingLevels).includes(thinkingLevel)
              ? thinkingLevel
              : undefined,
        });
      }
    }
    return attempts;
  }, [currentModel, gateways, models, autoRouting, thinkingLevel]);

  // ---------------------------------------------------------------------------
  // Record route failures into the persistent "失败路由列表"
  // ---------------------------------------------------------------------------

  const recordRouteFailures = useCallback(
    (routeResults: RouteResult[], recovered: boolean, gatewayNameOf: (id: string) => string) => {
      const failed = routeResults.filter((r) => r.result === "failed");
      if (failed.length === 0) return;
      const records: RouteFailure[] = failed.map((r) => ({
        id: crypto.randomUUID(),
        time: nowLabel(),
        apiModel: r.model,
        gatewayName: gatewayNameOf(r.gatewayId),
        reason: r.reason ?? "未知错误",
        latencyMs: r.latencyMs,
        protocol: r.protocol,
        recovered,
      }));
      setRouteFailures((prev) => {
        const next = [...records, ...prev].slice(0, 100);
        void saveSection("route_failures", next);
        return next;
      });
    },
    [],
  );

  // ---------------------------------------------------------------------------
  // Token 花费统计（真实 usage 优先，缺失时按字符估算回退）
  // ---------------------------------------------------------------------------

  const recordTokenUsage = useCallback(
    (apiModel: string, inputTokens: number, outputTokens: number) => {
      if (inputTokens <= 0 && outputTokens <= 0) return;
      setTokenStats((prev) => {
        const add = (b: TokenBucket): TokenBucket => ({
          inputTokens: b.inputTokens + inputTokens,
          outputTokens: b.outputTokens + outputTokens,
        });
        const today = new Date().toISOString().slice(0, 10);
        const byDate = {
          ...prev.byDate,
          [today]: add(prev.byDate[today] ?? { inputTokens: 0, outputTokens: 0 }),
        };
        // 只保留最近 30 天的按日统计
        const keys = Object.keys(byDate).sort();
        while (keys.length > 30) {
          const oldest = keys.shift();
          if (oldest) delete byDate[oldest];
        }
        const next: TokenStats = {
          total: add(prev.total),
          byModel: {
            ...prev.byModel,
            [apiModel]: add(
              prev.byModel[apiModel] ?? { inputTokens: 0, outputTokens: 0 },
            ),
          },
          byDate,
        };
        void saveSection("token_stats", next);
        return next;
      });
    },
    [],
  );

  // ---------------------------------------------------------------------------
  // Send message (real chat via gateway)
  // ---------------------------------------------------------------------------

  const sendMessage = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const content = composer.trim();
      if (!content || chatLoading) return;

      const sessionId = selectedSession || createSession();
      const userMessage: Message = {
        id: crypto.randomUUID(),
        role: "user",
        content,
        timestamp: nowLabel(),
      };
      const baseMsgs = messagesRef.current[sessionId] ?? [];
      const updatedMsgs = [...baseMsgs, userMessage];
      saveSessionMessages(sessionId, updatedMsgs);
      setComposer("");

      const attempts = buildAttempts();
      if (attempts.length === 0) {
        const errMsg: Message = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "当前没有可用的模型或网关。请点击右上角「配置模型」进行设置。",
          timestamp: nowLabel(),
        };
        saveSessionMessages(sessionId, [...updatedMsgs, errMsg]);
        notify("无可用模型，请先配置网关");
        return;
      }

      const enabledMemories = memories.filter((m) => m.enabled);
      const systemContent = enabledMemories.length
        ? `你是一个清晰、克制的 AI 助手。以下是你应当遵守的长期偏好：\n${enabledMemories
            .map((m) => `- ${m.content}`)
            .join("\n")}`
        : "你是一个清晰、克制的 AI 助手，回答优先使用简洁中文。";

      const chatMessages = [
        { role: "system", content: systemContent },
        ...updatedMsgs.map((m) => ({ role: m.role, content: m.content })),
      ];

      const gatewayNameOf = (id: string) =>
        gateways.find((g) => g.id === id)?.name ?? id;

      setChatLoading(true);
      try {
        const reply: ChatWithFallbackReply = await sendChatWithFallback(
          attempts,
          chatMessages,
        );

        const assistantMessage: Message = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: reply.content,
          timestamp: nowLabel(),
        };
        const finalMsgs = [...updatedMsgs, assistantMessage];
        saveSessionMessages(sessionId, finalMsgs);
        setLastRouteResults(reply.routeResults);
        const billedModel = models.find((m) => m.apiModel === reply.model || m.id === reply.model);
        const estimatedInput = reply.inputTokens ?? Math.ceil(chatMessages.reduce((n, m) => n + m.content.length, 0) / 4);
        const estimatedOutput = reply.outputTokens ?? Math.ceil(reply.content.length / 4);
        const inputCost = estimatedInput * (billedModel?.inputPricePerMillion ?? 0) / 1_000_000;
        const outputCost = estimatedOutput * (billedModel?.outputPricePerMillion ?? 0) / 1_000_000;
        const requestRecord: RequestRecord = {
          id: crypto.randomUUID(),
          sessionId,
          time: nowLabel(),
          model: reply.model,
          gatewayName: gatewayNameOf(reply.gatewayId),
          status: reply.routeResults.some((result) => result.result === "failed") ? "recovered" : "success",
          latencyMs: reply.routeResults.at(-1)?.latencyMs,
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
          inputCost,
          outputCost,
          totalCost: inputCost + outputCost,
          promptPreview: content.length > 80 ? `${content.slice(0, 80)}…` : content,
          routeResults: reply.routeResults,
        };
        persistRequestRecords([requestRecord, ...requestRecords].slice(0, 100));

        // 记录 token 花费：真实 usage 优先，缺失时按字符粗估（1 token ≈ 4 字符）
        const estIn = Math.ceil(
          chatMessages.reduce((n, m) => n + m.content.length, 0) / 4,
        );
        const estOut = Math.ceil(reply.content.length / 4);
        recordTokenUsage(
          reply.model,
          reply.inputTokens ?? estIn,
          reply.outputTokens ?? estOut,
        );

        // 记录失败的路由尝试
        const recovered = reply.model !== attempts[0].model;
        recordRouteFailures(reply.routeResults, recovered, gatewayNameOf);

        const preview =
          content.length > 50 ? content.slice(0, 50) + "…" : content;
        updateSession(sessionId, {
          title:
            currentSession.title === "新会话" ? preview : currentSession.title,
          preview,
          modelId: currentModel.id,
          tokens:
            (currentSession.tokens ?? 0) + content.length + reply.content.length,
        });

        if (recovered) {
          notify(`已自动路由至 ${reply.model}`);
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const errMsg: Message = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: detail,
          timestamp: nowLabel(),
        };
        saveSessionMessages(sessionId, [...updatedMsgs, errMsg]);
        const failedRequest: RequestRecord = {
          id: crypto.randomUUID(),
          sessionId,
          time: nowLabel(),
          model: currentModel.apiModel,
          gatewayName: gatewayNameOf(currentModel.gatewayId),
          status: "failed",
          latencyMs: null,
          promptPreview: content.length > 80 ? `${content.slice(0, 80)}…` : content,
          routeResults: [],
          error: detail,
        };
        persistRequestRecords([failedRequest, ...requestRecords].slice(0, 100));
        recordRouteFailures(
          [
            {
              model: currentModel.apiModel,
              gatewayId: currentModel.gatewayId,
              result: "failed",
              reason: detail,
            },
          ],
          false,
          gatewayNameOf,
        );
        notify("请求失败，请检查模型配置");
      } finally {
        setChatLoading(false);
      }
    },
    [
      composer,
      chatLoading,
      selectedSession,
      createSession,
      saveSessionMessages,
      buildAttempts,
      memories,
      currentModel,
      currentSession,
      updateSession,
      gateways,
      recordTokenUsage,
      recordRouteFailures,
      persistRequestRecords,
      requestRecords,
      notify,
    ],
  );

  // ---------------------------------------------------------------------------
  // Project CRUD
  // ---------------------------------------------------------------------------

  const renameProject = useCallback((id: string) => {
    const project = projects.find((item) => item.id === id);
    const name = window.prompt("项目名称", project?.name ?? "");
    if (!name?.trim() || !project) return;
    persistProjects(
      projects.map((item) => item.id === id ? { ...item, name: name.trim(), updatedAt: "刚刚" } : item),
    );
    notify("项目已重命名");
  }, [projects, persistProjects, notify]);

  const createProject = useCallback(async () => {
    const name = window.prompt("项目名称");
    if (!name?.trim()) return;
    const rootPath = await pickProjectDirectory();
    if (!rootPath) {
      notify("已取消：需要选择一个本地项目目录");
      return;
    }
    const project: Project = {
      id: crypto.randomUUID(),
      name: name.trim(),
      description: rootPath,
      rootPath,
      color: "#5367dc",
      sessionCount: 0,
      updatedAt: "刚刚",
    };
    persistProjects([...projects, project]);
    notify("项目已创建");
  }, [projects, persistProjects, notify]);

  // ---------------------------------------------------------------------------
  // Model group CRUD（模型组：一组网关的集合）
  // ---------------------------------------------------------------------------

  const saveModelGroup = useCallback(
    (id: string | null, name: string, gatewayIds: string[]) => {
      if (id) {
        persistModelGroups(
          modelGroups.map((g) =>
            g.id === id ? { ...g, name: name.trim(), gatewayIds } : g,
          ),
        );
        notify("模型组已更新");
      } else {
        const group: ModelGroup = {
          id: crypto.randomUUID(),
          name: name.trim(),
          gatewayIds,
        };
        const next = [...modelGroups, group];
        persistModelGroups(next);
        // 首个组自动设为当前组
        if (!activeGroupId) persistActiveGroup(group.id);
        notify("模型组已创建");
      }
    },
    [modelGroups, activeGroupId, persistModelGroups, persistActiveGroup, notify],
  );

  const deleteModelGroup = useCallback(
    (id: string) => {
      const next = modelGroups.filter((g) => g.id !== id);
      persistModelGroups(next);
      if (activeGroupId === id) persistActiveGroup(next[0]?.id ?? null);
      notify("模型组已删除");
    },
    [modelGroups, activeGroupId, persistModelGroups, persistActiveGroup, notify],
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (!bootReady) {
    return (
      <div className="app-shell" style={{ display: "grid", placeItems: "center" }}>
        <div style={{ color: "#8f98a9", fontSize: 14 }}>正在加载工作区…</div>
      </div>
    );
  }

  const vendorName = (gatewayId: string | undefined) => {
    const name = vendors.find(
      (v) => v.id === gateways.find((g) => g.id === gatewayId)?.vendorId,
    )?.name;
    return name === "自定义" ? "" : name ?? "";
  };

  const gatewayName = (id: string | undefined) =>
    gateways.find((g) => g.id === id)?.name ?? "未知网关";

  const modelDisplayName = (modelId: string) =>
    models.find((m) => m.id === modelId)?.displayName ?? modelId;

  const viewTitle =
    view === "inbox"
      ? "工作区"
      : view === "projects"
        ? "项目"
        : view === "models"
          ? "配置模型"
          : "Memory";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-label="罗盘">🧭</div>
          <div>
            <strong>ClearAI</strong>

          </div>
        </div>
        <div className="project-picker-wrap">
          <button
            className={`project-picker ${projectPickerOpen ? "open" : ""}`}
            onClick={() => setProjectPickerOpen((value) => !value)}
            aria-expanded={projectPickerOpen}
          >
            <span className="project-picker-icon">⌘</span>
            <span className="project-picker-text">
              <strong>{currentProject?.name ?? "全部项目"}</strong>
              <span>{currentProject ? "当前项目" : `${projects.length} 个项目`}</span>
            </span>
            <span className="project-picker-chevron">⌄</span>
          </button>
          {projectPickerOpen && (
            <div className="project-picker-menu">
              <button
                className={`project-picker-option ${currentProjectId === null ? "active" : ""}`}
                onClick={() => persistCurrentProject(null)}
              >
                <strong>全部项目</strong>
                <span>查看所有项目的会话</span>
              </button>
              {projects.map((project) => (
                <button
                  key={project.id}
                  className={`project-picker-option ${currentProjectId === project.id ? "active" : ""}`}
                  onClick={() => persistCurrentProject(project.id)}
                >
                  <strong>{project.name}</strong>
                  <span>{sessions.filter((session) => session.projectId === project.id).length} 个会话</span>
                </button>
              ))}
              <div className="project-picker-divider" />
              <button
                className="project-picker-manage"
                onClick={() => {
                  setProjectPickerOpen(false);
                  setView("projects");
                }}
              >
                管理项目 →
              </button>
            </div>
          )}
        </div>
        <div className="nav-group">
          <NavItem
            active={view === "inbox"}
            icon="▱"
            label="工作区"
            count={String(inboxCount)}
            onClick={() => setView("inbox")}
          />
          <NavItem
            active={view === "projects"}
            icon="⌘"
            label="项目"
            count={String(projectCount)}
            onClick={() => setView("projects")}
          />
          <NavItem
            active={view === "memory"}
            icon="✧"
            label="Memory"
            count={String(memoryCount)}
            onClick={() => setView("memory")}
          />
        </div>

        {view === "inbox" && (
          <>
            <div className="sidebar-sessions">
              <div className="search-box">
                <span>⌕</span>
                <input
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  placeholder="搜索会话…"
                />
              </div>
              <div className="session-groups">
                {sessionGroups.length === 0 && (
                  <div className="session-empty">
                    {sessions.length === 0
                      ? "点击分组旁的 ＋ 或直接发送消息开始"
                      : "没有匹配的会话"}
                  </div>
                )}
                {sessionGroups.map((group) => {
                  const expanded = !collapsedProjects.has(group.id);
                  return (
                    <div key={group.id} className="session-group">
                      <div className="session-group-header">
                        <button
                          className="session-group-toggle"
                          onClick={() => toggleProjectExpanded(group.id)}
                        >
                          <span>{expanded ? "⌄" : "›"}</span>
                          <strong>{group.name}</strong>
                          <em>{group.sessions.length}</em>
                        </button>
                        <button
                          className="session-group-new"
                          title="在该空间新建会话"
                          onClick={() => {
                            createSession(activeModel, group.projectId);
                          }}
                        >
                          ＋
                        </button>
                      </div>
                      {expanded && (
                        <div className="session-group-items">
                          {group.sessions.map((session) => (
                            <button
                              className={`session-item ${selectedSession === session.id ? "selected" : ""}`}
                              key={session.id}
                              onClick={() => selectSession(session.id)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setContextMenu({
                                  sessionId: session.id,
                                  x: e.clientX,
                                  y: e.clientY,
                                });
                              }}
                            >
                              <div className="session-item-top">
                                <span
                                  className={`session-status ${session.status}`}
                                />
                                {session.pinned && <span className="pin">•</span>}
                                <time>{session.updatedAt}</time>
                              </div>
                              <strong>{session.title}</strong>
                              <span>{session.preview}</span>
                              <small>
                                {modelDisplayName(session.modelId)} ·{" "}
                                {session.tokens.toLocaleString()} tokens
                              </small>
                              {currentProjectId === null && session.projectId && (
                                <span className="session-project-label">
                                  {projects.find((project) => project.id === session.projectId)?.name ?? "未命名项目"}
                                </span>
                              )}
                            </button>
                          ))}
                          {group.sessions.length === 0 && (
                            <div className="session-empty nested">
                              此空间暂无会话
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rail-footer">
              <button onClick={() => setView("inbox")}>
                归档 <span>{archivedCount}</span>
              </button>
              <button
                onClick={() => {
                  if (trashCount === 0) notify("回收站为空");
                  else notify(`回收站有 ${trashCount} 个会话`);
                }}
              >
                回收站 <span>{trashCount}</span>
              </button>
            </div>
          </>
        )}

        <div className="sidebar-bottom">
          <div className="group-card-wrap">
            {groupPickerOpen && (
              <div className="group-switcher">
                <div className="group-switcher-head">
                  <strong>配置模型</strong>
                  <button
                    className="text-button"
                    onClick={() => {
                      setGroupPickerOpen(false);
                      setView("models");
                    }}
                  >
                    管理模型 →
                  </button>
                </div>
                <button
                  className="group-option group-manage-option"
                  onClick={() => {
                    setGroupPickerOpen(false);
                    setView("models");
                  }}
                >
                  <strong>进入模型配置</strong>
                  <span>添加网关、管理模型和模型组</span>
                </button>
                <div className="group-switcher-divider" />
                {modelGroups.length === 0 ? (
                  <p className="group-switcher-empty">
                    还没有模型组。在「配置模型」中创建，例如「公司」「个人」。
                  </p>
                ) : (
                  <div className="group-switcher-list">
                    <button
                      className={`group-option ${activeGroupId === null ? "active" : ""}`}
                      onClick={() => {
                        persistActiveGroup(null);
                        setGroupPickerOpen(false);
                      }}
                    >
                      <strong>全部网关</strong>
                      <span>{gateways.length} 个网关</span>
                    </button>
                    {modelGroups.map((group) => {
                      const inGroup = gateways.filter((g) =>
                        group.gatewayIds.includes(g.id),
                      );
                      return (
                        <button
                          className={`group-option ${activeGroupId === group.id ? "active" : ""}`}
                          key={group.id}
                          onClick={() => {
                            persistActiveGroup(group.id);
                            setGroupPickerOpen(false);
                          }}
                        >
                          <strong>{group.name}</strong>
                          <span>
                            {inGroup.map((g) => g.name).join("、") ||
                              "未包含网关"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <button
              className="group-card"
              onClick={() => setGroupPickerOpen((v) => !v)}
              title="点击切换模型组"
            >
              <span className="group-card-orb">◈</span>
              <span className="group-card-text">
                <strong>{activeGroup?.name ?? "未分组"}</strong>
                <span>
                  {activeGroupGateways.length > 0
                    ? activeGroupGateways.map((g) => g.name).join("、")
                    : "全部网关"}
                </span>
              </span>
              <span className="group-card-chevron">⌃</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>ClearAI</span>
            <i>/</i>
            <strong>{viewTitle}</strong>
          </div>
          <div className="top-actions">
            {view === "inbox" && (
              <>
                <button
                  className={`dashboard-toggle ${dashboardOpen ? "active" : ""}`}
                  onClick={() => setDashboardOpen((v) => !v)}
                  title="仪表盘"
                >
                  ▥
                </button>
                <button
                  className={`request-details-toggle ${requestDetailsOpen ? "active" : ""}`}
                  onClick={() => setRequestDetailsOpen((v) => !v)}
                  title="请求详情"
                >
                  ≡
                  {requestRecords.length > 0 && <span className="request-count">{requestRecords.length}</span>}
                </button>
              </>
            )}

          </div>
        </header>

        {view === "inbox" && (
          <div className="workspace-grid">
            <section className="chat-column">
              <div className="session-header">
                <div>
                  <div className="eyebrow">
                    {selectedProject?.name ?? "工作区"}
                  </div>
                  <h1>{currentSession.title}</h1>
                </div>
              </div>
              <div className="messages" aria-live="polite">
                {currentMessages.length === 0 && (
                  <div className="empty-chat">
                    <div className="empty-orb">✦</div>
                    <h2>从一个清晰的问题开始</h2>
                    <p>选择模型，开始对话。失败时会自动切换备用模型。</p>
                  </div>
                )}
                {currentMessages.map((message) => (
                  <MessageBubble key={message.id} message={message} />
                ))}
                {chatLoading && (
                  <div className="message assistant">
                    <div className="message-avatar">✦</div>
                    <div className="message-body">
                      <div className="message-meta">
                        <strong>ClearAI</strong>
                        <time>生成中…</time>
                      </div>
                      <div className="message-content">
                        <span style={{ color: "#a2a9b6" }}>思考中…</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <form className="composer" onSubmit={sendMessage}>
                <textarea
                  value={composer}
                  onChange={(e) => setComposer(e.target.value)}
                  placeholder="描述你正在构建的东西…"
                  rows={2}
                  disabled={chatLoading}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage(e);
                    }
                  }}
                />
                <div className="composer-footer">
                  <span className="composer-hint">
                    {chatLoading
                      ? "等待回复…"
                      : "Enter 发送 · Shift + Enter 换行"}
                  </span>
                  <div className="composer-controls">
                    <div className="composer-menu-wrap">
                      <button
                        type="button"
                        className="model-pill"
                        onClick={() => setComposerMenuOpen((v) => !v)}
                      >
                        <span
                          className="vendor-dot"
                          style={{
                            background:
                              vendors.find(
                                (v) =>
                                  v.id ===
                                  gateways.find(
                                    (g) => g.id === currentModel.gatewayId,
                                  )?.vendorId,
                              )?.accent ?? "#ccc",
                          }}
                        />
                        <span className="model-pill-name">
                          {currentModel.id
                            ? [currentModel.displayName, vendorName(currentModel.gatewayId)]
                                .filter(Boolean)
                                .join(" · ")
                            : "选择模型"}
                        </span>
                        <span className="chevron">⌄</span>
                      </button>
                      {composerMenuOpen && (
                        <div className="composer-menu">
                          <div className="composer-menu-section">
                            <span className="menu-label">模型</span>
                            {enabledModels.length === 0 && (
                              <div className="menu-empty">
                                暂无可用模型，去「配置模型」添加
                              </div>
                            )}
                            {enabledModels.map((m) => {
                              const vendor = vendors.find(
                                (v) =>
                                  v.id ===
                                  gateways.find((g) => g.id === m.gatewayId)
                                    ?.vendorId,
                              );
                              return (
                                <button
                                  type="button"
                                  key={m.id}
                                  className={`menu-option ${activeModel === m.id ? "active" : ""}`}
                                  onClick={() => {
                                    setActiveModel(m.id);
                                    setComposerMenuOpen(false);
                                  }}
                                >
                                  <span className="menu-option-main">
                                    <span
                                      className="vendor-dot"
                                      style={{ background: vendor?.accent ?? "#ccc" }}
                                    />
                                    {m.displayName}
                                  </span>
                                  <span className="menu-option-meta">
                                    {vendor?.name}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          <div className="composer-menu-divider" />
                          <div className="composer-menu-section">
                            <button
                              type="button"
                              className={`menu-option toggle-option ${autoRouting ? "active" : ""}`}
                              onClick={() =>
                                persistAutoRouting(!autoRouting)
                              }
                            >
                              <span className="menu-option-main">
                                失败自动路由
                              </span>
                              <span
                                className={`toggle small ${autoRouting ? "is-on" : ""}`}
                              >
                                <span />
                              </span>
                            </button>

                          </div>
                        </div>
                      )}
                    </div>
                    {currentModel.thinkingSupported && (
                      <div className="thinking-menu-wrap">
                        <button
                          type="button"
                          className={`thinking-pill ${thinkingMenuOpen ? "active" : ""}`}
                          onClick={() => setThinkingMenuOpen((value) => !value)}
                          title="选择推理强度"
                        >
                          <span>推理强度</span>
                          <strong>{thinkingLevel === "low" ? "轻度" : thinkingLevel === "medium" ? "中" : thinkingLevel === "high" ? "高" : thinkingLevel}</strong>
                          <span className="thinking-arrow">›</span>
                        </button>
                        {thinkingMenuOpen && (
                          <div className="thinking-menu">
                            <div className="thinking-menu-title">推理强度</div>
                            {(currentModel.thinkingLevels ?? ["low", "medium", "high"]).map((level) => (
                              <button
                                type="button"
                                key={level}
                                className="thinking-option"
                                onClick={() => {
                                  setThinkingLevel(level);
                                  setThinkingMenuOpen(false);
                                }}
                              >
                                <span>{level === "low" ? "轻度" : level === "medium" ? "中" : level === "high" ? "高" : level}</span>
                                {thinkingLevel === level && <span className="thinking-check">✓</span>}
                              </button>
                            ))}
                            <small className="thinking-hint">强度越高，响应更慢且消耗更多额度</small>
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      className="send-button"
                      type="submit"
                      disabled={chatLoading || !composer.trim()}
                      style={{
                        opacity: chatLoading || !composer.trim() ? 0.5 : 1,
                      }}
                    >
                      ↑
                    </button>
                  </div>
                </div>
              </form>
            </section>
          </div>
        )}

        {view === "inbox" && requestDetailsOpen && (
          <RequestDetailsPanel
            records={requestRecords}
            selectedId={selectedRequestId}
            onSelect={setSelectedRequestId}
            onClose={() => setRequestDetailsOpen(false)}
            onClear={() => {
              persistRequestRecords([]);
              setSelectedRequestId(null);
            }}
          />
        )}

        {view === "inbox" && dashboardOpen && (
          <RoutingDashboard
            onClose={() => setDashboardOpen(false)}
            failures={routeFailures}
            onClear={() => {
              setRouteFailures([]);
              void saveSection("route_failures", []);
              notify("失败路由记录已清空");
            }}
            autoRouting={autoRouting}
            onSetAutoRouting={persistAutoRouting}
            currentModel={currentModel}
            currentSession={currentSession}
            lastRouteResults={lastRouteResults}
            tokenStats={tokenStats}
            gatewayNameOf={gatewayName}
            modelDisplayName={modelDisplayName}
          />
        )}

        {view === "projects" && (
          <ProjectsView
            projects={projects}
            onCreate={createProject}
            onOpen={(id) => {
              createSession(activeModel || models.find((m) => m.enabled)?.id, id);
            }}
            onRename={renameProject}
          />
        )}

        {view === "models" && (
          <ModelsView
            vendors={vendors}
            gateways={gateways}
            models={models}
            modelGroups={modelGroups}
            activeGroupId={activeGroupId}
            defaultModelId={defaultModelId}
            onSaveGateway={saveGateway}
            onDeleteGateway={deleteGateway}
            onToggleGateway={toggleGateway}
            onAddModel={addModel}
            onAddModels={addModels}
            onUpdateModel={updateModel}
            onToggleModel={toggleModel}
            onDeleteModel={deleteModel}
            onSetDefaultModel={persistDefaultModel}
            onSetAutoRouting={persistAutoRouting}
            autoRouting={autoRouting}
            onSaveGroup={saveModelGroup}
            onDeleteGroup={deleteModelGroup}
            onSetActiveGroup={persistActiveGroup}
            notify={notify}
          />
        )}

        {view === "memory" && (
          <MemoryView
            memories={memories}
            projects={projects}
            onToggle={toggleMemory}
            onCreate={createMemory}
            onUpdate={updateMemory}
            onDelete={deleteMemory}
          />
        )}

        {toast && <div className="toast">{toast}</div>}

        {contextMenu && (
          <div
            className="context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => {
                renameSession(contextMenu.sessionId);
                setContextMenu(null);
              }}
            >
              重命名
            </button>
            <button
              onClick={() => {
                moveSessionToProject(contextMenu.sessionId);
                setContextMenu(null);
              }}
            >
              移动到项目
            </button>
            <button
              onClick={() => {
                togglePin(contextMenu.sessionId);
                setContextMenu(null);
              }}
            >
              {sessions.find((s) => s.id === contextMenu.sessionId)?.pinned
                ? "取消置顶"
                : "置顶"}
            </button>
            <button
              onClick={() => {
                archiveSession(contextMenu.sessionId);
                setContextMenu(null);
              }}
            >
              归档
            </button>
            <button
              className="danger"
              onClick={() => {
                deleteSession(contextMenu.sessionId);
                setContextMenu(null);
              }}
            >
              删除
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Child components
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
function RequestDetailsPanel({
  records,
  selectedId,
  onSelect,
  onClose,
  onClear,
}: {
  records: RequestRecord[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  onClear: () => void;
}) {
  const selected = records.find((record) => record.id === selectedId) ?? records[0] ?? null;
  return (
    <aside className="request-details-overlay">
      <div className="request-details-head">
        <div>
          <div className="eyebrow">请求历史</div>
          <h2>请求详情</h2>
        </div>
        <div className="request-details-actions">
          {records.length > 0 && <button className="text-button" onClick={onClear}>清空</button>}
          <button className="icon-button" onClick={onClose}>✕</button>
        </div>
      </div>
      <div className="request-details-layout">
        <div className="request-record-list">
          {records.length === 0 ? (
            <div className="panel-empty small"><span className="ok-orb">⌁</span><p>暂无请求记录</p><small>发送消息后会显示每次请求的详情</small></div>
          ) : records.map((record) => (
            <button key={record.id} className={`request-record ${selected?.id === record.id ? "active" : ""}`} onClick={() => onSelect(record.id)}>
              <span className={`request-status ${record.status}`} />
              <span className="request-record-main"><strong>{record.model}</strong><small>{record.time} · {record.gatewayName}</small></span>
              <span className="request-record-latency">{record.latencyMs != null ? `${record.latencyMs}ms` : "—"}</span>
            </button>
          ))}
        </div>
        {selected && (
          <div className="request-record-detail">
            <div className="request-detail-status-row"><span className={`request-status-badge ${selected.status}`}>{selected.status === "success" ? "成功" : selected.status === "recovered" ? "已切换" : "失败"}</span><time>{selected.time}</time></div>
            <h3>{selected.model}</h3>
            <p className="request-prompt">{selected.promptPreview}</p>
            <div className="request-meta-grid"><span>网关<strong>{selected.gatewayName}</strong></span><span>耗时<strong>{selected.latencyMs != null ? `${selected.latencyMs} ms` : "—"}</strong></span><span>输入<strong>{selected.inputTokens?.toLocaleString() ?? "—"}</strong></span><span>输出<strong>{selected.outputTokens?.toLocaleString() ?? "—"}</strong></span><span>本次费用<strong>{selected.totalCost != null ? `$${selected.totalCost.toFixed(6)}` : "未配置价格"}</strong></span></div>
            <div className="request-trace-head"><strong>执行链路</strong><span>{selected.routeResults.length} 次尝试</span></div>
            <div className="request-trace-list">{selected.routeResults.map((result, index) => <div className="request-trace" key={`${result.gatewayId}-${index}`}><span className={`request-status ${result.result}`} /><span><strong>{result.model}</strong><small>{result.protocol ?? "自动协议"}{result.reason ? ` · ${result.reason}` : ""}</small></span><time>{result.latencyMs != null ? `${result.latencyMs}ms` : "—"}</time></div>)}</div>
            {selected.error && <div className="request-error">{selected.error}</div>}
          </div>
        )}
      </div>
    </aside>
  );
}

// Routing dashboard（右上角触发：上下文、压缩、路由、失败记录）
// ---------------------------------------------------------------------------

function RoutingDashboard({
  onClose,
  failures,
  onClear,
  autoRouting,
  onSetAutoRouting,
  currentModel,
  currentSession,
  lastRouteResults,
  tokenStats,
  gatewayNameOf,
  modelDisplayName,
}: {
  onClose: () => void;
  failures: RouteFailure[];
  onClear: () => void;
  autoRouting: boolean;
  onSetAutoRouting: (value: boolean) => void;
  currentModel: Model;
  currentSession: Session;
  lastRouteResults: RouteResult[];
  tokenStats: TokenStats;
  gatewayNameOf: (id: string) => string;
  modelDisplayName: (id: string) => string;
}) {
  const recentFailures = failures.slice(0, 5);
  const successCount = lastRouteResults.filter(
    (r) => r.result === "success",
  ).length;
  const failedCount = lastRouteResults.filter(
    (r) => r.result === "failed",
  ).length;

  // 简单的上下文占用估算：按 1 token ≈ 4 字符粗略估算
  const usedTokens = currentSession.tokens ?? 0;
  const contextWindow = currentModel.contextWindow || 128_000;
  const usagePercent = Math.min(
    100,
    Math.round((usedTokens / contextWindow) * 100),
  );
  const compressed = usedTokens > contextWindow * (currentModel.compressionThreshold ?? 0.8);
  const contextDetails = [
    { label: "系统提示词", value: Math.min(usedTokens, Math.round(contextWindow * 0.02)), color: "#65bd8f" },
    { label: "工具及子智能体", value: 0, color: "#e4a54d" },
    { label: "对话消息", value: Math.max(0, usedTokens - Math.round(contextWindow * 0.02)), color: "#8b72d9" },
    { label: "连接器及 MCP", value: 0, color: "#55a8c7" },
    { label: "技能", value: 0, color: "#5367dc" },
  ];

  // Token 花费统计
  const today = new Date().toISOString().slice(0, 10);
  const todayUsage = tokenStats.byDate[today];
  const totalIn = tokenStats.total.inputTokens;
  const totalOut = tokenStats.total.outputTokens;
  const topModels = Object.entries(tokenStats.byModel)
    .map(([model, b]) => ({
      model,
      sum: b.inputTokens + b.outputTokens,
      bucket: b,
    }))
    .sort((a, b) => b.sum - a.sum)
    .slice(0, 4);
  const modelMax = topModels[0]?.sum ?? 0;

  return (
    <aside className="dashboard-overlay">
      <div className="dashboard-panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">工作区概览</div>
            <h2>仪表盘</h2>
          </div>
          <button className="icon-button" onClick={onClose} title="关闭">
            ✕
          </button>
        </div>

        <div className="dashboard-grid">
          <div className="dash-card">
            <span className="dash-label">Token 花费</span>
            <strong className="dash-value">
              {(totalIn + totalOut).toLocaleString()}
            </strong>
            <div className="token-split">
              <span>输入 {totalIn.toLocaleString()}</span>
              <span>输出 {totalOut.toLocaleString()}</span>
            </div>
            <span className="dash-caption">
              今日 {(todayUsage
                ? todayUsage.inputTokens + todayUsage.outputTokens
                : 0
              ).toLocaleString()}{" "}
              · 累计 {(totalIn + totalOut).toLocaleString()} tokens
            </span>
          </div>

          <div className={`dash-card context-card ${compressed ? "warn" : ""}`}>
            <div className="context-card-head">
              <div>
                <span className="dash-label">上下文用量</span>
                <strong className="dash-value">
                  已使用 {usedTokens.toLocaleString()} / {contextWindow.toLocaleString()}
                </strong>
              </div>
              <strong className="context-percent">{usagePercent}%</strong>
            </div>
            <div className="context-stack-bar">
              {contextDetails.map((item) => (
                <span
                  key={item.label}
                  style={{
                    width: `${Math.min(100, (item.value / contextWindow) * 100)}%`,
                    background: item.color,
                  }}
                />
              ))}
              <i style={{ left: `${usagePercent}%` }} />
            </div>
            <div className="context-details">
              {contextDetails.map((item) => (
                <div key={item.label} className="context-detail-row">
                  <span><i style={{ background: item.color }} />{item.label}</span>
                  <strong>~{item.value.toLocaleString()}</strong>
                </div>
              ))}
            </div>
            <span className="dash-caption">
              {compressed ? "已接近压缩阈值，建议整理上下文" : "上下文在合理范围内"}
            </span>
          </div>

          <div className={`dash-card ${compressed ? "warn" : ""}`}>
            <span className="dash-label">压缩情况</span>
            <strong className="dash-value">
              {compressed ? "建议压缩" : "正常"}
            </strong>
            <span className="dash-caption">
              {compressed
                ? "上下文接近上限，建议开启总结或新建会话"
                : "上下文在合理范围内"}
            </span>
          </div>

          <div className="dash-card">
            <span className="dash-label">最近路由</span>
            <strong className="dash-value">
              {lastRouteResults.length > 0
                ? `${successCount} 成功 · ${failedCount} 失败`
                : "暂无"}
            </strong>
            <span className="dash-caption">
              {lastRouteResults.length > 0
                ? `最近尝试 ${lastRouteResults.length} 个模型`
                : "发送消息后显示路由详情"}
            </span>
          </div>

          <div className={`dash-card clickable ${autoRouting ? "active" : ""}`}>
            <div className="dashboard-switch-row">
              <div>
                <span className="dash-label">自动路由</span>
                <strong className="dash-value">{autoRouting ? "已开启" : "已关闭"}</strong>
              </div>
              <button
                type="button"
                className={`switch-control ${autoRouting ? "is-on" : ""}`}
                role="switch"
                aria-checked={autoRouting}
                onClick={() => onSetAutoRouting(!autoRouting)}
              >
                <span />
              </button>
            </div>
            <span className="dash-caption">
              {autoRouting ? "主模型失败时自动尝试备用模型" : "失败时直接返回错误"}
            </span>
          </div>
        </div>

        {topModels.length > 0 && (
          <>
            <div className="dashboard-section-head">
              <strong>Token 模型分布</strong>
            </div>
            <div className="token-model-list">
              {topModels.map((m) => (
                <div className="token-model-row" key={m.model}>
                  <span className="token-model-name" title={m.model}>
                    {m.model}
                  </span>
                  <div className="dash-bar">
                    <div
                      className="dash-bar-fill"
                      style={{
                        width: `${Math.max(3, Math.round((m.sum / (modelMax || 1)) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="token-model-value">
                    {m.sum.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}


      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Projects view
// ---------------------------------------------------------------------------

function ProjectsView({
  projects,
  onCreate,
  onOpen,
  onRename,
}: {
  projects: Project[];
  onCreate: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string) => void;
}) {
  return (
    <div className="page-view">
      <div className="page-heading">
        <div>
          <div className="eyebrow">组织你的工作</div>
          <h1>项目</h1>
          <p>每个项目都有自己的会话、Memory 和上下文。</p>
        </div>
        <button className="primary-button" onClick={onCreate}>
          ＋ 新建项目
        </button>
      </div>
      <div className="project-grid">
        {projects.map((project) => (
          <button
            className="project-card"
            key={project.id}
            onClick={() => onOpen(project.id)}
          >
            <div className="project-card-top">
              <span
                className="project-color"
                style={{ background: project.color }}
              />
              <span>{project.updatedAt}</span>
            </div>
            <div className="project-card-title-row">
              <h2>{project.name}</h2>
              <button
                className="project-rename-button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRename(project.id);
                }}
                title="重命名项目"
              >
                ✎
              </button>
            </div>
            <p>{project.description || "暂无描述"}</p>
            <div className="project-card-bottom">
              <span>{project.sessionCount} 个会话</span>
              <span>打开项目 →</span>
            </div>
          </button>
        ))}
        <button className="project-card new-project" onClick={onCreate}>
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
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Memory view (real CRUD)
// ---------------------------------------------------------------------------

function MemoryView({
  memories,
  projects,
  onToggle,
  onCreate,
  onUpdate,
  onDelete,
}: {
  memories: Memory[];
  projects: Project[];
  onToggle: (id: string) => void;
  onCreate: (content: string, scope: "global" | "project", projectId?: string) => void;
  onUpdate: (id: string, patch: Partial<Memory>) => void;
  onDelete: (id: string) => void;
}) {
  const [scope, setScope] = useState<"all" | "global" | "project">("all");
  const [showCreate, setShowCreate] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [newScope, setNewScope] = useState<"global" | "project">("global");
  const [newProjectId, setNewProjectId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");

  const filtered = memories.filter(
    (m) => scope === "all" || m.scope === scope,
  );

  const handleCreate = () => {
    if (!newContent.trim()) return;
    onCreate(
      newContent,
      newScope,
      newScope === "project" ? newProjectId || projects[0]?.id : undefined,
    );
    setNewContent("");
    setShowCreate(false);
  };

  const startEdit = (m: Memory) => {
    setEditingId(m.id);
    setEditContent(m.content);
  };

  const saveEdit = () => {
    if (editingId && editContent.trim()) {
      onUpdate(editingId, { content: editContent.trim() });
    }
    setEditingId(null);
    setEditContent("");
  };

  return (
    <div className="page-view">
      <div className="page-heading">
        <div>
          <div className="eyebrow">让偏好可见、可控</div>
          <h1>Memory</h1>
          <p>AI 只提出建议，只有你确认后才会进入上下文。</p>
        </div>
        <button className="primary-button" onClick={() => setShowCreate(true)}>
          ＋ 添加 Memory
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
          {filtered.filter((m) => m.enabled).length} 条已启用 · 共{" "}
          {filtered.length} 条
        </span>
      </div>
      <div className="memory-list">
        {filtered.length === 0 && (
          <div className="list-empty">
            暂无 Memory，点击「添加 Memory」创建第一条
          </div>
        )}
        {filtered.map((memory) => (
          <div
            className={`memory-card ${memory.enabled ? "" : "disabled"}`}
            key={memory.id}
          >
            <div className="memory-card-icon">✧</div>
            <div className="memory-card-body">
              <div className="memory-card-meta">
                <span className={`scope-pill ${memory.scope}`}>
                  {memory.scope === "global"
                    ? "全局"
                    : projects.find((p) => p.id === memory.projectId)?.name ??
                      "项目级"}
                </span>
                <time>{memory.updatedAt}</time>
              </div>
              {editingId === memory.id ? (
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    rows={3}
                    style={{
                      flex: 1,
                      fontSize: 13,
                      border: "1px solid #dfe3ff",
                      borderRadius: 6,
                      padding: 8,
                      resize: "vertical",
                    }}
                  />
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <button
                      className="primary-button"
                      style={{ padding: "5px 10px", fontSize: 12 }}
                      onClick={saveEdit}
                    >
                      保存
                    </button>
                    <button
                      className="ghost-button"
                      style={{ padding: "5px 10px", fontSize: 12 }}
                      onClick={() => setEditingId(null)}
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <p>{memory.content}</p>
              )}
              <span className="memory-source">来源 · {memory.source}</span>
            </div>
            <div className="memory-card-actions">
              <button
                className={`toggle ${memory.enabled ? "is-on" : ""}`}
                onClick={() => onToggle(memory.id)}
              >
                <span />
              </button>
              <button
                className="icon-button"
                title="编辑"
                onClick={() => startEdit(memory)}
              >
                ✎
              </button>
              <button
                className="icon-button"
                title="删除"
                onClick={() => onDelete(memory.id)}
              >
                ×
              </button>
            </div>
          </div>
        ))}
      </div>
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">新建一条偏好</div>
                <h2>添加 Memory</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setShowCreate(false)}
              >
                ×
              </button>
            </div>
            <label>
              内容
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                rows={3}
                placeholder="例如：回答优先使用简洁中文"
                style={{ width: "100%", fontSize: 13, resize: "vertical" }}
              />
            </label>
            <label>
              范围
              <select
                value={newScope}
                onChange={(e) =>
                  setNewScope(e.target.value as "global" | "project")
                }
              >
                <option value="global">全局</option>
                <option value="project">项目级</option>
              </select>
            </label>
            {newScope === "project" && (
              <label>
                项目
                <select
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                >
                  <option value="">选择项目…</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="modal-actions">
              <button
                className="ghost-button"
                onClick={() => setShowCreate(false)}
              >
                取消
              </button>
              <button
                className="primary-button"
                onClick={handleCreate}
                disabled={!newContent.trim()}
              >
                添加
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
