// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import {describe,expect,it} from 'vitest';import {readFileSync} from 'node:fs';
// @ts-ignore
import {stats} from '../scripts/past-exam-stats.mjs';
describe('AL-105真题完整性',()=>{it('统计',()=>{const qs=JSON.parse(readFileSync('content/past-exam.json','utf8')).questions;const s=stats(qs);expect(s.total).toBe(526);expect(s.approved+s.disputed).toBe(526);console.warn(s);});});
