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
| @capacitor/core | ^9.2.0 | 安卓端原生桥 | MIT | Ionic (OutSystems) |
| @capacitor/app | ^9.0.2 | 安卓返回键/生命周期 | MIT | Ionic (OutSystems) |
| @capacitor/preferences | ^9.0.2 | 安卓端非秘密本地存储 | MIT | Ionic (OutSystems) |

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
| @capacitor/cli | ^9.2.0 | Capacitor 工程同步工具 | MIT | Ionic (OutSystems) |
| @capacitor/android | ^9.2.0 | 安卓平台运行时（随 APK 分发） | MIT | Ionic (OutSystems) |

## 运行时环境（非随附组件）

- Node.js（>=22）：MIT 许可证，部署环境自备，不随本软件源码分发。
- 构建工具链的传递依赖（如 esbuild，MIT）由 vite/tsx 引入，
  以 pnpm-lock.yaml 为准，不单独随附分发。

各组件许可证全文随其 npm 包分发（node_modules/<组件>/LICENSE），
本文件为声明索引，不替代许可证原文。
## 内容：历年真题题库（CC BY-SA 4.0）

`content/past-exam.json` 中的 526 道综合知识历年真题（2020 年下半年—
2025 年下半年）来自开源仓库 `Zhang-986/ruankao-architect-practice`
（commit `e92c265`），其 NOTICE 声明题库 derived from
`wujiaming88/awesome-ruankao`（commit `16093de`），上游按
CC BY-SA 4.0（署名—相同方式共享）发布：
https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans

真题版权归原出题方所有，仅供个人学习交流。该内容包不属于 lutao
原创，软件著作权申请材料应排除 `content/past-exam.json`；再分发该
文件或其改编版本时，须保留本署名并以 CC BY-SA 4.0 相同方式共享。
导入时所做修改（去题干前缀、多空题标注作答空位、去重、剔除残缺题、
知识点粗映射、错答标 disputed）见 `content/past-exam.json` 的
`attribution.changes` 与 `scripts/import-past-exam.mjs`。

## 安卓端生成代码说明

`android/` 目录中由 Capacitor CLI 生成的工程骨架（Gradle 配置、模板
资源等）为第三方工具生成代码，不属于 lutao 原创材料，软著申报时排除；
其中 `SecureStorePlugin.java`、`MainActivity.java` 的插件注册、原创图标
与 `mobile/` 前端、`src/domain/mobile.ts` 等为 lutao 原创。AndroidX 等
安卓依赖由 Gradle 在构建时拉取，许可证以各自组件为准（多为 Apache-2.0），
发布前用许可证扫描工具复核。
