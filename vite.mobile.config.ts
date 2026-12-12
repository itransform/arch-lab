// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** 安卓端（Capacitor）专用构建：产物 dist-mobile 由 cap sync 打进 APK。 */
export default defineConfig({
  root: 'mobile',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../dist-mobile',
    emptyOutDir: true,
  },
});
