// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import {
  answerQuestion,
  dashboard,
  dueCards,
  knowledgePoints,
  lessonDetail,
  quizSession,
  reviewCard,
  type QuizMode,
} from '../domain/learning.js';
import { predictScores } from '../domain/prediction.js';
import type { User } from '../domain/users.js';

/**
 * ArchLab MCP 服务：把知识点精讲、组卷刷题、错题复习、掌握度与诊断
 * 以工具形式开放给 MCP 客户端（如桌面 AI 助手）。
 * 服务启动时用个人 API 令牌绑定一个用户，全部工具只读写该用户数据；
 * 组卷题目不含答案，作答后才揭示判分与解析。
 */

function jsonResult(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

function errorResult(message: string) {
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

export function createMcpServer(db: Db, user: User): McpServer {
  const server = new McpServer({ name: 'archlab', version: '1.0.0' });

  server.registerTool(
    'list_knowledge_points',
    {
      description:
        '列出全部知识点（可选按知识域 slug 过滤），含掌握度、学习阶段、考频与精讲覆盖情况。',
      inputSchema: { domainSlug: z.string().optional() },
    },
    async ({ domainSlug }) => {
      const points = knowledgePoints(db, user.id).filter(
        (p) => !domainSlug || p.domainSlug === domainSlug,
      );
      return jsonResult(points);
    },
  );

  server.registerTool(
    'get_lesson',
    {
      description: '按知识点 slug 获取精讲卡：定义、原理、考点、易混点、口诀与配图说明。',
      inputSchema: { kpSlug: z.string() },
    },
    async ({ kpSlug }) => {
      const lesson = lessonDetail(db, user.id, kpSlug);
      return lesson ? jsonResult(lesson) : errorResult(`知识点不存在：${kpSlug}`);
    },
  );

  server.registerTool(
    'quiz_session',
    {
      description:
        '组卷刷题：mode=mixed 混合（优先未做与薄弱点）/domain 按域/kp 按知识点/variant 变式/wrong 错题/bookmark 收藏。题目不含答案。',
      inputSchema: {
        mode: z
          .enum(['mixed', 'domain', 'kp', 'variant', 'wrong', 'bookmark'])
          .optional(),
        domainSlug: z.string().optional(),
        kpSlug: z.string().optional(),
        count: z.number().int().min(1).max(50).optional(),
      },
    },
    async ({ mode, domainSlug, kpSlug, count }) =>
      jsonResult(
        quizSession(db, user.id, {
          mode: mode as QuizMode | undefined,
          domainSlug,
          kpSlug,
          count,
        }),
      ),
  );

  server.registerTool(
    'answer_question',
    {
      description: '提交作答并判分，返回正确答案、解析与题源徽标；答错自动进 SM-2 复习队列。',
      inputSchema: {
        questionId: z.number().int(),
        selected: z.array(z.string()).min(1),
      },
    },
    async ({ questionId, selected }) => {
      const result = answerQuestion(db, user.id, {
        questionId,
        selected,
        source: 'mcp',
      });
      return result ? jsonResult(result) : errorResult(`题目不存在：${questionId}`);
    },
  );

  server.registerTool(
    'due_review_cards',
    {
      description: '到期记忆卡队列（含错题卡与手动卡），按到期时间排序。',
      inputSchema: { limit: z.number().int().min(1).max(200).optional() },
    },
    async ({ limit }) => jsonResult(dueCards(db, user.id, limit ?? 50)),
  );

  server.registerTool(
    'review_card',
    {
      description: '给记忆卡打分（0-5，SM-2 排期，间隔封顶 180 天），只能评自己的卡。',
      inputSchema: {
        cardId: z.number().int(),
        grade: z.number().int().min(0).max(5),
      },
    },
    async ({ cardId, grade }) => {
      const result = reviewCard(db, user.id, cardId, grade);
      return result ? jsonResult(result) : errorResult(`记忆卡不存在或不属于你：${cardId}`);
    },
  );

  server.registerTool(
    'mastery_overview',
    {
      description: '掌握度总览：仪表盘（倒计时、今日任务、薄弱点、趋势）与各知识点掌握度。',
      inputSchema: {},
    },
    async () =>
      jsonResult({
        dashboard: dashboard(db, user.id),
        knowledgePoints: knowledgePoints(db, user.id),
      }),
  );

  server.registerTool(
    'score_prediction',
    {
      description: '三科（综合知识/案例/论文）分数预测：区间、置信度与短板建议。',
      inputSchema: {},
    },
    async () => jsonResult(predictScores(db, user.id)),
  );

  server.registerTool(
    'diagnosis_data',
    {
      description:
        '诊断数据包：薄弱知识点、近期正确率趋势、到期复习量与三科预测，供生成诊断建议。',
      inputSchema: {},
    },
    async () => {
      const dash = dashboard(db, user.id);
      return jsonResult({
        daysToExam: dash.daysToExam,
        accuracy: dash.accuracy,
        attemptsTotal: dash.attemptsTotal,
        reviewDue: dash.reviewDue,
        weakPoints: dash.weakPoints,
        trend: dash.trend,
        prediction: predictScores(db, user.id),
      });
    },
  );

  return server;
}
