@echo off
call "D:\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set "PATH=C:\Users\ZhangJiaRu\.cargo\bin;%PATH%"
set "CARGO_BUILD_TARGET=x86_64-pc-windows-msvc"
cd /d D:\codex-workspace\ai-easy-client
npm run tauri dev
