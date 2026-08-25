import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type {
  Gateway,
  Model,
  ModelGroup,
  ModelTestResult,
  Vendor,
} from "./types";
import { testGateway, testModel } from "./tauriStore";
import { protocolLabel } from "./labels";

// ---------------------------------------------------------------------------
// Props interface — all state comes from App.tsx
// ---------------------------------------------------------------------------

export type ModelsViewProps = {
  vendors: Vendor[];
  gateways: Gateway[];
  models: Model[];
  modelGroups: ModelGroup[];
  activeGroupId: string | null;
  defaultModelId: string;
  autoRouting: boolean;
  onSaveGateway: (
    name: string,
    baseUrl: string,
    apiKey: string,
    vendorId: string,
  ) => Promise<Gateway>;
  onDeleteGateway: (id: string) => void;
  onToggleGateway: (id: string) => void;
  onAddModel: (model: Model) => void;
  onAddModels: (models: Model[]) => void;
  onUpdateModel: (id: string, patch: Partial<Model>) => void;
  onToggleModel: (id: string) => void;
  onDeleteModel: (id: string) => void;
  onSetDefaultModel: (id: string) => void;
  onSetAutoRouting: (value: boolean) => void;
  onSaveGroup: (id: string | null, name: string, gatewayIds: string[]) => void;
  onDeleteGroup: (id: string) => void;
  onSetActiveGroup: (id: string | null) => void;
  notify: (value: string) => void;
};

export default function ModelsView({
  vendors,
  gateways,
  models,
  modelGroups,
  activeGroupId,
  defaultModelId,
  autoRouting,
  onSaveGateway,
  onDeleteGateway,
  onToggleGateway,
  onAddModel,
  onAddModels,
  onUpdateModel,
  onToggleModel,
  onDeleteModel,
  onSetDefaultModel,
  onSetAutoRouting,
  onSaveGroup,
  onDeleteGroup,
  onSetActiveGroup,
  notify,
}: ModelsViewProps) {
  const [selectedVendor, setSelectedVendor] = useState("all");
  const [expandedGateway, setExpandedGateway] = useState<string | null>(null);
  const [showAddGateway, setShowAddGateway] = useState(false);

  // Gateway model discovery: fetched from GET {baseUrl}/models
  const [discoveredModels, setDiscoveredModels] = useState<
    Record<string, string[]>
  >({});
  const [loadingModels, setLoadingModels] = useState<string | null>(null);

  // Bulk-select state for the add-model modal
  const [addGatewayId, setAddGatewayId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Per-model connectivity test state
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, ModelTestResult>
  >({});

  // Add-gateway form state
  const [gwName, setGwName] = useState("");
  const [gwUrl, setGwUrl] = useState("");
  const [gwKey, setGwKey] = useState("");
  const [gwVendor, setGwVendor] = useState("custom");
  const [savingGateway, setSavingGateway] = useState(false);

  // Model group management state
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ModelGroup | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupGatewayIds, setGroupGatewayIds] = useState<string[]>([]);
  // 配置页内按组筛选（默认跟随当前激活组；null = 全部网关）
  const [groupFilter, setGroupFilter] = useState<string | null>(activeGroupId);
  useEffect(() => { setGroupFilter(activeGroupId); }, [activeGroupId]);
  const [editingModel, setEditingModel] = useState<Model | null>(null);
  const [editContextWindow, setEditContextWindow] = useState(128000);
  const [editCompressionThreshold, setEditCompressionThreshold] = useState(0.8);
  const [editThinkingSupported, setEditThinkingSupported] = useState(false);
  const [editThinkingLevels, setEditThinkingLevels] = useState("low, medium, high");
  const [editInputPrice, setEditInputPrice] = useState(0);
  const [editOutputPrice, setEditOutputPrice] = useState(0);

  const openEditModel = (model: Model) => {
    setEditingModel(model);
    setEditContextWindow(model.contextWindow || 128000);
    setEditCompressionThreshold(model.compressionThreshold ?? 0.8);
    setEditThinkingSupported(model.thinkingSupported ?? model.capabilities.some((cap) => /think|reason/i.test(cap)));
    setEditThinkingLevels((model.thinkingLevels ?? ["low", "medium", "high"]).join(", "));
    setEditInputPrice(model.inputPricePerMillion ?? 0);
    setEditOutputPrice(model.outputPricePerMillion ?? 0);
  };

  const saveEditedModel = () => {
    if (!editingModel) return;
    const levels = editThinkingLevels.split(",").map((level) => level.trim()).filter(Boolean);
    onUpdateModel(editingModel.id, {
      contextWindow: Math.max(1, editContextWindow),
      compressionThreshold: Math.min(0.99, Math.max(0.5, editCompressionThreshold)),
      thinkingSupported: editThinkingSupported,
      thinkingLevels: editThinkingSupported ? levels : [],
      inputPricePerMillion: Math.max(0, editInputPrice),
      outputPricePerMillion: Math.max(0, editOutputPrice),
    });
    setEditingModel(null);
    notify("模型配置已更新");
  };

  const inferModelVendor = (modelName: string, gatewayVendorId?: string) => {
    const name = modelName.toLowerCase();
    if (/^claude|anthropic/.test(name)) return "anthropic";
    if (/^gpt-|^o[1-9]|openai/.test(name)) return "openai";
    if (/gemini|gemma/.test(name)) return "google";
    if (/deepseek/.test(name)) return "deepseek";
    return gatewayVendorId ?? "custom";
  };

  const activeCount = models.filter((m) => m.enabled).length;
  const activeGatewayCount = gateways.filter((g) => g.enabled).length;

  const groupFilteredGateways =
    groupFilter === null
      ? gateways
      : gateways.filter((g) =>
          modelGroups
            .find((x) => x.id === groupFilter)
            ?.gatewayIds.includes(g.id),
        );

  const filteredGateways =
    selectedVendor === "all"
      ? groupFilteredGateways
      : groupFilteredGateways.filter((g) => g.vendorId === selectedVendor);

  const modelOptions = useMemo(() => models.filter((m) => m.enabled), [models]);

  // -------------------------------------------------------------------------
  // Model group management
  // -------------------------------------------------------------------------

  const openCreateGroup = () => {
    setEditingGroup(null);
    setGroupName("");
    setGroupGatewayIds([]);
    setShowGroupModal(true);
  };

  const openEditGroup = (group: ModelGroup) => {
    setEditingGroup(group);
    setGroupName(group.name);
    setGroupGatewayIds(group.gatewayIds);
    setShowGroupModal(true);
  };

  const handleSaveGroup = (e: FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    onSaveGroup(editingGroup?.id ?? null, groupName, groupGatewayIds);
    setShowGroupModal(false);
  };

  const handleDeleteGroup = (group: ModelGroup) => {
    if (window.confirm(`删除模型组「${group.name}」？组内的网关不会被删除。`)) {
      onDeleteGroup(group.id);
      if (groupFilter === group.id) setGroupFilter(null);
    }
  };

  // -------------------------------------------------------------------------
  // Gateway save (with keyring + test)
  // -------------------------------------------------------------------------

  const handleSaveGateway = async (e: FormEvent) => {
    e.preventDefault();
    if (!gwName.trim() || !gwUrl.trim() || !gwKey.trim()) return;
    setSavingGateway(true);
    try {
      await onSaveGateway(gwName, gwUrl, gwKey, gwVendor);
      setGwName("");
      setGwUrl("");
      setGwKey("");
      setGwVendor("custom");
      setShowAddGateway(false);
      notify("网关已保存并测试通过");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      notify(`网关测试失败：${detail}`);
    } finally {
      setSavingGateway(false);
    }
  };

  // -------------------------------------------------------------------------
  // Gateway model discovery (list models registered on the gateway)
  // -------------------------------------------------------------------------

  const handleListModels = async (gateway: Gateway) => {
    setLoadingModels(gateway.id);
    try {
      const result = await testGateway(gateway.id, gateway.baseUrl);
      if (result.ok && result.models.length > 0) {
        setDiscoveredModels((prev) => ({ ...prev, [gateway.id]: result.models }));
        notify(`已获取 ${result.models.length} 个模型，可批量添加`);
      } else if (result.status === 429) {
        notify("网关限流（HTTP 429），请稍后重试");
      } else {
        notify(result.message || "网关未返回模型列表");
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      notify(`拉取模型列表失败：${detail}`);
    } finally {
      setLoadingModels(null);
    }
  };

  // -------------------------------------------------------------------------
  // Bulk add models (checkboxes → one-click add all)
  // -------------------------------------------------------------------------

  const existingApiModels = (gatewayId: string) =>
    new Set(
      models.filter((m) => m.gatewayId === gatewayId).map((m) => m.apiModel),
    );

  const availableToAdd = (gatewayId: string) => {
    const existing = existingApiModels(gatewayId);
    return (discoveredModels[gatewayId] ?? []).filter(
      (id) => !existing.has(id),
    );
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAll = () => {
    if (!addGatewayId) return;
    const addable = availableToAdd(addGatewayId);
    if (selectedIds.length === addable.length && addable.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(addable);
    }
  };

  const handleBulkAdd = () => {
    if (!addGatewayId) return;
    const toAdd: Model[] = selectedIds.map((apiModel) => ({
      id: crypto.randomUUID(),
      gatewayId: addGatewayId,
      vendorId: inferModelVendor(
        apiModel,
        gateways.find((gateway) => gateway.id === addGatewayId)?.vendorId,
      ),
      apiModel,
      displayName: apiModel,
      version: "",
      contextWindow: 128000,
      capabilities: [],
      enabled: true,
      protocol: /image|dall-e|gpt-image/i.test(apiModel)
        ? "images"
        : /claude|anthropic/i.test(apiModel)
          ? "anthropic"
          : "auto",
    }));
    if (toAdd.length === 0) {
      notify("请先勾选要添加的模型");
      return;
    }
    onAddModels(toAdd);
    notify(`已添加 ${toAdd.length} 个模型`);
    setAddGatewayId(null);
    setSelectedIds([]);
  };

  // -------------------------------------------------------------------------
  // Per-model connectivity test (with protocol auto-detection)
  // -------------------------------------------------------------------------

  const handleTestModel = async (model: Model) => {
    const gateway = gateways.find((g) => g.id === model.gatewayId);
    if (!gateway) return;
    setTesting(model.id);
    try {
      const modelName = `${model.displayName} ${model.apiModel}`.toLowerCase();
      const protocol = /gpt[-_]?image|dall[-_]?e|image/.test(modelName)
        ? "images"
        : /claude|anthropic/.test(modelName) || model.vendorId === "anthropic"
          ? "anthropic"
          : model.protocol && model.protocol !== "auto"
            ? model.protocol
            : undefined;
      const result = await testModel(gateway.id, gateway.baseUrl, model.apiModel, protocol);
      setTestResults((prev) => ({ ...prev, [model.id]: result }));
      if (result.ok) {
        // 回写实测协议，实现"智能识别"
        onUpdateModel(model.id, { protocol: result.protocol ?? model.protocol ?? "auto" });
        notify(`「${model.apiModel}」连接正常`);
      } else {
        notify(`「${model.apiModel}」测试失败`);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setTestResults((prev) => ({
        ...prev,
        [model.id]: {
          ok: false,
          latencyMs: null,
          protocol: null,
          message: detail,
        },
      }));
    } finally {
      setTesting(null);
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="page-view models-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">你的模型目录</div>
          <h1>配置模型</h1>
          <p>连接网关，批量添加模型，逐个测试连通性。协议自动识别。</p>
        </div>
        <button
          className="primary-button"
          onClick={() => setShowAddGateway(true)}
        >
          ＋ 添加网关
        </button>
      </div>

      <div className="group-bar">
        <div className="group-bar-head">
          <div>
            <span className="eyebrow">按网关组织模型</span>
            <strong>模型组</strong>
          </div>
          <button className="text-button" onClick={openCreateGroup}>
            ＋ 新建组
          </button>
        </div>
        <div className="group-chips">
          <button
            className={`group-chip ${groupFilter === null ? "active" : ""}`}
            onClick={() => {
              setGroupFilter(null);
              onSetActiveGroup(null);
            }}
          >
            全部
          </button>
          {modelGroups.map((group) => {
            const groupGatewayCount = gateways.filter((g) =>
              group.gatewayIds.includes(g.id),
            ).length;
            const isActive = groupFilter === group.id;
            return (
              <span className={`group-chip ${isActive ? "active" : ""}`} key={group.id}>
                <button
                  className="group-chip-main"
                  onClick={() => {
                    setGroupFilter(group.id);
                    onSetActiveGroup(group.id);
                  }}
                  title="点击筛选该组的网关"
                >
                  {group.name}
                  <em>{groupGatewayCount}</em>
                </button>
                <button
                  className="group-chip-edit"
                  title="重命名 / 调整成员"
                  onClick={() => openEditGroup(group)}
                >
                  ✎
                </button>
                <button
                  className="group-chip-del"
                  title="删除组"
                  onClick={() => handleDeleteGroup(group)}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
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
            {activeCount} 个已启用 · {activeGatewayCount} 个活动网关
          </span>
          <label className="inline-toggle">
            <input
              type="checkbox"
              checked={autoRouting}
              onChange={(e) => onSetAutoRouting(e.target.checked)}
            />
            <span className={`toggle small ${autoRouting ? "is-on" : ""}`}>
              <span />
            </span>
            失败自动路由
          </label>
        </div>
      </div>

      {gateways.length === 0 && (
        <div className="models-empty">
          <div className="empty-orb">◈</div>
          暂无网关。点击「添加网关」配置你的第一个 API 连接。
        </div>
      )}

      <div className="vendor-stack">
        {filteredGateways.map((gateway) => {
          const vendor = vendors.find((v) => v.id === gateway.vendorId);
          const gatewayModels = models.filter(
            (m) => m.gatewayId === gateway.id,
          );
          const vendorModelCount = gatewayModels.reduce((counts, model) => {
            const vendorId = model.vendorId ?? inferModelVendor(model.apiModel, gateway.vendorId);
            counts[vendorId] = (counts[vendorId] ?? 0) + 1;
            return counts;
          }, {} as Record<string, number>);
          const isExpanded = expandedGateway === gateway.id;
          return (
            <section className="vendor-card" key={gateway.id}>
              <button
                className="vendor-heading"
                onClick={() =>
                  setExpandedGateway(isExpanded ? null : gateway.id)
                }
              >
                <span
                  className="vendor-mark"
                  style={{ background: vendor?.accent ?? "#5367dc" }}
                >
                  {vendor?.mark ?? "+"}
                </span>
                <div>
                  <h2>{gateway.name}</h2>
                  <span>
                    {vendor?.name ?? "自定义"} · {gateway.baseUrl} ·{" "}
                    {gatewayModels.length} 个模型
                  </span>
                </div>
                <span className="vendor-chevron">
                  {isExpanded ? "⌃" : "⌄"}
                </span>
              </button>
              {isExpanded && (
                <div className="gateway-list">
                  <div className="gateway-block">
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
                          {gateway.enabled ? "已启用" : "未启用"}
                        </span>
                        <button
                          className="icon-button"
                          title="切换启用"
                          onClick={() => onToggleGateway(gateway.id)}
                        >
                          ⚡
                        </button>
                        <button
                          className="icon-button"
                          title="删除网关"
                          onClick={() => {
                            if (
                              window.confirm(
                                `删除网关「${gateway.name}」？其下所有模型也会被删除。`
                              )
                            ) {
                              onDeleteGateway(gateway.id);
                              setDiscoveredModels((prev) => {
                                const rest = { ...prev };
                                delete rest[gateway.id];
                                return rest;
                              });
                              notify("网关已删除");
                            }
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>

                    <div className="model-vendor-summary">
                      {Object.entries(vendorModelCount).map(([vendorId, count]) => (
                        <span key={vendorId}>
                          {vendors.find((vendor) => vendor.id === vendorId)?.name ?? "自定义"} · {count}
                        </span>
                      ))}
                    </div>

                    <div className="gateway-actions-bar">
                      <button
                        className="text-button"
                        disabled={loadingModels === gateway.id}
                        onClick={() => handleListModels(gateway)}
                      >
                        {loadingModels === gateway.id
                          ? "正在拉取网关模型列表…"
                          : discoveredModels[gateway.id]?.length
                            ? "⌕ 重新拉取网关模型列表"
                            : "⌕ 拉取网关支持的模型"}
                      </button>
                      <button
                        className="text-button"
                        onClick={() => {
                          setAddGatewayId(gateway.id);
                          setSelectedIds([]);
                        }}
                      >
                        ＋ 批量添加模型
                      </button>
                    </div>

                    {discoveredModels[gateway.id]?.length > 0 && (
                      <div className="gateway-model-picker">
                        <span>网关可用模型：</span>
                        <div>
                          {discoveredModels[gateway.id].map((id) => (
                            <span className="model-chip" key={id}>
                              {id}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {gatewayModels.length === 0 ? (
                      <div className="models-empty small">
                        暂无模型，点击「批量添加模型」从网关拉取
                      </div>
                    ) : (
                      <div className="model-list">
                        {gatewayModels.map((model) => {
                          const test = testResults[model.id];
                          const modelVendorId = model.vendorId ?? inferModelVendor(model.apiModel, gateway.vendorId);
                          return (
                            <div className="model-row" key={model.id} data-vendor={modelVendorId}>
                              <div className="model-name">
                                <span className="model-icon">◈</span>
                                <div>
                                  <strong>
                                    {model.displayName}
                                    <span
                                      className={`protocol-badge ${
                                        model.protocol ?? "auto"
                                      }`}
                                    >
                                      {protocolLabel(model.protocol)}
                                    </span>
                                  </strong>
                                  <span>{model.apiModel}</span>
                                </div>
                              </div>
                              <div className="model-tags">
                                {model.capabilities.length > 0 &&
                                  model.capabilities.slice(0, 3).map((cap) => (
                                    <span key={cap}>{cap}</span>
                                  ))}
                                <span>
                                  {Math.round(model.contextWindow / 1000)}k
                                  context
                                </span>
                              </div>
                              <div className="model-row-actions">
                                <button
                                  className={`model-default-button ${defaultModelId === model.id ? "active" : ""}`}
                                  title="设为聊天默认模型"
                                  onClick={() => onSetDefaultModel(model.id)}
                                >
                                  {defaultModelId === model.id ? "默认" : "设为默认"}
                                </button>
                                <button
                                  className="model-edit-button"
                                  title="修改模型配置"
                                  onClick={() => openEditModel(model)}
                                >
                                  配置
                                </button>
                                <button
                                  className="model-test-button"
                                  disabled={testing === model.id}
                                  onClick={() => handleTestModel(model)}
                                >
                                  {testing === model.id
                                    ? "测试中…"
                                    : "测试连通"}
                                </button>
                                <button
                                  className="model-enable"
                                  title={model.enabled ? "停用" : "启用"}
                                  onClick={() => onToggleModel(model.id)}
                                >
                                  <span
                                    className={`toggle small ${model.enabled ? "is-on" : ""}`}
                                  >
                                    <span />
                                  </span>
                                </button>
                                <button
                                  className="icon-button"
                                  title="删除模型"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `删除模型「${model.displayName}」？`
                                      )
                                    ) {
                                      onDeleteModel(model.id);
                                      notify("模型已删除");
                                    }
                                  }}
                                >
                                  ×
                                </button>
                              </div>
                              {test && (
                                <div
                                  className={`test-result ${test.ok ? "ok" : "fail"}`}
                                >
                                  {test.ok
                                    ? `✓ 连接正常${
                                        test.latencyMs != null
                                          ? ` · ${(test.latencyMs / 1000).toFixed(1)}s`
                                          : ""
                                      }${
                                        test.protocol
                                          ? ` · ${protocolLabel(test.protocol)}`
                                          : ""
                                      }`
                                    : `✗ ${test.message}`}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {editingModel && (
        <div className="modal-backdrop" onClick={() => setEditingModel(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">模型参数</div>
                <h2>{editingModel.displayName}</h2>
              </div>
              <button className="icon-button" onClick={() => setEditingModel(null)}>×</button>
            </div>
            <label>
              上下文窗口（tokens）
              <input type="number" min="1" value={editContextWindow} onChange={(e) => setEditContextWindow(Number(e.target.value))} />
            </label>
            <label>
              压缩阈值（0.5 - 0.99）
              <input type="number" min="0.5" max="0.99" step="0.05" value={editCompressionThreshold} onChange={(e) => setEditCompressionThreshold(Number(e.target.value))} />
              <small className="field-hint">达到上下文窗口的这个比例时，提示需要压缩上下文。</small>
            </label>
            <label className="modal-check-label">
              <input type="checkbox" checked={editThinkingSupported} onChange={(e) => setEditThinkingSupported(e.target.checked)} />
              支持思考 / 推理
            </label>
            {editThinkingSupported && (
              <label>
                支持的思考强度
                <input value={editThinkingLevels} onChange={(e) => setEditThinkingLevels(e.target.value)} placeholder="low, medium, high" />
                <small className="field-hint">用逗号分隔。不同网关字段可能不同，先用通用能力配置最稳。</small>
              </label>
            )}
            <label>
              输入价格（USD / 1M tokens）
              <input type="number" min="0" step="0.01" value={editInputPrice} onChange={(e) => setEditInputPrice(Number(e.target.value))} />
            </label>
            <label>
              输出价格（USD / 1M tokens）
              <input type="number" min="0" step="0.01" value={editOutputPrice} onChange={(e) => setEditOutputPrice(Number(e.target.value))} />
              <small className="field-hint">价格仅用于本地统计，可按官方价格或你的网关实际价格修改。</small>
            </label>
            <div className="modal-actions">
              <button className="ghost-button" onClick={() => setEditingModel(null)}>取消</button>
              <button className="primary-button" onClick={saveEditedModel}>保存配置</button>
            </div>
          </div>
        </div>
      )}

      {/* Add gateway modal */}
      {showAddGateway && (
        <div className="modal-backdrop" onClick={() => setShowAddGateway(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">连接一个服务</div>
                <h2>添加网关</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setShowAddGateway(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveGateway}>
              <label>
                网关名称
                <input
                  value={gwName}
                  onChange={(e) => setGwName(e.target.value)}
                  placeholder="例如：我的代理"
                  required
                />
              </label>
              <label>
                Base URL
                <input
                  value={gwUrl}
                  onChange={(e) => setGwUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  required
                />
              </label>
              <label>
                API Key
                <input
                  value={gwKey}
                  onChange={(e) => setGwKey(e.target.value)}
                  type="password"
                  placeholder="只保存在 Windows 凭据库"
                  required
                />
              </label>
              <label>
                厂商分类
                <select
                  value={gwVendor}
                  onChange={(e) => setGwVendor(e.target.value)}
                >
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="modal-security-note">
                密钥不会写入普通配置文件，仅保存在系统凭据库中。
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setShowAddGateway(false)}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={savingGateway}
                >
                  {savingGateway ? "保存中…" : "保存并测试"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Model group modal (create / edit) */}
      {showGroupModal && (
        <div className="modal-backdrop" onClick={() => setShowGroupModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">
                  {editingGroup ? "编辑模型组" : "创建模型组"}
                </div>
                <h2>{editingGroup ? "模型组设置" : "新建模型组"}</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setShowGroupModal(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveGroup}>
              <label>
                组名称
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="例如：公司 / 个人"
                  required
                />
              </label>
              <div className="field-label">包含的网关（可多选）</div>
              {gateways.length === 0 ? (
                <small className="field-hint">
                  暂无网关。请先「＋ 添加网关」，再创建模型组。
                </small>
              ) : (
                <div className="model-check-list group-gw-list">
                  {gateways.map((g) => (
                    <label
                      className={`model-check-row ${
                        groupGatewayIds.includes(g.id) ? "selected" : ""
                      }`}
                      key={g.id}
                    >
                      <input
                        type="checkbox"
                        checked={groupGatewayIds.includes(g.id)}
                        onChange={() =>
                          setGroupGatewayIds((prev) =>
                            prev.includes(g.id)
                              ? prev.filter((x) => x !== g.id)
                              : [...prev, g.id],
                          )
                        }
                      />
                      <span>{g.name}</span>
                      <em>{g.baseUrl}</em>
                    </label>
                  ))}
                </div>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setShowGroupModal(false)}
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={!groupName.trim()}
                >
                  {editingGroup ? "保存修改" : "创建"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk add models modal */}
      {addGatewayId && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setAddGatewayId(null);
            setSelectedIds([]);
          }}
        >
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">从网关批量导入</div>
                <h2>添加模型</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => {
                  setAddGatewayId(null);
                  setSelectedIds([]);
                }}
              >
                ×
              </button>
            </div>

            <div className="modal-model-picker">
              <div className="modal-model-picker-head">
                <span>
                  {gateways.find((g) => g.id === addGatewayId)?.name ?? "网关"} ·
                  支持的模型
                </span>
                <button
                  type="button"
                  className="text-button"
                  disabled={loadingModels === addGatewayId}
                  onClick={() => {
                    const gateway = gateways.find(
                      (g) => g.id === addGatewayId,
                    );
                    if (gateway) {
                      void handleListModels(gateway);
                      setSelectedIds([]);
                    }
                  }}
                >
                  {loadingModels === addGatewayId
                    ? "正在获取…"
                    : "⌕ 获取网关支持的模型"}
                </button>
              </div>

              {discoveredModels[addGatewayId]?.length > 0 ? (
                <>
                  <div className="bulk-toolbar">
                    <label className="check-all">
                      <input
                        type="checkbox"
                        checked={
                          availableToAdd(addGatewayId).length > 0 &&
                          selectedIds.length ===
                            availableToAdd(addGatewayId).length
                        }
                        onChange={toggleSelectAll}
                      />
                      全选
                    </label>
                    <span>
                      已选 {selectedIds.length} / {availableToAdd(addGatewayId).length}{" "}
                      个可添加模型
                    </span>
                  </div>
                  <div className="model-check-list">
                    {discoveredModels[addGatewayId].map((id) => {
                      const added = existingApiModels(addGatewayId).has(id);
                      return (
                        <label
                          className={`model-check-row ${added ? "added" : selectedIds.includes(id) ? "selected" : ""}`}
                          key={id}
                        >
                          <input
                            type="checkbox"
                            disabled={added}
                            checked={added || selectedIds.includes(id)}
                            onChange={() => toggleSelect(id)}
                          />
                          <span>{id}</span>
                          {added && <em>已添加</em>}
                        </label>
                      );
                    })}
                  </div>
                </>
              ) : (
                <small className="field-hint">
                  点击上方按钮从网关拉取真实注册的模型 ID，勾选后一键全部添加。
                  协议类型会自动识别，无需手动选择。
                </small>
              )}
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  setAddGatewayId(null);
                  setSelectedIds([]);
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={selectedIds.length === 0}
                onClick={handleBulkAdd}
              >
                一键全部添加{selectedIds.length > 0 ? `（${selectedIds.length}）` : ""}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
