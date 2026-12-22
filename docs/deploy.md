# ArchLab 部署手册

作者：lutao © 2026。适用版本 V1.0.0。

ArchLab 是单机单实例应用：Node 服务 + SQLite 单文件数据库，
Docker Compose 编排 app 与 Caddy（反代 + 自动 HTTPS）。
个人与小团队（同事邀请制）使用足够，不需要独立数据库服务。

## 选型建议（便宜、不折腾）

- 阿里云轻量应用服务器 2 核 2G 起步（新用户直购档约 68 元/年，以官网下单页为准，
  只买一年，续费价明显更高，到期前再评估迁移）；地域选离自己近的内地节点。
- 系统镜像选 Ubuntu 24.04。安全组只放行 22（SSH，建议改端口/限 IP）、80、443。
- 先用服务器 IP 上线自用/小范围邀请；绑域名需先完成 ICP 备案（个人备案用中性
  网站名、如实描述个人学习用途），备案通过后再绑域名开 HTTPS。不要为了免备案
  买境外高价机器，年成本差数倍且跨境网络不稳定。

## 部署步骤

```bash
# 1. 服务器装 Docker（Ubuntu）
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # 重新登录生效

# 2. 拉取代码并配置
git clone <仓库地址> archlab && cd archlab
cp .env.example .env
# 编辑 .env，至少设置：
#   ARCHLAB_ADMIN_USERNAME=admin
#   ARCHLAB_ADMIN_PASSWORD=<强密码，首次启动创建管理员>
#   ARCHLAB_SECRET=<随机长字符串，如 openssl rand -hex 32>
#   ARCHLAB_DOMAIN=            # 先 IP 访问留空；备案后填域名

# 3. 启动
docker compose up -d --build
docker compose ps
curl http://127.0.0.1/api/health
```

浏览器打开 `http://<服务器IP>/`，用管理员账号登录，
在「题库/导入/审核」里维护题库，在「AI 设置」里配置模型（可选），
给同事发邀请码注册（管理员在界面或 CLI 生成邀请）。

公网模式强制校验：未设置 `ARCHLAB_SECRET`、或无管理员且未设置
`ARCHLAB_ADMIN_PASSWORD` 时，服务拒绝启动，避免公网裸奔或被抢先初始化。
管理员创建后可把 `.env` 里的 `ARCHLAB_ADMIN_PASSWORD` 删掉；
`ARCHLAB_SECRET` 必须保留且妥善备份，丢失后已加密保存的 LLM API Key 无法解密。

## 绑域名与 HTTPS

1. 域名实名认证后在阿里云提交 ICP 备案，审核通过拿到备案号。
2. DNS 把域名 A 记录指向服务器 IP。
3. `.env` 设置 `ARCHLAB_DOMAIN=study.example.com` 与 `ARCHLAB_COOKIE_SECURE=1`。
4. `docker compose up -d`，Caddy 自动申请 Let's Encrypt 证书并强制 HTTPS。
5. 页面底部按要求展示备案号（如适用）。

## 备份与恢复

数据全部在 Docker 卷 `archlab-data` 的 `/data/archlab.db` 单文件。

```bash
# 在线备份（服务运行中可执行，生成一致性快照）
docker compose exec app node dist/cli.js backup --out /data/backup-$(date +%F).db
docker compose cp app:/data/backup-$(date +%F).db ./

# 恢复（先停服，恢复会自动留存当前库副本）
docker compose stop app
docker compose run --rm app node dist/cli.js restore /data/<备份文件>
docker compose start app
```

建议：每周备份一次并拷到本地/对象存储；升级前必备份。
本地非 Docker 部署同理：`archlab backup` / `archlab restore <文件>`。

恢复会先在同文件系统的临时副本应用受支持的迁移，并核对必要表、字段（含默认值）、外键、索引（含唯一性与部分索引谓词）及 SQLite 完整性；通过后才另存当前库、替换目标。原备份不修改。校验针对应用所需迁移结构，并非任意 SQLite 约束的语义证明；迁移记录以连续版本序列和实际结构验证为准，名称不是迁移选择条件。遇到结构异常、不支持的迁移版本或迁移前后已有表记录减少时拒绝恢复，不覆盖当前库。

恢复必须保持服务与其他数据库写入者停止。候选备份或当前库存在非空 SQLite WAL / journal 时会拒绝恢复，以免遗漏未合并数据；**不要手工删除这些文件**。先保留库及其 sidecar 的完整副本，在可以安全打开原库的情况下正常完成检查点、正常关闭，或用 `backup` 生成一致性的单文件快照后再重试。恢复前自动保存的 `pre-restore-*.db` 也应妥善保留。

## 升级

```bash
git pull
docker compose up -d --build   # 数据库迁移自动幂等执行
```

## 安全清单

- [ ] `.env` 不进 Git，`ARCHLAB_SECRET` 与管理员密码为强随机值且已离线备份
- [ ] 安全组只开 22/80/443，SSH 禁密码登录或限源 IP
- [ ] 邀请制注册，不开放公开注册；离职同事及时禁用账号并吊销其 API 令牌
- [ ] LLM API Key 只在「AI 设置」录入（加密落库、脱敏展示），不写进代码/聊天记录
- [ ] 每用户 AI 用量限额已设置，防止 Key 被刷爆
- [ ] 定期备份并验证可恢复（`archlab restore` 会先校验完整性）
- [ ] 绑域名前完成备案；不对外公开运营、不收费（超出个人/小团队范围需重新评估合规）
- [ ] 题库内容只导入自有/已授权资料，AI 生成题经审核后才进组卷

## 常见问题

- 启动报「公网模式拒绝启动」：检查 `.env` 的 `ARCHLAB_SECRET` 与
  `ARCHLAB_ADMIN_PASSWORD` 是否设置，`docker compose logs app` 看详情。
- 忘记管理员密码：停服后用 CLI 新建管理员
  `docker compose run --rm app node dist/cli.js users create --username <名> --password <新密码> --role admin`。
- 换服务器：备份数据库文件，在新机部署后恢复即可，内容包随代码种子导入。
