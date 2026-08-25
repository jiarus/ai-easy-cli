#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::Manager;

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

fn state_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir.join("state.json"))
}

fn read_state_json(app: &tauri::AppHandle) -> Result<Value, String> {
  let path = state_path(app)?;
  if !path.exists() {
    return Ok(json!({}));
  }
  let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
  if data.trim().is_empty() {
    return Ok(json!({}));
  }
  serde_json::from_str::<Value>(&data).map_err(|e| e.to_string())
}

fn write_state_json(app: &tauri::AppHandle, state: &Value) -> Result<(), String> {
  let path = state_path(app)?;
  let data = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
  std::fs::write(path, data).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Generic section load / save
// ---------------------------------------------------------------------------

/// Load a single section of state.json by key. Returns null if missing.
#[tauri::command]
fn load_state_section(app: tauri::AppHandle, key: String) -> Result<Value, String> {
  let state = read_state_json(&app)?;
  Ok(state.get(&key).cloned().unwrap_or(Value::Null))
}

/// Save a single section into state.json (read-modify-write).
#[tauri::command]
fn save_state_section(app: tauri::AppHandle, key: String, value: Value) -> Result<(), String> {
  let mut state = read_state_json(&app).unwrap_or_else(|_| json!({}));
  if state.is_null() {
    state = json!({});
  }
  state[&key] = value;
  write_state_json(&app, &state)
}

// ---------------------------------------------------------------------------
// Legacy typed state (kept for backward compat)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, Deserialize, Default)]
struct AppState {
  vendors: Value,
  gateways: Value,
  models: Value,
  projects: Value,
  sessions: Value,
  memories: Value,
  fallback_rules: Value,
}

#[tauri::command]
fn load_app_state(app: tauri::AppHandle) -> Result<Option<AppState>, String> {
  let path = state_path(&app)?;
  if !path.exists() {
    return Ok(None);
  }
  let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
  serde_json::from_str(&data).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_app_state(app: tauri::AppHandle, state: AppState) -> Result<(), String> {
  let path = state_path(&app)?;
  let data = serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?;
  std::fs::write(path, data).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_projects(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
  let state = read_state_json(&app)?;
  if state.get("projects").is_none() || state["projects"].is_null() {
    return Ok(Vec::new());
  }
  serde_json::from_value(state["projects"].clone()).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_projects(app: tauri::AppHandle, projects: Vec<Value>) -> Result<(), String> {
  let mut state = read_state_json(&app).unwrap_or_else(|_| json!({}));
  if state.is_null() {
    state = json!({});
  }
  state["projects"] = serde_json::to_value(projects).map_err(|e| e.to_string())?;
  write_state_json(&app, &state)
}

// ---------------------------------------------------------------------------
// Health check
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
struct Healthcheck {
  ok: bool,
  message: String,
}

#[tauri::command]
fn healthcheck() -> Healthcheck {
  Healthcheck {
    ok: true,
    message: "ClearAI backend ready".into(),
  }
}

// ---------------------------------------------------------------------------
// Keyring (credential storage)
// ---------------------------------------------------------------------------

#[tauri::command]
fn set_gateway_secret(gateway_id: String, secret: String) -> Result<(), String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|e| e.to_string())?;
  entry.set_password(&secret).map_err(|e| e.to_string())?;
  let saved = entry
    .get_password()
    .map_err(|e| format!("密钥写入后无法回读：{}", e))?;
  if saved != secret {
    return Err("密钥写入校验失败".into());
  }
  Ok(())
}

#[tauri::command]
fn delete_gateway_secret(gateway_id: String) -> Result<(), String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|e| e.to_string())?;
  match entry.delete_credential() {
    Ok(()) => Ok(()),
    Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

#[tauri::command]
async fn pick_project_directory() -> Option<String> {
  rfd::AsyncFileDialog::new()
    .set_title("选择项目目录")
    .pick_folder()
    .await
    .map(|handle| handle.path().to_string_lossy().to_string())
}

#[tauri::command]
fn has_gateway_secret(gateway_id: String) -> bool {
  keyring::Entry::new("clearai", &gateway_id)
    .and_then(|entry| entry.get_password())
    .is_ok()
}

// ---------------------------------------------------------------------------
// Gateway connectivity test
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
struct GatewayTestResult {
  ok: bool,
  status: u16,
  message: String,
  models: Vec<String>,
}

#[tauri::command]
async fn test_gateway(gateway_id: String, base_url: String) -> Result<GatewayTestResult, String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|e| e.to_string())?;
  let key = entry
    .get_password()
    .map_err(|e| format!("未找到该网关的 API Key（Windows 凭据库：{}）", e))?;
  let endpoint = api_endpoint(&base_url, "models");
  let response = reqwest::Client::new()
    .get(&endpoint)
    .bearer_auth(&key)
    .send()
    .await
    .map_err(|e| e.to_string())?;
  let status = response.status().as_u16();
  let ok = status >= 200 && status < 300;
  // Try to extract registered model ids (OpenAI-compatible: data[].id)
  let mut models: Vec<String> = Vec::new();
  if ok {
    if let Ok(body) = response.json::<Value>().await {
      if let Some(list) = body.get("data").and_then(|d| d.as_array()) {
        models = list
          .iter()
          .filter_map(|m| m.get("id").and_then(|i| i.as_str()))
          .map(|s| s.to_string())
          .collect();
      }
    }
  }
  Ok(GatewayTestResult {
    ok,
    status,
    message: if ok {
      if models.is_empty() {
        "网关连接正常（未返回模型列表）".into()
      } else {
        format!("网关连接正常，检测到 {} 个可用模型", models.len())
      }
    } else {
      format!("网关返回 HTTP {}", status)
    },
    models,
  })
}

// ---------------------------------------------------------------------------
// Chat (single model, non-streaming)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, Deserialize, Clone)]
struct ChatMessage {
  role: String,
  content: String,
}

#[derive(Debug, Serialize)]
struct ChatReply {
  content: String,
  model: String,
}

#[tauri::command]
async fn send_chat(
  gateway_id: String,
  base_url: String,
  model: String,
  messages: Vec<ChatMessage>,
) -> Result<ChatReply, String> {
  let key = keyring::Entry::new("clearai", &gateway_id)
    .and_then(|e| e.get_password())
    .map_err(|_| "未找到该网关的 API Key".to_string())?;
  let client = reqwest::Client::new();
  let outcome = try_chat_once(&client, &base_url, &key, &model, &messages, None, None).await;
  if outcome.ok {
    Ok(ChatReply {
      content: outcome.content.unwrap_or_default(),
      model,
    })
  } else {
    Err(outcome.message)
  }
}

// ---------------------------------------------------------------------------
// Chat with fallback chain
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ChatAttempt {
  gateway_id: String,
  base_url: String,
  model: String,
  #[serde(default)]
  protocol: Option<String>,
  #[serde(default)]
  thinking_level: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RouteResult {
  model: String,
  gateway_id: String,
  result: String,   // "success" | "failed"
  reason: Option<String>,
  latency_ms: Option<u64>,
  protocol: Option<String>, // "chat-completions" | "responses"
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatWithFallbackReply {
  content: String,
  model: String,
  gateway_id: String,
  route_results: Vec<RouteResult>,
  /// 成功那次尝试的真实 token 用量（网关返回 usage 时才有）
  input_tokens: Option<u64>,
  output_tokens: Option<u64>,
}

/// 单次模型尝试的结果（不包含 fallback 语义）。
struct AttemptOutcome {
  ok: bool,
  content: Option<String>,
  protocol: String, // chat-completions | responses | anthropic | images
  #[allow(dead_code)] // 保留：诊断字段
  status: u16,       // 0 表示网络错误
  message: String,   // 人类可读错误信息
  retriable: bool,   // 是否应继续尝试下一个备用模型
  input_tokens: Option<u64>,
  output_tokens: Option<u64>,
}

/// 从网关错误响应中提取可读信息（兼容 OpenAI error.message / FastAPI detail）。
fn extract_error_message(body: &str) -> String {
  if let Ok(v) = serde_json::from_str::<Value>(body) {
    if let Some(m) = v
      .get("error")
      .and_then(|e| e.get("message"))
      .and_then(|m| m.as_str())
    {
      return m.to_string();
    }
    if let Some(d) = v.get("detail").and_then(|d| d.as_str()) {
      return d.to_string();
    }
    if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
      return e.to_string();
    }
  }
  body.chars().take(200).collect()
}

/// 从 Chat Completions 成功响应中提取文本。
fn extract_cc_content(body: &str) -> Option<String> {
  let v: Value = serde_json::from_str(body).ok()?;
  v.get("choices")?
    .get(0)?
    .get("message")?
    .get("content")?
    .as_str()
    .map(|s| s.to_string())
}

/// 从 Chat Completions 成功响应中提取 usage（prompt/completion tokens）。
fn extract_cc_usage(body: &str) -> (Option<u64>, Option<u64>) {
  let v = match serde_json::from_str::<Value>(body) {
    Ok(v) => v,
    Err(_) => return (None, None),
  };
  let u = match v.get("usage") {
    Some(u) => u,
    None => return (None, None),
  };
  (
    u.get("prompt_tokens").and_then(|t| t.as_u64()),
    u.get("completion_tokens").and_then(|t| t.as_u64()),
  )
}

/// 判断 404/405 是否表示"网关没有这个端点/协议不匹配"，
/// 此时应自动切换到另一种 OpenAI 协议重试。
fn is_protocol_mismatch(status: u16, body: &str) -> bool {
  let low = body.to_lowercase();
  (status == 404 || status == 405)
    && (low.contains("page not found")
      || low.contains("no route")
      || low.contains("not found")
      || low.contains("unknown endpoint")
      || low.contains("method not allowed")
      || low.contains("not implemented"))
}

/// 规范化 base_url：去掉末尾斜杠，并剥离可能已包含的 /v1 段，
/// 返回网关根地址（如 https://code.ai.cs.ac.cn）。
/// 用户配置里 base_url 通常写成 https://host/v1，但 Responses API 固定是
/// /v1/responses，直接拼接会产生 /v1/v1/responses 的双前缀错误。
fn api_endpoint(base_url: &str, path: &str) -> String {
  let base = base_url.trim_end_matches('/');
  if base.ends_with("/v1") {
    format!("{base}/{path}")
  } else {
    format!("{base}/v1/{path}")
  }
}

/// 用 Responses API 协议发送一次请求（/v1/responses，强制 stream + store:false），
/// 从 SSE 流中拼接最终文本。
async fn try_anthropic(
  client: &reqwest::Client,
  base: &str,
  key: &str,
  model: &str,
  messages: &[ChatMessage],
) -> AttemptOutcome {
  let endpoint = if base.ends_with("/v1") {
    format!("{base}/messages")
  } else {
    format!("{base}/v1/messages")
  };
  let resp = match client
    .post(&endpoint)
    .header("x-api-key", key)
    .header("anthropic-version", "2023-06-01")
    .json(&json!({ "model": model, "max_tokens": 4096, "messages": messages }))
    .send()
    .await
  {
    Ok(r) => r,
    Err(e) => return AttemptOutcome { ok: false, content: None, protocol: "anthropic".into(), status: 0, message: format!("网络错误：{e}"), retriable: true, input_tokens: None, output_tokens: None },
  };
  let status = resp.status().as_u16();
  let raw = resp.text().await.unwrap_or_default();
  if status < 200 || status >= 300 {
    let msg = extract_error_message(&raw);
    return AttemptOutcome { ok: false, content: None, protocol: "anthropic".into(), status, message: format!("HTTP {status}：{msg}"), retriable: status >= 500 || status == 429, input_tokens: None, output_tokens: None };
  }
  let value = serde_json::from_str::<Value>(&raw).ok();
  let content = value.as_ref().and_then(|v| v.get("content")).and_then(|v| v.as_array()).and_then(|items| items.iter().find_map(|item| item.get("text").and_then(|t| t.as_str()))).map(String::from);
  match content {
    Some(content) if !content.trim().is_empty() => AttemptOutcome { ok: true, content: Some(content), protocol: "anthropic".into(), status, message: String::new(), retriable: false, input_tokens: None, output_tokens: None },
    _ => AttemptOutcome { ok: false, content: None, protocol: "anthropic".into(), status, message: "Anthropic API 响应缺少 content[].text".into(), retriable: false, input_tokens: None, output_tokens: None },
  }
}

async fn try_images(
  client: &reqwest::Client,
  base: &str,
  key: &str,
  model: &str,
  messages: &[ChatMessage],
) -> AttemptOutcome {
  let endpoint = api_endpoint(base, "images/generations");
  let prompt = messages.iter().rev().find(|m| m.role == "user").map(|m| m.content.as_str()).unwrap_or("Generate an image");
  let resp = match client.post(&endpoint).bearer_auth(key).json(&json!({ "model": model, "prompt": prompt, "n": 1, "size": "1024x1024" })).send().await {
    Ok(r) => r,
    Err(e) => return AttemptOutcome { ok: false, content: None, protocol: "images".into(), status: 0, message: format!("网络错误：{e}"), retriable: true, input_tokens: None, output_tokens: None },
  };
  let status = resp.status().as_u16();
  let raw = resp.text().await.unwrap_or_default();
  if status < 200 || status >= 300 {
    let msg = extract_error_message(&raw);
    return AttemptOutcome { ok: false, content: None, protocol: "images".into(), status, message: format!("HTTP {status}：{msg}"), retriable: status >= 500 || status == 429, input_tokens: None, output_tokens: None };
  }
  let value = serde_json::from_str::<Value>(&raw).ok();
  let content = value.as_ref().and_then(|v| v.get("data")).and_then(|v| v.get(0)).and_then(|item| item.get("url").or_else(|| item.get("b64_json"))).and_then(|v| v.as_str()).map(|value| if value.starts_with("http") { format!("![生成的图片]({value})") } else { format!("data:image/png;base64,{value}") });
  match content {
    Some(content) => AttemptOutcome { ok: true, content: Some(content), protocol: "images".into(), status, message: String::new(), retriable: false, input_tokens: None, output_tokens: None },
    None => AttemptOutcome { ok: false, content: None, protocol: "images".into(), status, message: "Images API 响应缺少 data[0].url 或 b64_json".into(), retriable: false, input_tokens: None, output_tokens: None },
  }
}

async fn try_responses(
  client: &reqwest::Client,
  base: &str,
  key: &str,
  model: &str,
  messages: &[ChatMessage],
  thinking_level: Option<&str>,
) -> AttemptOutcome {
  let endpoint = api_endpoint(base, "responses");
  let resp = match client
    .post(&endpoint)
    .bearer_auth(key)
    .json(&json!({
      "model": model,
      "input": messages,
      "store": false,
      "stream": true,
      "reasoning": thinking_level.map(|level| json!({ "effort": level })),
    }))
    .send()
    .await
  {
    Ok(r) => r,
    Err(e) => {
      return AttemptOutcome {
        ok: false,
        content: None,
        protocol: "responses".into(),
        status: 0,
        message: format!("网络错误：{e}"),
        retriable: true,
        input_tokens: None,
        output_tokens: None,
      };
    }
  };
  let status = resp.status().as_u16();
  let raw = resp.text().await.unwrap_or_default();

  if status != 200 {
    let msg = extract_error_message(&raw);
    let low = msg.to_lowercase();
    let subscription_blocked = low.contains("cannot use subscription")
      || low.contains("enable extra usage")
      || low.contains("extra usage");
    let retriable = !subscription_blocked
      && (status >= 500
        || status == 429
        || (status == 404 && (low.contains("no route") || low.contains("not found"))));
    let display_message = format!("HTTP {status}：{msg}");
    return AttemptOutcome {
      ok: false,
      content: None,
      protocol: "responses".into(),
      status,
      message: display_message,
      retriable,
      input_tokens: None,
      output_tokens: None,
    };
  }

  // SSE 解析：拼接所有 response.output_text.delta，
  // response.completed 事件中提取 usage（input/output tokens）后结束
  let mut content = String::new();
  let mut input_tokens: Option<u64> = None;
  let mut output_tokens: Option<u64> = None;
  for line in raw.lines() {
    let line = line.trim();
    if let Some(d) = line.strip_prefix("data:") {
      if let Ok(v) = serde_json::from_str::<Value>(d.trim()) {
        match v["type"].as_str() {
          Some("response.output_text.delta") => {
            if let Some(delta) = v["delta"].as_str() {
              content.push_str(delta);
            }
          }
          Some("response.completed") => {
            if let Some(u) = v.get("response").and_then(|r| r.get("usage")) {
              input_tokens = u.get("input_tokens").and_then(|t| t.as_u64());
              output_tokens = u.get("output_tokens").and_then(|t| t.as_u64());
            }
            break;
          }
          _ => {}
        }
      }
    }
  }

  if content.trim().is_empty() {
    return AttemptOutcome {
      ok: false,
      content: None,
      protocol: "responses".into(),
      status: 200,
      message: "Responses API 流式响应为空".into(),
      retriable: false,
      input_tokens: None,
      output_tokens: None,
    };
  }
  AttemptOutcome {
    ok: true,
    content: Some(content),
    protocol: "responses".into(),
    status: 200,
    message: String::new(),
    retriable: false,
    input_tokens,
    output_tokens,
  }
}

/// 对一个模型执行一次完整尝试：先试 Chat Completions，
/// 若网关没有该端点（404/405 协议不匹配）则自动切换 Responses API 再试一次。
async fn try_chat_once(
  client: &reqwest::Client,
  base_url: &str,
  key: &str,
  model: &str,
  messages: &[ChatMessage],
  protocol: Option<&str>,
  thinking_level: Option<&str>,
) -> AttemptOutcome {
  let base = base_url.trim_end_matches('/');

  if protocol == Some("anthropic") {
    return try_anthropic(client, base, key, model, messages).await;
  }
  if protocol == Some("images") {
    return try_images(client, base, key, model, messages).await;
  }
  if model.to_lowercase().contains("gpt-image") || model.to_lowercase().contains("dall-e") {
    return try_images(client, base, key, model, messages).await;
  }
  if model.to_lowercase().contains("claude") || model.to_lowercase().contains("anthropic") {
    return try_anthropic(client, base, key, model, messages).await;
  }
  // 已经探测/配置过协议时直接使用它，避免每次请求先打错端点。
  if protocol == Some("responses") {
    return try_responses(client, base, key, model, messages, thinking_level).await;
  }

  // --- 1. 先试 Chat Completions（最常见协议） ---
  let cc_endpoint = api_endpoint(base, "chat/completions");
  let mut payload = json!({ "model": model, "messages": messages, "stream": false });
  if let Some(level) = thinking_level {
    payload["reasoning_effort"] = json!(level);
  }
  let (status, raw_body) = match client
    .post(&cc_endpoint)
    .bearer_auth(key)
    .json(&payload)
    .send()
    .await
  {
    Ok(r) => {
      let status = r.status().as_u16();
      let body = r.text().await.unwrap_or_default();
      (status, body)
    }
    Err(e) => {
      return AttemptOutcome {
        ok: false,
        content: None,
        protocol: "chat-completions".into(),
        status: 0,
        message: format!("网络错误：{e}"),
        retriable: true,
        input_tokens: None,
        output_tokens: None,
      };
    }
  };

  if status == 200 {
    let (in_tok, out_tok) = extract_cc_usage(&raw_body);
    return match extract_cc_content(&raw_body) {
      Some(c) => AttemptOutcome {
        ok: true,
        content: Some(c),
        protocol: "chat-completions".into(),
        status: 200,
        message: String::new(),
        retriable: false,
        input_tokens: in_tok,
        output_tokens: out_tok,
      },
      None => AttemptOutcome {
        ok: false,
        content: None,
        protocol: "chat-completions".into(),
        status: 200,
        message: "响应缺少 choices[0].message.content".into(),
        retriable: false,
        input_tokens: None,
        output_tokens: None,
      },
    };
  }

  // 网关没有 /chat/completions 端点 → 自动切换 Responses API
  if is_protocol_mismatch(status, &raw_body) {
    return try_responses(client, base, key, model, messages, thinking_level).await;
  }

  // 其他错误：按状态决定是否值得路由到备用模型
  let msg = extract_error_message(&raw_body);
  let low = msg.to_lowercase();
  let subscription_blocked = low.contains("cannot use subscription")
    || low.contains("enable extra usage")
    || low.contains("extra usage");
  let retriable = !subscription_blocked
    && (status >= 500
      || status == 429
      || (status == 404
        && (low.contains("no route configured")
          || low.contains("model not found")
          || low.contains("model not supported"))));
  let display_message = format!("HTTP {status}：{msg}");
  AttemptOutcome {
    ok: false,
    content: None,
    protocol: "chat-completions".into(),
    status,
    message: display_message,
    retriable,
    input_tokens: None,
    output_tokens: None,
  }
}

#[tauri::command]
async fn send_chat_with_fallback(
  attempts: Vec<ChatAttempt>,
  messages: Vec<ChatMessage>,
) -> Result<ChatWithFallbackReply, String> {
  if attempts.is_empty() {
    return Err("未提供任何模型尝试".into());
  }
  let client = reqwest::Client::new();
  let mut route_results: Vec<RouteResult> = Vec::new();
  let mut last_error = String::new();

  for attempt in &attempts {
    let start = std::time::Instant::now();
    let key = match keyring::Entry::new("clearai", &attempt.gateway_id)
      .and_then(|e| e.get_password())
    {
      Ok(k) => k,
      Err(_) => {
        route_results.push(RouteResult {
          model: attempt.model.clone(),
          gateway_id: attempt.gateway_id.clone(),
          result: "failed".into(),
          reason: Some("未找到 API Key".into()),
          latency_ms: None,
          protocol: None,
        });
        last_error = "未找到 API Key".into();
        continue;
      }
    };

    let outcome = try_chat_once(
      &client,
      &attempt.base_url,
      &key,
      &attempt.model,
      &messages,
      attempt.protocol.as_deref(),
      attempt.thinking_level.as_deref(),
    ).await;
    let elapsed = start.elapsed().as_millis() as u64;
    route_results.push(RouteResult {
      model: attempt.model.clone(),
      gateway_id: attempt.gateway_id.clone(),
      result: if outcome.ok { "success" } else { "failed" }.into(),
      reason: if outcome.ok {
        None
      } else {
        Some(outcome.message.clone())
      },
      latency_ms: Some(elapsed),
      protocol: Some(outcome.protocol.clone()),
    });

    if outcome.ok {
      return Ok(ChatWithFallbackReply {
        content: outcome.content.unwrap_or_default(),
        model: attempt.model.clone(),
        gateway_id: attempt.gateway_id.clone(),
        route_results,
        input_tokens: outcome.input_tokens,
        output_tokens: outcome.output_tokens,
      });
    }

    last_error = outcome.message;
    if !outcome.retriable {
      break;
    }
  }

  // All attempts exhausted — surface the raw gateway error as-is
  Err(last_error)
}

// ---------------------------------------------------------------------------
// Single-model connectivity test (used by the model list "测试" button)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ModelTestResult {
  ok: bool,
  latency_ms: Option<u64>,
  protocol: Option<String>, // "chat-completions" | "responses"
  message: String,
}

/// 用一条最小消息（"ping"）实测某个模型在当前网关是否连通可用，
/// 同时自动探测协议类型（chat-completions / responses）。
#[tauri::command]
async fn test_model(
  gateway_id: String,
  base_url: String,
  model: String,
  protocol: Option<String>,
) -> Result<ModelTestResult, String> {
  let key = keyring::Entry::new("clearai", &gateway_id)
    .and_then(|e| e.get_password())
    .map_err(|_| "未找到该网关的 API Key".to_string())?;
  let client = reqwest::Client::new();
  let start = std::time::Instant::now();
  let messages = vec![ChatMessage {
    role: "user".into(),
    content: "ping".into(),
  }];
  let outcome = try_chat_once(
    &client,
    &base_url,
    &key,
    &model,
    &messages,
    protocol.as_deref(),
    None,
  ).await;
  let latency_ms = Some(start.elapsed().as_millis() as u64);
  Ok(ModelTestResult {
    ok: outcome.ok,
    latency_ms,
    protocol: Some(outcome.protocol.clone()),
    message: if outcome.ok {
      String::new()
    } else {
      outcome.message
    },
  })
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default().invoke_handler(tauri::generate_handler![
    healthcheck,
    set_gateway_secret,
    delete_gateway_secret,
    has_gateway_secret,
    pick_project_directory,
    test_gateway,
    send_chat,
    send_chat_with_fallback,
    test_model,
    load_app_state,
    save_app_state,
    load_projects,
    save_projects,
    load_state_section,
    save_state_section,
  ]).run(tauri::generate_context!()).expect("error while running ClearAI");
}

fn main() {
  run();
}
