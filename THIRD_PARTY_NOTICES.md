# 第三方组件声明

ArchLab 使用以下开源组件，各组件版权归其作者所有，按其许可证使用。
本清单以 package.json 直接依赖为准；传递依赖以 pnpm-lock.yaml 为准，
发布前用许可证扫描工具复核。

## 运行时依赖

| 组件 | 用途 | 许可证 |
| --- | --- | --- |
| hono | Web 框架 | MIT |
| @hono/node-server | Node 适配与静态文件 | MIT |
| zod | 输入校验 | MIT |
| better-sqlite3 | SQLite 驱动 | MIT |
| react | 前端 UI | MIT |
| react-dom | 前端渲染 | MIT |
| unpdf | PDF 文本抽取 | MIT |
| @modelcontextprotocol/sdk | MCP 服务协议 | MIT |

## 开发依赖

| 组件 | 用途 | 许可证 |
| --- | --- | --- |
| typescript | 类型系统与编译 | Apache-2.0 |
| vite | 前端构建 | MIT |
| @vitejs/plugin-react | React 构建插件 | MIT |
| vitest | 测试 | MIT |
| tsx | TypeScript 直接运行 | MIT |
| @types/node、@types/react、@types/react-dom、@types/better-sqlite3 | 类型声明 | MIT |
