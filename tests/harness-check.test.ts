// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import {describe,expect,it} from 'vitest';
// @ts-ignore
import {check} from '../scripts/harness-check.mjs';
describe('harness门禁',()=>{it('自查表字段',()=>{expect(check('HEAD 全量 未验证 回退 可流转至')).toEqual([]);expect(check('HEAD')).toContain('未验证');});});
