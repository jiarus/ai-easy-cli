# ClearAI

面向程序员的 Windows AI 客户端原型，采用 Tauri + React + TypeScript。

## 本地运行

```powershell
npm install
npm run dev
```

浏览器预览地址：`http://127.0.0.1:1420/`

如果已安装 Rust、Cargo 和 Windows 构建工具，可以运行桌面壳：

```powershell
npm run tauri dev
```

## 已实现的体验层

- 收件箱 + 项目 + 归档/回收站入口
- 最近会话、置顶、搜索和上下文 Token 检查器
- 厂商 → 网关 → 模型版本分组管理
- 失败自动路由开关（默认关闭）
- 源模型到备用模型的可视化路由规则编辑
- 全局/项目级 Memory 列表和启停
- 浅色极简开发者工作区
- 添加网关的 API Key 表单

## 后端接入边界

`src-tauri/src/main.rs` 已提供 Windows Credential Manager 的密钥写入/删除/存在性命令，前端在 Tauri 环境会调用 `set_gateway_secret`。真实的 OpenAI 兼容请求、SSE、SQLite 会话持久化和自动更新需要在 Rust 运行时接入后端 Provider 层；浏览器预览使用本地演示数据，便于先验证交互和视觉。

Rust 工具链未包含在当前开发环境，因此本次已验证前端生产构建，未执行 `cargo check` 或 Windows 安装包构建。
