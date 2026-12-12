// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

/**
 * 安卓端本地存储分工：
 * - 移动令牌只进原生安全存储插件（Android Keystore 加密，见
 *   android/app/src/main/java/com/lutao/archlab/SecureStorePlugin.java），
 *   不落 localStorage/Preferences 明文；
 * - 服务器地址、主题、低调模式、本轮断点、今日缓存等非秘密数据走
 *   Capacitor Preferences（覆盖升级保留，卸载清除）。
 * 浏览器预览（非原生）时令牌退化为 Preferences，仅供开发调试。
 */
interface SecureStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

const SecureStore = registerPlugin<SecureStorePlugin>('ArchLabSecureStore');

export const isNative = () => Capacitor.isNativePlatform();

export async function secureGet(key: string): Promise<string | null> {
  if (isNative()) return (await SecureStore.get({ key })).value;
  return (await Preferences.get({ key: `dev-secure:${key}` })).value;
}

export async function secureSet(key: string, value: string): Promise<void> {
  if (isNative()) await SecureStore.set({ key, value });
  else await Preferences.set({ key: `dev-secure:${key}`, value });
}

export async function secureRemove(key: string): Promise<void> {
  if (isNative()) await SecureStore.remove({ key });
  else await Preferences.remove({ key: `dev-secure:${key}` });
}

export async function prefGet<T>(key: string): Promise<T | null> {
  const { value } = await Preferences.get({ key });
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export async function prefSet(key: string, value: unknown): Promise<void> {
  await Preferences.set({ key, value: JSON.stringify(value) });
}

export async function prefRemove(key: string): Promise<void> {
  await Preferences.remove({ key });
}
