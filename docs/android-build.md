# ArchLab 安卓端构建与直装说明

作者：lutao。安卓端为 Capacitor 套壳，复用现有 React 与后端 API；
仅供本人与同事直装 APK，不上应用商店。最低安卓版本 8.0（API 26）。

> ⚠️ 应用包名暂拟 `com.lutao.archlab`，**定版后不可改**：改包名等于
> 新应用，旧版登录与本地进度不迁移。正式分发前请最终确认包名。

## 环境要求

- Node.js >= 22、pnpm 10
- JDK 21（Capacitor 9 要求）
- Android SDK：platform 37、build-tools（Android Studio 或 cmdline-tools 安装）
- 环境变量 `ANDROID_HOME` 指向 SDK 目录

## 构建步骤

```bash
pnpm install
node scripts/generate-android-assets.mjs   # 生成图标/启动图 PNG（不进 Git）
pnpm build:mobile                          # 构建移动前端到 dist-mobile/
npx cap sync android                       # 同步到安卓工程
cd android && ./gradlew assembleDebug      # 调试 APK
```

调试 APK 产物：`android/app/build/outputs/apk/debug/app-debug.apk`，
可直接传到手机安装（需允许“安装未知应用”）。

注意：`android/gradle/wrapper/gradle-wrapper.jar` 为二进制文件，
不随 Git 快照分发；若缺失，先装 Gradle 9.8.2 后在 `android/` 执行
`gradle wrapper --gradle-version 9.8.2` 重新生成，或用 Android Studio
打开 `android/` 目录自动修复。

## 正式签名（覆盖升级必须同签名）

1. 生成签名密钥（只做一次，妥善离线备份，丢失后无法覆盖升级）：

   ```bash
   keytool -genkeypair -v -keystore archlab-release.jks -alias archlab \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

2. 把 `archlab-release.jks` 放到仓库外安全位置（如加密 U 盘 + 密码管理器
   备份两份），**永不提交 Git**（`.gitignore` 已拦截 `*.jks`）。
3. 在 `android/keystore.properties`（同样不进 Git）填写：

   ```properties
   storeFile=/绝对路径/archlab-release.jks
   storePassword=***
   keyAlias=archlab
   keyPassword=***
   ```

4. 构建正式包：`cd android && ./gradlew assembleRelease`
   产物：`android/app/build/outputs/apk/release/app-release.apk`。

覆盖升级：新 APK 必须与旧版同包名、同签名、versionCode 更大，
登录令牌与本地进度保留。

## 使用与验收要点

- 首次启动填服务器地址：局域网调试可用 `http://电脑IP:8080`
  （App 会显示明文传输警告）；正式通勤使用前完成云部署与 HTTPS，
  改填 `https://域名`。
- 账号由桌面端邀请创建，App 内无注册；AI Key 只在服务端配置。
- 令牌 30 天过期、可在设置页按设备吊销；退出登录吊销本机令牌并
  清除本地个人数据。
- 真机验收清单见产品验收标准（登录免登/过期吊销/双账号隔离、
  五模式组卷、杀进程恢复、断网重试只记一次、360px 无横向滚动、
  触控高度、安全区、返回键、低调与深色、冷启动与提交耗时、
  覆盖升级保留登录与进度）。
