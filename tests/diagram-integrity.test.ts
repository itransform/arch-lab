// 作者：lutao
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('配图引用完整性', () => {
  const knowledge = JSON.parse(readFileSync(join(process.cwd(), 'content/knowledge.json'), 'utf8'));
  const points = new Map(knowledge.points.map((p: any) => [p.slug, p]));

  it('全部高频点已配图且引用文件存在、带图注与 alt', () => {
    for (const lesson of knowledge.lessons) {
      const point: any = points.get(lesson.kpSlug);
      if (point.frequencyLabel === '高频' || point.frequencyLabel === '热点') {
        expect(lesson.diagramRef, lesson.kpSlug).toBeTruthy();
      }
      if (lesson.diagramRef) {
        const file = join(process.cwd(), 'content/diagrams', lesson.diagramRef);
        expect(existsSync(file), lesson.diagramRef).toBe(true);
        expect(lesson.diagramCaption).toBeTruthy();
        expect(readFileSync(file, 'utf8')).toContain('lutao');
      }
    }
  });
});
