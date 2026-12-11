# 第三方组件声明

ArchLab（作者：lutao）使用以下开源组件，各组件版权归其作者所有，
按其许可证使用。本清单与 `package.json` 的直接依赖逐项对齐
（版本范围以 package.json 为准，实际锁定版本以 pnpm-lock.yaml 为准）；
传递依赖以 pnpm-lock.yaml 为准，发布/软著申报前用许可证扫描工具复核。
新增、升级或移除依赖时，必须同步更新本清单（见
docs/soft-copyright-checklist.md「第三方依赖登记流程」）。

## 运行时依赖（dependencies）

| 组件 | 版本范围 | 用途 | 许可证 | 版权方（据组件 package.json / LICENSE） |
| --- | --- | --- | --- | --- |
| hono | ^4.10.0 | Web 框架 | MIT | Yusuke Wada |
| @hono/node-server | ^1.19.0 | Node 适配与静态文件 | MIT | Yusuke Wada |
| zod | ^4.1.0 | 输入校验 | MIT | Colin McDonnell |
| better-sqlite3 | ^12.4.1 | SQLite 驱动 | MIT | Joshua Wise |
| react | ^19.2.0 | 前端 UI | MIT | Meta Platforms, Inc. and affiliates |
| react-dom | ^19.2.0 | 前端渲染 | MIT | Meta Platforms, Inc. and affiliates |
| unpdf | ^3.0.0 | PDF 文本抽取 | MIT | Johann Schopplich |
| @modelcontextprotocol/sdk | ^1.32.2 | MCP 服务协议 | MIT | Anthropic, PBC |

说明：better-sqlite3 内置 SQLite 引擎源码，SQLite 本身为公有领域
（public domain）；其驱动层代码为 MIT，见上表。

## 开发依赖（devDependencies，不随产品分发）

| 组件 | 版本范围 | 用途 | 许可证 | 版权方 |
| --- | --- | --- | --- | --- |
| typescript | ^5.9.0 | 类型系统与编译 | Apache-2.0 | Microsoft Corp. |
| vite | ^7.1.0 | 前端构建 | MIT | Evan You |
| @vitejs/plugin-react | ^5.0.0 | React 构建插件 | MIT | Evan You |
| vitest | ^3.2.0 | 测试 | MIT | Anthony Fu |
| tsx | ^4.20.0 | TypeScript 直接运行 | MIT | Hiroki Osame |
| @types/node | ^24.0.0 | Node 类型声明 | MIT | DefinitelyTyped 贡献者 |
| @types/react | ^19.2.0 | React 类型声明 | MIT | DefinitelyTyped 贡献者 |
| @types/react-dom | ^19.2.0 | React DOM 类型声明 | MIT | DefinitelyTyped 贡献者 |
| @types/better-sqlite3 | ^7.6.13 | better-sqlite3 类型声明 | MIT | DefinitelyTyped 贡献者 |

## 运行时环境（非随附组件）

- Node.js（>=22）：MIT 许可证，部署环境自备，不随本软件源码分发。
- 构建工具链的传递依赖（如 esbuild，MIT）由 vite/tsx 引入，
  以 pnpm-lock.yaml 为准，不单独随附分发。

各组件许可证全文随其 npm 包分发（node_modules/<组件>/LICENSE），
本文件为声明索引，不替代许可证原文。
