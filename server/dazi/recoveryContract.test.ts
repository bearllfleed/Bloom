import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
  RECOVERY_COMMAND_TYPES,
  RECOVERY_ERROR_SPECS,
  RECOVERY_PROTOCOL_SAMPLES,
  evaluateRecoveryEntitlementBoundary,
  type FriendVisibleParticipant,
  type OperationStatusData,
  type RecoveryClientErrorCode,
  type RecoveryCommand,
  type RecoveryGrantSummary,
  type RecoveryNest,
  type RecoveryRequest,
  type RecoveryResponse,
  type RecoveryServerErrorCode,
  type TakeoverData,
} from '../../src/domain/dazi/recoveryContract';
import {
  validateFriendParticipantProjection,
  validateRecoveryGrantSummaryPrivacy,
  validateRecoveryNestPrivacy,
  validateRecoveryOverviewDataPrivacy,
  validateRecoveryRequestBody,
  validateSyncProgressForVisibility,
  validateV2CompatibilityRequest,
} from './recoveryValidate';

function hashCommand(command: RecoveryCommand): string {
  return createHash('sha256').update(JSON.stringify(command)).digest('hex');
}

/**
 * M0 契约测试专用的内存双机 + 朋友样本状态机，仅用于验证方案 4.4 与 R01–R18 契约断言。
 * 不替代 M1/M2+ 正式服务端持久仓储、事务锁与路由实现。
 */
class SyntheticRecoveryContractHarness {
  epoch = 7;
  membershipVersion = 12;
  serverDate = '2026-12-15';
  serverTime = Date.parse('2026-12-15T10:30:00.000+08:00');
  syncOwnerDeviceId: string | null = 'dev-old-A';
  tier: 'free' | 'pro' = 'free';

  readonly devices = new Map<string, { label: string; platform: 'ios' | 'android'; revoked: boolean }>([
    ['dev-old-A', { label: '甲的旧手机 A', platform: 'ios', revoked: false }],
    ['dev-new-B', { label: '甲的新手机 B', platform: 'android', revoked: false }],
    ['dev-race-D', { label: '并发测试会话 D', platform: 'ios', revoked: false }],
  ]);

  readonly plans = new Map<string, { expectedEpoch: number; membershipVersion: number; expiresAt: number }>();
  readonly operations = new Map<
    string,
    {
      commandHash: string;
      status: 'committed' | 'rejected';
      commandType: RecoveryCommand['type'];
      response: RecoveryResponse;
    }
  >();

  readonly grants = new Map<
    string,
    RecoveryGrantSummary & {
      originalNestForKey: boolean;
      serverVerifiedExact: boolean;
    }
  >([
    [
      'nest-fantuan:row-water-1',
      {
        nestId: 'nest-fantuan',
        nestName: '饭团',
        memberCount: 2,
        rowId: 'row-water-1',
        projectKey: 'pk_water_alpha',
        grantId: 'grant-water-1',
        grantVersion: 5,
        syncState: 'active',
        revision: 14,
        acceptedEpoch: 7,
        visibility: 'detail',
        name: '喝水',
        kind: 'amount',
        lastProgress: {
          date: '2026-12-15',
          percent: 75,
          detail: { value: 1500, target: 2000, unit: '毫升' },
        },
        updatedAt: Date.parse('2026-12-15T09:00:00.000+08:00'),
        originalNestForKey: true,
        serverVerifiedExact: true,
      },
    ],
    [
      'nest-doubao:row-water-2',
      {
        nestId: 'nest-doubao',
        nestName: '豆包',
        memberCount: 4,
        rowId: 'row-water-2',
        projectKey: 'pk_water_alpha',
        grantId: 'grant-water-2',
        grantVersion: 5,
        syncState: 'active',
        revision: 9,
        acceptedEpoch: 7,
        visibility: 'private',
        lastProgress: {
          date: '2026-12-15',
          percent: 75,
        },
        updatedAt: Date.parse('2026-12-15T09:00:00.000+08:00'),
        originalNestForKey: true,
        serverVerifiedExact: true,
      },
    ],
  ]);

  private errorReply(code: RecoveryServerErrorCode, error: string): RecoveryResponse {
    return {
      ok: false,
      code,
      error,
      retryable: RECOVERY_ERROR_SPECS[code].retryable,
      details: {
        currentEpoch: this.epoch,
        serverDate: this.serverDate,
      },
    };
  }

  dispatch(sessionDeviceId: string, rawBody: unknown): RecoveryResponse {
    const dev = this.devices.get(sessionDeviceId);
    if (!dev || dev.revoked) {
      return this.errorReply('SESSION_EXPIRED', '设备会话已失效或被撤销');
    }

    const validated = validateRecoveryRequestBody(rawBody);
    if (!validated.ok) {
      return this.errorReply(validated.code, validated.error);
    }

    const { requestId, command } = validated.value;
    const cmdHash = hashCommand(command);

    if (command.type !== 'operationStatus' && command.type !== 'recoveryOverview') {
      const existingOp = this.operations.get(requestId);
      if (existingOp) {
        if (existingOp.commandHash !== cmdHash) {
          return this.errorReply('IDEMPOTENCY_CONFLICT', '同一 requestId 携带了不同的请求内容');
        }
        return existingOp.response;
      }
    }

    const recordAndReturn = (response: RecoveryResponse): RecoveryResponse => {
      if (command.type !== 'operationStatus' && command.type !== 'recoveryOverview') {
        this.operations.set(requestId, {
          commandHash: cmdHash,
          status: response.ok ? 'committed' : 'rejected',
          commandType: command.type,
          response,
        });
      }
      return response;
    };

    switch (command.type) {
      case 'matchCatalog':
      case 'registerMatch':
        return this.errorReply('VALIDATION_ERROR', '匹配仅在真实账号服务中测试');
      case 'recoveryOverview': {
        const grants: RecoveryGrantSummary[] = [...this.grants.values()]
          .filter((g) => g.syncState !== 'revoked')
          .map(({ originalNestForKey: _orig, serverVerifiedExact: _ver, ...summary }) => summary);
        const nests: RecoveryNest[] = ['nest-fantuan', 'nest-doubao'].map((nestId) => {
          const rows = [...this.grants.values()]
            .filter((g) => g.nestId === nestId && g.syncState !== 'revoked')
            .map((g) => ({
              id: g.rowId,
              participants: this.projectForFriend(nestId).filter((p) => p.revision === g.revision),
            }));
          return {
            id: nestId,
            name: nestId === 'nest-fantuan' ? '饭团' : '豆包',
            pet: nestId === 'nest-fantuan' ? 'cat' : 'dog',
            petName: nestId === 'nest-fantuan' ? '饭团' : '豆包',
            me: 'member-alice',
            createdAt: this.serverTime - 86_400_000,
            members: [
              { id: 'member-alice', alias: '小满', owner: true },
              { id: 'member-bob', alias: '小雨', owner: false },
            ],
            rows,
            footprints: 3,
            messages: [],
          };
        });
        const overviewData = {
          deviceRole: (this.syncOwnerDeviceId === sessionDeviceId ? 'sync_owner' : 'read_only') as
            'sync_owner' | 'read_only',
          currentDeviceId: sessionDeviceId,
          syncOwnerDevice: this.syncOwnerDeviceId
            ? {
                deviceId: this.syncOwnerDeviceId,
                label: this.devices.get(this.syncOwnerDeviceId)?.label ?? '',
                role: 'sync_owner' as const,
                lastSeenAt: this.serverTime,
              }
            : null,
          devices: [...this.devices.entries()].map(([deviceId, info]) => ({
            deviceId,
            label: info.label,
            platform: info.platform,
            role: (info.revoked ? 'revoked' : this.syncOwnerDeviceId === deviceId ? 'sync_owner' : 'read_only') as
              'revoked' | 'sync_owner' | 'read_only',
            lastSeenAt: this.serverTime,
          })),
          entitlement: {
            tier: this.tier,
            crossNestShareAllowed: this.tier === 'pro',
            maxJoinedNests: 10,
            maxNestCapacity: 8,
            resolvedAt: this.serverTime,
          },
          nests,
          grants,
        };
        const overviewCheck = validateRecoveryOverviewDataPrivacy(overviewData);
        assert.equal(overviewCheck.ok, true, overviewCheck.ok ? undefined : overviewCheck.error);
        return {
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'recoveryOverview',
          data: overviewData,
        };
      }

      case 'prepareTakeover': {
        if (command.expectedEpoch !== this.epoch) {
          return recordAndReturn(this.errorReply('OWNER_CHANGED', '同步设备代次已变化'));
        }
        const planId = `plan-${this.epoch}-${sessionDeviceId}`;
        this.plans.set(planId, {
          expectedEpoch: this.epoch,
          membershipVersion: this.membershipVersion,
          expiresAt: this.serverTime + 10 * 60 * 1000,
        });
        const grants = [...this.grants.values()].filter((g) => g.syncState !== 'revoked');
        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'prepareTakeover',
          data: {
            planId,
            planExpiresAt: this.serverTime + 10 * 60 * 1000,
            expectedEpoch: this.epoch,
            lostOldDevice: command.lostOldDevice,
            membershipVersion: this.membershipVersion,
            currentSyncDevice: this.syncOwnerDeviceId
              ? {
                  deviceId: this.syncOwnerDeviceId,
                  label: this.devices.get(this.syncOwnerDeviceId)?.label ?? '',
                  role: 'sync_owner',
                  lastSeenAt: this.serverTime,
                }
              : null,
            grants,
            impactSummary: {
              membershipVersion: this.membershipVersion,
              affectedNestsCount: new Set(grants.map((g) => g.nestId)).size,
              pausedRowsCount: grants.length,
              currentSyncDeviceWillStop: this.syncOwnerDeviceId !== null && this.syncOwnerDeviceId !== sessionDeviceId,
            },
          },
        });
      }

      case 'revokeDevice': {
        const target = this.devices.get(command.targetDeviceId);
        if (!target) {
          return recordAndReturn(this.errorReply('DEVICE_NOT_FOUND', '未找到目标设备'));
        }
        target.revoked = true;
        const wasSyncOwner = this.syncOwnerDeviceId === command.targetDeviceId;
        let pausedRowCount = 0;
        if (wasSyncOwner) {
          this.epoch += 1;
          this.syncOwnerDeviceId = null;
          for (const g of this.grants.values()) {
            if (g.syncState === 'active') {
              g.syncState = 'paused';
              g.grantVersion += 1;
              pausedRowCount += 1;
            }
          }
        }
        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'revokeDevice',
          data: {
            revokedDeviceId: command.targetDeviceId,
            wasSyncOwner,
            pausedRowCount,
            revokedAt: this.serverTime,
          },
        });
      }

      case 'takeover': {
        const plan = this.plans.get(command.planId);
        if (!plan || this.serverTime > plan.expiresAt) {
          return recordAndReturn(this.errorReply('PLAN_EXPIRED', '接管计划已过期'));
        }
        if (command.expectedEpoch !== this.epoch || plan.expectedEpoch !== this.epoch) {
          return recordAndReturn(this.errorReply('OWNER_CHANGED', '同步设备已被其他终端接管'));
        }
        if (command.confirmedImpact.membershipVersion !== this.membershipVersion) {
          return recordAndReturn(this.errorReply('GRANT_CHANGED', '成员或授权范围已变化，请重新预览'));
        }
        this.epoch += 1;
        this.syncOwnerDeviceId = sessionDeviceId;
        const pausedRows: TakeoverData['pausedRows'] = [];
        for (const g of this.grants.values()) {
          if (g.syncState !== 'revoked') {
            g.syncState = 'paused';
            g.grantVersion += 1;
            g.acceptedEpoch = this.epoch;
            pausedRows.push({
              nestId: g.nestId,
              rowId: g.rowId,
              grantId: g.grantId,
              grantVersion: g.grantVersion,
              syncState: 'paused',
            });
          }
        }
        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'takeover',
          data: {
            syncOwnerDeviceId: sessionDeviceId,
            pausedRowCount: pausedRows.length,
            pausedRows,
          },
        });
      }

      case 'resumeShares': {
        if (this.syncOwnerDeviceId !== sessionDeviceId || command.epoch !== this.epoch) {
          return recordAndReturn(this.errorReply('OWNER_CHANGED', '当前设备不是有效同步设备'));
        }
        const targetGrants = command.rows.map((row) => this.grants.get(`${row.nestId}:${row.rowId}`));
        for (let i = 0; i < command.rows.length; i += 1) {
          const row = command.rows[i]!;
          const existing = targetGrants[i];
          if (!existing || existing.syncState === 'revoked') {
            return recordAndReturn(this.errorReply('MEMBERSHIP_GONE', '参与关系不存在或已取消'));
          }
          if (existing.grantId !== row.grantId || existing.grantVersion !== row.expectedGrantVersion) {
            return recordAndReturn(this.errorReply('GRANT_CHANGED', '授权版本已变更，请刷新后重试'));
          }
        }
        const existingOriginalNests = [...this.grants.values()]
          .filter((g) => g.projectKey === command.projectKey && g.originalNestForKey && g.syncState !== 'revoked')
          .map((g) => g.nestId);
        const serverVerifiedExactNests = [...this.grants.values()]
          .filter((g) => g.projectKey === command.projectKey && g.serverVerifiedExact && g.syncState !== 'revoked')
          .map((g) => g.nestId);
        const existingActiveNests = [...this.grants.values()]
          .filter((g) => g.projectKey === command.projectKey && g.syncState === 'active')
          .map((g) => g.nestId);
        const entCheck = evaluateRecoveryEntitlementBoundary({
          tier: this.tier,
          clientMatchMode: command.matchMode,
          serverVerifiedExactNestIds: serverVerifiedExactNests,
          targetNestIds: command.rows.map((r) => r.nestId),
          existingOriginalNestIdsForKey: existingOriginalNests,
          existingActiveNestIdsForKey: existingActiveNests,
        });
        if (!entCheck.allowed) {
          return recordAndReturn(this.errorReply('ENTITLEMENT_REQUIRED', entCheck.reason));
        }

        const updatedRows = command.rows.map((row, idx) => {
          const g = targetGrants[idx]!;
          g.grantVersion += 1;
          g.syncState = 'active';
          g.acceptedEpoch = this.epoch;
          if (row.visibility === 'private') {
            g.visibility = 'private';
            delete (g as { name?: string }).name;
            delete (g as { kind?: string }).kind;
          } else {
            g.visibility = row.visibility;
            (g as { name: string }).name = row.name;
            (g as { kind: string }).kind = row.kind;
          }
          return {
            nestId: g.nestId,
            rowId: g.rowId,
            grantId: g.grantId,
            grantVersion: g.grantVersion,
            revision: g.revision,
            visibility: g.visibility,
            syncState: 'active' as const,
          };
        });

        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'resumeShares',
          data: {
            projectKey: command.projectKey,
            updatedRows,
          },
        });
      }

      case 'operationStatus': {
        const op = this.operations.get(command.requestId);
        const data: OperationStatusData = op
          ? {
              targetRequestId: command.requestId,
              status: op.status,
              targetCommandType: op.commandType,
              ...(op.response.ok ? { resultRef: { epoch: op.response.epoch } } : { errorCode: op.response.code }),
            }
          : {
              targetRequestId: command.requestId,
              status: 'not_found',
            };
        return {
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'operationStatus',
          data,
        };
      }

      case 'sync': {
        if (this.syncOwnerDeviceId !== sessionDeviceId || command.epoch !== this.epoch) {
          return recordAndReturn(this.errorReply('OWNER_CHANGED', '旧设备同步权限已被接管停用'));
        }
        const g = this.grants.get(`${command.nestId}:${command.rowId}`);
        if (!g || g.syncState === 'revoked') {
          return recordAndReturn(this.errorReply('MEMBERSHIP_GONE', '该分享行已停止或成员关系不存在'));
        }
        if (g.syncState === 'paused') {
          return recordAndReturn(this.errorReply('ROW_PAUSED', '该分享行处于暂停状态，请先确认接续'));
        }
        if (g.grantId !== command.grantId || g.grantVersion !== command.grantVersion) {
          return recordAndReturn(this.errorReply('GRANT_CHANGED', '授权版本不匹配'));
        }
        if (command.baseRevision !== g.revision) {
          return recordAndReturn(this.errorReply('STALE_PROGRESS', '基线修订号落后或存在进度冲突'));
        }
        if (command.progress.date !== this.serverDate) {
          return recordAndReturn(this.errorReply('DATE_MISMATCH', '进度归属日期与服务端当前日期不一致'));
        }
        const visCheck = validateSyncProgressForVisibility(command.progress, g.visibility);
        if (!visCheck.ok) {
          return recordAndReturn(this.errorReply(visCheck.code, visCheck.error));
        }
        g.revision += 1;
        g.lastProgress = visCheck.value;
        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'sync',
          data: {
            nestId: g.nestId,
            rowId: g.rowId,
            grantId: g.grantId,
            grantVersion: g.grantVersion,
            revision: g.revision,
            acceptedDate: command.progress.date,
          },
        });
      }

      case 'unshare': {
        const g = this.grants.get(`${command.nestId}:${command.rowId}`);
        if (!g || g.syncState === 'revoked') {
          return recordAndReturn(this.errorReply('MEMBERSHIP_GONE', '该分享行不存在或已撤回'));
        }
        if (g.grantId !== command.grantId || g.grantVersion !== command.expectedGrantVersion) {
          return recordAndReturn(this.errorReply('GRANT_CHANGED', '旧 grantId 或授权版本不能撤回新授权'));
        }
        g.syncState = 'revoked';
        g.grantVersion += 1;
        return recordAndReturn({
          ok: true,
          protocolVersion: 'v3',
          serverDate: this.serverDate,
          serverTime: this.serverTime,
          epoch: this.epoch,
          commandType: 'unshare',
          data: {
            nestId: g.nestId,
            rowId: g.rowId,
            grantId: g.grantId,
            revokedGrantVersion: g.grantVersion,
          },
        });
      }

      case 'leave':
      case 'deleteAccount':
        return recordAndReturn(this.errorReply('VALIDATION_ERROR', '样本桩未模拟该管理指令'));
    }
  }

  /** 朋友乙（C）视角：仅返回获授权内容，暂停行隐藏进度且仅比例行不含名称与类型。 */
  projectForFriend(nestId: string): FriendVisibleParticipant[] {
    const result: FriendVisibleParticipant[] = [];
    for (const g of this.grants.values()) {
      if (g.nestId !== nestId || g.syncState === 'revoked') continue;
      const participant: FriendVisibleParticipant =
        g.syncState === 'paused'
          ? {
              visibility: 'private',
              memberId: 'member-alice',
              revision: g.revision,
              syncState: 'paused',
            }
          : g.visibility === 'private'
            ? {
                visibility: 'private',
                memberId: 'member-alice',
                ...(g.lastProgress ? { progress: { date: g.lastProgress.date, percent: g.lastProgress.percent } } : {}),
                revision: g.revision,
                syncState: 'active',
              }
            : {
                visibility: g.visibility,
                name: g.name,
                kind: g.kind,
                memberId: 'member-alice',
                ...(g.lastProgress ? { progress: g.lastProgress } : {}),
                revision: g.revision,
                syncState: 'active',
              };
      const check = validateFriendParticipantProjection(participant);
      assert.equal(check.ok, true);
      result.push(participant);
    }
    return result;
  }
}

describe('Bloom 搭子 V3 恢复契约与静态校验（M0）', () => {
  it('方案 4.4 所有规范命令样例与错误码表完整且可通过静态校验', () => {
    const sampleList = Object.values(RECOVERY_PROTOCOL_SAMPLES) as RecoveryRequest[];
    const coveredTypes = new Set<string>();
    for (const sample of sampleList) {
      const res = validateRecoveryRequestBody(sample);
      assert.equal(res.ok, true, `样例 ${sample.requestId} 应通过校验`);
      coveredTypes.add(sample.command.type);
    }
    for (const cmdType of RECOVERY_COMMAND_TYPES) {
      assert.equal(coveredTypes.has(cmdType), true, `缺少命令样例: ${cmdType}`);
    }

    // 精确核对方案 4.4 原文示例 JSON 结构
    const docExampleRes = validateRecoveryRequestBody({
      requestId: 'example-request-8',
      command: {
        type: 'resumeShares',
        epoch: 8,
        projectKey: 'opaque-example',
        matchMode: 'exact',
        rows: [
          {
            nestId: 'nest-A',
            rowId: 'row-7',
            grantId: 'grant-3',
            expectedGrantVersion: 5,
            visibility: 'private',
          },
        ],
      },
    });
    assert.equal(docExampleRes.ok, true);

    // 核对方案 4.5 全部错误码均已收录
    const requiredClientCodes: RecoveryClientErrorCode[] = [
      'SESSION_EXPIRED',
      'OWNER_CHANGED',
      'PLAN_EXPIRED',
      'GRANT_CHANGED',
      'MEMBERSHIP_GONE',
      'PROJECT_INCOMPATIBLE',
      'ENTITLEMENT_REQUIRED',
      'DATE_MISMATCH',
      'STALE_PROGRESS',
      'NETWORK_UNKNOWN',
      'VALIDATION_ERROR',
      'FORBIDDEN_IDENTITY_FIELD',
      'PRIVACY_SCOPE_VIOLATION',
      'REAUTH_REQUIRED',
      'IDEMPOTENCY_CONFLICT',
      'ROW_PAUSED',
      'DEVICE_NOT_FOUND',
      'V2_UPGRADE_REQUIRED',
    ];
    for (const code of requiredClientCodes) {
      if (code === 'NETWORK_UNKNOWN') continue;
      assert.ok(RECOVERY_ERROR_SPECS[code], `错误码未注册: ${code}`);
    }
  });

  it('禁止客户端自报身份/会员等级/设备会话，禁止夹带本机原始项目 ID 与私密记录', () => {
    for (const field of FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS) {
      const atRoot = validateRecoveryRequestBody({
        requestId: 'req-forbid-1',
        command: { type: 'recoveryOverview' },
        [field]: 'spoofed-value',
      });
      assert.equal(atRoot.ok, false, `根对象夹带 ${field} 必须被拒绝`);
      if (!atRoot.ok) {
        assert.equal(atRoot.code, 'FORBIDDEN_IDENTITY_FIELD');
        assert.equal(atRoot.status, 400);
      }
    }

    for (const field of FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS) {
      const nestedInRow = validateRecoveryRequestBody({
        requestId: 'req-forbid-2',
        command: {
          type: 'resumeShares',
          epoch: 8,
          projectKey: 'pk_1',
          matchMode: 'exact',
          rows: [
            {
              nestId: 'nest-A',
              rowId: 'row-1',
              grantId: 'grant-1',
              expectedGrantVersion: 5,
              visibility: 'private',
              [field]: 'raw-local-secret',
            },
          ],
        },
      });
      assert.equal(nestedInRow.ok, false, `嵌套夹带 ${field} 必须被拒绝`);
      if (!nestedInRow.ok) {
        assert.equal(nestedInRow.code, 'FORBIDDEN_IDENTITY_FIELD');
      }
    }
  });

  it('严格校验仅比例隐私、接管显式确认、近期复核与重复行边界', () => {
    // 1. private 携带 name / kind / detail 均被拒绝
    const privateWithName = validateRecoveryRequestBody({
      requestId: 'req-priv-1',
      command: {
        type: 'resumeShares',
        epoch: 8,
        projectKey: 'pk_1',
        matchMode: 'exact',
        rows: [
          {
            nestId: 'nest-A',
            rowId: 'row-1',
            grantId: 'grant-1',
            expectedGrantVersion: 5,
            visibility: 'private',
            name: '秘密喝水',
            kind: 'amount',
          },
        ],
      },
    });
    assert.equal(privateWithName.ok, false);
    if (!privateWithName.ok) assert.equal(privateWithName.code, 'PRIVACY_SCOPE_VIOLATION');

    // 2. percent / private 同步携带 detail 被拒
    const percentSyncWithDetail = validateSyncProgressForVisibility(
      { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } },
      'percent',
    );
    assert.equal(percentSyncWithDetail.ok, false);
    if (!percentSyncWithDetail.ok) assert.equal(percentSyncWithDetail.code, 'PRIVACY_SCOPE_VIOLATION');

    const privateSyncWithDetail = validateSyncProgressForVisibility(
      { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } },
      'private',
    );
    assert.equal(privateSyncWithDetail.ok, false);
    if (!privateSyncWithDetail.ok) assert.equal(privateSyncWithDetail.code, 'PRIVACY_SCOPE_VIOLATION');

    // 3. takeover 必须显式确认停用旧机
    const unacknowledgedTakeover = validateRecoveryRequestBody({
      requestId: 'req-tk-bad',
      command: {
        type: 'takeover',
        planId: 'plan-1',
        expectedEpoch: 7,
        confirmedImpact: {
          membershipVersion: 1,
          affectedNestsCount: 2,
          pausedRowsCount: 2,
          acknowledgedOldDeviceStop: false,
        },
      },
    });
    assert.equal(unacknowledgedTakeover.ok, false);
    if (!unacknowledgedTakeover.ok) assert.equal(unacknowledgedTakeover.code, 'VALIDATION_ERROR');

    // 4. resumeShares 同一批次禁止重复 (nestId, rowId)
    const dupRow = validateRecoveryRequestBody({
      requestId: 'req-dup-row',
      command: {
        type: 'resumeShares',
        epoch: 8,
        projectKey: 'pk_1',
        matchMode: 'exact',
        rows: [
          { nestId: 'nest-A', rowId: 'row-1', grantId: 'g1', expectedGrantVersion: 1, visibility: 'private' },
          { nestId: 'nest-A', rowId: 'row-1', grantId: 'g1', expectedGrantVersion: 1, visibility: 'private' },
        ],
      },
    });
    assert.equal(dupRow.ok, false);

    // 5. revokeDevice / deleteAccount 缺有效 reauthToken 被拒
    const badRevoke = validateRecoveryRequestBody({
      requestId: 'req-rev-bad',
      command: { type: 'revokeDevice', targetDeviceId: 'dev-old-A', reauthToken: 'short' },
    });
    assert.equal(badRevoke.ok, false);
    if (!badRevoke.ok) assert.equal(badRevoke.code, 'REAUTH_REQUIRED');

    const badDelete = validateRecoveryRequestBody({
      requestId: 'req-del-bad',
      command: { type: 'deleteAccount', reauthToken: 'reauth_tok_valid_123', confirmDelete: false },
    });
    assert.equal(badDelete.ok, false);
    if (!badDelete.ok) assert.equal(badDelete.code, 'VALIDATION_ERROR');
  });

  it('校验朋友视图、overview 嵌套参与行与本人授权摘要：严格白名单及 paused 最小结构', () => {
    // 1. 朋友视图 paused 分支：必须为 private 且只允许 4 个最小字段，拒绝 detail/percent/name/kind/progress/projectKey
    assert.equal(
      validateFriendParticipantProjection({
        visibility: 'private',
        memberId: 'member-alice',
        revision: 14,
        syncState: 'paused',
      }).ok,
      true,
    );

    const pausedWithDetailVis = validateFriendParticipantProjection({
      visibility: 'detail',
      name: '喝水',
      kind: 'amount',
      memberId: 'member-alice',
      revision: 14,
      syncState: 'paused',
    });
    assert.equal(pausedWithDetailVis.ok, false);
    if (!pausedWithDetailVis.ok) assert.equal(pausedWithDetailVis.code, 'PRIVACY_SCOPE_VIOLATION');

    const pausedWithPercentVis = validateFriendParticipantProjection({
      visibility: 'percent',
      name: '喝水',
      kind: 'amount',
      memberId: 'member-alice',
      revision: 14,
      syncState: 'paused',
    });
    assert.equal(pausedWithPercentVis.ok, false);
    if (!pausedWithPercentVis.ok) assert.equal(pausedWithPercentVis.code, 'PRIVACY_SCOPE_VIOLATION');

    const pausedPrivateWithName = validateFriendParticipantProjection({
      visibility: 'private',
      name: '秘密',
      kind: 'count',
      memberId: 'member-alice',
      revision: 14,
      syncState: 'paused',
    });
    assert.equal(pausedPrivateWithName.ok, false);
    if (!pausedPrivateWithName.ok) assert.equal(pausedPrivateWithName.code, 'PRIVACY_SCOPE_VIOLATION');

    const pausedWithProgress = validateFriendParticipantProjection({
      visibility: 'private',
      memberId: 'member-alice',
      revision: 14,
      progress: { date: '2026-12-15', percent: 50 },
      syncState: 'paused',
    });
    assert.equal(pausedWithProgress.ok, false);
    if (!pausedWithProgress.ok) assert.equal(pausedWithProgress.code, 'PRIVACY_SCOPE_VIOLATION');

    const pausedWithProjectKey = validateFriendParticipantProjection({
      visibility: 'private',
      memberId: 'member-alice',
      revision: 14,
      syncState: 'paused',
      projectKey: 'pk_secret',
    });
    assert.equal(pausedWithProjectKey.ok, false);
    if (!pausedWithProjectKey.ok) assert.equal(pausedWithProjectKey.code, 'PRIVACY_SCOPE_VIOLATION');

    // 2. 朋友视图 active 分支：覆盖 private / percent / detail 与额外字段透传拒绝
    assert.equal(
      validateFriendParticipantProjection({
        visibility: 'private',
        memberId: 'member-alice',
        revision: 9,
        progress: { date: '2026-12-15', percent: 75 },
        syncState: 'active',
      }).ok,
      true,
    );
    assert.equal(
      validateFriendParticipantProjection({
        visibility: 'percent',
        name: '阅读',
        kind: 'seconds',
        memberId: 'member-alice',
        revision: 9,
        progress: { date: '2026-12-15', percent: 60 },
        syncState: 'active',
      }).ok,
      true,
    );
    assert.equal(
      validateFriendParticipantProjection({
        visibility: 'detail',
        name: '喝水',
        kind: 'amount',
        memberId: 'member-alice',
        revision: 14,
        progress: { date: '2026-12-15', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
        syncState: 'active',
      }).ok,
      true,
    );
    assert.equal(
      validateFriendParticipantProjection({
        visibility: 'detail',
        name: '喝水',
        kind: 'amount',
        memberId: 'member-alice',
        revision: 14,
        syncState: 'active',
        projectKey: 'pk_leak',
      }).ok,
      false,
    );

    // 3. overview 嵌套参与行校验：拒绝嵌套 paused 行带名称与 nested projectKey 透传
    const badOverviewNest = validateRecoveryNestPrivacy({
      id: 'nest-fantuan',
      rows: [
        {
          id: 'row-1',
          participants: [
            {
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              memberId: 'member-alice',
              revision: 14,
              syncState: 'paused',
            },
          ],
        },
      ],
    });
    assert.equal(badOverviewNest.ok, false);
    if (!badOverviewNest.ok) assert.equal(badOverviewNest.code, 'PRIVACY_SCOPE_VIOLATION');

    const badOverviewProjectKey = validateRecoveryOverviewDataPrivacy({
      nests: [
        {
          id: 'nest-fantuan',
          rows: [
            {
              id: 'row-1',
              participants: [
                {
                  visibility: 'private',
                  memberId: 'member-alice',
                  revision: 14,
                  projectKey: 'pk_leaked',
                },
              ],
            },
          ],
        },
      ],
      grants: [],
    });
    assert.equal(badOverviewProjectKey.ok, false);
    if (!badOverviewProjectKey.ok) assert.equal(badOverviewProjectKey.code, 'PRIVACY_SCOPE_VIOLATION');

    // 4. 本人授权摘要：覆盖 private / percent / detail、paused/active 与未知敏感字段拒绝
    const baseGrant = {
      nestId: 'nest-A',
      nestName: '饭团',
      memberCount: 2,
      rowId: 'row-1',
      projectKey: 'pk_1',
      grantId: 'grant-1',
      grantVersion: 6,
      revision: 14,
      acceptedEpoch: 8,
      updatedAt: 1765765800000,
    };
    assert.equal(
      validateRecoveryGrantSummaryPrivacy({
        ...baseGrant,
        visibility: 'private',
        syncState: 'paused',
        lastProgress: { date: '2026-12-15', percent: 50 },
      }).ok,
      true,
    );
    assert.equal(
      validateRecoveryGrantSummaryPrivacy({
        ...baseGrant,
        visibility: 'percent',
        name: '喝水',
        kind: 'amount',
        syncState: 'active',
        lastProgress: { date: '2026-12-15', percent: 50 },
      }).ok,
      true,
    );
    assert.equal(
      validateRecoveryGrantSummaryPrivacy({
        ...baseGrant,
        visibility: 'detail',
        name: '喝水',
        kind: 'amount',
        syncState: 'paused',
        lastProgress: { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } },
      }).ok,
      true,
    );
    const grantPrivateWithName = validateRecoveryGrantSummaryPrivacy({
      ...baseGrant,
      visibility: 'private',
      syncState: 'paused',
      name: '秘密',
      kind: 'count',
    });
    assert.equal(grantPrivateWithName.ok, false);
    if (!grantPrivateWithName.ok) assert.equal(grantPrivateWithName.code, 'PRIVACY_SCOPE_VIOLATION');

    const grantPercentWithDetail = validateRecoveryGrantSummaryPrivacy({
      ...baseGrant,
      visibility: 'percent',
      name: '喝水',
      kind: 'amount',
      syncState: 'active',
      lastProgress: { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } },
    });
    assert.equal(grantPercentWithDetail.ok, false);
    if (!grantPercentWithDetail.ok) assert.equal(grantPercentWithDetail.code, 'PRIVACY_SCOPE_VIOLATION');

    for (const badGrant of [
      { ...baseGrant, visibility: 'private', syncState: 'active', accountId: 'acc-raw' },
      { ...baseGrant, visibility: 'percent', name: '喝水', kind: 'amount', syncState: 'paused', projectId: 'local-1' },
      { ...baseGrant, visibility: 'detail', name: '喝水', kind: 'amount', syncState: 'active', matchSecret: 'k-raw' },
      { ...baseGrant, visibility: 'private', syncState: 'paused', unknownExtra: true },
    ]) {
      assert.equal(validateRecoveryGrantSummaryPrivacy(badGrant).ok, false);
    }
  });

  it('校验免费原位跨窝接续 vs 未核实自报 exact 反例与人工替代权益边界（R15）', () => {
    // 免费用户原位接续已有的两窝 exact 授权且服务端独立核实 exact：允许
    const freeExactBoth = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'exact',
      serverVerifiedExactNestIds: ['nest-fantuan', 'nest-doubao'],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: ['nest-fantuan', 'nest-doubao'],
      existingActiveNestIdsForKey: [],
    });
    assert.deepEqual(freeExactBoth, { allowed: true, freeOriginalContinuation: true });

    // 反例 1：客户端自报 exact，但服务端未核实任何精确匹配（serverVerifiedExactNestIds 为空）-> 拒绝跨窝免费
    const unverifiedExactSpoof = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'exact',
      serverVerifiedExactNestIds: [],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: ['nest-fantuan', 'nest-doubao'],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(unverifiedExactSpoof.allowed, false);
    if (!unverifiedExactSpoof.allowed) assert.equal(unverifiedExactSpoof.code, 'ENTITLEMENT_REQUIRED');

    // 反例 2：只核实了其中一窝，另一窝未核实时，即使自报 exact 也不能一起免费恢复
    const partialVerifiedExact = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'exact',
      serverVerifiedExactNestIds: ['nest-fantuan'],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: ['nest-fantuan', 'nest-doubao'],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(partialVerifiedExact.allowed, false);
    if (!partialVerifiedExact.allowed) assert.equal(partialVerifiedExact.code, 'ENTITLEMENT_REQUIRED');

    // 反例 3：服务端虽存在历史映射，但用户选择了 manual 替代项目 -> 跨窝需 Pro
    const verifiedButClientManual = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'manual',
      serverVerifiedExactNestIds: ['nest-fantuan', 'nest-doubao'],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: ['nest-fantuan', 'nest-doubao'],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(verifiedButClientManual.allowed, false);
    if (!verifiedButClientManual.allowed) assert.equal(verifiedButClientManual.code, 'ENTITLEMENT_REQUIRED');

    // 免费用户未核实 exact / 人工替代只接续 1 个窝：允许
    const freeManualOne = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'manual',
      serverVerifiedExactNestIds: [],
      targetNestIds: ['nest-fantuan'],
      existingOriginalNestIdsForKey: [],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(freeManualOne.allowed, true);

    // 免费用户人工替代同时接续 2 个窝（或新窝）：拒绝并要求 Pro 权益
    const freeManualTwo = evaluateRecoveryEntitlementBoundary({
      tier: 'free',
      clientMatchMode: 'manual',
      serverVerifiedExactNestIds: [],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: [],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(freeManualTwo.allowed, false);
    if (!freeManualTwo.allowed) assert.equal(freeManualTwo.code, 'ENTITLEMENT_REQUIRED');

    // Pro 用户人工替代或未核实 exact 接续两窝：允许
    const proManualTwo = evaluateRecoveryEntitlementBoundary({
      tier: 'pro',
      clientMatchMode: 'manual',
      serverVerifiedExactNestIds: [],
      targetNestIds: ['nest-fantuan', 'nest-doubao'],
      existingOriginalNestIdsForKey: [],
      existingActiveNestIdsForKey: [],
    });
    assert.equal(proManualTwo.allowed, true);
  });

  it('校验 V2 协议混跑兼容性：接管前兼容，接管后拒绝缺少设备与授权版本的旧写请求（R18）', () => {
    const v2SyncBody = {
      requestId: 'v2-sync-1',
      command: {
        type: 'sync',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        revision: 15,
        progress: { date: '2026-12-15', percent: 80 },
      },
    };
    const v2ListBody = { requestId: 'v2-list-1', command: { type: 'list' } };
    const v2UnshareBody = {
      requestId: 'v2-unshare-1',
      command: { type: 'unshare', nestId: 'nest-fantuan', rowId: 'row-water-1' },
    };

    // epoch = 0（未接管）时兼容 V2 读写
    assert.equal(validateV2CompatibilityRequest(v2SyncBody, { epoch: 0 }).ok, true);
    assert.equal(validateV2CompatibilityRequest(v2ListBody, { epoch: 0 }).ok, true);

    // epoch >= 1（已接管）时允许 V2 只读 list，但拒绝缺少设备与授权版本的 V2 写请求
    const listAfterTakeover = validateV2CompatibilityRequest(v2ListBody, { epoch: 8 });
    assert.equal(listAfterTakeover.ok, true);
    if (listAfterTakeover.ok) assert.equal(listAfterTakeover.value.mode, 'read_only_legacy');

    const syncAfterTakeover = validateV2CompatibilityRequest(v2SyncBody, { epoch: 8 });
    assert.equal(syncAfterTakeover.ok, false);
    if (!syncAfterTakeover.ok) {
      assert.equal(syncAfterTakeover.status, 426);
      assert.equal(syncAfterTakeover.code, 'V2_UPGRADE_REQUIRED');
    }

    const unshareAfterTakeover = validateV2CompatibilityRequest(v2UnshareBody, { epoch: 8 });
    assert.equal(unshareAfterTakeover.ok, false);
    if (!unshareAfterTakeover.ok) {
      assert.equal(unshareAfterTakeover.status, 426);
      assert.equal(unshareAfterTakeover.code, 'V2_UPGRADE_REQUIRED');
    }
  });

  it('合成双客户端（旧机 A / 新机 B / 并发会话 D）与朋友乙（C）契约全流程断言', () => {
    const harness = new SyntheticRecoveryContractHarness();

    // 排除样本：同名项目、健康关联项目、带照片心情不会进入任何 V3 请求；仅在本机做样本对照
    const localExcludedSamples = {
      sameNameDistractor: { localProjectId: 'proj-water-dup', name: '喝水', kind: 'count' },
      healthLinked: { localProjectId: 'proj-health', healthProjectId: 'proj-health', name: '健康饮水' },
      moodPhotoEntry: { localProjectId: 'proj-mood', mood: '开心', photos: ['p1.jpg'] },
      oldBackupWater: { localProjectId: 'proj-water-2000', value: 500, target: 2000, unit: '毫升' },
    };
    assert.equal(localExcludedSamples.oldBackupWater.value, 500);

    // 1. B 登录后只读预览：不改变 epoch，旧机 A 仍是 sync_owner，豆包行不含项目名
    const overviewB = harness.dispatch('dev-new-B', {
      requestId: 'b-ov-1',
      command: { type: 'recoveryOverview' },
    });
    assert.equal(overviewB.ok, true);
    if (overviewB.ok && overviewB.commandType === 'recoveryOverview') {
      assert.equal(overviewB.epoch, 7);
      assert.equal(overviewB.data.deviceRole, 'read_only');
      assert.equal(overviewB.data.syncOwnerDevice?.deviceId, 'dev-old-A');
      const doubaoGrant = overviewB.data.grants.find((g) => g.nestId === 'nest-doubao');
      assert.equal(doubaoGrant?.visibility, 'private');
      assert.equal('name' in (doubaoGrant ?? {}), false);
    }

    // 2. B 和 D 同时准备接管，均拿到 expectedEpoch = 7 的计划，预览不改 epoch
    const prepB = harness.dispatch('dev-new-B', {
      requestId: 'b-prep-1',
      command: { type: 'prepareTakeover', expectedEpoch: 7, lostOldDevice: false },
    });
    const prepD = harness.dispatch('dev-race-D', {
      requestId: 'd-prep-1',
      command: { type: 'prepareTakeover', expectedEpoch: 7, lostOldDevice: false },
    });
    assert.equal(prepB.ok && prepD.ok, true);
    assert.equal(harness.epoch, 7);

    // 3. B 与 D 并发提交 takeover：只有 B 成功（epoch -> 8），D 被 OWNER_CHANGED 拒绝
    const tkB = harness.dispatch('dev-new-B', {
      requestId: 'b-tk-1',
      command: {
        type: 'takeover',
        planId: prepB.ok && prepB.commandType === 'prepareTakeover' ? prepB.data.planId : '',
        expectedEpoch: 7,
        confirmedImpact: {
          membershipVersion: 12,
          affectedNestsCount: 2,
          pausedRowsCount: 2,
          acknowledgedOldDeviceStop: true,
        },
      },
    });
    assert.equal(tkB.ok, true);
    if (tkB.ok && tkB.commandType === 'takeover') {
      assert.equal(tkB.epoch, 8);
      assert.equal(tkB.data.pausedRowCount, 2);
    }

    const tkD = harness.dispatch('dev-race-D', {
      requestId: 'd-tk-1',
      command: {
        type: 'takeover',
        planId: prepD.ok && prepD.commandType === 'prepareTakeover' ? prepD.data.planId : '',
        expectedEpoch: 7,
        confirmedImpact: {
          membershipVersion: 12,
          affectedNestsCount: 2,
          pausedRowsCount: 2,
          acknowledgedOldDeviceStop: true,
        },
      },
    });
    assert.equal(tkD.ok, false);
    if (!tkD.ok) assert.equal(tkD.code, 'OWNER_CHANGED');

    // 4. 幂等重放与同 ID 异包冲突（R10）
    const replayTkB = harness.dispatch('dev-new-B', {
      requestId: 'b-tk-1',
      command: {
        type: 'takeover',
        planId: prepB.ok && prepB.commandType === 'prepareTakeover' ? prepB.data.planId : '',
        expectedEpoch: 7,
        confirmedImpact: {
          membershipVersion: 12,
          affectedNestsCount: 2,
          pausedRowsCount: 2,
          acknowledgedOldDeviceStop: true,
        },
      },
    });
    assert.equal(replayTkB.ok, true);
    if (replayTkB.ok) assert.equal(replayTkB.epoch, 8);

    const conflictIdemp = harness.dispatch('dev-new-B', {
      requestId: 'b-tk-1',
      command: { type: 'prepareTakeover', expectedEpoch: 8, lostOldDevice: false },
    });
    assert.equal(conflictIdemp.ok, false);
    if (!conflictIdemp.ok) assert.equal(conflictIdemp.code, 'IDEMPOTENCY_CONFLICT');

    const opCheck = harness.dispatch('dev-new-B', {
      requestId: 'b-opcheck-1',
      command: { type: 'operationStatus', requestId: 'b-tk-1' },
    });
    assert.equal(opCheck.ok, true);
    if (opCheck.ok && opCheck.commandType === 'operationStatus') {
      assert.equal(opCheck.data.status, 'committed');
      assert.equal(opCheck.data.resultRef?.epoch, 8);
    }

    // 5. 接管后旧机 A 即使带更大 revision 也必须被拒绝，朋友 C 此时两窝均见暂停态（无旧进度）
    const oldASync = harness.dispatch('dev-old-A', {
      requestId: 'a-sync-late',
      command: {
        type: 'sync',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        epoch: 7,
        grantId: 'grant-water-1',
        grantVersion: 5,
        baseRevision: 99,
        progress: { date: '2026-12-15', percent: 100 },
      },
    });
    assert.equal(oldASync.ok, false);
    if (!oldASync.ok) assert.equal(oldASync.code, 'OWNER_CHANGED');

    const friendFantuanPaused = harness.projectForFriend('nest-fantuan');
    assert.equal(friendFantuanPaused[0]?.syncState, 'paused');
    assert.equal(friendFantuanPaused[0]?.visibility, 'private');
    assert.equal('progress' in (friendFantuanPaused[0] ?? {}), false);
    assert.equal('name' in (friendFantuanPaused[0] ?? {}), false);

    // 6. B 未接续前直接 sync 会返回 ROW_PAUSED；仅勾选「饭团」接续后 sync 1000/2000 ml
    const syncBeforeResume = harness.dispatch('dev-new-B', {
      requestId: 'b-sync-paused',
      command: {
        type: 'sync',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        epoch: 8,
        grantId: 'grant-water-1',
        grantVersion: 6,
        baseRevision: 14,
        progress: { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } },
      },
    });
    assert.equal(syncBeforeResume.ok, false);
    if (!syncBeforeResume.ok) assert.equal(syncBeforeResume.code, 'ROW_PAUSED');

    const resumeFantuanOnly = harness.dispatch('dev-new-B', {
      requestId: 'b-resume-1',
      command: {
        type: 'resumeShares',
        epoch: 8,
        projectKey: 'pk_water_alpha',
        matchMode: 'exact',
        rows: [
          {
            nestId: 'nest-fantuan',
            rowId: 'row-water-1',
            grantId: 'grant-water-1',
            expectedGrantVersion: 6,
            visibility: 'detail',
            name: '喝水',
            kind: 'amount',
          },
        ],
      },
    });
    assert.equal(resumeFantuanOnly.ok, true);
    const newFantuanGrantVer =
      resumeFantuanOnly.ok && resumeFantuanOnly.commandType === 'resumeShares'
        ? resumeFantuanOnly.data.updatedRows[0]!.grantVersion
        : 0;
    assert.equal(newFantuanGrantVer, 7);

    // 归属日不符拒绝
    const badDateSync = harness.dispatch('dev-new-B', {
      requestId: 'b-sync-date-bad',
      command: {
        type: 'sync',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        epoch: 8,
        grantId: 'grant-water-1',
        grantVersion: 7,
        baseRevision: 14,
        progress: { date: '2026-12-14', percent: 50 },
      },
    });
    assert.equal(badDateSync.ok, false);
    if (!badDateSync.ok) assert.equal(badDateSync.code, 'DATE_MISMATCH');

    const syncFantuanOk = harness.dispatch('dev-new-B', {
      requestId: 'b-sync-ok',
      command: {
        type: 'sync',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        epoch: 8,
        grantId: 'grant-water-1',
        grantVersion: 7,
        baseRevision: 14,
        progress: {
          date: '2026-12-15',
          percent: 50,
          detail: { value: 1000, target: 2000, unit: '毫升' },
        },
      },
    });
    assert.equal(syncFantuanOk.ok, true);

    // 验证朋友 C 视图：饭团看到新进度 1000/2000 毫升；豆包仍保持暂停且绝无项目名与旧进度（R06）
    const friendFantuan = harness.projectForFriend('nest-fantuan');
    const friendDoubao = harness.projectForFriend('nest-doubao');
    assert.equal(friendFantuan[0]?.syncState, 'active');
    assert.equal(friendFantuan[0]?.progress?.percent, 50);
    assert.equal(friendFantuan[0]?.progress?.detail?.value, 1000);
    assert.equal(friendDoubao[0]?.syncState, 'paused');
    assert.equal(friendDoubao[0]?.visibility, 'private');
    assert.equal('progress' in (friendDoubao[0] ?? {}), false);
    assert.equal('name' in (friendDoubao[0] ?? {}), false);

    // 7. 未通过服务端 exact 核验时，免费用户即使自报 matchMode: 'exact' 也不得跨两窝免费恢复
    const doubaoGrant = harness.grants.get('nest-doubao:row-water-2')!;
    doubaoGrant.serverVerifiedExact = false;
    const unverifiedCrossNestResume = harness.dispatch('dev-new-B', {
      requestId: 'b-resume-unverified-exact',
      command: {
        type: 'resumeShares',
        epoch: 8,
        projectKey: 'pk_water_alpha',
        matchMode: 'exact',
        rows: [
          {
            nestId: 'nest-doubao',
            rowId: 'row-water-2',
            grantId: 'grant-water-2',
            expectedGrantVersion: 6,
            visibility: 'private',
          },
        ],
      },
    });
    assert.equal(unverifiedCrossNestResume.ok, false);
    if (!unverifiedCrossNestResume.ok) assert.equal(unverifiedCrossNestResume.code, 'ENTITLEMENT_REQUIRED');

    // 8. 旧 grantId 撤回隔离（R12）与丢失设备撤销（R04）
    const staleGrantUnshare = harness.dispatch('dev-new-B', {
      requestId: 'b-unshare-stale',
      command: {
        type: 'unshare',
        nestId: 'nest-fantuan',
        rowId: 'row-water-1',
        grantId: 'grant-legacy-0',
        expectedGrantVersion: 7,
      },
    });
    assert.equal(staleGrantUnshare.ok, false);
    if (!staleGrantUnshare.ok) assert.equal(staleGrantUnshare.code, 'GRANT_CHANGED');

    const revokeOldA = harness.dispatch('dev-new-B', {
      requestId: 'b-revoke-a',
      command: {
        type: 'revokeDevice',
        targetDeviceId: 'dev-old-A',
        reauthToken: 'reauth_tok_lost_a_20261215',
      },
    });
    assert.equal(revokeOldA.ok, true);

    const revokedARequest = harness.dispatch('dev-old-A', {
      requestId: 'a-after-revoke',
      command: { type: 'recoveryOverview' },
    });
    assert.equal(revokedARequest.ok, false);
    if (!revokedARequest.ok) assert.equal(revokedARequest.code, 'SESSION_EXPIRED');
  });
});
