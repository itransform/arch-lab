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
