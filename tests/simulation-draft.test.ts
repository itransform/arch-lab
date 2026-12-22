// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { draftPayload, encodeDraft, recoverDraft, type DraftAnswer } from '../web/src/simulationDraft.js';

const a = (letter = '', text = ''): DraftAnswer => ({ selected: letter ? [letter] : [], answerText: text, selfScore: '' });

describe('#103 跨浏览器模拟草稿', () => {
  it('A 已同步 A/空，B 更新 C/D；A 无新编辑恢复后不发送任何旧答案', () => {
    const old = { 1: a('A'), 2: a() };
    const server = { 1: a('C'), 2: a('D') };
    expect(encodeDraft(old, old, {})).toBeNull();
    const recovered = recoverDraft(server, null);
    expect(recovered.answers).toEqual(server);
    expect(draftPayload(server, recovered.answers)).toEqual([]);
  });
  it('本机真正较新的未同步编辑可恢复，只发送变化项', () => {
    const old = { 1: a('A'), 2: a() };
    const local = { 1: a('A'), 2: a('D') };
    const server = { 1: a('C'), 2: a() };
    const cached = JSON.parse(encodeDraft(old, local, {})!);
    const recovered = recoverDraft(server, cached);
    expect(recovered.answers).toEqual({ 1: a('C'), 2: a('D') });
    expect(recovered.conflicts).toEqual({});
    expect(draftPayload(server, recovered.answers)).toEqual([{ itemId: 2, selected: ['D'], answerText: '' }]);
  });
  it('同题双方变化时不自动覆盖，保留冲突值并能跨刷新再次恢复', () => {
    const old = { 1: a('A'), 2: a() };
    const local = { 1: a('B'), 2: a() };
    const server = { 1: a('C'), 2: a('D') };
    const recovered = recoverDraft(server, JSON.parse(encodeDraft(old, local, {})!));
    expect(recovered.answers).toEqual(server);
    expect(recovered.conflicts).toEqual({ 1: a('B') });
    expect(draftPayload(server, recovered.answers)).toEqual([]);
    const reloaded = recoverDraft(server, JSON.parse(encodeDraft(server, recovered.answers, recovered.conflicts)!));
    expect(reloaded.conflicts).toEqual(recovered.conflicts);
    expect(reloaded.answers).toEqual(server);
  });
  it('旧版整卷本地快照不覆盖服务器，有差异交用户选择', () => {
    const old = { 1: a('A'), 2: a() };
    const server = { 1: a('C'), 2: a('D') };
    expect(recoverDraft(server, old)).toEqual({ answers: server, conflicts: old });
    expect(recoverDraft(server, server)).toEqual({ answers: server, conflicts: {} });
  });
  it('服务端已确认的值不再作为待同步草稿或冲突，保留其他题最新值', () => {
    const old = { 1: a('A'), 2: a() };
    const local = { 1: a('B'), 2: a() };
    const server = { 1: a('B'), 2: a('D') };
    const recovered = recoverDraft(server, JSON.parse(encodeDraft(old, local, {})!));
    expect(recovered).toEqual({ answers: server, conflicts: {} });
    expect(encodeDraft(server, recovered.answers, recovered.conflicts)).toBeNull();
  });
});
