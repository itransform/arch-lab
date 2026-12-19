// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import {describe,expect,it} from 'vitest';import {readFileSync} from 'node:fs';
// @ts-ignore
import {report} from '../scripts/quality-report.mjs';
describe('AL-106质量报告',()=>{it('报告',()=>{const a=JSON.parse(readFileSync('content/questions.json','utf8')).questions;const b=JSON.parse(readFileSync('content/past-exam.json','utf8')).questions;const r=report([...a,...b]);expect(r.total).toBe(a.length+b.length);console.warn(r);});});
