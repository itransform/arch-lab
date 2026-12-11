# 架构师学习台 · ArchLab

软考系统架构设计师刷题与备考工作台：以理解架构知识点原理为核心，
覆盖综合知识、案例分析与论文三科，支持多人邀请制使用、数据按用户隔离。

作者：lutao © 2026 · V1.0.0

## 特性

- 知识精讲：知识点覆盖地图、五阶段学习路径、精讲卡与变式训练
- 刷题与复习：题源可信度标注、SM-2 间隔复习、错题自动进复习队列
- 全真模拟：三科模拟考、判分完整性、成绩复盘与三科分数预测
- 题库管理：Markdown / 批量文本 / PDF 导入、完整性校验、审核区
- AI 辅导：多模型配置、答题解析、诊断与学习计划（Mock 结果透明标注）
- 多人使用：邀请注册、管理员/成员角色、个人数据隔离
- 专注模式：极简文档风界面，适合在公司低调刷题
- MCP + CLI：AI 客户端工具接入（个人令牌鉴权）、备份恢复、用户与题库管理

## 快速开始

```bash
pnpm install
pnpm dev          # 后端 http://127.0.0.1:8080
pnpm dev:web      # 前端开发服务器 http://127.0.0.1:5173
```

首次打开页面时创建管理员账号；之后由管理员生成邀请码给同事注册。

生产构建与运行：

```bash
pnpm build
pnpm start
```

Docker 部署（阿里云轻量为主线、Caddy 自动 HTTPS）见 [docs/deploy.md](docs/deploy.md)；
完整使用说明见 [docs/manual.md](docs/manual.md)；
功能对齐验收见 [docs/acceptance.md](docs/acceptance.md)。

## 配置（环境变量）

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `ARCHLAB_MODE` | `local` 本地 / `public` 公网 | `local` |
| `ARCHLAB_HOST` | 监听地址 | 本地 `127.0.0.1`，公网 `0.0.0.0` |
| `ARCHLAB_PORT` | 端口 | `8080` |
| `ARCHLAB_DB_PATH` | SQLite 数据库路径 | `~/.archlab/archlab.db` |
| `ARCHLAB_ADMIN_USERNAME` / `ARCHLAB_ADMIN_PASSWORD` | 首次启动自动创建管理员（公网模式无管理员时必填） | — |
| `ARCHLAB_COOKIE_SECURE` | `1` 时会话 cookie 带 Secure（HTTPS 部署开启） | 关 |
| `ARCHLAB_SECRET` | LLM API Key 加密密钥（公网模式必填） | 本地自动生成 |
| `ARCHLAB_MCP_TOKEN` | MCP 服务个人 API 令牌（`archlab token create` 生成） | — |

## 数据

全部数据存于单个 SQLite 文件（WAL 模式），备份即复制该文件。
题库与精讲内容全员共享只读；答题、错题、记忆卡、模拟考、论文、
计划与设置按用户隔离。

## 许可

专有软件，保留所有权利。见 [LICENSE](LICENSE)；
第三方组件声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
