// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { createUser } from '../src/domain/users.js';
import { createEssay, listEssays, updateEssay, essayWordCheck } from '../src/domain/exam.js';
import {
  ESSAY_SECTIONS, beginGuidedEssayBody, composeEssayBody, emptyEssaySections,
  essayCharacterCount, parseGuidedEssayBody, replaceEssaySection, type EssaySections,
} from '../web/src/essayWritingGuide.js';

describe('#156 论文向导无损正文', () => {
  const sample: EssaySections = ['项目约束\n\n', '\n自己的论点  ', '决策、取舍😀', '实施\n验证\n', '局限与改进\n'];
  it('初始化空稿，识别准确结构，保留空白和换行', () => {
    const skeleton = beginGuidedEssayBody('');
    expect(skeleton).not.toBeNull();
    expect(parseGuidedEssayBody(skeleton!)).toEqual(emptyEssaySections());
    const body = composeEssayBody(sample);
    expect(parseGuidedEssayBody(body)).toEqual(sample);
    expect(beginGuidedEssayBody(body)).toBe(body);
    expect(composeEssayBody(parseGuidedEssayBody(body)!)).toBe(body);
    expect(essayCharacterCount('汉 😀\n a')).toBe(3);
  });
  it('不自动转换任意旧稿或不完整结构', () => {
    const body = composeEssayBody(sample);
    for (const legacy of ['旧稿\n项目正文', '  \n', body.replace(ESSAY_SECTIONS[0].title, '第一段'),
      '\n' + body, body.replaceAll('\n', '\r\n'), body.replace(ESSAY_SECTIONS[3].title, ESSAY_SECTIONS[0].title)]) {
      expect(parseGuidedEssayBody(legacy)).toBeNull();
      expect(beginGuidedEssayBody(legacy)).toBeNull();
      expect(replaceEssaySection(legacy, 0, '不应覆盖')).toBe(legacy);
    }
  });
  it('替换指定段落；用户输入保留标题冲突原文，降级不丢数据', () => {
    const body = composeEssayBody(sample);
    const updated = replaceEssaySection(body, 1, '第二段新文字\n');
    expect(parseGuidedEssayBody(updated)).toEqual([sample[0], '第二段新文字\n', ...sample.slice(2)]);
    expect(replaceEssaySection(updated, 7, '不应覆盖')).toBe(updated);
    const conflicting = '保留这行\n' + ESSAY_SECTIONS[2].title + '\n保留末行';
    const next = replaceEssaySection(body, 1, conflicting);
    expect(next).toBe(composeEssayBody([sample[0], conflicting, sample[2], sample[3], sample[4]]));
    expect(parseGuidedEssayBody(next)).toBeNull();
  });
  it('现有论文存储保存及更新同一 ID，旧自由稿与向导正文均无损', () => {
    const db = openDatabase(':memory:');
    try {
      const user = createUser(db, {username: 'guide-user', password: 'test-password-156', role:'member'});
      const legacy = '旧稿\n\n非向导标题  \n';
      const old = createEssay(db, user.id, { title:'旧稿', topic:'练习', body:legacy });
      expect(old).toMatchObject({ok:true});
      const body = composeEssayBody(sample);
      const created = createEssay(db, user.id, { title:'新稿', topic:'练习', body, abstract:'摘要' });
      if (!('ok' in created)) throw new Error('create failed');
      const id = Number(created.essay.id);
      const next = replaceEssaySection(body, 4, '改进了\n');
      expect(updateEssay(db, user.id, id, {title:'新稿', topic:'练习', abstract:'摘要', body:next})).toMatchObject({ok:true});
      const list = listEssays(db, user.id);
      expect(list).toHaveLength(2);
      expect(list.find(e => e.id === id)).toMatchObject({body:next, abstract:'摘要'});
      expect(list.find(e => e.title === '旧稿')?.body).toBe(legacy);
      expect(parseGuidedEssayBody(list.find(e => e.id === id)!.body as string)).toEqual([...sample.slice(0,4), '改进了\n']);
      expect(essayWordCheck('摘要', next).bodyCount).toBe(essayCharacterCount(next));
    } finally {db.close();}
  });
});
