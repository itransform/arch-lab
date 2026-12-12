// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { ReactNode } from 'react';

/**
 * 侧栏内联 SVG 图标集（零依赖，手绘简单线条）。
 * 统一规格：24×24 viewBox、描边 currentColor、线宽 1.8、圆角端点，
 * 渲染尺寸由 CSS .nav-icon 控制（18px），深色/专注模式下随文字色变化。
 */

export type IconName =
  | 'dashboard' | 'quiz' | 'knowledge' | 'cards'
  | 'simulation' | 'case' | 'essay' | 'papers'
  | 'insight' | 'growth' | 'bank' | 'import' | 'review'
  | 'aisettings' | 'progress' | 'about'
  | 'focus' | 'logout' | 'menu' | 'sun' | 'moon' | 'monitor';

const PATHS: Record<IconName, ReactNode> = {
  // 今日学习：四宫格
  dashboard: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  // 刷题：铅笔
  quiz: (
    <>
      <path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4Z" />
      <path d="m14.5 6.5 3 3" />
    </>
  ),
  // 知识精讲：打开的书
  knowledge: (
    <>
      <path d="M12 6c-1.8-1.4-4-2-7-2v14c3 0 5.2.6 7 2 1.8-1.4 4-2 7-2V4c-3 0-5.2.6-7 2Z" />
      <path d="M12 6v14" />
    </>
  ),
  // 记忆卡：叠卡
  cards: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  // 全真模拟：时钟
  simulation: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  // 案例演练：文件夹
  case: (
    <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
  ),
  // 论文：文档
  essay: (
    <>
      <path d="M6 3.5h8L19 8v12.5H6Z" />
      <path d="M14 3.5V8h5" />
      <path d="M9 13h6M9 16.5h6" />
    </>
  ),
  // 真题卷：多页文档
  papers: (
    <>
      <path d="M8 8h11v12.5H8Z" />
      <path d="M5 16H4.5v-12H16v1.5" />
      <path d="M11 12.5h5M11 16h5" />
    </>
  ),
  // AI 辅导：星光
  insight: (
    <>
      <path d="M12 4l1.7 4.6L18 10l-4.3 1.4L12 16l-1.7-4.6L6 10l4.3-1.4Z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z" />
    </>
  ),
  // 成长成就：嫩芽
  growth: (
    <>
      <path d="M12 21v-8" />
      <path d="M12 13c0-3.5-2.5-5.5-7-5.5 0 4.5 2 7 7 5.5Z" />
      <path d="M12 10c0-3.2 2.2-5 6.5-5 0 4-1.8 6.3-6.5 5Z" />
    </>
  ),
  // 题库：数据库
  bank: (
    <>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
      <path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13" />
      <path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
    </>
  ),
  // 导入：下载入托盘
  import: (
    <>
      <path d="M12 4v10M7.5 10 12 14.5 16.5 10" />
      <path d="M4 17v2.5h16V17" />
    </>
  ),
  // 审核：勾选圆
  review: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </>
  ),
  // AI 设置：滑杆
  aisettings: (
    <>
      <path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="17" r="2" />
    </>
  ),
  // 我的进度：上升折线
  progress: (
    <>
      <path d="M4 19.5h16" />
      <path d="m5 15 4.5-4.5 3.5 3L18.5 8" />
      <path d="M14.5 8h4v4" />
    </>
  ),
  // 关于：信息
  about: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.8h.01" />
    </>
  ),
  // 专注模式：靶心
  focus: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 12h.01" />
    </>
  ),
  // 退出登录
  logout: (
    <>
      <path d="M14 4h-7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7" />
      <path d="M10 12h10M17 8.5 20.5 12 17 15.5" />
    </>
  ),
  menu: <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />,
  monitor: (
    <>
      <rect x="3.5" y="5" width="17" height="12" rx="2" />
      <path d="M9 20.5h6M12 17v3.5" />
    </>
  ),
};

export function NavIcon({ name }: { name: IconName }) {
  return (
    <svg
      className="nav-icon-svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
