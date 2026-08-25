// 协议类型的人类可读标签
export function protocolLabel(protocol: string | null | undefined): string {
  if (protocol === "responses") return "Responses API";
  if (protocol === "chat-completions") return "Chat Completions";
  if (protocol === "anthropic") return "Anthropic API";
  if (protocol === "images") return "Images API";
  if (protocol === "auto" || !protocol) return "自动识别";
  return protocol;
}
