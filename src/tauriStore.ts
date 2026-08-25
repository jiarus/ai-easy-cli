import { invoke } from "@tauri-apps/api/core";
import type {
  ChatAttempt,
  ChatWithFallbackReply,
  GatewayTestResult,
  ModelTestResult,
} from "./types";

// ---------------------------------------------------------------------------
// Environment detection
// ---------------------------------------------------------------------------

export function isTauri(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

// ---------------------------------------------------------------------------
// Generic state section load / save
// ---------------------------------------------------------------------------

/**
 * Load a single section from state.json. Returns null if missing.
 */
export async function loadSection<T>(key: string): Promise<T | null> {
  if (!isTauri()) {
    try {
      const raw = localStorage.getItem(`clearai.${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  const value = await invoke<unknown>("load_state_section", { key });
  if (value === null || value === undefined) return null;
  return value as T;
}

/**
 * Save a single section into state.json.
 */
export async function saveSection<T>(key: string, value: T): Promise<void> {
  if (!isTauri()) {
    localStorage.setItem(`clearai.${key}`, JSON.stringify(value));
    return;
  }
  await invoke("save_state_section", { key, value });
}

// ---------------------------------------------------------------------------
// Keyring (credential storage)
// ---------------------------------------------------------------------------

export async function setGatewaySecret(
  gatewayId: string,
  secret: string,
): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_gateway_secret", { gatewayId, secret });
}

export async function deleteGatewaySecret(gatewayId: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_gateway_secret", { gatewayId });
}

export async function hasGatewaySecret(gatewayId: string): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("has_gateway_secret", { gatewayId });
}

export async function pickProjectDirectory(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("pick_project_directory");
}

// ---------------------------------------------------------------------------
// Gateway connectivity test
// ---------------------------------------------------------------------------

export async function testGateway(
  gatewayId: string,
  baseUrl: string,
): Promise<GatewayTestResult> {
  if (!isTauri()) {
    return { ok: false, status: 0, message: "非 Tauri 环境，无法测试", models: [] };
  }
  return invoke<GatewayTestResult>("test_gateway", { gatewayId, baseUrl });
}

// ---------------------------------------------------------------------------
// Chat (single model)
// ---------------------------------------------------------------------------

export async function sendChat(
  gatewayId: string,
  baseUrl: string,
  model: string,
  messages: { role: string; content: string }[],
): Promise<{ content: string; model: string }> {
  if (!isTauri()) {
    return {
      content: "[非 Tauri 环境] 聊天功能需要桌面运行时。",
      model,
    };
  }
  return invoke("send_chat", { gatewayId, baseUrl, model, messages });
}

// ---------------------------------------------------------------------------
// Chat with fallback chain
// ---------------------------------------------------------------------------

export async function sendChatWithFallback(
  attempts: ChatAttempt[],
  messages: { role: string; content: string }[],
): Promise<ChatWithFallbackReply> {
  if (!isTauri()) {
    return {
      content: "[非 Tauri 环境] 聊天功能需要桌面运行时。",
      model: attempts[0]?.model ?? "",
      gatewayId: attempts[0]?.gatewayId ?? "",
      routeResults: [],
    };
  }
  return invoke<ChatWithFallbackReply>("send_chat_with_fallback", {
    attempts,
    messages,
  });
}

// ---------------------------------------------------------------------------
// Single-model connectivity test
// ---------------------------------------------------------------------------

export async function testModel(
  gatewayId: string,
  baseUrl: string,
  model: string,
  protocol?: string,
): Promise<ModelTestResult> {
  if (!isTauri()) {
    return {
      ok: false,
      latencyMs: null,
      protocol: null,
      message: "非 Tauri 环境，无法测试",
    };
  }
  return invoke<ModelTestResult>("test_model", { gatewayId, baseUrl, model, protocol });
}

// ---------------------------------------------------------------------------
// Health check
// ---------------------------------------------------------------------------

export async function healthcheck(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const result = await invoke<{ ok: boolean; message: string }>("healthcheck");
    return result.ok;
  } catch {
    return false;
  }
}
