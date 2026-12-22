// 可选 Typert host Remote：复用真实 TypertRemoteService 子 fiber，独立安装与幂等清理。
// read 在触碰任何 adapter 之前强制 owner-only（不依赖 policy/grant 配置）。
import { resolveDeploymentModule } from './settings.js'
import {
  USAGE_SERVICE_KEY,
  createUsageHostContribution,
  isValidUsageClientMetadata,
} from './usage-contract.js'

export const USAGE_OWNER_REQUIRED_CODE = 'rolegroupUsage/owner-required'
export const USAGE_INVALID_CLIENT_CODE = 'rolegroupUsage/invalid-client'

async function remoteBase(ctx) {
  const module = await resolveDeploymentModule(ctx, '@deepseek-ai/dsh-typert-protocol')
  return {
    TypertRemoteService: typeof module?.TypertRemoteService === 'function' ? module.TypertRemoteService : undefined,
    RemoteError: typeof module?.RemoteError === 'function' ? module.RemoteError : undefined,
  }
}

export async function createUsageRemoteServiceClass(ctx) {
  const { TypertRemoteService, RemoteError } = await remoteBase(ctx)
  if (TypertRemoteService === undefined || RemoteError === undefined) return undefined
  return class RolegroupUsageRemoteService extends TypertRemoteService {
    constructor(ctx, getPayload) {
      super(ctx, USAGE_SERVICE_KEY)
      this.getPayload = getPayload
    }

    async read(client) {
      // 不注册非 owner policy；无 invocation、共享访客或任何非 owner principal 一律拒绝且不调用 adapter。
      if (this.ctx?.invocation?.peer?.principal?.kind !== 'owner') {
        throw new RemoteError(USAGE_OWNER_REQUIRED_CODE, 'Only the owner can read usage and balances.', {})
      }
      if (!isValidUsageClientMetadata(client)) {
        throw new RemoteError(USAGE_INVALID_CLIENT_CODE, 'Usage read requires version, locale and timezoneOffsetSeconds.', {})
      }
      try {
        return await this.getPayload(client)
      } catch {
        throw new RemoteError('rolegroupUsage/unavailable', 'Usage data is unavailable.', {})
      }
    }
  }
}

/** 可选安装；任何缺席/解析/构造/注册失败只 warn，返回 undefined。成功返回幂等清理函数。 */
export async function installUsageRemote(ctx, getPayload) {
  let typert
  try { typert = ctx.get?.('typert') } catch { typert = undefined }
  if (typert === undefined || typert === null) {
    try { ctx.logger?.warn?.('dsh-rolegroup: typert 不可用，额度与余额 Remote 未安装；角色配置继续') } catch { /* ignore */ }
    return undefined
  }

  const warn = (message) => {
    try { ctx.logger?.warn?.(message) } catch { /* ignore */ }
  }
  const UsageService = await createUsageRemoteServiceClass(ctx)
  if (UsageService === undefined) {
    warn('dsh-rolegroup: TypertRemoteService/RemoteError 解析失败，额度与余额 Remote 未安装；角色配置继续')
    return undefined
  }

  let fiber
  let cleanupTask
  const cleanup = () => {
    cleanupTask ??= (async () => {
      try { await fiber?.dispose() } catch {
        warn('dsh-rolegroup: 额度与余额 Remote 清理失败；角色配置继续')
      }
    })()
    return cleanupTask
  }

  try {
    fiber = ctx.plugin({
      name: 'dsh-rolegroup: usage remote',
      apply(childCtx) {
        new UsageService(childCtx, getPayload)
        const childTypert = childCtx.get('typert')
        return childTypert.register(createUsageHostContribution())
      },
    })
    await fiber
    return cleanup
  } catch (error) {
    await cleanup()
    warn('dsh-rolegroup: 额度与余额 Remote 注册失败；角色配置继续')
    return undefined
  }
}
