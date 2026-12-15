// 作者：lutao
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
import { deleteBankQuestion, editBankQuestion } from '../src/domain/bank.js';

describe('AL-01 内容版本导入', () => {
  it('人工修订与下架删除重启重导入后保留', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const q = db.prepare("SELECT id, stem FROM questions WHERE content_key = 'variant-301-1'").get() as any;
    const edited = editBankQuestion(db, q.id, { stem: '人工修订后的题干？' });
    expect(edited.ok).toBe(true);
    const del = db.prepare("SELECT id FROM questions WHERE content_key = 'variant-301-2'").get() as any;
    expect(deleteBankQuestion(db, del.id)).toBe(true);
    seedContent(db);
    const after = db.prepare("SELECT stem FROM questions WHERE content_key = 'variant-301-1'").get() as any;
    expect(after.stem).toBe('人工修订后的题干？');
    expect(db.prepare("SELECT id FROM questions WHERE content_key = 'variant-301-2'").get()).toBeUndefined();
  });
});
