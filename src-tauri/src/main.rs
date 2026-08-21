#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;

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
  entry.set_password(&secret).map_err(|error| error.to_string())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![healthcheck, set_gateway_secret, delete_gateway_secret, has_gateway_secret])
    .run(tauri::generate_context!())
    .expect("error while running ClearAI");
}

fn main() { run(); }
