// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { CapacitorConfig } from '@capacitor/cli';

/**
 * 安卓端配置。appId 定版后不可改（改包名等于新应用，旧数据不迁移），
 * 包名 com.archlab.app 已由用户定版（不带 lutao），代码署名 lutao 不变。
 * cleartext 允许局域网 HTTP 调试；正式通勤使用走 HTTPS。
 */
const config: CapacitorConfig = {
  appId: 'com.archlab.app',
  appName: 'ArchLab',
  webDir: 'dist-mobile',
  server: {
    androidScheme: 'https',
    cleartext: true,
  },
};

export default config;
