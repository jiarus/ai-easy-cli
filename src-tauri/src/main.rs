#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::Manager;

#[derive(Debug, Serialize, Deserialize, Default)]
struct AppState { vendors: serde_json::Value, gateways: serde_json::Value, models: serde_json::Value, projects: serde_json::Value, sessions: serde_json::Value, memories: serde_json::Value, fallback_rules: serde_json::Value }

fn state_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
  std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
  Ok(dir.join("state.json"))
}

#[derive(Debug, Serialize, Deserialize)]
struct ChatMessage { role: String, content: String }

#[derive(Debug, Serialize)]
struct ChatReply { content: String, model: String }

#[derive(Debug, Serialize)]
struct GatewayTestResult {
  ok: bool,
  status: u16,
  message: String,
}

#[derive(Debug, Serialize)]
struct Healthcheck {
  ok: bool,
  message: String,
}

#[tauri::command]
fn healthcheck() -> Healthcheck {
  Healthcheck { ok: true, message: "ClearAI backend ready".into() }
}

#[tauri::command]
fn set_gateway_secret(gateway_id: String, secret: String) -> Result<(), String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|error| error.to_string())?;
  entry.set_password(&secret).map_err(|error| error.to_string())?;
  let saved = entry.get_password().map_err(|error| format!("密钥写入后无法回读：{}", error))?;
  if saved != secret { return Err("密钥写入校验失败".into()); }
  Ok(())
}

#[tauri::command]
fn delete_gateway_secret(gateway_id: String) -> Result<(), String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|error| error.to_string())?;
  entry.delete_credential().map_err(|error| error.to_string())
}

#[tauri::command]
fn has_gateway_secret(gateway_id: String) -> bool {
  keyring::Entry::new("clearai", &gateway_id)
    .and_then(|entry| entry.get_password())
    .is_ok()
}

#[tauri::command]
async fn test_gateway(gateway_id: String, base_url: String) -> Result<GatewayTestResult, String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|error| error.to_string())?;
  let key = entry.get_password().map_err(|error| format!("未找到该网关的 API Key（Windows 凭据库：{}）", error))?;
  let endpoint = format!("{}/models", base_url.trim_end_matches('/'));
  let response = reqwest::Client::new()
    .get(endpoint)
    .bearer_auth(key)
    .send().await.map_err(|error| error.to_string())?;
  let status = response.status().as_u16();
  let ok = response.status().is_success();
  Ok(GatewayTestResult { ok, status, message: if ok { "网关连接正常".into() } else { format!("网关返回 HTTP {}", status) } })
}

#[tauri::command]
async fn send_chat(gateway_id: String, base_url: String, model: String, messages: Vec<ChatMessage>) -> Result<ChatReply, String> {
  let entry = keyring::Entry::new("clearai", &gateway_id).map_err(|error| error.to_string())?;
  let key = entry.get_password().map_err(|_| "未找到该网关的 API Key".to_string())?;
  let endpoint = format!("{}/chat/completions", base_url.trim_end_matches('/'));
  let response = reqwest::Client::new().post(endpoint).bearer_auth(key)
    .json(&serde_json::json!({ "model": model, "messages": messages, "stream": false }))
    .send().await.map_err(|error| error.to_string())?;
  let status = response.status();
  let body: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;
  if !status.is_success() { return Err(format!("HTTP {}: {}", status.as_u16(), body.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str()).unwrap_or("请求失败"))); }
  let content = body.get("choices").and_then(|c| c.get(0)).and_then(|c| c.get("message")).and_then(|m| m.get("content")).and_then(|c| c.as_str()).ok_or_else(|| "响应缺少 choices[0].message.content".to_string())?;
  Ok(ChatReply { content: content.to_string(), model })
}

#[tauri::command]
fn load_app_state(app: tauri::AppHandle) -> Result<Option<AppState>, String> {
  let path = state_path(&app)?;
  if !path.exists() { return Ok(None); }
  let data = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
  serde_json::from_str(&data).map(Some).map_err(|error| error.to_string())
}

#[tauri::command]
fn save_app_state(app: tauri::AppHandle, state: AppState) -> Result<(), String> {
  let path = state_path(&app)?;
  let data = serde_json::to_vec_pretty(&state).map_err(|error| error.to_string())?;
  std::fs::write(path, data).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![healthcheck, set_gateway_secret, delete_gateway_secret, has_gateway_secret, test_gateway, send_chat, load_app_state, save_app_state])
    .run(tauri::generate_context!())
    .expect("error while running ClearAI");
}

fn main() { run(); }
