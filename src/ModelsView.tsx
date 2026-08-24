import { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FallbackRule, Model } from "./types";

const demoModelCatalog: Model[] = [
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

const demoInitialRules: FallbackRule[] = [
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
  { sourceModelId: "deepseek-v3", fallbackModelIds: [], enabled: false },
];

const demoVendors = [
  {
    id: "openai",
    name: "OpenAI",
    gateway: "官方网关",
    models: ["gpt-41", "gpt-41-mini"],
    mark: "O",
    accent: "#111827",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    gateway: "兼容代理",
    models: ["claude-sonnet"],
    mark: "A",
    accent: "#bd6b42",
  },
  {
    id: "self-hosted",
    name: "自建网关",
    gateway: "本地代理",
    models: ["deepseek-v3"],
    mark: "↗",
    accent: "#4461d7",
  },
];

const modelCatalog: Model[] = [];
const initialRules: FallbackRule[] = [];
const vendors: typeof demoVendors = [];

export default function ModelsView() {
  const [selectedVendor, setSelectedVendor] = useState("all");
  const [expandedVendor, setExpandedVendor] = useState("openai");
  const [showAdd, setShowAdd] = useState(false);
  const [autoRouting, setAutoRouting] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [localModels, setLocalModels] = useState(modelCatalog);
  const [rules, setRules] = useState(initialRules);
  const [gatewayName, setGatewayName] = useState("");
  const [gatewayUrl, setGatewayUrl] = useState("");
  const [gatewayKey, setGatewayKey] = useState("");
  const [savingGateway, setSavingGateway] = useState(false);
  const [customGateways, setCustomGateways] = useState<
    Array<{ id: string; name: string; baseUrl: string }>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem("clearai.gateways") ?? "[]");
    } catch {
      return [];
    }
  });
  const filteredVendors =
    selectedVendor === "all"
      ? vendors
      : vendors.filter((vendor) => vendor.id === selectedVendor);
  const activeCount = localModels.filter((model) => model.enabled).length;

  const modelName = (id: string) =>
    localModels.find((model) => model.id === id)?.displayName ?? id;
  const modelOptions = useMemo(
    () => localModels.filter((model) => model.enabled),
    [localModels],
  );

  const toggleFallback = (sourceId: string, targetId: string) => {
    setRules((current) =>
      current.map((rule) => {
        if (rule.sourceModelId !== sourceId) return rule;
        const exists = rule.fallbackModelIds.includes(targetId);
        return {
          ...rule,
          fallbackModelIds: exists
            ? rule.fallbackModelIds.filter((id) => id !== targetId)
            : [...rule.fallbackModelIds, targetId],
        };
      }),
    );
  };

  const saveGateway = async () => {
    setSavingGateway(true);
    try {
      const gatewayId = `gateway-${Date.now()}`;
      if (!gatewayName.trim() || !gatewayUrl.trim() || !gatewayKey.trim())
        return;
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("set_gateway_secret", {
          gatewayId,
          secret: gatewayKey.trim(),
        });
        const result = await invoke<{ ok: boolean; message: string }>(
          "test_gateway",
          { gatewayId, baseUrl: gatewayUrl.trim() },
        );
        if (!result.ok) throw new Error(result.message);
      }
      const stored = JSON.parse(
        localStorage.getItem("clearai.gateways") ?? "[]",
      );
      const savedGateway = {
        id: gatewayId,
        name: gatewayName.trim(),
        baseUrl: gatewayUrl.trim(),
        enabled: true,
        secretConfigured: true,
      };
      localStorage.setItem(
        "clearai.gateways",
        JSON.stringify([...stored, savedGateway]),
      );
      setCustomGateways((current) => [...current, savedGateway]);
      setShowAdd(false);
      setGatewayName("");
      setGatewayUrl("");
      setGatewayKey("");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      window.alert(`网关测试失败：${detail}`);
    } finally {
      setSavingGateway(false);
    }
  };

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
          <span className="muted">{activeCount} 个已启用模型</span>
          <label className="inline-toggle">
            <input
              type="checkbox"
              checked={autoRouting}
              onChange={(event) => setAutoRouting(event.target.checked)}
            />
            <span className={`toggle small ${autoRouting ? "is-on" : ""}`}>
              <span />
            </span>
            失败自动路由
          </label>
        </div>
      </div>
      <div className="vendor-stack">
        {filteredVendors.map((vendor) => (
          <section className="vendor-card" key={vendor.id}>
            <button
              className="vendor-heading"
              onClick={() =>
                setExpandedVendor(expandedVendor === vendor.id ? "" : vendor.id)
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
                  {vendor.gateway} · {vendor.models.length} 个模型
                </span>
              </div>
              <span className="vendor-chevron">
                {expandedVendor === vendor.id ? "⌃" : "⌄"}
              </span>
            </button>
            {expandedVendor === vendor.id && (
              <div className="gateway-list">
                <div className="gateway-block">
                  <div className="gateway-heading">
                    <div>
                      <strong>{vendor.gateway}</strong>
                      <span>
                        {vendor.id === "openai"
                          ? "https://api.openai.com/v1"
                          : vendor.id === "anthropic"
                            ? "https://gateway.example.com/v1"
                            : "http://localhost:8080/v1"}
                      </span>
                    </div>
                    <div className="gateway-actions">
                      <span
                        className={`gateway-status ${vendor.id !== "self-hosted" ? "on" : ""}`}
                      >
                        <i />
                        {vendor.id !== "self-hosted" ? "已连接" : "未启用"}
                      </span>
                      <button className="icon-button">···</button>
                    </div>
                  </div>
                  <div className="model-list">
                    {vendor.models.map((modelId) => {
                      const model = localModels.find(
                        (item) => item.id === modelId,
                      )!;
                      return (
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
                              {Math.round(model.contextWindow / 1000)}k context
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
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
      {customGateways.length > 0 && (
        <section className="vendor-card custom-gateway-card">
          <div className="vendor-heading">
            <span className="vendor-mark" style={{ background: "#5367dc" }}>
              +
            </span>
            <div>
              <h2>我的网关</h2>
              <span>{customGateways.length} 个已保存连接</span>
            </div>
          </div>
          <div className="gateway-list">
            {customGateways.map((gateway) => (
              <div className="gateway-block" key={gateway.id}>
                <div className="gateway-heading">
                  <div>
                    <strong>{gateway.name}</strong>
                    <span>{gateway.baseUrl}</span>
                  </div>
                  <span className="gateway-status on">
                    <i />
                    已保存
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="routing-card">
        <div>
          <div className="eyebrow">可控的备用链</div>
          <h2>失败时，才切换</h2>
          <p>自动路由不会接管你的模型选择，只使用明确配置的备用模型。</p>
          <button
            className="text-button"
            onClick={() => setShowRules((value) => !value)}
          >
            {showRules ? "收起备用链规则 ↑" : "展开并配置备用链 →"}
          </button>
        </div>
        <div className="routing-preview">
          <div className="routing-preview-head">
            <button
              className={`toggle ${autoRouting ? "is-on" : ""}`}
              onClick={() => setAutoRouting((value) => !value)}
            >
              <span />
            </button>
            <strong>{autoRouting ? "已开启" : "已关闭"}</strong>
          </div>
          {rules.slice(0, 2).map((rule) => (
            <div className="mini-rule" key={rule.sourceModelId}>
              <span>{modelName(rule.sourceModelId)}</span>
              <b>→</b>
              <span>
                {rule.fallbackModelIds.map(modelName).join(" · ") || "未配置"}
              </span>
            </div>
          ))}
        </div>
        {showRules && (
          <div className="rule-config">
            {rules.map((rule) => (
              <div className="rule-card" key={rule.sourceModelId}>
                <div className="rule-card-head">
                  <label>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() =>
                        setRules((current) =>
                          current.map((item) =>
                            item.sourceModelId === rule.sourceModelId
                              ? { ...item, enabled: !item.enabled }
                              : item,
                          ),
                        )
                      }
                    />
                    {modelName(rule.sourceModelId)} 失败后
                  </label>
                  <span>{rule.enabled ? "规则启用" : "规则停用"}</span>
                </div>
                <div className="fallback-list">
                  {modelOptions
                    .filter((model) => model.id !== rule.sourceModelId)
                    .map((model) => {
                      const selected = rule.fallbackModelIds.includes(model.id);
                      return (
                        <label
                          className={`fallback-option ${selected ? "selected" : ""}`}
                          key={model.id}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() =>
                              toggleFallback(rule.sourceModelId, model.id)
                            }
                          />
                          {model.displayName}
                        </label>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        )}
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
              <input
                value={gatewayName}
                onChange={(event) => setGatewayName(event.target.value)}
                placeholder="例如：我的代理"
              />
            </label>
            <label>
              Base URL
              <input
                value={gatewayUrl}
                onChange={(event) => setGatewayUrl(event.target.value)}
                placeholder="https://api.example.com/v1"
              />
            </label>
            <label>
              API Key
              <input
                value={gatewayKey}
                onChange={(event) => setGatewayKey(event.target.value)}
                type="password"
                placeholder="只保存在 Windows 凭据库"
              />
            </label>
            <div className="modal-security-note">
              密钥不会写入普通配置文件。
            </div>
            <div className="modal-actions">
              <button
                className="ghost-button"
                onClick={() => setShowAdd(false)}
              >
                取消
              </button>
              <button
                className="primary-button"
                disabled={savingGateway}
                onClick={saveGateway}
              >
                {savingGateway ? "保存中…" : "保存并测试"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
