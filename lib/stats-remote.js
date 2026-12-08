// 可选 Typert host Remote：部署树解析、真实 Service 子类与独立 effect 生命周期。
import { resolveDeploymentModule } from './settings.js'
import { STATS_SERVICE_KEY, createStatsHostContribution } from './stats-contract.js'

async function remoteBase(ctx) {
  const module = await resolveDeploymentModule(ctx, '@deepseek-ai/dsh-typert-protocol')
  return typeof module?.TypertRemoteService === 'function' ? module.TypertRemoteService : undefined
}

export async function createStatsRemoteServiceClass(ctx) {
  const TypertRemoteService = await remoteBase(ctx)
  if (TypertRemoteService === undefined) return undefined
  return class RolegroupStatsRemoteService extends TypertRemoteService {
    constructor(ctx, getPayload) {
      super(ctx, STATS_SERVICE_KEY)
      this.getPayload = getPayload
    }

    read() {
      return this.getPayload()
    }
  }
}

/** 可选安装；任何缺席/解析/构造/注册失败只 warn，返回 undefined。成功返回幂等清理函数。 */
export async function installStatsRemote(ctx, getPayload) {
  let typert
  try { typert = ctx.get?.('typert') } catch { typert = undefined }
  if (typert === undefined || typert === null) {
    try { ctx.logger?.warn?.('dsh-rolegroup: typert 不可用，统计 Remote 未安装；数据层与命令继续') } catch { /* ignore */ }
    return undefined
  }

  const warn = (message) => {
    try { ctx.logger?.warn?.(message) } catch { /* ignore */ }
  }
  const StatsService = await createStatsRemoteServiceClass(ctx)
  if (StatsService === undefined) {
    warn('dsh-rolegroup: TypertRemoteService 解析失败，统计 Remote 未安装；数据层与命令继续')
    return undefined
  }

  let disposeContribution
  let cleaned = false
  const cleanup = async () => {
    if (cleaned) return
    cleaned = true
    try { await disposeContribution?.() } catch (error) {
      warn(`dsh-rolegroup: 统计 Remote 清理失败（${error?.message ?? error}）`)
    }
  }

  try {
    ctx.effect(() => {
      new StatsService(ctx, getPayload)
      disposeContribution = typert.register(createStatsHostContribution())
      return cleanup
    }, 'dsh-rolegroup: stats remote')
    return cleanup
  } catch (error) {
    await cleanup()
    warn(`dsh-rolegroup: 统计 Remote 注册失败（${error?.message ?? error}）；数据层与命令继续`)
    return undefined
  }
}
