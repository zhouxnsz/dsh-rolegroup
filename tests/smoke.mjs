// dsh-rolegroup smoke test: 离线校验纯逻辑（jsonc 解析、角色合并、实例配置构建）。
// 不依赖 cordis / dsh host 环境。
import assert from 'node:assert/strict'
import { copyFile, lstat, mkdtemp, mkdir, readlink, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { createPruneScheduler } from '../lib/startup-scheduler.js'
import { auditRoles, editDistance, normalizeReport, readStartupReport, renderDoctorText, startupReportPath } from '../lib/doctor.js'
import { CONFIG_AGE_HINT_DAYS } from '../lib/doctor.js'
import { buildRgDirective, createRgUserMessage, installRolegroupCommands, isSubagentSession, parseRolegroupCommand, runDoctor } from '../lib/command.js'
import { __setTestOverrides, apply } from '../lib/index.js'
import {
  DEFAULT_ROLES,
  TOOL_NAME_RE,
  buildInstanceConfig,
  mergeRoles,
  parseRouteRef,
  resolveRoleRoute,
  roleAnnouncement,
} from '../lib/roles.js'
import {
  DELEGATION_GROUP_ID,
  PERSONA_PLUGIN,
  PRESET_ID_PREFIX,
  buildPresetDefinition,
  buildRolePresetRows,
  cloneEntryList,
  presetDisplayName,
  presetIdOf,
} from '../lib/presets.js'
import { distinctModels, fallbackCount, providerGroups, routeText, rowTags } from '../src/client/bindings.js'

// 必须在任何构建用例运行前读取；否则早前的 rebuild 会把陈旧/被污染的提交产物掩盖掉。
const CHECKED_IN_CLIENT_BUNDLE = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')

// 客户端 controller 的预填 / 「配置文件」按钮会 fetch 宿主接口；单测统一走内存桩，绝不打真实网络。
const realFetch = globalThis.fetch
globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, effective: { roles: [] } }) })

/** 内置角色数（派生自内置表：加角色不再需要改 20 处魔法数字）。 */
const BUILTIN_COUNT = Object.keys(DEFAULT_ROLES).length
const BUILTIN_ROLE_NAMES = ['analyst', 'planner', 'coder', 'reviewer', 'scout', 'vision', 'fallback']
const LEGACY_CODER_PERSONA = '旧 coder persona：不要自动替换。'
const LEGACY_SCRIBE_ROW = {
  provider: 'legacy-provider',
  model: 'legacy-scribe-model',
  fallbackModels: ['legacy-fallback/legacy-scribe-backup'],
  persona: '旧 scribe persona：只维护文档。',
  summary: '旧 scribe summary：文档回填。',
}

// 显式构造旧面板整表：scribe 的完整行来自字面量，不依赖它是否仍在当前内置表。
function legacyFileConfig() {
  const roles = {}
  for (const name of BUILTIN_ROLE_NAMES) {
    const role = DEFAULT_ROLES[name]
    roles[name] = {
      provider: role.provider,
      model: role.model,
      fallbackModels: [...role.fallbackModels],
      persona: role.persona,
      summary: role.summary,
    }
  }
  roles.coder.persona = LEGACY_CODER_PERSONA
  roles.scribe = { ...LEGACY_SCRIBE_ROW, fallbackModels: [...LEGACY_SCRIBE_ROW.fallbackModels] }
  return { roles }
}

function legacyPanelRows() {
  return Object.entries(legacyFileConfig().roles).map(([toolName, row]) => ({
    toolName,
    ...row,
    fallbackModels: [...row.fallbackModels],
  }))
}

let passed = 0
function ok(label, fn) {
  fn()
  passed += 1
  console.log(`ok - ${label}`)
}

// --- jsonc ---


// --- mergeRoles ---
ok('mergeRoles: 无配置/零覆盖 → 精确 7 个内置角色，无 scribe', () => {
  for (const input of [undefined, { roles: {} }]) {
    const { roles, problems } = mergeRoles(input)
    assert.deepEqual(problems, [])
    assert.equal(roles.length, 7)
    assert.deepEqual(roles.map((r) => r.toolName), BUILTIN_ROLE_NAMES)
    assert.equal(roles.some((r) => r.toolName === 'scribe'), false)
  }
})

ok('mergeRoles: 覆盖内置角色的模型（v0.5 起不再有 readonly 字段）', () => {
  const { roles, problems } = mergeRoles({ roles: { coder: { model: 'other-model' } } })
  assert.equal(problems.length, 0)
  const coder = roles.find((r) => r.toolName === 'coder')
  assert.equal(coder.provider, 'kimi-coding') // 未覆盖字段继承默认
  assert.equal(coder.model, 'other-model')
  assert.ok(!('readonly' in coder), 'v0.5 起角色对象不得再带 readonly')
})

ok('mergeRoles: 老配置残留 readonly → 报可执行的迁移提示（不静默忽略）', () => {
  const { roles, problems } = mergeRoles({ roles: { coder: { readonly: true } } })
  assert.equal(problems.length, 1, JSON.stringify(problems))
  assert.ok(problems[0].includes('readonly') && problems[0].includes('permission preset'), problems[0])
  // 角色本身照常注册（只警告，不拒收）
  assert.ok(roles.some((r) => r.toolName === 'coder'))
  assert.ok(!('readonly' in roles.find((r) => r.toolName === 'coder')))
})

ok('mergeRoles: 自定义角色 + 非法角色被拒', () => {
  const { roles, problems } = mergeRoles({
    roles: {
      'my-role': { provider: 'p', model: 'm' },      // 非法工具名（含 -）
      my_role: { provider: 'p', model: 'm' },        // 合法自定义
      broken: { provider: 'p' },                     // 缺 model
      wrong_type: 'nope',                            // 非对象
    },
  })
  assert.ok(roles.some((r) => r.toolName === 'my_role' && r.custom))
  assert.ok(!roles.some((r) => r.toolName === 'my-role'))
  assert.ok(!roles.some((r) => r.toolName === 'broken'))
  assert.equal(problems.length, 3)
})

ok('mergeRoles: legacy custom scribe 完整保留，旧 coder persona 不自动迁移', () => {
  const { roles, problems } = mergeRoles(legacyFileConfig())
  assert.deepEqual(problems, [], '遗留 scribe 不得产生永久废弃警告')
  assert.equal(roles.length, 8)
  assert.deepEqual(roles.map((r) => r.toolName), [...BUILTIN_ROLE_NAMES, 'scribe'])
  const scribe = roles.find((r) => r.toolName === 'scribe')
  assert.equal(scribe.custom, true)
  assert.equal(scribe.strict, true)
  assert.equal(scribe.provider, LEGACY_SCRIBE_ROW.provider)
  assert.equal(scribe.model, LEGACY_SCRIBE_ROW.model)
  assert.equal(scribe.persona, LEGACY_SCRIBE_ROW.persona)
  assert.equal(scribe.summary, LEGACY_SCRIBE_ROW.summary)
  assert.deepEqual(scribe.fallbackModels, LEGACY_SCRIBE_ROW.fallbackModels)
  const coder = roles.find((r) => r.toolName === 'coder')
  assert.equal(coder.custom, false)
  assert.equal(coder.strict, true)
  assert.equal(coder.persona, LEGACY_CODER_PERSONA)
  assert.notEqual(coder.persona, DEFAULT_ROLES.coder.persona)
})

ok('mergeRoles: file:// persona 传递为 personaFile，内联 persona 生效', () => {
  const { roles } = mergeRoles({ roles: { analyst: { persona: 'file://./personas/a.md' }, coder: { persona: '内联' } } })
  assert.equal(roles.find((r) => r.toolName === 'analyst').personaFile, './personas/a.md')
  assert.equal(roles.find((r) => r.toolName === 'coder').persona, '内联')
})

ok('mergeRoles: 根/roles 类型错误', () => {
  assert.equal(mergeRoles([]).problems.length, 1)
  assert.equal(mergeRoles({ roles: [] }).problems.length, 1)
})

ok('mergeRoles: teamCompatible 仅 true 透传，false/缺省与 0.14 同形，非法值只跳过本行（v0.15/T1）', () => {
  const legacyInput = { roles: { coder: { model: 'legacy-model' } } }
  const legacy = mergeRoles(legacyInput)
  for (const value of [undefined, false]) {
    const override = { model: 'legacy-model', ...(value === undefined ? {} : { teamCompatible: value }) }
    assert.deepEqual(mergeRoles({ roles: { coder: override } }), legacy,
      `teamCompatible=${String(value)} 不得改变 0.14 返回形状`)
  }
  const enabled = mergeRoles({ roles: { coder: { model: 'legacy-model', teamCompatible: true } } })
  assert.deepEqual(enabled.problems, [])
  const enabledCoder = enabled.roles.find((role) => role.toolName === 'coder')
  assert.equal(enabledCoder.teamCompatible, true)
  const { teamCompatible, ...withoutFlag } = enabledCoder
  assert.equal(teamCompatible, true)
  assert.deepEqual(withoutFlag, legacy.roles.find((role) => role.toolName === 'coder'))

  for (const value of ['yes', 1, null]) {
    const result = mergeRoles({ roles: {
      coder: { teamCompatible: value },
      custom_ok: { provider: 'p', model: 'm' },
    } })
    assert.equal(result.problems.length, 1, `${String(value)}：${JSON.stringify(result.problems)}`)
    assert.ok(result.problems[0].includes('coder') && result.problems[0].includes('teamCompatible'), result.problems[0])
    assert.equal(result.roles.some((role) => role.toolName === 'coder'), false, '非法值所属角色必须跳过')
    assert.equal(result.roles.some((role) => role.toolName === 'custom_ok'), true, '其它角色必须存活')
    assert.equal(result.roles.length, BUILTIN_COUNT, '6 个未覆盖内置角色 + 1 个合法自定义角色')
  }
})

// --- v0.6 lib/presets.js：默认 preset 克隆 / persona 替换 / delegation 剔除（plans/v0.6 §13 T1）---
// 背景：persona 只能由 Agent Preset 承载，而显式 preset 会**替换**父组合
// （plans/v0.6 §1.2 P0），故角色 preset = 克隆 deployment 默认 preset 的完整 rows。
class FakeJsExpr { constructor(code) { this.code = code } } // 模拟上游 JsExpr 实例（不可 JSON 深拷）

const BASE_ROWS = [
  { id: 'persona', name: PERSONA_PLUGIN, config: { prefix: '部署默认 persona', suffix: '' } },
  { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
  { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: new FakeJsExpr("process.platform === 'win32'") },
  { id: DELEGATION_GROUP_ID, name: 'cordis:group', group: true, config: [{ id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent' }] },
]
const PRESET_ROLE = { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen3.8-max', persona: '你是 analyst。', summary: '需求澄清' }

ok('presets: 命名口径（v0.6/A1）', () => {
  assert.equal(PRESET_ID_PREFIX, 'rolegroup-')
  assert.equal(PERSONA_PLUGIN, '@deepseek-ai/dsh-persona')
  assert.equal(DELEGATION_GROUP_ID, 'delegation')
  assert.equal(presetIdOf('analyst'), 'rolegroup-analyst')
  assert.equal(presetDisplayName('analyst'), 'analyst')
  assert.equal(presetDisplayName('analyst', 'qwen3.8-max'), 'analyst · qwen3.8-max')
})

ok('presets: cloneEntryList —— 纯对象/数组深拷，JsExpr 实例按引用保留（v0.6/A1）', () => {
  const expr = BASE_ROWS[2].disabled
  const cloned = cloneEntryList(BASE_ROWS)
  assert.notEqual(cloned, BASE_ROWS) // 顶层新数组
  assert.notEqual(cloned[0].config, BASE_ROWS[0].config) // 纯对象深拷
  assert.equal(cloned[2].disabled, expr) // 实例引用不变（关键：JSON 深拷会破坏它）
  cloned[0].config.prefix = '改了'
  assert.equal(BASE_ROWS[0].config.prefix, '部署默认 persona', '不得污染 baseRows')
})

ok('presets: buildRolePresetRows —— 替换 persona 前缀、剔除 delegation、其余原样（v0.6/A1）', () => {
  const rows = buildRolePresetRows(BASE_ROWS, PRESET_ROLE)
  assert.deepEqual(rows.map((r) => r.id), ['persona', 'agent-instructions', 'tool-bash'])
  assert.equal(rows[0].config.prefix, '你是 analyst。')
  assert.equal(rows[0].config.suffix, '', 'persona 行其余字段保留')
  assert.equal(rows[1].config.maxBytes, 65536)
  assert.equal(rows[2].disabled, BASE_ROWS[2].disabled, 'JsExpr 引用保留')
  assert.equal(BASE_ROWS[0].config.prefix, '部署默认 persona', 'baseRows 不被修改')
})

ok('presets: 指令与技能 rows 保留', () => {
  const rows = [...BASE_ROWS]
  const delegationIndex = rows.findIndex((row) => row.id === DELEGATION_GROUP_ID)
  rows.splice(delegationIndex, 0,
    { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
    { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
  )
  const built = buildRolePresetRows(rows, PRESET_ROLE)
  assert.deepEqual(built.map((row) => row.id), ['persona', 'agent-instructions', 'tool-bash', 'skill-filesystem', 'tool-skill'])
})

ok('presets: baseRows 非法 / 缺 persona 行时兜底追加（v0.6/A1）', () => {
  assert.throws(() => buildRolePresetRows(undefined, PRESET_ROLE), /base preset/)
  assert.throws(() => buildRolePresetRows([], PRESET_ROLE), /base preset/)
  const noPersona = buildRolePresetRows([{ id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' }], PRESET_ROLE)
  assert.deepEqual(noPersona[0], { id: 'persona', name: PERSONA_PLUGIN, config: { prefix: '你是 analyst。' } })
})

ok('presets: buildPresetDefinition 精确形状（v0.6/A1）', () => {
  const def = buildPresetDefinition(BASE_ROWS, PRESET_ROLE, 3)
  assert.equal(def.id, 'rolegroup-analyst')
  assert.equal(def.name, 'analyst · qwen3.8-max')
  assert.equal(def.name.includes('角色：'), false, '角色标签不得保留「角色：」前缀')
  assert.ok(def.name.includes(' · qwen3.8-max'), '角色标签必须保留分隔符与模型名')
  assert.equal(def.description, '需求澄清 · qwen-token-plan-cn/qwen3.8-max')
  assert.equal(def.order, 203)
  assert.deepEqual(def.plugins.map((r) => r.id), ['persona', 'agent-instructions', 'tool-bash'])
})

// --- buildInstanceConfig ---
ok('buildInstanceConfig: Agent Preset 形状 —— agentPreset 成对 + maxDepth:1 + 无 persona/backgroundMode（v0.6/A2）', () => {
  const { roles } = mergeRoles(undefined)
  const analyst = roles.find((r) => r.toolName === 'analyst')
  const config = buildInstanceConfig(analyst, 'rolegroup-analyst')
  assert.deepEqual(config, {
    provider: 'spawn',
    toolName: 'analyst',
    agentOptions: { provider: 'qwen-token-plan-cn', model: 'qwen4-max' },
    agentPreset: 'rolegroup-analyst',
    allowedAgentPresets: ['rolegroup-analyst'],
    maxDepth: 1, // 顶层可委派、角色不可再委派（resolveChildDepth 语义实证）
  })
  // Agent Preset 契约：persona/toolFilter/backgroundMode 一律不得出现在实例配置里（出现即被上游 throw）
  for (const forbidden of ['persona', 'toolFilter', 'backgroundMode']) {
    assert.equal(Object.hasOwn(config, forbidden), false, `${forbidden} 不得出现在实例配置中`)
  }
  assert.equal(Object.hasOwn(config.agentOptions, 'persona'), false)
  // 0.2.1-rc.1 起 modelSelectionSettings 已被 modelSelection 取代；旧键名 schema 不再消费，不得再写进实例配置
  assert.equal(Object.hasOwn(config, 'modelSelectionSettings'), false, 'modelSelectionSettings 是已退役键，不得出现在实例配置中')
})

async function makeLinkDepsSpawnFixture(prefix) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  const repo = join(root, 'repo')
  const deploy = join(root, 'deploy')
  const script = join(repo, 'scripts', 'link-deployment-deps.mjs')
  const target = join(repo, 'node_modules', '@deepseek-ai', 'schemastery')
  await mkdir(dirname(script), { recursive: true })
  await mkdir(dirname(target), { recursive: true })
  await mkdir(join(deploy, 'schemastery'), { recursive: true })
  await copyFile(fileURLToPath(new URL('../scripts/link-deployment-deps.mjs', import.meta.url)), script)
  await writeFile(join(deploy, 'schemastery', 'package.json'), JSON.stringify({ name: '@deepseek-ai/schemastery', version: '0.0.0-new' }))
  return {
    root, repo, deploy, script, target,
    run: () => spawnSync(process.execPath, [script], {
      encoding: 'utf8', env: { ...process.env, DSH_DEPLOY_NODE_MODULES: deploy },
    }),
  }
}

await okAsync('link:deps spawn：悬空/异目标软链安全改指，真实目录计失败且不覆盖（0.18 审计）', async () => {
  for (const mode of ['dangling', 'other']) {
    const fixture = await makeLinkDepsSpawnFixture(`dsh-rg-link-${mode}-`)
    if (mode === 'dangling') {
      await symlink(join(fixture.root, 'missing-deployment'), fixture.target, 'dir')
    } else {
      const old = join(fixture.root, 'old', 'schemastery')
      await mkdir(old, { recursive: true })
      await writeFile(join(old, 'package.json'), JSON.stringify({ version: '0.0.0-old' }))
      await symlink(old, fixture.target, 'dir')
    }
    const result = fixture.run()
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    assert.ok(result.stdout.includes('已更新 1 个链接'), result.stdout)
    assert.equal(result.stdout.includes('无需改动'), false, result.stdout)
    assert.equal((await lstat(fixture.target)).isSymbolicLink(), true)
    assert.equal(await readlink(fixture.target), join(fixture.deploy, 'schemastery'))
    assert.equal(JSON.parse(readFileSync(join(fixture.target, 'package.json'), 'utf8')).version, '0.0.0-new')
  }

  const fixture = await makeLinkDepsSpawnFixture('dsh-rg-link-real-dir-')
  await mkdir(fixture.target, { recursive: true })
  await writeFile(join(fixture.target, 'package.json'), JSON.stringify({ version: 'local-copy' }))
  const result = fixture.run()
  assert.equal(result.status, 0, '既有纪律：链接失败仍 exit 0')
  assert.equal((await lstat(fixture.target)).isDirectory(), true)
  assert.equal(JSON.parse(readFileSync(join(fixture.target, 'package.json'), 'utf8')).version, 'local-copy')
  assert.ok(result.stderr.includes('不覆盖'), result.stderr)
  assert.ok(result.stdout.includes('0 个链接，1 个失败'), result.stdout)
  assert.equal(result.stdout.includes('无需改动'), false, result.stdout)
})

await okAsync('link:deps spawn import：无 main 副作用，旧链接、目标与输出均不变（0.18 审计）', async () => {
  const fixture = await makeLinkDepsSpawnFixture('dsh-rg-link-import-')
  const old = join(fixture.root, 'old', 'schemastery')
  await mkdir(old, { recursive: true })
  await writeFile(join(old, 'package.json'), JSON.stringify({ version: '0.0.0-old' }))
  await symlink(old, fixture.target, 'dir')
  const importer = join(fixture.repo, 'import.mjs')
  await writeFile(importer, `const mod = await import('./scripts/link-deployment-deps.mjs')\nif (typeof mod.findDeploymentNodeModules !== 'function') throw new Error('missing export')\n`)
  const beforeTarget = await readlink(fixture.target)
  const beforePackage = readFileSync(join(fixture.target, 'package.json'), 'utf8')
  const result = spawnSync(process.execPath, [importer], {
    encoding: 'utf8', env: { ...process.env, DSH_DEPLOY_NODE_MODULES: fixture.deploy },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, '', 'import 不得打印 main 的链接汇总')
  assert.equal(result.stderr, '', 'import 不得打印 main 的警告')
  assert.equal(await readlink(fixture.target), beforeTarget)
  assert.equal(readFileSync(join(fixture.target, 'package.json'), 'utf8'), beforePackage)
})

// 证伪：把 buildInstanceConfig 里塞回 `modelSelectionSettings: false` → 本条红（schema 不消费它，写了只会误导）
await okAsync('buildInstanceConfig: 部署树 schema 对实例配置的接受性——逐字段解析、无 throw', async () => {
  const { findDeploymentNodeModules } = await import('../scripts/link-deployment-deps.mjs')
  const deploy = findDeploymentNodeModules()
  if (deploy === undefined) return // 没有 dsh 部署树的环境跳过（与 engines 覆盖断言同款宽容）
  const mod = await import(new URL('./lib/index.js', `file://${join(deploy, 'dsh-tool-subagent')}/`).href)
  const C = mod.Config
  assert.ok(typeof C === 'function', 'tool-subagent 须导出 Config schema')
  const { roles } = mergeRoles(undefined)
  const analyst = roles.find((r) => r.toolName === 'analyst')
  const cfg = buildInstanceConfig(analyst, 'rolegroup-analyst')
  const parsed = C(cfg) // schemastery 校验：未知键不抛、已知键给默认值
  assert.equal(parsed.provider, 'spawn')
  assert.equal(parsed.toolName, 'analyst')
  assert.equal(parsed.maxDepth, 1)
  assert.equal(parsed.modelSelection, false, '缺省即 false——不再需要显式传旧键')
  assert.equal(parsed.agentPreset, 'rolegroup-analyst')
  assert.deepEqual(parsed.allowedAgentPresets, ['rolegroup-analyst'])
  assert.deepEqual(parsed.agentOptions, { provider: 'qwen-token-plan-cn', model: 'qwen4-max' })
  assert.equal(Object.hasOwn(parsed, 'modelSelectionSettings'), false, 'schema 输出不得带已退役键')
})

// 证伪：删掉这条断言本身不会让套件变红；它的价值在「真实 schema 拒绝退役键」这一外部契约上。
// 若上游恢复消费该键（或改名），本条以不同失败方式变红——两种情况都要求同步实现。
await okAsync('buildInstanceConfig: 退役键透传实验——旧键名不得改变 schema 输出语义', async () => {
  const { findDeploymentNodeModules } = await import('../scripts/link-deployment-deps.mjs')
  const deploy = findDeploymentNodeModules()
  if (deploy === undefined) return
  const mod = await import(new URL('./lib/index.js', `file://${join(deploy, 'dsh-tool-subagent')}/`).href)
  const C = mod.Config
  const base = { provider: 'spawn', toolName: 't', agentOptions: { provider: 'p', model: 'm' }, maxDepth: 1 }
  const withLegacy = C({ ...base, modelSelectionSettings: true })
  assert.equal(withLegacy.modelSelection, false,
    'rc.5 schema 不消费 modelSelectionSettings：即使传 true，modelSelection 仍为缺省 false——旧键是 no-op')
})

ok('buildInstanceConfig: reasoningEffort 透传 + allowedAgentPresets 单元素（v0.6/A2）', () => {
  const { roles } = mergeRoles({ roles: { coder: { reasoningEffort: 'high' } } })
  const coder = roles.find((r) => r.toolName === 'coder')
  const config = buildInstanceConfig(coder, 'rolegroup-coder')
  assert.deepEqual(config.agentOptions, { provider: 'kimi-coding', model: 'k3.2-flash', reasoningEffort: 'high' })
  assert.deepEqual(config.agentPreset, 'rolegroup-coder')
  assert.deepEqual(config.allowedAgentPresets, ['rolegroup-coder'])
})

ok('roleAnnouncement: 有降级时追加「运行时降级」段；健康时完全不出现（v0.7/AC-12）', () => {
  const roles = [{ toolName: 'scout', provider: 'deepseek-official', model: 'deepseek-flash', summary: '探索定位' }]
  const healthy = roleAnnouncement(roles)
  assert.equal(healthy.includes('运行时降级'), false, '健康时不得出现降级段（否则每次会话都在报错）')
  const degraded = roleAnnouncement(roles, { degradations: ['已剪枝：coder', '注册失败：planner'] })
  assert.ok(degraded.includes('运行时降级'), degraded)
  assert.ok(degraded.includes('已剪枝：coder'), degraded)
  assert.ok(degraded.includes('注册失败：planner'), degraded)
  assert.ok(degraded.includes('/rolegroup doctor'), '降级提示必须指向 doctor（模型据此告知用户怎么修）')
  assert.equal(degraded.includes('`coder`'), false, '降级段不得用反引号包角色名（既有断言靠它判断在册列表）')
  assert.equal(degraded.includes('其余角色不受影响'), false, '零角色或只剩一个角色时，该保证是假话')
})

ok('roleAnnouncement: 对话历史与项目能力边界', () => {
  const { roles } = mergeRoles(undefined)
  const text = roleAnnouncement(roles)
  assert.ok(text.includes('角色不继承父会话的对话历史或已加载的技能正文，项目指令与技能目录由角色 preset 按子会话 cwd 重新组合，简报仍须自包含'), text)
})

ok('roleAnnouncement: 零角色 + 降级只输出在册状态与排障入口；零角色且无降级返回空串', () => {
  const text = roleAnnouncement([], { degradations: ['已剪枝：coder'] })
  assert.ok(text.includes('当前没有在册角色'), text)
  assert.ok(text.includes('运行时降级'), text)
  assert.ok(text.includes('/rolegroup doctor'), text)
  for (const forbidden of ['以下角色', '`fallback`', '其余角色不受影响']) {
    assert.equal(text.includes(forbidden), false, `零角色公告不得含「${forbidden}」：${text}`)
  }
  assert.equal(roleAnnouncement([], {}), '')
})

ok('roles: 内置表精确 7 人，scribe 已删除且 coder 路由/备用链精确锁定', () => {
  assert.deepEqual(Object.keys(DEFAULT_ROLES), BUILTIN_ROLE_NAMES)
  assert.equal(Object.keys(DEFAULT_ROLES).length, 7)
  assert.equal(Object.hasOwn(DEFAULT_ROLES, 'scribe'), false)
  assert.equal(DEFAULT_ROLES.coder.provider, 'kimi-coding')
  assert.equal(DEFAULT_ROLES.coder.model, 'k3.2-flash')
  assert.deepEqual(DEFAULT_ROLES.coder.fallbackModels, [
    'deepseek-account/deepseek-flash',
    'deepseek-official/deepseek-flash',
    'deepseek-official/deepseek-v4-pro',
  ])
})

// --- v0.8/AC-13：多模态角色 vision 的绑定与安全约束 ---
// 选型依据（两条独立证据，写进断言防止随手改坏）：
//   ① 用户长期实践：omo `multimodal-looker` 长期跑 qwen3.8-flash；
//   ② 本项目委托链路探针 scout-02（子会话 OCR）：qwen3.8-flash 10/10；
//      同批 MiniMax-M3 仅 4/10 且**编造**候选字符串 → 必须排除。
ok('roles: vision 角色 —— 绑定 qwen3.8-flash、备用链只含视觉已验证且保证注册的档位（v0.8/AC-13）', () => {
  const { roles } = mergeRoles(undefined)
  const vision = roles.find((r) => r.toolName === 'vision')
  assert.ok(vision, '内置表必须含 vision 角色')
  assert.equal(vision.provider, 'qwen-token-plan-cn')
  assert.equal(vision.model, 'qwen3.8-flash', '选型依据：omo 长期实践 + scout-02 10/10')
  assert.deepEqual(vision.fallbackModels, ['deepseek-account/deepseek-flash', 'deepseek-official/deepseek-flash'],
    '备用链只放 dsh 自带的两个 DeepSeek provider（账号优先），且只放视觉已验证的 flash')
  assert.ok(!JSON.stringify(vision).toLowerCase().includes('minimax'),
    'MiniMax-M3 在 OCR 探针 4/10 且编造内容，绝不可进 vision 的链')
  assert.ok(!JSON.stringify(vision.fallbackModels).includes('v4-pro'),
    'deepseek-v4-pro 的视觉能力未测，不放进视觉角色的链')
  assert.ok(vision.summary.includes('图'), 'summary 必须说清这是看图角色')
  assert.ok(vision.persona.includes('看不清'), `persona 必须含"看不清就说不清"的铁律：${vision.persona}`)
  assert.ok(/绝不猜测|不编造/.test(vision.persona), 'persona 必须禁止猜测/编造')
  assert.ok(vision.persona.includes('read_image'), 'persona 必须点名 read_image 工具（委派只能传文字路径）')
})

ok('所有内置角色名都是合法工具名且唯一', () => {
  const names = Object.keys(DEFAULT_ROLES)
  assert.equal(new Set(names).size, names.length)
  for (const n of names) assert.ok(TOOL_NAME_RE.test(n), n)
})

ok('roles: coder 编码与纯文档合同完整，混合任务边界和证据要求明确', () => {
  const { summary, persona } = DEFAULT_ROLES.coder
  for (const needle of ['编码执行', '文档回填、报告、spec 维护', '计划/规格', '简报', '证据']) {
    assert.ok(summary.includes(needle), `coder summary 缺少「${needle}」：${summary}`)
  }
  for (const needle of [
    '代码/测试任务仍严格按计划或规格路径执行',
    '纯文档任务以简报为规格，不要求独立计划文件',
    '目标文件、事实来源与风格要求',
    '纯文档不改代码',
    '混合任务只能改计划/简报允许的文件',
    '事实性内容必须有出处',
    '每步回填证据',
    '不编造命令输出',
    '遇到计划缺陷，停下来报告，不绕道',
  ]) {
    assert.ok(persona.includes(needle), `coder persona 缺少「${needle}」：${persona}`)
  }
})

ok('roles: 内置 coder / planner 方法论中立（去 TDD/plans.md 字面）', () => {
  const { roles } = mergeRoles(undefined)
  const by = Object.fromEntries(roles.map((r) => [r.toolName, r]))
  for (const name of ['coder', 'planner']) {
    const text = `${by[name].persona}\n${by[name].summary}`
    for (const forbidden of ['TDD', 'SDD', 'plans.md', '红-绿', '测试先行']) {
      assert.equal(text.includes(forbidden), false,
        `${name} 的 persona + summary 不得含方法论或固定计划文件名字面「${forbidden}」：${text}`)
    }
  }
})

const fallbackClaim = '以下角色是绑定了模型路由的委派工具；备用链仅在角色配置提供 fallbackModels 时生效。'
const evidenceRule = '事实性结论必须有可核验依据：代码事实给文件:行号，运行结果给命令与输出，图片给区域/坐标，外部事实给原始来源；无法复现的按 UNVERIFIED 处理。'

ok('roleAnnouncement: 包含每个角色与模型 + 委派与续作语义（v0.6/A14）', () => {
  const { roles } = mergeRoles(undefined)
  const text = roleAnnouncement(roles)
  for (const r of roles) {
    assert.ok(text.includes(`\`${r.toolName}\``), r.toolName)
    assert.ok(text.includes(`${r.provider}/${r.model}`), r.toolName)
  }
  assert.ok(text.includes('不可再嵌套委派'), '必须保留"不可再嵌套委派"约定')
  assert.ok(text.includes('立即返回'), '必须说明委派立即返回 subagent 名称')
  assert.ok(text.includes('完成通知') || text.includes('完成时收到通知'), '必须说明完成通知语义')
  assert.ok(text.includes('description') && text.includes('子任务标题'), '必须要求 description 带模型并说明它会显示为子任务标题')
  assert.ok(text.includes(fallbackClaim), `公告必须准确限定备用链生效条件：${text}`)
})

ok('roleAnnouncement: 文档任务分流到 coder，纯文档以简报为规格', () => {
  const text = roleAnnouncement(mergeRoles(undefined).roles)
  for (const needle of [
    '代码/测试',
    '已有结构化计划或规格',
    '未形成计划的可先派 planner',
    '文档回填、报告、spec 维护也走 coder',
    '纯文档任务以简报为规格，不要求独立计划文件',
    '目标文件、事实来源与风格要求',
    '不得先改派 planner',
  ]) {
    assert.ok(text.includes(needle), `公告缺少文档/实现分流「${needle}」：${text}`)
  }
})

ok('roleAnnouncement: 委派需独立收益；主会话集成止损、单写者、续作与异常接管', () => {
  const merged = mergeRoles(undefined)
  const text = roleAnnouncement(merged.roles)
  for (const needle of [
    '交付边界、写所有权、验收方法和角色收益',
    '没有明确收益就不派',
    '主会话负责执行批次、依赖、集成、最终 diff 与止损',
    'checkbox 不等于委派次数',
    '优先用 send_message 续作同一角色',
    '共享文件保持单写者',
    '冻结的集成或高风险检查点',
    '重复失败、传输异常或连续无新证据时停止',
    '不自动重试',
    '主会话读取现状后接管',
    '用户质疑范围或耗时后不得再启动新子任务',
    '实现单元可独立交付且确有模型收益时才用 coder',
    '同文件连续迭代或需要持续协调的实现由主会话直接做',
  ]) assert.ok(text.includes(needle), `公告缺少委派边界「${needle}」：${text}`)
  assert.equal(text.includes('实现任务：代码/测试已有结构化计划或规格的用 coder'), false,
    '不得保留“有规格就一律 coder”的旧无条件分流')

  const planner = merged.roles.find((role) => role.toolName === 'planner')
  assert.ok(planner, '内置 planner 必须存在')
  assert.ok(planner.persona.includes('任务粒度以独立验收与执行批次为准'))
  assert.ok(planner.persona.includes('checkbox 数不等于委派次数'))
  assert.ok(planner.persona.includes('不为使用角色而拆分'))
  assert.equal(planner.persona.includes('任务粒度以「一个 coder 一轮能闭环」为准'), false)
})

// --- v0.12：委派方法论（plans/v0.12-delegation-methodology.md）---
// 2026-11-16 四臂对照：简报里写“如果全真就说 5/5 TRUE”会让 analyst 把 5 条部分成立的命题
// 全判 TRUE 并编造引用；中性简报的 A 臂逐字准确。故公告必须要求“不要预设结论分布”，
// 并要求事实性结论可落到文件:行号。
ok('roleAnnouncement: 简报模板 / 中立纪律 / 父 agent 规范（v0.12；分流句改按取证、验收与计划边界）', () => {
  const { roles } = mergeRoles(undefined)
  const text = roleAnnouncement(roles)
  for (const needle of ['已知事实', '待核验命题', '不要预设结论分布', 'UNVERIFIED', '子任务结论是输入']) {
    assert.ok(text.includes(needle), `公告缺少方法论关键词：${needle}\n${text}`)
  }
  // 旧分流把 reviewer 说成事实取证工具、把 coder 说成无需计划的通用实现入口，与各自 persona 冲突，故更新断言。
  // 本轮把 plans.md 字面约定泛化为「结构化计划或规格」，因此同步更新 coder/planner 分流断言。
  for (const needle of [
    '代码定位/事实取证用 scout',
    '带验收标准的收口核对用 reviewer',
    '设计判断用 analyst',
    '未形成计划的可先派 planner',
    fallbackClaim,
    evidenceRule,
    '引用逐字',
    '仅主会话可用',
    '登录校验实现 · kimi-coding/k3.1-pro',
  ]) {
    assert.ok(text.includes(needle), `公告缺少角色分流或委派约定：${needle}\n${text}`)
  }
  assert.equal(text.includes('事实核验优先 reviewer/scout'), false, '旧 reviewer/scout 分流句不得保留')
  assert.equal(text.includes('固定模型'), false, '备用链语义下不得再称固定模型')
  assert.equal(text.includes('以下角色是绑定了主路由与备用链的委派工具'), false, '不得声称所有角色都有备用链')
})

ok('roleAnnouncement: 自定义无链角色不作备用链承诺，四类证据与 UNVERIFIED 规则完整', () => {
  const mergedRoles = mergeRoles({
    roles: { custom_only: { provider: 'deepseek-official', model: 'deepseek-flash' } },
  }).roles
  const custom = mergedRoles.find((role) => role.toolName === 'custom_only')
  const text = roleAnnouncement(mergedRoles)
  assert.ok(custom, '自定义合法角色必须先通过 mergeRoles，避免文案断言因角色缺席而假红')
  assert.equal(custom.strict, true)
  assert.equal(custom.fallbackModels, undefined)
  assert.ok(text.includes('`custom_only`'), text)
  assert.ok(text.includes(fallbackClaim), text)
  assert.ok(text.includes(evidenceRule), text)
  assert.equal(text.includes('以下角色是绑定了主路由与备用链的委派工具'), false, text)
})

ok('roles: analyst / reviewer / scout 含核验纪律（v0.12）', () => {
  const { roles } = mergeRoles(undefined)
  const by = Object.fromEntries(roles.map((r) => [r.toolName, r]))
  for (const name of ['analyst', 'reviewer', 'scout']) {
    const persona = by[name].persona
    assert.ok(persona.includes('UNVERIFIED'), `${name} persona 必须允许 UNVERIFIED：${persona}`)
    assert.ok(persona.includes('逐字') || persona.includes('原文'), `${name} persona 必须要求逐字引用：${persona}`)
  }
  assert.ok(by.analyst.persona.includes('PARTIAL') && by.analyst.persona.includes('FALSE'),
    'analyst 必须区分 PARTIAL / FALSE')
  assert.ok(by.analyst.persona.includes('压成 TRUE'), 'analyst 必须禁止把 PARTIAL 压成 TRUE')
  assert.ok(by.reviewer.persona.includes('PARTIAL') && by.reviewer.persona.includes('FALSE'),
    'reviewer 必须区分 PARTIAL / FALSE')
  assert.ok(by.reviewer.persona.includes('压成 TRUE'), 'reviewer 必须禁止把 PARTIAL 压成 TRUE')
  assert.ok(by.reviewer.persona.includes('全真'), 'reviewer 必须允许“全真”')
  assert.ok(by.scout.persona.includes('前后 10 行'), 'scout 必须要求读 cited line 上下文')
  assert.ok(by.scout.persona.includes('语境限定'), 'scout 必须处理带语境限定的命题')
})

ok('roles: 自定义角色缺省 persona 含可核验要求（v0.12）', () => {
  const { roles } = mergeRoles({ roles: { custom_role: { provider: 'deepseek-official', model: 'deepseek-flash' } } })
  const custom = roles.find((r) => r.toolName === 'custom_role')
  assert.ok(custom, '自定义角色应被合并')
  assert.ok(custom.persona.includes('UNVERIFIED'), `自定义角色缺省 persona 必须含 UNVERIFIED：${custom.persona}`)
  assert.ok(custom.persona.includes('文件:行号'), `自定义角色缺省 persona 必须要求文件:行号：${custom.persona}`)
})

console.log(`\n${passed} passed`)

// --- doctor: 快照读取与归一化（plans/rolegroup-doctor.md T1，AC-1..AC-5）---
// readStartupReport 是异步接口，这里用 await 逐个跑；计数与上方 ok() 共用 passed。
async function okAsync(label, fn) {
  await fn()
  passed += 1
  console.log(`ok - ${label}`)
}

await okAsync('doctor: startupReportPath 与 writeReport 同语义（DSH_HOME 覆盖 / 缺省 ~/.dsh / ~ 展开）（AC-1）', () => {
  const tail = join('plugins', 'dsh-rolegroup', 'last-startup.json')
  assert.equal(startupReportPath({ DSH_HOME: '/tmp/x' }, '/h'), join('/tmp/x', tail))
  // DSH_HOME 为空白串 → 回落 homedir/.dsh
  assert.equal(startupReportPath({ DSH_HOME: '   ' }, '/h'), join('/h', '.dsh', tail))
  assert.equal(startupReportPath({}, '/h'), join('/h', '.dsh', tail))
  // ~/foo 形式按 homedir 展开
  assert.equal(startupReportPath({ DSH_HOME: '~/foo' }, '/h'), join('/h', 'foo', tail))
})

await okAsync('doctor: readStartupReport 指向不存在的 DSH_HOME → missing 且不抛（AC-2）', async () => {
  const state = await readStartupReport({ env: { DSH_HOME: join(tmpdir(), 'dsh-rg-doctor-definitely-missing') }, homedir: '/h' })
  assert.equal(state.kind, 'missing')
  assert.ok(state.path.endsWith(join('plugins', 'dsh-rolegroup', 'last-startup.json')))
})

await okAsync('doctor: readStartupReport 非法 JSON / 根非对象 → unparsable（AC-3）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-doctor-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  await writeFile(file, '{ not json')
  const bad = await readStartupReport({ env: { DSH_HOME: tmp } })
  assert.equal(bad.kind, 'unparsable')
  assert.equal(bad.path, file)
  assert.ok(typeof bad.reason === 'string' && bad.reason.length > 0)
  // 根是数组同样归 unparsable
  await writeFile(file, '["array root"]')
  const arr = await readStartupReport({ env: { DSH_HOME: tmp } })
  assert.equal(arr.kind, 'unparsable')
  // 根是字符串同样归 unparsable
  await writeFile(file, '"just a string"')
  const str = await readStartupReport({ env: { DSH_HOME: tmp } })
  assert.equal(str.kind, 'unparsable')
})

await okAsync('doctor: readStartupReport 读真实快照副本 → ok + 7 角色（锁死 H13 形状）（AC-4）', async () => {
  const fixtureHome = fileURLToPath(new URL('./fixtures/dsh-home', import.meta.url))
  // 注入 now（快照时间 2026-09-22T12:09:27.382Z 之后数小时），避免用例随真实日期漂移
  const state = await readStartupReport({ env: { DSH_HOME: fixtureHome }, now: new Date('2026-09-22T20:00:00Z') })
  assert.equal(state.kind, 'ok')
  // 这是**静态夹具**（2026-09-22 的旧快照只有 7 条），与当前内置角色数无关 → 保持字面量
  assert.equal(state.report.registered.length, 7)
  const first = state.report.registered[0]
  assert.equal(first.toolName, 'analyst')
  assert.equal(state.report.time, '2026-09-22T12:09:27.382Z')
  // v0.5 向后兼容：磁盘上仍可能躺着**旧格式快照**（条目带 readonly）。doctor 必须原样容忍，
  // 不得因为多了这个字段就报 anomaly（否则用户升级后一跑 doctor 就满屏告警）。
  assert.deepEqual(state.report.anomalies, [], '旧格式快照（含 readonly）不得产生**字段级**异常')
  // 文件级 anomalies 里可能有一条与 readonly 无关的（mtime 晚于记录时间），但它**不得提到 readonly**
  for (const a of state.anomalies ?? []) {
    assert.ok(!a.includes('readonly'), `旧快照的 readonly 不应被当成异常：${a}`)
  }
})

await okAsync('doctor: 备用档快照字段透传 + 渲染明确标注主路由不可用（chains/AC-3）', async () => {
  const report = normalizeReport({
    time: '2026-11-06T00:00:00.000Z',
    configSource: null,
    registered: [
      { toolName: 'analyst', provider: 'deepseek-official', model: 'deepseek-v4-pro', primary: 'qwen-token-plan-cn/qwen3.8-max', degraded: true },
      { toolName: 'scout', provider: 'deepseek-official', model: 'deepseek-flash' },
    ],
    failed: [], invalid: [], problems: [],
  })
  assert.equal(report.registered[0].primary, 'qwen-token-plan-cn/qwen3.8-max')
  assert.equal(report.registered[0].degraded, true)
  assert.equal('degraded' in report.registered[1], false, '未降级的角色不得凭空多出 degraded')
  const audit = auditRoles(report, { providers: ['deepseek-official'], modelsOf: () => ['deepseek-v4-pro', 'deepseek-flash'] })
  const text = renderDoctorText({ kind: 'ok', path: '/p', report, audit })
  assert.ok(text.includes('主路由 qwen-token-plan-cn/qwen3.8-max 不可用'), text)
  assert.ok(text.includes('deepseek-official/deepseek-v4-pro'), '必须写明实际在用的备用档')
  assert.ok(text.includes('显式配置不做自动降级'), '必须解释为什么配置里的路由没生效')
})

await okAsync('doctor: normalizeReport 容忍缺字段（v0.5：readonly 已不在快照里）（AC-5）', () => {
  assert.deepEqual(normalizeReport({}).registered, [])
  assert.deepEqual(normalizeReport(undefined).registered, [])
  assert.deepEqual(normalizeReport(null).registered, [])
  // registered 非数组 → []
  assert.deepEqual(normalizeReport({ registered: 'nope' }).registered, [])
  const { registered, anomalies } = normalizeReport({ registered: [{ toolName: 'coder', provider: 'p', model: 'm' }] })
  assert.equal(registered.length, 1)
  assert.ok(!('readonly' in registered[0]), 'v0.5 起归一化结果不得再带 readonly')
  // 缺 provider/model 的条目给兜底值并记入 anomalies
  const sparse = normalizeReport({ registered: [{ toolName: 'broken' }] })
  assert.equal(sparse.registered[0].provider, '')
  assert.equal(sparse.registered[0].model, '')
  assert.ok(sparse.anomalies.length >= 1)
  assert.ok(Array.isArray(anomalies))
})

// --- doctor: 判定核心 auditRoles（plans/rolegroup-doctor.md T2，AC-6..AC-12）---
// 说明：计划 §2 返回类型只列了 { verdicts, healthy, unhealthy }，但 AC-10/AC-11 要求
// 产出「快照级独立异常」且 AC-11 明确 verdicts 为 []，故实现做加性扩展：
// 返回值另含 reportIssues: [{ category, issue, hint }]，不改签名与 RoleVerdict 形状。

ok('doctor: auditRoles provider 命中→健康；未命中→false 且 hint 含在用 provider 列表（AC-6）', () => {
  const report = normalizeReport({
    registered: [
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
      { toolName: 'fallback', provider: 'example-provider', model: 'example-model', readonly: true },
    ],
  })
  const audit = auditRoles(report, {
    providers: ['kimi-coding', 'qwen-token-plan-cn'],
    modelsOf: (p) => (p === 'kimi-coding' ? ['k3'] : []),
  })
  assert.equal(audit.verdicts.length, 2)
  const hit = audit.verdicts.find((v) => v.toolName === 'coder')
  assert.equal(hit.providerOk, true)
  assert.equal(hit.modelOk, true)
  assert.deepEqual(hit.issues, [])
  assert.deepEqual(hit.hints, [])
  assert.equal(hit.model, 'k3')
  const miss = audit.verdicts.find((v) => v.toolName === 'fallback')
  assert.equal(miss.providerOk, false)
  assert.equal(miss.modelOk, 'unknown') // provider 都没了就不必查模型
  assert.ok(miss.issues.length >= 1)
  assert.ok(miss.hints.length >= 1)
  // actionable 风格对齐 lib/index.js validateRoutes：hint 必须含实际在用 provider 列表
  const hintText = miss.hints.join('\n')
  assert.ok(hintText.includes('kimi-coding'), hintText)
  assert.ok(hintText.includes('qwen-token-plan-cn'), hintText)
  assert.equal(audit.healthy, 1)
  assert.equal(audit.unhealthy, 1)
})

ok('doctor: auditRoles 模型不在广告列表 → modelOk:false + 列前 ≤5 个候选（AC-7）', () => {
  const advertised = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']
  const report = normalizeReport({
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3-typo', readonly: false }],
  })
  const audit = auditRoles(report, { providers: ['kimi-coding'], modelsOf: () => advertised })
  const v = audit.verdicts[0]
  assert.equal(v.providerOk, true)
  assert.equal(v.modelOk, false)
  assert.ok(v.issues.length >= 1)
  const issueText = v.issues.join('\n')
  assert.ok(issueText.includes('广告列表'), issueText)
  assert.ok(issueText.includes('kimi-coding'), issueText)
  // 只列前 ≤5 个候选模型名
  assert.ok(issueText.includes('m5'), issueText)
  assert.ok(!issueText.includes('m6'), issueText)
  assert.ok(!issueText.includes('m7'), issueText)
  assert.ok(v.hints.length >= 1)
  assert.equal(audit.healthy, 0)
  assert.equal(audit.unhealthy, 1)
})

ok('doctor: auditRoles providers:null → 全 unknown，healthy===0 且 unhealthy===0（AC-8）', () => {
  const report = normalizeReport({
    registered: [
      { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen3.8-max', readonly: true },
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
    ],
  })
  const audit = auditRoles(report, { providers: null })
  assert.equal(audit.verdicts.length, 2)
  for (const v of audit.verdicts) {
    assert.equal(v.providerOk, 'unknown')
    assert.equal(v.modelOk, 'unknown')
    assert.ok(v.issues.some((i) => i.includes('未做运行时校验')), v.issues.join('\n'))
  }
  // 铁律：unknown 绝不允许计入 healthy；同时未知 ≠ 异常
  assert.equal(audit.healthy, 0)
  assert.equal(audit.unhealthy, 0)
  assert.deepEqual(audit.reportIssues, [])
})

ok("doctor: auditRoles modelsOf 返回 null/未提供 → modelOk:'unknown' 但不算异常（AC-9）", () => {
  const report = normalizeReport({
    registered: [
      { toolName: 'analyst', provider: 'qwen', model: 'qwen3.8-max', readonly: true },
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
    ],
  })
  // coder 的 provider 拉取模型列表失败（null）→ 软校验降级，不计异常
  const audit = auditRoles(report, {
    providers: ['qwen', 'kimi-coding'],
    modelsOf: (p) => (p === 'qwen' ? ['qwen3.8-max'] : null),
  })
  const softUnknown = audit.verdicts.find((v) => v.toolName === 'coder')
  assert.equal(softUnknown.providerOk, true)
  assert.equal(softUnknown.modelOk, 'unknown')
  assert.deepEqual(softUnknown.issues, [])
  assert.equal(audit.healthy, 1) // 只有 analyst 全绿
  assert.equal(audit.unhealthy, 0)
  // modelsOf 整个未提供 → 同样降级为 unknown
  const noModelsOf = auditRoles(report, { providers: ['qwen', 'kimi-coding'] })
  for (const v of noModelsOf.verdicts) {
    assert.equal(v.providerOk, true)
    assert.equal(v.modelOk, 'unknown')
    assert.deepEqual(v.issues, [])
  }
})

ok('doctor: auditRoles 快照 invalid/failed/problems 非空 → 各产出独立异常且 hint 不同（AC-10）', () => {
  const report = normalizeReport({
    configSource: '/proj/.dsh/rolegroup.jsonc',
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
    failed: ['scribe'],
    invalid: [{ toolName: 'fallback', reason: 'provider "example-provider" 未注册' }],
    problems: ['roles.broken 缺 model'],
  })
  const audit = auditRoles(report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  // 在册角色本身全绿
  assert.equal(audit.healthy, 1)
  assert.deepEqual(audit.verdicts[0].issues, [])
  // 三类快照异常各自独立产出
  assert.equal(audit.reportIssues.length, 3)
  const byCategory = Object.fromEntries(audit.reportIssues.map((r) => [r.category, r]))
  assert.ok(byCategory.failed.issue.includes('scribe'))
  assert.ok(byCategory.invalid.issue.includes('fallback'))
  assert.ok(byCategory.problems.issue.includes('缺 model'))
  // hint 各不相同且指向不同修复方向：invalid → provider 配置；problems → jsonc 文件与 configSource
  assert.ok(byCategory.invalid.hint.includes('provider'), byCategory.invalid.hint)
  assert.ok(byCategory.problems.hint.includes('jsonc'), byCategory.problems.hint)
  assert.ok(byCategory.problems.hint.includes('/proj/.dsh/rolegroup.jsonc'), byCategory.problems.hint)
  const hints = audit.reportIssues.map((r) => r.hint)
  assert.equal(new Set(hints).size, hints.length)
  assert.equal(audit.unhealthy, 3)
})

ok('doctor: auditRoles 空角色表 → verdicts:[] + 「无任何在册角色」异常（AC-11）', () => {
  const audit = auditRoles(normalizeReport({}), { providers: ['kimi-coding'] })
  assert.deepEqual(audit.verdicts, [])
  assert.equal(audit.healthy, 0)
  assert.equal(audit.unhealthy, 1)
  assert.equal(audit.reportIssues.length, 1)
  assert.ok(audit.reportIssues[0].issue.includes('无任何在册角色'), audit.reportIssues[0].issue)
  assert.ok(audit.reportIssues[0].hint.length > 0)
})

ok('doctor: auditRoles 纯函数性：无 await/Date.now/env/请求，同入参同出（AC-12）', () => {
  const src = auditRoles.toString()
  assert.ok(!/\bawait\b/.test(src), 'auditRoles 函数体内不得有 await')
  assert.ok(!/Date\.now|new Date|process\.env|fetch\(|import\(/.test(src), 'auditRoles 不得调 Date/env/请求/动态 import')
  const report = normalizeReport({
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  })
  const opts = { providers: ['kimi-coding'], modelsOf: () => ['k3'] }
  assert.deepEqual(auditRoles(report, opts), auditRoles(report, opts))
})

// --- doctor: 渲染 renderDoctorText + 命令面（plans/rolegroup-doctor.md T3，AC-13..AC-19）---

ok('doctor: renderDoctorText 输出含每个角色的 toolName / provider/model（v0.5 起无权限列）（AC-13）', () => {
  const report = normalizeReport({
    time: '2026-09-22T12:09:27.382Z',
    configSource: '/proj/.dsh/rolegroup.jsonc',
    registered: [
      { toolName: 'analyst', provider: 'qwen', model: 'qwen3.8-max', readonly: true },
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
      { toolName: 'fallback', provider: 'example-provider', model: 'example-model', readonly: true },
    ],
  })
  const audit = auditRoles(report, {
    providers: ['qwen', 'kimi-coding'],
    modelsOf: () => ['qwen3.8-max', 'k3'],
  })
  const text = renderDoctorText({ kind: 'ok', path: '/p', report }, audit)
  for (const r of report.registered) {
    assert.ok(text.includes(r.toolName), r.toolName)
    assert.ok(text.includes(`${r.provider}/${r.model}`), r.toolName)
  }
  // v0.5：权限列已随 readonly 移除；表头不再是「角色/绑定模型/权限/provider/模型」
  assert.ok(!text.includes('权限'), 'doctor 表格不得再有权限列')
  assert.ok(text.includes('角色') && text.includes('绑定模型'))
  assert.ok(text.includes('✅'))
  assert.ok(text.includes('❌')) // fallback provider 未注册
  assert.ok(text.includes('➖')) // provider 没了就不必查模型
})

ok('doctor: renderDoctorText 首行含在册数/快照时间/configSource（null→内置默认表）（AC-14）', () => {
  const mk = (configSource) => normalizeReport({
    time: '2026-09-22T12:09:27.382Z',
    ...(configSource === null ? {} : { configSource }),
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  })
  const auditOf = (report) => auditRoles(report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  const text = renderDoctorText({ kind: 'ok', path: '/p', report: mk(null) }, auditOf(mk(null)))
  const firstLine = text.split('\n')[0]
  assert.ok(firstLine.includes('1 个在册角色'), firstLine)
  assert.ok(text.includes('2026-09-22T12:09:27.382Z'))
  assert.ok(text.includes('内置默认表'))
  assert.ok(!text.includes('null'))
  const withSource = renderDoctorText({ kind: 'ok', path: '/p', report: mk('/proj/.dsh/rolegroup.jsonc') }, auditOf(mk('/proj/.dsh/rolegroup.jsonc')))
  assert.ok(withSource.includes('/proj/.dsh/rolegroup.jsonc'))
})

ok('doctor: renderDoctorText 全绿含「无异常」；有异常含「修复」且异常条数=unhealthy（AC-15）', () => {
  // 全绿
  const green = normalizeReport({
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  })
  const greenText = renderDoctorText({ kind: 'ok', path: '/p', report: green }, auditRoles(green, { providers: ['kimi-coding'], modelsOf: () => ['k3'] }))
  assert.ok(greenText.includes('无异常'))
  assert.ok(!greenText.includes('修复'))
  // 1 项异常
  const report = normalizeReport({
    registered: [
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
      { toolName: 'fallback', provider: 'example-provider', model: 'example-model', readonly: true },
    ],
  })
  const audit = auditRoles(report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  assert.equal(audit.unhealthy, 1)
  const text = renderDoctorText({ kind: 'ok', path: '/p', report }, audit)
  assert.ok(text.includes('修复'))
  const blockLines = text.split('\n').filter((l) => l.startsWith('❌ '))
  assert.equal(blockLines.length, audit.unhealthy)
  assert.ok(text.includes('除上述 1 项外无异常'), text.split('\n').at(-1))
  // llm 不可用（providers:null）→ 不算异常，但必须明示「未做运行时校验」（D2：不许静默显示 ✅）
  const unknownAudit = auditRoles(report, { providers: null })
  assert.equal(unknownAudit.unhealthy, 0)
  const unknownText = renderDoctorText({ kind: 'ok', path: '/p', report }, unknownAudit)
  assert.ok(unknownText.includes('未做运行时校验'))
  assert.ok(unknownText.includes('无异常'))
  assert.equal(unknownText.split('\n').filter((l) => l.startsWith('❌ ')).length, 0)
})

ok('doctor: renderDoctorText 异常 >10 条折叠「还有 N 条」，单角色 hint ≤3 条（契约红线 4）', () => {
  const registered = Array.from({ length: 11 }, (_, i) => ({ toolName: `role_${i}`, provider: 'nope', model: 'm', readonly: true }))
  const report = normalizeReport({ registered })
  const audit = auditRoles(report, { providers: ['kimi-coding'] })
  assert.equal(audit.unhealthy, 11)
  const text = renderDoctorText({ kind: 'ok', path: '/p', report }, audit)
  const blockLines = text.split('\n').filter((l) => l.startsWith('❌ '))
  assert.equal(blockLines.length, 10)
  assert.ok(text.includes('还有 1 条'))
  // 渲染层防御：verdict 携带 4 条 hint 时只渲染前 3 条
  const fakeAudit = {
    verdicts: [{ toolName: 'x', model: 'm', readonly: true, providerOk: false, modelOk: 'unknown', issues: ['i1'], hints: ['h1', 'h2', 'h3', 'h4'] }],
    reportIssues: [],
    healthy: 0,
    unhealthy: 1,
  }
  const text2 = renderDoctorText(
    { kind: 'ok', path: '/p', report: normalizeReport({ registered: [{ toolName: 'x', provider: 'nope', model: 'm', readonly: true }] }) },
    fakeAudit,
  )
  assert.ok(text2.includes('h3'))
  assert.ok(!text2.includes('h4'))
})

ok('command: parseRolegroupCommand 子命令解析，不做前缀模糊匹配（AC-16）', () => {
  assert.deepEqual(parseRolegroupCommand(''), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('   '), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand(' doctor '), { kind: 'doctor' })
  assert.deepEqual(parseRolegroupCommand('doctor'), { kind: 'doctor' })
  assert.deepEqual(parseRolegroupCommand('doctor extra'), { kind: 'doctor' })
  assert.deepEqual(parseRolegroupCommand('docto'), { kind: 'unknown', sub: 'docto' })
  assert.deepEqual(parseRolegroupCommand('--help'), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('-h'), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('help'), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('init'), { kind: 'unknown', sub: 'init' })
  assert.deepEqual(parseRolegroupCommand(' init '), { kind: 'unknown', sub: 'init' })
  // v0.18：init 已删除，旧标志也只走通用未知子命令，不保留隐藏别名。
  assert.deepEqual(parseRolegroupCommand('init --write'), { kind: 'unknown', sub: 'init' })
  assert.deepEqual(parseRolegroupCommand('init --force'), { kind: 'unknown', sub: 'init' })
  // v0.13：work 子命令保留完整任务文本（含空格）
  assert.deepEqual(parseRolegroupCommand('work 分析 X'), { kind: 'work', task: '分析 X' })
  assert.deepEqual(parseRolegroupCommand('  work   分析 X  '), { kind: 'work', task: '分析 X' })
  assert.deepEqual(parseRolegroupCommand('work'), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('work   '), { kind: 'usage' })
  assert.deepEqual(parseRolegroupCommand('workfoo'), { kind: 'unknown', sub: 'workfoo' })
})

await okAsync('command: /rolegroup init 已删除——统一未知、零 llm/快照调用且不写配置（v0.18）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-init-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const defs = []
    const fakeCommands = { list: () => [], register: (definition) => { defs.push(definition); return () => {} } }
    const calls = { llmReads: 0, listProviders: 0, listModels: 0, effectiveRoles: 0 }
    const llm = {
      listProviders: () => { calls.listProviders += 1; return [{ id: 'deepseek-official' }] },
      listModels: async () => { calls.listModels += 1; return [{ id: 'deepseek-flash' }] },
    }
    const fakeCtx = {
      get: (name) => {
        if (name === 'commands') return fakeCommands
        if (name === 'llm') { calls.llmReads += 1; return llm }
        return undefined
      },
      effect: (fn) => fn(),
      logger: { warn: () => {} },
    }
    installRolegroupCommands(fakeCtx, {
      effectiveRoles: () => { calls.effectiveRoles += 1; return [] },
    })
    assert.deepEqual(defs.map((d) => d.name).sort(), ['rg', 'rolegroup'], '必须同时注册短/长命令')
    const rolegroup = defs.find((d) => d.name === 'rolegroup')

    for (const rawInput of ['init', ' init ', 'init --write']) {
      const result = await rolegroup.handler({ rawInput })
      assert.equal(result.kind, 'error', `${rawInput} 必须报未知子命令`)
      assert.ok(result.text.startsWith('未知子命令 "init"。\n\n用法：/rolegroup <子命令>'), result.text)
      assert.equal(result.text.includes('  init '), false, '错误用法不得宣传 init')
      assert.equal(result.text.includes('"roles"'), false, '错误结果不得输出绑定快照')
      assert.equal(result.text.includes('当前生效绑定'), false, '错误结果不得输出导出器标题')
    }
    assert.deepEqual(calls, { llmReads: 0, listProviders: 0, listModels: 0, effectiveRoles: 0 })
    assert.equal(existsSync(join(tmp, 'rolegroup.jsonc')), false, '未知 init 不得写任何配置文件')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

ok('command: installRolegroupCommands 无 commands 服务时不抛、只 warn（AC-17）', () => {
  const warnings = []
  const fakeCtx = { get: () => undefined, logger: { warn: (m) => warnings.push(m) } }
  assert.doesNotThrow(() => installRolegroupCommands(fakeCtx))
  assert.equal(warnings.length, 1)
  // ctx 连 get 都没有也不抛（契约红线 1）
  assert.doesNotThrow(() => installRolegroupCommands({ logger: { warn: () => {} } }))
})

ok('command: 注册元数据 name/description/input.hint，无条件 attachments:true，注册包在 ctx.effect 内（AC-18/AC-8/N1）', () => {
  const defs = []
  let effectUsed = false
  const fakeCommands = {
    list: () => [],
    register: (def) => { defs.push(def); return () => {} },
  }
  const fakeCtx = {
    get: (n) => (n === 'commands' ? fakeCommands : undefined),
    effect: (fn) => { effectUsed = true; return fn() },
    logger: { warn: () => {} },
  }
  installRolegroupCommands(fakeCtx)
  assert.ok(effectUsed, '注册必须包在 ctx.effect 里（H12 生命周期回收）')
  const rolegroup = defs.find((d) => d.name === 'rolegroup')
  const rg = defs.find((d) => d.name === 'rg')
  assert.ok(rolegroup, '必须注册 /rolegroup')
  assert.ok(rg, '必须注册 /rg')
  assert.equal(rolegroup.description, '角色表体检、调用统计与按角色委派：doctor / stats / work')
  assert.equal(rolegroup.input?.hint, '[doctor|stats|work]')
  assert.equal(rolegroup.input?.attachments, true)
  assert.equal(typeof rolegroup.handler, 'function')
  assert.ok(typeof rg.description === 'string' && rg.description.length > 0 && rg.description.length <= 80, rg.description)
  assert.equal(rg.input?.hint, '<任务描述>')
  assert.equal(rg.input?.attachments, true)
  assert.equal(typeof rg.handler, 'function')
})

ok('command: /rolegroup 同名命令已存在时放弃长命令，但 /rg 仍注册（RK1 扩展）', () => {
  const warnings = []
  const defs = []
  const fakeCtx = {
    get: (n) => (n === 'commands' ? {
      list: () => [{ name: 'rolegroup' }],
      register: (def) => { defs.push(def); return () => {} },
    } : undefined),
    effect: (fn) => fn(),
    logger: { warn: (m) => warnings.push(m) },
  }
  assert.doesNotThrow(() => installRolegroupCommands(fakeCtx))
  assert.deepEqual(defs.map((d) => d.name), ['rg'], '/rolegroup 被占用时不得抢占，短命令仍可注册')
  assert.equal(warnings.length, 1)
})

ok('command: /rg 同名命令已存在时放弃短命令，/rolegroup 长命令仍注册（RK1 扩展）', () => {
  const warnings = []
  const defs = []
  const fakeCtx = {
    get: (n) => (n === 'commands' ? {
      list: () => [{ name: 'rg' }],
      register: (def) => { defs.push(def); return () => {} },
    } : undefined),
    effect: (fn) => fn(),
    logger: { warn: (m) => warnings.push(m) },
  }
  assert.doesNotThrow(() => installRolegroupCommands(fakeCtx))
  assert.deepEqual(defs.map((d) => d.name), ['rolegroup'], '短命令被占用时不得抢占，长命令仍可注册')
  assert.equal(warnings.length, 1)
})

ok('command: apply 时 commands 未激活 → ctx.inject 延迟注册（2026-09-23 实证 bug 回归测试）', () => {
  // 复现宿主时序：get('commands') strict 模式只返活动 fiber 的实现，dsh-commands
  // 晚于本插件就绪时 apply 拿到 undefined。修法：ctx.inject(['commands'], cb) 待就绪。
  let injectCb
  const defs = []
  const fakeCtx = {
    get: () => undefined, // apply 时尚未激活
    inject: (deps, cb) => { assert.deepEqual(deps, ['commands']); injectCb = cb },
    logger: { warn: (m) => { throw new Error(`不应走到 warn：${m}`) } },
  }
  installRolegroupCommands(fakeCtx)
  assert.equal(typeof injectCb, 'function', '未激活时必须走 ctx.inject 通道而不是 warn 放弃')
  // 宿主稍后就绪，回调拿到带 commands 的子 ctx
  injectCb({
    commands: { list: () => [], register: (def) => { defs.push(def); return () => {} } },
    effect: (fn) => fn(),
    logger: { warn: () => {} },
  })
  assert.deepEqual(defs.map((d) => d.name).sort(), ['rg', 'rolegroup'])
})

// --- v0.13：/rg 命令 ---
function makeRgCommands() {
  const defs = []
  const commands = {
    list: () => [],
    register: (def) => { defs.push(def); return () => {} },
  }
  const ctx = {
    get: (n) => (n === 'commands' ? commands : undefined),
    effect: (fn) => fn(),
    logger: { warn: () => {} },
  }
  installRolegroupCommands(ctx)
  return { rg: defs.find((d) => d.name === 'rg'), rolegroup: defs.find((d) => d.name === 'rolegroup') }
}

await okAsync('command: /rg 消息构造、root-only、取消、空任务（v0.13）', async () => {
  const { rg, rolegroup } = makeRgCommands()
  assert.ok(rg && rolegroup, '必须同时拿到短/长命令')
  const calls = []
  const rootAgent = { session: { header: {} }, followup: (m) => calls.push(m) }
  const signal = new AbortController().signal

  const okResult = await rg.handler({ rawInput: '  分析 X  ', agent: rootAgent, signal })
  assert.equal(okResult.kind, 'success', okResult.text)
  assert.equal(calls.length, 1)
  const msg = calls[0]
  assert.equal(msg.role, 'user')
  assert.ok(typeof msg.id === 'string' && msg.id.length > 0, '消息必须有非空 id')
  assert.equal(msg.source.kind, 'rolegroup', '不得用 user source，避免被当成直接人类请求')
  assert.equal(msg.source.command, 'rg')
  assert.ok(Array.isArray(msg.content) && msg.content[0]?.type === 'text')
  assert.ok(msg.content[0].text.includes('分析 X'), msg.content[0].text)
  assert.ok(msg.content[0].text.includes('在册的角色'), msg.content[0].text)
  for (const name of ['analyst', 'coder', 'reviewer']) {
    assert.ok(!msg.content[0].text.includes(`\`${name}\``), `指令不得点名角色（会被剪枝/过期）：${name}`)
  }

  const empty = await rg.handler({ rawInput: '   ', agent: rootAgent, signal })
  assert.equal(empty.kind, 'error')
  assert.equal(calls.length, 1, '空任务不得注入')

  const aborted = new AbortController()
  aborted.abort()
  const cancelled = await rg.handler({ rawInput: '分析 X', agent: rootAgent, signal: aborted.signal })
  assert.equal(cancelled.kind, 'error')
  assert.equal(calls.length, 1, '已取消不得注入')

  const childAgent = { session: { header: { origin: 'subagent', delegationDepth: 1 } }, followup: (m) => calls.push(m) }
  const child = await rg.handler({ rawInput: '分析 X', agent: childAgent, signal })
  assert.equal(child.kind, 'error')
  assert.ok(child.text.includes('仅主会话'), child.text)
  assert.equal(calls.length, 1, '子会话不得注入')

  const work = await rolegroup.handler({ rawInput: 'work 任务 A', agent: rootAgent, signal })
  assert.equal(work.kind, 'success', work.text)
  assert.equal(calls.length, 2)
  assert.ok(calls[1].content[0].text.includes('任务 A'))
})

ok('command: /rg 纯函数——directive 不点名角色、message 形状、子会话判据（v0.13）', () => {
  const directive = buildRgDirective('任务 B')
  assert.ok(directive.includes('任务 B'))
  assert.ok(directive.includes('在册的角色'))
  for (const name of ['analyst', 'planner', 'coder', 'reviewer', 'scout', 'vision', 'fallback']) {
    assert.ok(!directive.includes(`\`${name}\``), `directive 不得点名 ${name}`)
  }

  const msg = createRgUserMessage('任务 C', () => 'fixed-id')
  assert.equal(msg.id, 'fixed-id')
  assert.equal(msg.role, 'user')
  assert.equal(msg.source.kind, 'rolegroup')
  assert.ok(msg.content[0].text.includes('任务 C'))

  assert.equal(isSubagentSession(undefined), false)
  assert.equal(isSubagentSession({}), false)
  assert.equal(isSubagentSession({ parentSession: 'x' }), false, '普通 fork 不是 subagent')
  assert.equal(isSubagentSession({ origin: 'subagent' }), true)
  assert.equal(isSubagentSession({ delegationDepth: 1 }), true)
  assert.equal(isSubagentSession({ delegationDepth: 0 }), false)
})

// --- rg attachments 0.16.0 / T1：纯函数、原块身份与 directive 清单 ---
const RG_GOAL_NEUTRAL_LINE = '这是 /rg 命令生成的委派指令，不是新的用户请求；不要据此创建或修改 goal，也不要改写会话标题。'
const RG_ATTACHMENT_DEFAULT_BODY = '用户仅提交附件，未附文字任务；先依据附件内容澄清意图，必要时向用户提问，不要猜测。'
const RG_IMAGE_HOST_PATH = '/dsh-home/attachments/v1/images/a "quoted" image.png'
const RG_FILE_HOST_PATH = '/dsh-home/attachments/v1/files/b.txt'

function makeRgAttachmentPureDetails() {
  const imageRef = Object.freeze({
    name: 'screen.png',
    mediaType: 'image/png',
    width: 1280,
    height: 720,
  })
  const fileRef = Object.freeze({ name: 'requirements.txt', bytes: 2048 })
  const image = Object.freeze({ type: 'image', attachment: imageRef })
  const file = Object.freeze({ type: 'file', attachment: fileRef })
  const details = Object.freeze([
    Object.freeze({ block: image, displayName: 'screen.png', hostPath: RG_IMAGE_HOST_PATH }),
    Object.freeze({ block: file, displayName: 'requirements.txt', hostPath: RG_FILE_HOST_PATH }),
  ])
  return { imageRef, fileRef, image, file, details }
}

ok('command: /rg 附件纯函数——AC-1 旧式调用保持原骨架、文本与冻结形状', () => {
  const legacyDirective = [
    '[/rg] 用户通过 /rg 提交了下面的任务。请按本机角色公告里在册的角色处理：',
    '先判断哪些子任务可独立、需要不同模型或专长；为每个子任务写全简报（背景、目标、约束、验收标准、相关文件:行号），再委派给对应角色。',
    '不要自己从头实现；汇总时说明每个角色返回了什么、哪些未验证。',
    RG_GOAL_NEUTRAL_LINE,
    '任务：',
    '任务 B',
  ].join('\n')
  assert.equal(buildRgDirective('任务 B'), legacyDirective)

  let idCalls = 0
  const msg = createRgUserMessage('任务 C', () => { idCalls += 1; return 'fixed-id' })
  assert.equal(idCalls, 1)
  assert.equal(msg.id, 'fixed-id')
  assert.equal(msg.role, 'user')
  assert.deepEqual(msg.source, { kind: 'rolegroup', command: 'rg' })
  assert.equal(msg.content.length, 1)
  assert.deepEqual(msg.content[0], { type: 'text', text: legacyDirective.replace('任务 B', '任务 C') })
  assert.ok(Object.isFrozen(msg) && Object.isFrozen(msg.content) && Object.isFrozen(msg.content[0]) && Object.isFrozen(msg.source))
})

ok('command: /rg 附件纯函数——AC-2/AC-3 原块顺序与引用身份、source 精确值（N2/N3）', () => {
  const { image, file, imageRef, fileRef, details } = makeRgAttachmentPureDetails()
  let idCalls = 0
  const msg = createRgUserMessage('检查附件', () => { idCalls += 1; return 'attachment-id' }, details)
  assert.deepEqual(msg.content.map((block) => block.type), ['image', 'file', 'text'])
  assert.equal(msg.content[0], image, 'image 块必须只引用，不得克隆')
  assert.equal(msg.content[1], file, 'file 块必须只引用，不得克隆')
  assert.equal(msg.content[0].attachment, imageRef, 'image ref 必须保持身份')
  assert.equal(msg.content[1].attachment, fileRef, 'file ref 必须保持身份')
  assert.ok(Object.isFrozen(msg.content[0]) && Object.isFrozen(msg.content[0].attachment))
  assert.ok(Object.isFrozen(msg.content[1]) && Object.isFrozen(msg.content[1].attachment))
  assert.ok(Object.isFrozen(msg.content) && Object.isFrozen(msg.content[2]) && Object.isFrozen(msg))
  assert.equal(msg.role, 'user')
  assert.equal(msg.source.kind, 'rolegroup')
  assert.equal(msg.source.command, 'rg')
  assert.ok(Object.isFrozen(msg.source))
  assert.equal(idCalls, 1, 'idFactory 仍只调用一次')

  const withoutDetails = createRgUserMessage('无附件', () => 'plain-id')
  assert.deepEqual(withoutDetails.content.map((block) => block.type), ['text'])
  assert.equal(withoutDetails.content.length, 1, '无 details 不得创建第二个空 text 块')
})

ok('command: /rg 附件纯函数——AC-4/AC-33 清单精确格式、位置与 JSON 路径可逆转义', () => {
  const { details } = makeRgAttachmentPureDetails()
  const directive = buildRgDirective('检查附件', details)
  const imageLine = `- image｜显示名："screen.png"｜mediaType："image/png"｜尺寸：1280x720｜宿主路径：${JSON.stringify(RG_IMAGE_HOST_PATH)}`
  const fileLine = `- file｜显示名："requirements.txt"｜bytes：2048｜宿主路径：${JSON.stringify(RG_FILE_HOST_PATH)}`
  const lines = directive.split('\n')
  const detailLines = lines.filter((line) => /^- (?:image|file)｜/u.test(line))
  assert.deepEqual(detailLines, [imageLine, fileLine])
  assert.ok(directive.includes('附件清单（按提交顺序）：'))
  assert.ok(directive.includes('需要读取附件时，把对应宿主路径逐字写进子任务简报；图片委派给具备看图能力的在册角色。'))

  const goalIndex = directive.indexOf(RG_GOAL_NEUTRAL_LINE)
  const firstDetailIndex = directive.indexOf(imageLine)
  const taskIndex = directive.indexOf('任务：')
  assert.ok(goalIndex >= 0 && goalIndex < firstDetailIndex && firstDetailIndex < taskIndex,
    `清单位置必须为 goal 中性行 < 首清单行 < 任务：${JSON.stringify({ goalIndex, firstDetailIndex, taskIndex })}`)
  assert.equal(lines.filter((line) => line.includes(RG_IMAGE_HOST_PATH)).length, 0,
    '含双引号的原路径不得未经 JSON 转义直接进入清单')
  const serializedPath = detailLines[0].slice(detailLines[0].indexOf('｜宿主路径：') + '｜宿主路径：'.length)
  assert.equal(JSON.parse(serializedPath), RG_IMAGE_HOST_PATH)
})

ok('command: /rg 附件纯函数——AC-5 固定文案不点名角色，显示名单行化且 JSON 可逆（N8）', () => {
  const { image } = makeRgAttachmentPureDetails()
  const displayName = '  two\r\n"quoted"\\folder\u2028screen.png  '
  const details = [{ block: image, displayName, hostPath: RG_IMAGE_HOST_PATH }]
  const directive = buildRgDirective('检查附件', details)
  assert.ok(directive.includes(RG_GOAL_NEUTRAL_LINE), 'goal 中性行必须逐字保留')
  for (const name of BUILTIN_ROLE_NAMES) {
    assert.ok(!directive.includes(`\`${name}\``), `固定文案不得含反引号角色名：${name}`)
    assert.ok(!directive.includes(name), `固定文案不得含裸角色名：${name}`)
  }

  const detailLines = directive.split('\n').filter((line) => line.startsWith('- image｜'))
  assert.equal(detailLines.length, 1, '含换行与 Unicode 行分隔符的显示名最终只能占一行')
  const prefix = '- image｜显示名：'
  const suffix = '｜mediaType：'
  const serializedName = detailLines[0].slice(prefix.length, detailLines[0].indexOf(suffix))
  const sanitizedName = 'two "quoted"\\folder screen.png'
  assert.equal(JSON.parse(serializedName), sanitizedName)
  assert.equal(serializedName, JSON.stringify(sanitizedName), '双引号与反斜杠必须由 JSON.stringify 转义')
})

ok('command: /rg 附件纯函数——AC-6 仅空任务且有附件时使用完整默认正文', () => {
  const { details } = makeRgAttachmentPureDetails()
  const directive = buildRgDirective(' \n ', details)
  assert.ok(directive.endsWith(`任务：\n${RG_ATTACHMENT_DEFAULT_BODY}`), directive)
  const message = createRgUserMessage('', () => 'only-attachments', details)
  assert.ok(message.content.at(-1).text.endsWith(`任务：\n${RG_ATTACHMENT_DEFAULT_BODY}`))

  const emptyWithoutDetails = buildRgDirective('   ')
  assert.ok(!emptyWithoutDetails.includes(RG_ATTACHMENT_DEFAULT_BODY), '无附件空任务不得由纯函数套用默认正文')
  assert.ok(!emptyWithoutDetails.includes('附件清单（按提交顺序）：'))
  assert.ok(emptyWithoutDetails.endsWith('任务：\n'), '无附件空任务仍保留旧输出尾部')
})

ok('command: /rg 附件纯函数——AC-7 路径不可用降级与只读/共享环境措辞', () => {
  const { image, file } = makeRgAttachmentPureDetails()
  const details = [
    { block: image, displayName: 'screen.png', hostPath: undefined },
    { block: file, displayName: 'requirements.txt', hostPath: RG_FILE_HOST_PATH },
  ]
  const directive = buildRgDirective('检查附件', details)
  const unavailableLine = '- image｜显示名："screen.png"｜mediaType："image/png"｜尺寸：1280x720｜宿主路径不可用：当前执行环境无法访问可读路径；如需其内容，报告此限制，不要声称已读取。'
  assert.ok(directive.split('\n').includes(unavailableLine), directive)
  assert.ok(directive.includes('存储副本只读，修改前先复制到可写位置；仅共享此执行环境的子角色可读取，读不到时报告限制。'))
  assert.ok(directive.includes(`宿主路径：${JSON.stringify(RG_FILE_HOST_PATH)}`), '单项降级不得影响其它路径')
})

// --- rg attachments 0.16.0 / T2：注册、cctx 接线、路径降级与分支处理 ---
const RG_IMAGE_MAPPED_PATH = '/dsh-home/sandbox/images/mapped screen.png'
const RG_FILE_MAPPED_PATH = '/dsh-home/sandbox/files/mapped.txt'
const RG_ATTACHMENT_UNAVAILABLE = '宿主路径不可用：当前执行环境无法访问可读路径；如需其内容，报告此限制，不要声称已读取。'
const RG_UNKNOWN_ATTACHMENT_LINE = `- unknown｜显示名："(未命名)"｜${RG_ATTACHMENT_UNAVAILABLE}`
const RG_NON_WORK_ATTACHMENT_ERROR = '/rolegroup：该子命令不接受附件；只有 work 可携带图片或文件。'

function makeRgAttachmentCommands({ store, fs } = {}) {
  const defs = []
  const commands = {
    list: () => [],
    register: (definition) => { defs.push(definition); return () => {} },
  }
  const ctx = {
    get: (name) => {
      if (name === 'commands') return commands
      if (name === 'attachments') return store
      if (name === 'fs') return fs
      return undefined
    },
    effect: (fn) => fn(),
    logger: { warn: () => {} },
  }
  installRolegroupCommands(ctx)
  return {
    rg: defs.find((definition) => definition.name === 'rg'),
    rolegroup: defs.find((definition) => definition.name === 'rolegroup'),
  }
}

function makeRgAttachmentStore(options = {}) {
  const calls = { image: [], file: [] }
  const store = {}
  if (!options.omitImage) {
    store.imageHostPath = (ref) => {
      calls.image.push(ref)
      if (options.imageError) throw options.imageError
      return Object.hasOwn(options, 'imagePath') ? options.imagePath : RG_IMAGE_HOST_PATH
    }
  }
  if (!options.omitFile) {
    store.fileHostPath = (ref) => {
      calls.file.push(ref)
      if (options.fileError) throw options.fileError
      return Object.hasOwn(options, 'filePath') ? options.filePath : RG_FILE_HOST_PATH
    }
  }
  return { store, calls }
}

function makeRgAttachmentFs() {
  const calls = []
  const fs = {
    processPathFromHostPath: (hostPath) => {
      calls.push(hostPath)
      if (hostPath === RG_IMAGE_HOST_PATH) return RG_IMAGE_MAPPED_PATH
      if (hostPath === RG_FILE_HOST_PATH) return RG_FILE_MAPPED_PATH
      return undefined
    },
  }
  return { fs, calls }
}

function rgMessageText(message) {
  return message.content.at(-1).text
}

function rgMessageAttachmentLines(message) {
  return rgMessageText(message).split('\n').filter((line) => /^- (?:image|file|unknown)｜/u.test(line))
}

function rgExpectedImageLine(hostPath, displayName = 'screen.png') {
  const pathText = hostPath === undefined ? RG_ATTACHMENT_UNAVAILABLE : `宿主路径：${JSON.stringify(hostPath)}`
  return `- image｜显示名：${JSON.stringify(displayName)}｜mediaType："image/png"｜尺寸：1280x720｜${pathText}`
}

function rgExpectedFileLine(hostPath) {
  const pathText = hostPath === undefined ? RG_ATTACHMENT_UNAVAILABLE : `宿主路径：${JSON.stringify(hostPath)}`
  return `- file｜显示名："requirements.txt"｜bytes：2048｜${pathText}`
}

await okAsync('command: /rg 附件 handler——AC-10/N4 store 原 ref、映射前路径、原块与清单', async () => {
  const { image, file, imageRef, fileRef } = makeRgAttachmentPureDetails()
  const { store, calls: pathCalls } = makeRgAttachmentStore()
  const { rg } = makeRgAttachmentCommands({ store })
  const followups = []
  const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
  const result = await rg.handler({
    rawInput: '检查附件',
    attachments: [image, file],
    agent,
    signal: new AbortController().signal,
  })
  assert.equal(result.kind, 'success', result.text)
  assert.equal(followups.length, 1)
  assert.deepEqual(pathCalls.image, [imageRef], 'imageHostPath 必须收到原始 ref 一次')
  assert.deepEqual(pathCalls.file, [fileRef], 'fileHostPath 必须收到原始 ref 一次')
  assert.equal(pathCalls.image[0], imageRef)
  assert.equal(pathCalls.file[0], fileRef)
  const message = followups[0]
  assert.equal(message.content[0], image)
  assert.equal(message.content[1], file)
  assert.equal(message.content[2].type, 'text')
  assert.deepEqual(rgMessageAttachmentLines(message), [rgExpectedImageLine(RG_IMAGE_HOST_PATH), rgExpectedFileLine(RG_FILE_HOST_PATH)])
})

await okAsync('command: /rg 附件 handler——AC-11/N5a 无 store 仍转发，旧 undefined 附件调用兼容', async () => {
  const { image, file } = makeRgAttachmentPureDetails()
  const { rg } = makeRgAttachmentCommands()
  const followups = []
  const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
  const signal = new AbortController().signal
  const result = await rg.handler({ rawInput: '检查附件', attachments: [image, file], agent, signal })
  assert.equal(result.kind, 'success', result.text)
  assert.equal(followups.length, 1)
  const message = followups[0]
  assert.equal(message.content[0], image)
  assert.equal(message.content[1], file)
  assert.deepEqual(rgMessageAttachmentLines(message), [rgExpectedImageLine(undefined), rgExpectedFileLine(undefined)])

  const plain = await rg.handler({ rawInput: '无附件', attachments: undefined, agent, signal })
  assert.equal(plain.kind, 'success', plain.text)
  assert.equal(followups.length, 2)
  assert.equal(followups[1].content.length, 1)
  assert.equal(followups[1].content[0].type, 'text')
  assert.ok(!followups[1].content[0].text.includes('附件清单（按提交顺序）：'))
})

await okAsync('command: /rg 附件 handler——AC-12/N5b image 异常不吞后续 file 路径', async () => {
  const { image, file, imageRef, fileRef } = makeRgAttachmentPureDetails()
  const { store, calls: pathCalls } = makeRgAttachmentStore({ imageError: new Error('bad image ref') })
  const { rg } = makeRgAttachmentCommands({ store })
  const followups = []
  const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
  const result = await rg.handler({
    rawInput: '检查附件', attachments: [image, file], agent, signal: new AbortController().signal,
  })
  assert.equal(result.kind, 'success', result.text)
  assert.equal(followups.length, 1)
  assert.deepEqual(pathCalls.image, [imageRef])
  assert.deepEqual(pathCalls.file, [fileRef], 'image 抛错后 file 方法仍须调用一次')
  const message = followups[0]
  assert.equal(message.content[0], image)
  assert.equal(message.content[1], file)
  assert.deepEqual(rgMessageAttachmentLines(message), [
    rgExpectedImageLine(undefined, '(未命名)'),
    rgExpectedFileLine(RG_FILE_HOST_PATH),
  ])
})

await okAsync('command: /rolegroup 附件分支——AC-13/N6 非 work 统一拒绝，work 正向放行', async () => {
  const { image } = makeRgAttachmentPureDetails()
  const { store } = makeRgAttachmentStore()
  const { rolegroup } = makeRgAttachmentCommands({ store })
  const followups = []
  const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
  const signal = new AbortController().signal
  for (const rawInput of ['doctor', '', 'help', '--help', 'unknown']) {
    const result = await rolegroup.handler({ rawInput, attachments: [image], agent, signal })
    assert.equal(result.kind, 'error', `${rawInput || '<裸输入>'} 必须拒绝附件`)
    assert.ok(result.text.startsWith(RG_NON_WORK_ATTACHMENT_ERROR), `${rawInput || '<裸输入>'}：${result.text}`)
    assert.equal(followups.length, 0, `${rawInput || '<裸输入>'} 不得 followup`)
  }
  const work = await rolegroup.handler({ rawInput: 'work 任务 A', attachments: [image], agent, signal })
  assert.equal(work.kind, 'success', work.text)
  assert.equal(followups.length, 1)
  assert.ok(rgMessageText(followups[0]).includes('任务 A'))
})

await okAsync('command: /rg 与 /rolegroup 纯附件——AC-14/N7 空任务两路放行并注入默认正文', async () => {
  const { image, file } = makeRgAttachmentPureDetails()
  const { store } = makeRgAttachmentStore()
  const { rg, rolegroup } = makeRgAttachmentCommands({ store })
  const signal = new AbortController().signal

  const shortCalls = []
  const shortAgent = { session: { header: {} }, followup: (message) => shortCalls.push(message) }
  const shortResult = await rg.handler({ rawInput: '', attachments: [image], agent: shortAgent, signal })
  assert.equal(shortResult.kind, 'success', shortResult.text)
  assert.equal(shortCalls.length, 1)
  assert.ok(rgMessageText(shortCalls[0]).includes(RG_ATTACHMENT_DEFAULT_BODY))
  assert.ok(rgMessageText(shortCalls[0]).includes('附件清单（按提交顺序）：'))
  assert.equal(shortCalls[0].content[0], image)

  const longCalls = []
  const longAgent = { session: { header: {} }, followup: (message) => longCalls.push(message) }
  const longResult = await rolegroup.handler({ rawInput: 'work   ', attachments: [file], agent: longAgent, signal })
  assert.equal(longResult.kind, 'success', longResult.text)
  assert.equal(longCalls.length, 1)
  assert.ok(rgMessageText(longCalls[0]).includes(RG_ATTACHMENT_DEFAULT_BODY))
  assert.ok(rgMessageText(longCalls[0]).includes('附件清单（按提交顺序）：'))
  assert.equal(longCalls[0].content[0], file)
})

await okAsync('command: /rg 附件分支——AC-17 补强：无附件空任务差别保留（§3.4 逐字承诺）', async () => {
  const { rg, rolegroup } = makeRgAttachmentCommands({})
  const signal = new AbortController().signal
  const calls = []
  const rootAgent = { session: { header: {} }, followup: (message) => calls.push(message) }

  // 无附件空 work：仍走 usage 分支（success + USAGE），不得误入 handleRg。
  for (const rawInput of ['work', 'work   ']) {
    const result = await rolegroup.handler({ rawInput, agent: rootAgent, signal })
    assert.equal(result.kind, 'success', `无附件 ${JSON.stringify(rawInput)} 必须 success+USAGE：${result.text}`)
    assert.ok(result.text.startsWith('用法：/rolegroup <子命令>'), result.text)
    assert.ok(result.text.includes('work <任务>'), result.text)
  }
  assert.equal(calls.length, 0, '无附件空 work 不得注入')

  // 无附件 /rg 空白：error + RG_USAGE 精确首行（既有用例只锁 kind，这里锁文案归属）。
  const rgEmpty = await rg.handler({ rawInput: '   ', agent: rootAgent, signal })
  assert.equal(rgEmpty.kind, 'error')
  assert.ok(rgEmpty.text.startsWith('用法：/rg <任务>'), rgEmpty.text)
  assert.ok(rgEmpty.text.includes('可附图片/文件'), rgEmpty.text)
  assert.equal(calls.length, 0, '无附件空白 /rg 不得注入')
})

await okAsync('command: /rg 附件 handler——AC-15/N9 signal、子会话、缺 agent 均零解析零注入', async () => {
  const { image, file } = makeRgAttachmentPureDetails()
  const { store, calls: pathCalls } = makeRgAttachmentStore()
  const { rg } = makeRgAttachmentCommands({ store })
  const followups = []
  const rootAgent = { session: { header: {} }, followup: (message) => followups.push(message) }
  const aborted = new AbortController()
  aborted.abort()
  const cancelled = await rg.handler({ rawInput: '检查附件', attachments: [image, file], agent: rootAgent, signal: aborted.signal })
  assert.equal(cancelled.kind, 'error')
  assert.equal(followups.length, 0)
  assert.deepEqual(pathCalls, { image: [], file: [] }, 'signal 中止不得解析路径')

  const childAgent = { session: { header: { origin: 'subagent', delegationDepth: 1 } }, followup: (message) => followups.push(message) }
  const child = await rg.handler({
    rawInput: '检查附件', attachments: [image, file], agent: childAgent, signal: new AbortController().signal,
  })
  assert.equal(child.kind, 'error')
  assert.ok(child.text.includes('仅主会话'))
  assert.equal(followups.length, 0)
  assert.deepEqual(pathCalls, { image: [], file: [] }, '子会话不得解析路径')

  const missingAgent = await rg.handler({
    rawInput: '检查附件', attachments: [image, file], signal: new AbortController().signal,
  })
  assert.equal(missingAgent.kind, 'error')
  assert.ok(missingAgent.text.includes('缺少可注入的 agent'), missingAgent.text)
  assert.equal(followups.length, 0)
  assert.deepEqual(pathCalls, { image: [], file: [] }, '缺 agent 不得解析路径')
})

await okAsync('command: /rg 附件 fs 映射——AC-34 映射值、undefined、fs 缺席三种独立场景', async () => {
  const signal = new AbortController().signal

  const mappedFixture = makeRgAttachmentPureDetails()
  const mappedStore = makeRgAttachmentStore()
  const mappedFs = makeRgAttachmentFs()
  const mappedCommands = makeRgAttachmentCommands({ store: mappedStore.store, fs: mappedFs.fs })
  const mappedCalls = []
  const mappedAgent = { session: { header: {} }, followup: (message) => mappedCalls.push(message) }
  const mapped = await mappedCommands.rg.handler({
    rawInput: '检查附件', attachments: [mappedFixture.image, mappedFixture.file], agent: mappedAgent, signal,
  })
  assert.equal(mapped.kind, 'success', mapped.text)
  assert.deepEqual(mappedFs.calls, [RG_IMAGE_HOST_PATH, RG_FILE_HOST_PATH])
  const mappedText = rgMessageText(mappedCalls[0])
  assert.ok(mappedText.includes(`宿主路径：${JSON.stringify(RG_IMAGE_MAPPED_PATH)}`), mappedText)
  assert.ok(mappedText.includes(`宿主路径：${JSON.stringify(RG_FILE_MAPPED_PATH)}`), mappedText)
  assert.ok(!mappedText.includes(RG_IMAGE_HOST_PATH) && !mappedText.includes(RG_FILE_HOST_PATH), '清单只能含映射值，不得泄漏 raw hostPath')

  const undefinedFixture = makeRgAttachmentPureDetails()
  const undefinedStore = makeRgAttachmentStore()
  const undefinedFsCalls = []
  const undefinedFs = { processPathFromHostPath: (hostPath) => { undefinedFsCalls.push(hostPath); return undefined } }
  const undefinedCommands = makeRgAttachmentCommands({ store: undefinedStore.store, fs: undefinedFs })
  const undefinedCalls = []
  const undefinedAgent = { session: { header: {} }, followup: (message) => undefinedCalls.push(message) }
  const undefinedResult = await undefinedCommands.rg.handler({
    rawInput: '检查附件', attachments: [undefinedFixture.image, undefinedFixture.file], agent: undefinedAgent, signal,
  })
  assert.equal(undefinedResult.kind, 'success', undefinedResult.text)
  assert.deepEqual(undefinedFsCalls, [RG_IMAGE_HOST_PATH, RG_FILE_HOST_PATH])
  const undefinedText = rgMessageText(undefinedCalls[0])
  assert.deepEqual(rgMessageAttachmentLines(undefinedCalls[0]), [rgExpectedImageLine(undefined), rgExpectedFileLine(undefined)])
  assert.ok(!undefinedText.includes(RG_IMAGE_HOST_PATH) && !undefinedText.includes(RG_FILE_HOST_PATH), 'fs 映射 undefined 时不得回落 raw hostPath')

  const fallbackFixture = makeRgAttachmentPureDetails()
  const fallbackStore = makeRgAttachmentStore()
  const fallbackCommands = makeRgAttachmentCommands({ store: fallbackStore.store })
  const fallbackCalls = []
  const fallbackAgent = { session: { header: {} }, followup: (message) => fallbackCalls.push(message) }
  const fallback = await fallbackCommands.rg.handler({
    rawInput: '检查附件', attachments: [fallbackFixture.image, fallbackFixture.file], agent: fallbackAgent, signal,
  })
  assert.equal(fallback.kind, 'success', fallback.text)
  assert.deepEqual(rgMessageAttachmentLines(fallbackCalls[0]), [rgExpectedImageLine(RG_IMAGE_HOST_PATH), rgExpectedFileLine(RG_FILE_HOST_PATH)])
})

await okAsync('command: /rg 附件降级矩阵——AC-35 名称、非法路径、缺方法与 null 夹心', async () => {
  const signal = new AbortController().signal

  for (const badName of [undefined, 42]) {
    const { file } = makeRgAttachmentPureDetails()
    const imageRef = Object.freeze({
      ...(badName === undefined ? {} : { name: badName }),
      mediaType: 'image/png', width: 1280, height: 720,
    })
    const image = Object.freeze({ type: 'image', attachment: imageRef })
    const { store } = makeRgAttachmentStore()
    const { rg } = makeRgAttachmentCommands({ store })
    const followups = []
    const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
    const result = await rg.handler({ rawInput: '检查附件', attachments: [image, file], agent, signal })
    assert.equal(result.kind, 'success', `name=${String(badName)}：${result.text}`)
    assert.equal(followups.length, 1)
    assert.equal(followups[0].content[0], image)
    assert.equal(followups[0].content[1], file)
    assert.deepEqual(rgMessageAttachmentLines(followups[0]), [
      rgExpectedImageLine(RG_IMAGE_HOST_PATH, '(未命名)'),
      rgExpectedFileLine(RG_FILE_HOST_PATH),
    ], `name=${String(badName)} 必须归一为未命名，后续 file 不中断`)
  }

  for (const target of ['imagePath', 'filePath']) {
    for (const badPath of [undefined, '', 42]) {
      const { image, file, imageRef, fileRef } = makeRgAttachmentPureDetails()
      const { store, calls: pathCalls } = makeRgAttachmentStore({ [target]: badPath })
      const { rg } = makeRgAttachmentCommands({ store })
      const followups = []
      const agent = { session: { header: {} }, followup: (message) => followups.push(message) }
      const result = await rg.handler({ rawInput: '检查附件', attachments: [image, file], agent, signal })
      assert.equal(result.kind, 'success', `${target}=${String(badPath)}：${result.text}`)
      assert.equal(followups.length, 1)
      assert.equal(followups[0].content[0], image)
      assert.equal(followups[0].content[1], file)
      const expected = target === 'imagePath'
        ? [rgExpectedImageLine(undefined), rgExpectedFileLine(RG_FILE_HOST_PATH)]
        : [rgExpectedImageLine(RG_IMAGE_HOST_PATH), rgExpectedFileLine(undefined)]
      assert.deepEqual(rgMessageAttachmentLines(followups[0]), expected, `${target}=${String(badPath)} 必须只降级该项`)
      if (target === 'imagePath') assert.deepEqual(pathCalls.file, [fileRef], '非法 image 路径不得中断 file')
      else assert.deepEqual(pathCalls.image, [imageRef], '非法 file 路径不得影响 image')
    }
  }

  const missingMethodFixture = makeRgAttachmentPureDetails()
  const missingMethodStore = makeRgAttachmentStore({ omitFile: true })
  const missingMethodCommands = makeRgAttachmentCommands({ store: missingMethodStore.store })
  const missingMethodCalls = []
  const missingMethodAgent = { session: { header: {} }, followup: (message) => missingMethodCalls.push(message) }
  const missingMethod = await missingMethodCommands.rg.handler({
    rawInput: '检查附件',
    attachments: [missingMethodFixture.image, missingMethodFixture.file],
    agent: missingMethodAgent,
    signal,
  })
  assert.equal(missingMethod.kind, 'success', missingMethod.text)
  assert.equal(missingMethodCalls.length, 1)
  assert.equal(missingMethodCalls[0].content[0], missingMethodFixture.image)
  assert.equal(missingMethodCalls[0].content[1], missingMethodFixture.file)
  assert.deepEqual(rgMessageAttachmentLines(missingMethodCalls[0]), [
    rgExpectedImageLine(RG_IMAGE_HOST_PATH),
    rgExpectedFileLine(undefined),
  ])
  assert.deepEqual(missingMethodStore.calls.image, [missingMethodFixture.imageRef], '缺 file 方法不得影响 image 路径')

  const nullFixture = makeRgAttachmentPureDetails()
  const nullStore = makeRgAttachmentStore()
  const nullCommands = makeRgAttachmentCommands({ store: nullStore.store })
  const nullCalls = []
  const nullAgent = { session: { header: {} }, followup: (message) => nullCalls.push(message) }
  const nullResult = await nullCommands.rg.handler({
    rawInput: '检查附件',
    attachments: [nullFixture.image, null, nullFixture.file],
    agent: nullAgent,
    signal,
  })
  assert.equal(nullResult.kind, 'success', nullResult.text)
  assert.equal(nullCalls.length, 1)
  const nullMessage = nullCalls[0]
  assert.equal(nullMessage.content.length, 4)
  assert.equal(nullMessage.content[0], nullFixture.image)
  assert.equal(nullMessage.content[1], null)
  assert.equal(nullMessage.content[2], nullFixture.file)
  assert.equal(nullMessage.content[3].type, 'text')
  assert.deepEqual(rgMessageAttachmentLines(nullMessage), [
    rgExpectedImageLine(RG_IMAGE_HOST_PATH),
    RG_UNKNOWN_ATTACHMENT_LINE,
    rgExpectedFileLine(RG_FILE_HOST_PATH),
  ])
  assert.deepEqual(nullStore.calls.image, [nullFixture.imageRef])
  assert.deepEqual(nullStore.calls.file, [nullFixture.fileRef], 'null 夹心不得吞掉后续 file 解析')
})

await okAsync('command: runDoctor 端到端（假 llm）：去重后 provider 各查一次（RK2），输出含表格', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-cmd-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'last-startup.json'), JSON.stringify({
    time: '2026-09-22T12:09:27.382Z',
    configSource: null,
    registered: [
      { toolName: 'planner', provider: 'kimi-coding', model: 'k3', readonly: false },
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false },
    ],
    failed: [],
    invalid: [],
    problems: [],
  }))
  const calls = []
  const fakeLlm = {
    listProviders: () => [{ id: 'kimi-coding' }, { id: 'qwen' }],
    listModels: async (p) => { calls.push(p); return [{ id: 'k3' }] },
  }
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const text = await runDoctor({ get: (n) => (n === 'llm' ? fakeLlm : undefined) }, new AbortController().signal)
    assert.ok(text.includes('2 个在册角色'), text)
    assert.ok(text.includes('planner'))
    assert.ok(text.includes('kimi-coding/k3'))
    assert.ok(text.includes('无异常'))
    // RK2：两个角色同 provider → 去重后只查一次
    assert.deepEqual(calls, ['kimi-coding'])
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
  }
})

await okAsync('command: runDoctor 尊重 signal.aborted：立刻返回且不发 listModels（契约红线 3）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-cmd-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'last-startup.json'), JSON.stringify({
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  }))
  const calls = []
  const fakeLlm = {
    listProviders: () => [{ id: 'kimi-coding' }],
    listModels: async (p) => { calls.push(p); return [] },
  }
  const controller = new AbortController()
  controller.abort()
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const text = await runDoctor({ get: (n) => (n === 'llm' ? fakeLlm : undefined) }, controller.signal)
    assert.equal(calls.length, 0)
    assert.ok(text.includes('已取消'), text)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
  }
})

// --- doctor: 新鲜度检测 staleness 与「快照 ≠ 现状」提示（plans/rolegroup-doctor.md T4，AC-20..AC-22）---
// 设计选择（AC-22 的两条路线）：选「readStartupReport 返回加性字段 state.anomalies」。
// 理由：readStartupReport 本就独占快照文件 IO（readFile），mtime 比对所需的 stat 放这里
// 可让全部文件 IO 收拢一处；若走 renderDoctorText 参数路线，则 command.js 得自己 stat，
// 路径/IO 知识被拆进适配器层，且渲染层签名要为一个可选提示扩容。

await okAsync('doctor: readStartupReport 快照超 7 天 → stale，渲染顶部提示且表格照常输出（AC-20）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stale-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  const contentTime = new Date('2026-09-10T00:00:00.000Z')
  await writeFile(file, JSON.stringify({
    time: contentTime.toISOString(),
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  }))
  // mtime 对齐内容时间：隔离 AC-22 的 mtime 异常，本用例只验 stale 分支
  await utimes(file, contentTime, contentTime)

  const state = await readStartupReport({ env: { DSH_HOME: tmp }, now: new Date('2026-09-20T00:00:00Z') })
  assert.equal(state.kind, 'stale')
  assert.equal(state.ageDays, 10)
  assert.equal(state.report.registered.length, 1)

  const audit = auditRoles(state.report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  const text = renderDoctorText(state, audit)
  // 顶部显著提示（AC-20 文案）
  assert.ok(text.includes('快照已 10 天未更新'), text)
  assert.ok(text.includes('可能不代表当前状态'), text)
  assert.ok(text.includes('重启 dsh web'), text)
  const staleLineIndex = text.split('\n').findIndex((l) => l.includes('快照已 10 天未更新'))
  assert.ok(staleLineIndex >= 0 && staleLineIndex <= 2, `stale 提示必须在顶部（实际第 ${staleLineIndex + 1} 行）`)
  // 表格仍然照常输出，不因过期罢工
  assert.ok(text.includes('coder'))
  assert.ok(text.includes('kimi-coding/k3'))
  assert.ok(text.includes('无异常'))

  // 边界：恰好 7 天 → 不判 stale（须严格大于 staleAfterDays）
  const boundary = await readStartupReport({ env: { DSH_HOME: tmp }, now: new Date('2026-09-17T00:00:00Z') })
  assert.equal(boundary.kind, 'ok')
  assert.equal(boundary.ageDays, 7)
  // staleAfterDays 可注入：阈值 3 天时 5 天前的快照 → stale
  const custom = await readStartupReport({ env: { DSH_HOME: tmp }, now: new Date('2026-09-15T00:00:00Z'), staleAfterDays: 3 })
  assert.equal(custom.kind, 'stale')
  assert.equal(custom.ageDays, 5)
  // 新鲜快照 → ok，ageDays 照常给出（供「（N 天前）」后缀）
  const fresh = await readStartupReport({ env: { DSH_HOME: tmp }, now: new Date('2026-09-12T00:00:00Z') })
  assert.equal(fresh.kind, 'ok')
  assert.equal(fresh.ageDays, 2)
})

await okAsync('doctor: readStartupReport time 缺失/非法 ISO → 不判 stale、ageDays:null、渲染「快照时间未知」（AC-21）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-notime-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  const registered = [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }]
  const auditOf = (report) => auditRoles(report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  // now 远在 7 天之后：若误判 stale 本用例会立刻抓到
  const farFuture = new Date('2030-01-01T00:00:00Z')

  // time 缺失
  await writeFile(file, JSON.stringify({ registered }))
  const noTime = await readStartupReport({ env: { DSH_HOME: tmp }, now: farFuture })
  assert.equal(noTime.kind, 'ok')
  assert.equal(noTime.ageDays, null)
  const noTimeText = renderDoctorText(noTime, auditOf(noTime.report))
  assert.ok(noTimeText.includes('快照时间未知'), noTimeText)
  assert.ok(!noTimeText.includes('快照已'), noTimeText)

  // time 非法 ISO
  await writeFile(file, JSON.stringify({ time: 'not-a-date', registered }))
  const badTime = await readStartupReport({ env: { DSH_HOME: tmp }, now: farFuture })
  assert.equal(badTime.kind, 'ok')
  assert.equal(badTime.ageDays, null)
  const badTimeText = renderDoctorText(badTime, auditOf(badTime.report))
  assert.ok(badTimeText.includes('快照时间未知'), badTimeText)
  assert.ok(!badTimeText.includes('快照已'), badTimeText)
})

await okAsync('doctor: readStartupReport mtime 晚于内容记录时间 → 追加「被改写过」anomaly（AC-22）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-mtime-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  const contentTime = new Date('2026-09-20T00:00:00.000Z')
  await writeFile(file, JSON.stringify({
    time: contentTime.toISOString(),
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  }))
  const now = new Date('2026-09-21T00:00:00Z') // 内容 1 天前，落在新鲜档

  // mtime 与内容时间一致（合法写入）→ 无 anomaly
  await utimes(file, contentTime, contentTime)
  const clean = await readStartupReport({ env: { DSH_HOME: tmp }, now })
  assert.equal(clean.kind, 'ok')
  assert.deepEqual(clean.anomalies, [])

  // mtime 比内容记录时间晚两天（排障时手工编辑后忘恢复）→ anomaly
  const later = new Date('2026-09-22T00:00:00.000Z')
  await utimes(file, later, later)
  const touched = await readStartupReport({ env: { DSH_HOME: tmp }, now })
  assert.equal(touched.kind, 'ok')
  assert.ok(touched.anomalies.some((a) => a.includes('改写过')), JSON.stringify(touched.anomalies))
  const audit = auditRoles(touched.report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  const text = renderDoctorText(touched, audit)
  assert.ok(text.includes('改写过'), text)
})

await okAsync('doctor: 缺字段/非对象条目异常经读取与渲染可见，且不增加 unhealthy（0.18 审计）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-normalize-anomalies-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const raw = {
    registered: [
      { toolName: 'broken' },
      42,
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro' },
    ],
  }
  await writeFile(join(dir, 'last-startup.json'), JSON.stringify(raw))
  const state = await readStartupReport({ env: { DSH_HOME: tmp } })
  const expected = [
    'registered[0]（broken）缺字段：provider, model，已按兜底值处理',
    'registered[1] 不是对象，已按空条目兜底',
    'registered[1]（未命名）缺字段：provider, model，已按兜底值处理',
  ]
  assert.deepEqual(state.anomalies, expected)
  const audit = auditRoles(state.report, { providers: ['kimi-coding'], modelsOf: () => ['k3.1-pro'] })
  assert.equal(audit.unhealthy, 2, '异常提示本身不得额外增加 unhealthy')
  const text = renderDoctorText(state, audit)
  for (const anomaly of expected) assert.ok(text.includes(`⚠️ ${anomaly}`), text)
  assert.ok(text.includes('除上述 2 项外无异常'), text)
})

// --- doctor: 建议质量增强（plans/rolegroup-doctor.md T5，AC-23..AC-25）---
// 计数口径（先于实现拍板）：
// - AC-23「路由已声明但未激活」= 原「provider 当前未注册」硬诊断的更精确版本：providerOk 仍
//   false、角色仍计入 unhealthy（当前确实不可委派），只是措辞更准、hint 指向 GUI 设置页 settingsNs。
// - AC-24 内置角色缺席 = 提示级 ⚠️（同 T4 anomalies 口径）：缺席角色不在 registered 里，无法判定
//   其健康度；且可能是有意删配置（预期）也可能被剪枝（症状），故不计入 healthy/unhealthy。
// - AC-25 近似模型名建议 = 提示级：追加到已因 modelOk:false 计入 unhealthy 的角色 hint 上，
//   不改变计数；单角色 hint 仍 ≤3 条（契约红线 4）。
// 签名说明：计划 §2 预留 configurableErrors?: ReadonlyMap<string, string>，但 AC-23 的 hint 需要
// settingsNs（H10），纯 string 值承载不了 → 加性扩展为 string | {error?, settingsNs?, displayName?}，
// string 值保持原语义（仅有 error 文本）。Map 形状与参数名不变。

ok('doctor: auditRoles provider 已声明未激活 → 措辞精确化 + error 原文 + settingsNs hint，仍计入 unhealthy（AC-23）', () => {
  const report = normalizeReport({
    registered: [{ toolName: 'fallback', provider: 'example-provider', model: 'example-model', readonly: true }],
  })
  const audit = auditRoles(report, {
    providers: ['kimi-coding'],
    modelsOf: () => ['k3'],
    configurableErrors: new Map([['example-provider', { error: '缺少 API key（providers.example-provider.apiKey 为空）', settingsNs: 'llm.providers', displayName: 'Example' }]]),
  })
  const v = audit.verdicts[0]
  assert.equal(v.providerOk, false) // 替换原「未注册」硬诊断，仍不健康
  assert.equal(audit.unhealthy, 1)
  const issueText = v.issues.join('\n')
  assert.ok(issueText.includes('路由已声明但未激活'), issueText)
  assert.ok(issueText.includes('缺少 API key（providers.example-provider.apiKey 为空）'), issueText) // error 原样带上
  assert.ok(!issueText.includes('当前未注册'), issueText) // 更精确措辞替换旧措辞
  const hintText = v.hints.join('\n')
  assert.ok(hintText.includes('设置页'), hintText)
  assert.ok(hintText.includes('llm.providers'), hintText) // hint 指向 GUI 设置页 settingsNs
  // 兼容计划 §2 原始形态：Map 值是纯 error 字符串时同样生效（无 settingsNs 则退回通用修复建议）
  const legacy = auditRoles(report, {
    providers: ['kimi-coding'],
    configurableErrors: new Map([['example-provider', 'key 未配置']]),
  })
  assert.ok(legacy.verdicts[0].issues.join('\n').includes('路由已声明但未激活'))
  assert.ok(legacy.verdicts[0].issues.join('\n').includes('key 未配置'))
  // 不在 configurable 列表里的 provider → 保持原「当前未注册」措辞（真·完全不存在）
  const plain = auditRoles(report, { providers: ['kimi-coding'] })
  assert.ok(plain.verdicts[0].issues.join('\n').includes('当前未注册'))
})

await okAsync('command: runDoctor 接 listConfigurableProviders；API 缺失/抛错时静默降级（AC-23 取数侧）', async () => {
  const mkHome = async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-cfg-'))
    const dir = join(tmp, 'plugins', 'dsh-rolegroup')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'last-startup.json'), JSON.stringify({
      time: '2026-09-22T12:09:27.382Z',
      registered: [{ toolName: 'fallback', provider: 'example-provider', model: 'example-model', readonly: true }],
    }))
    return tmp
  }
  const prev = process.env.DSH_HOME
  try {
    // 有 listConfigurableProviders → 精确措辞 + error 原文 + settingsNs 指路
    process.env.DSH_HOME = await mkHome()
    const llm1 = {
      listProviders: () => [{ id: 'kimi-coding' }],
      listModels: async () => [{ id: 'k3' }],
      listConfigurableProviders: () => [
        { provider: 'example-provider', displayName: 'Example', settingsNs: 'llm.providers', settingsPath: ['example-provider'], error: '缺少 API key' },
      ],
    }
    const text1 = await runDoctor({ get: (n) => (n === 'llm' ? llm1 : undefined) }, new AbortController().signal)
    assert.ok(text1.includes('路由已声明但未激活'), text1)
    assert.ok(text1.includes('缺少 API key'), text1)
    assert.ok(text1.includes('llm.providers'), text1)
    assert.ok(!text1.includes('当前未注册'), text1)
    // 无 listConfigurableProviders（老主机，?. 可选调用）→ 静默降级为现状措辞，不抛
    process.env.DSH_HOME = await mkHome()
    const llm2 = {
      listProviders: () => [{ id: 'kimi-coding' }],
      listModels: async () => [{ id: 'k3' }],
    }
    const text2 = await runDoctor({ get: (n) => (n === 'llm' ? llm2 : undefined) }, new AbortController().signal)
    assert.ok(text2.includes('当前未注册'), text2)
    assert.ok(!text2.includes('路由已声明但未激活'), text2)
    // listConfigurableProviders 抛错 → 同样静默降级（try/catch）
    process.env.DSH_HOME = await mkHome()
    const llm3 = {
      listProviders: () => [{ id: 'kimi-coding' }],
      listModels: async () => [{ id: 'k3' }],
      listConfigurableProviders: () => { throw new Error('boom') },
    }
    const text3 = await runDoctor({ get: (n) => (n === 'llm' ? llm3 : undefined) }, new AbortController().signal)
    assert.ok(text3.includes('当前未注册'), text3)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
  }
})

ok('doctor: auditRoles 内置角色缺席快照 → missingDefaults 提示级 ⚠️ 不计入 unhealthy，渲染显式缺席（AC-24 负向：删 scout）', () => {
  const { roles } = mergeRoles(undefined) // 内置角色
  // 负向构造：删掉 scout 的快照
  const withoutScout = normalizeReport({
    registered: roles.filter((r) => r.toolName !== 'scout').map((r) => ({
      toolName: r.toolName, provider: r.provider, model: r.model, readonly: r.readonly,
    })),
  })
  assert.equal(withoutScout.registered.length, BUILTIN_COUNT - 1, '删掉 scout 后剩内置角色数 - 1')
  const providers = ['qwen-token-plan-cn', 'kimi-coding', 'deepseek-official', 'example-provider']
  const modelsByProvider = {
    'qwen-token-plan-cn': ['qwen4-max', 'qwen3.8-max', 'qwen3.8-flash'],
    'kimi-coding': ['k3', 'k3.1-pro', 'k3.2-flash'],
    'deepseek-official': ['deepseek-flash'],
    "example-provider": ['example-model'],
  }
  const modelsOf = (p) => modelsByProvider[p] ?? null
  const audit = auditRoles(withoutScout, { providers, modelsOf })
  // 在册 6 角色全绿，缺席提示不影响计数（提示级，同 T4 anomalies 口径）
  assert.equal(audit.healthy, BUILTIN_COUNT - 1, '在册角色全绿，缺席提示不影响计数')
  assert.equal(audit.unhealthy, 0)
  assert.equal(audit.missingDefaults.length, 1)
  assert.equal(audit.missingDefaults[0].toolName, 'scout')
  assert.ok(audit.missingDefaults[0].issue.includes('角色 scout 未在册'), audit.missingDefaults[0].issue)
  assert.ok(audit.missingDefaults[0].issue.includes('剪枝'), audit.missingDefaults[0].issue)
  // 渲染：⚠️ 提示行出现，总结仍是「无异常」，无 ❌ 异常块
  const text = renderDoctorText({ kind: 'ok', path: '/p', report: withoutScout }, audit)
  assert.ok(text.includes('角色 scout 未在册（可能被剪枝或配置删除）'), text)
  assert.ok(text.includes('无异常'), text)
  assert.equal(text.split('\n').filter((l) => l.startsWith('❌ ')).length, 0)
  // 完整内置角色快照 → 无缺席提示
  const full = normalizeReport({
    registered: roles.map((r) => ({ toolName: r.toolName, provider: r.provider, model: r.model, readonly: r.readonly })),
  })
  const fullAudit = auditRoles(full, { providers, modelsOf })
  assert.deepEqual(fullAudit.missingDefaults, [])
  assert.equal(fullAudit.healthy, BUILTIN_COUNT)
})

ok('doctor: auditRoles 模型名近似建议：edit-distance ≤2 或互为前缀 → hint 追加「是否想用」（AC-25）', () => {
  // editDistance 纯函数基本性质
  assert.equal(editDistance('k3', 'k3'), 0)
  assert.equal(editDistance('example-model', 'example-models'), 1)
  assert.equal(editDistance('abc', 'xyz'), 3)
  assert.equal(editDistance('', 'ab'), 2)
  assert.equal(editDistance('ab', ''), 2)
  const report = normalizeReport({
    registered: [
      { toolName: 'typo1', provider: 'p1', model: 'example-models', readonly: true }, // edit distance 1
      { toolName: 'typo2', provider: 'p2', model: 'k3-turbo', readonly: true }, // 与广告名互为前缀（距离 6）
      { toolName: 'typo3', provider: 'p3', model: 'totally-different', readonly: true }, // 无近似 → 不追加
    ],
  })
  const audit = auditRoles(report, {
    providers: ['p1', 'p2', 'p3'],
    modelsOf: (p) => ({ p1: ['example-model'], p2: ['k3'], p3: ['m9'] })[p],
  })
  assert.equal(audit.unhealthy, 3) // 三个角色 modelOk:false，建议不改变计数
  const v1 = audit.verdicts.find((v) => v.toolName === 'typo1')
  assert.equal(v1.modelOk, false)
  assert.ok(v1.hints.some((h) => h.includes('是否想用') && h.includes('example-model')), v1.hints.join('\n'))
  const v2 = audit.verdicts.find((v) => v.toolName === 'typo2')
  assert.equal(v2.modelOk, false)
  assert.ok(v2.hints.some((h) => h.includes('是否想用') && h.includes('k3')), v2.hints.join('\n'))
  const v3 = audit.verdicts.find((v) => v.toolName === 'typo3')
  assert.equal(v3.modelOk, false)
  assert.ok(!v3.hints.some((h) => h.includes('是否想用')), v3.hints.join('\n'))
  assert.ok(v3.hints.length >= 1) // 基础修复 hint 仍在
  // hint 预算：单角色 ≤3 条（契约红线 4）
  for (const v of audit.verdicts) assert.ok(v.hints.length <= 3, v.hints.join('\n'))
})

// --- startup-scheduler: 防抖 + 最大等待上限（plans/startup-hardening.md T1，AC-26..AC-28）---

// 受控假时钟 + 假定时器队列：「到期」由 advance(ms) 手动推进，不用真实定时器。
function makeFakeTimers() {
  let t = 0
  let seq = 0
  const timers = new Map() // id -> { at, fn }
  const setTimeoutFn = (fn, delay) => {
    const id = ++seq
    timers.set(id, { at: t + delay, fn })
    return { id } // 假句柄：故意不带 unref 方法（AC-28 可选链验证点）
  }
  const clearTimeoutFn = (handle) => { timers.delete(handle.id) }
  const advance = (ms) => {
    const target = t + ms
    for (;;) {
      let dueId = null
      let dueAt = Infinity
      for (const [id, timer] of timers) {
        if (timer.at <= target && (timer.at < dueAt || (timer.at === dueAt && id < dueId))) {
          dueId = id
          dueAt = timer.at
        }
      }
      if (dueId === null) break
      const timer = timers.get(dueId)
      timers.delete(dueId)
      t = timer.at
      timer.fn()
    }
    t = target
  }
  return { setTimeoutFn, clearTimeoutFn, advance, now: () => t }
}

ok('startup-scheduler: 防抖重置：自最后一次 schedule 起满 debounceMs 才触发（AC-26）', () => {
  const f = makeFakeTimers()
  let runCount = 0
  const s = createPruneScheduler({
    setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, now: f.now,
    debounceMs: 3000, maxWaitMs: 10000,
    run: () => { runCount += 1 },
  })
  s.schedule()       // t=0，deadline=10000，fire@3000
  f.advance(2000)    // t=2000
  s.schedule()       // 重置，fire@5000
  f.advance(2000)    // t=4000
  s.schedule()       // 重置，fire@7000
  f.advance(2999)    // t=6999，差 1ms 不满防抖窗
  assert.equal(runCount, 0)
  f.advance(1)       // t=7000，满 3000ms → 触发
  assert.equal(runCount, 1)
})

ok('startup-scheduler: 最大等待上限：每 2000ms 重置防抖也在 t=10000 触发且仅 1 次（AC-27）', () => {
  const f = makeFakeTimers()
  let runCount = 0
  const s = createPruneScheduler({
    setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, now: f.now,
    debounceMs: 3000, maxWaitMs: 10000,
    run: () => { runCount += 1 },
  })
  // 每 2000ms 调一次 schedule()（永远重置防抖）——旧实现的防抖饿死场景
  s.schedule()                    // t=0，deadline=10000
  f.advance(2000); s.schedule()   // t=2000
  f.advance(2000); s.schedule()   // t=4000
  f.advance(2000); s.schedule()   // t=6000
  f.advance(2000)                 // t=8000，尚未触发
  assert.equal(runCount, 0)
  s.schedule()       // t=8000，delay 被钳到 deadline 剩余量 2000 → fire@10000
  f.advance(1999)    // t=9999
  assert.equal(runCount, 0)
  f.advance(1)       // t=10000，到达 deadline → 触发
  assert.equal(runCount, 1)
  f.advance(20000)   // 之后不再重复触发
  assert.equal(runCount, 1)
})

ok('startup-scheduler: 生命周期与 state 形状（cancel/一次性/无 unref 不抛）（AC-28）', () => {
  const f = makeFakeTimers()
  let runCount = 0
  const s = createPruneScheduler({
    setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, now: f.now,
    run: () => { runCount += 1 }, // debounceMs/maxWaitMs 走缺省 3000/10000
  })
  assert.deepEqual(s.state, { scheduled: false, ran: false, deadlineAt: null }) // 初始形状
  assert.doesNotThrow(() => s.schedule()) // 假句柄无 unref 方法，可选链不抛
  assert.deepEqual(s.state, { scheduled: true, ran: false, deadlineAt: 10000 }) // t=0 + 缺省 maxWaitMs
  s.cancel()
  assert.deepEqual(s.state, { scheduled: false, ran: false, deadlineAt: null }) // cancel 不重置 ran（此处本就 false）
  f.advance(99999) // cancel 后推进任意时长不触发
  assert.equal(runCount, 0)
  s.schedule() // cancel 后再 schedule 起新一轮：deadlineAt 重算
  assert.deepEqual(s.state, { scheduled: true, ran: false, deadlineAt: 99999 + 10000 })
  f.advance(3000) // 新一轮满 debounceMs → 触发
  assert.equal(runCount, 1)
  assert.deepEqual(s.state, { scheduled: false, ran: true, deadlineAt: 99999 + 10000 }) // 触发后形状
  s.schedule() // ran===true 后再 schedule 为无操作
  assert.deepEqual(s.state, { scheduled: false, ran: true, deadlineAt: 99999 + 10000 })
  f.advance(99999)
  assert.equal(runCount, 1)
})

ok('startup-scheduler: 模块红线：零 cordis / 零 process.env / Date.now 仅缺省值 1 次（AC-26..28 附）', () => {
  const src = readFileSync(fileURLToPath(new URL('../lib/startup-scheduler.js', import.meta.url)), 'utf8')
  assert.ok(!/cordis/.test(src), 'startup-scheduler 不得出现 cordis')
  assert.ok(!/process\.env/.test(src), 'startup-scheduler 不得读 process.env')
  assert.equal(src.match(/Date\.now/g)?.length ?? 0, 1, 'Date.now 只允许作为 now 参数缺省值出现一次')
})

// --- apply() 接线集成：fake ctx 离线（plans/startup-hardening.md T2，AC-29 / AC-30）---
// fake ctx 约定：get 只对受控服务名返回对象，且不挂 loader → resolveToolSubagent 走
// warn+跳过分支（离线、不碰 cordis），故 ctx.plugin 不会被调用、registered 恒为空；
// 「全量在册」即 apply 期间实际在册的角色（经 plugin 调用记录推导）原样进入报告。
function makeFakeCtx({ services = {}, on, effect } = {}) {
  const logs = { info: [], warn: [], error: [] }
  const calls = { plugin: [], on: [], effectCleanups: [] }
  // v0.6：默认注入 agentPresets + contract loader（缺省即可让 apply 走正常注册路径；
  // 需要测契约缺席路径的用例显式传 undefined 覆盖）
  const resolvedServices = {
    agentPresets: makeFakeAgentPresets().service,
    loader: makeContractLoader(),
    ...services,
  }
  const ctx = {
    logger: {
      info: (m) => logs.info.push(m),
      warn: (m) => logs.warn.push(m),
      error: (m) => logs.error.push(m),
    },
    get: (n) => resolvedServices[n],
    plugin: (mod, cfg) => { // 桩 fiber：记录调用但不真加载 subagent 模块
      if (mod?.name === 'dsh-rolegroup: stats remote' || mod?.name === 'dsh-rolegroup: usage remote') {
        const cleanups = []
        let cleanupTask
        const runCleanups = () => {
          cleanupTask ??= (async () => {
            for (const cleanup of cleanups.splice(0).reverse()) await cleanup?.()
          })()
          return cleanupTask
        }
        const childCtx = Object.create(ctx)
        childCtx.provide = (serviceName, value) => {
          resolvedServices[serviceName] = value
          const dispose = () => {
            if (resolvedServices[serviceName] === value) delete resolvedServices[serviceName]
          }
          cleanups.push(dispose)
          return dispose
        }
        childCtx.effect = (fn) => {
          const cleanup = fn()
          cleanups.push(cleanup)
          return cleanup
        }
        const started = Promise.resolve().then(() => mod.apply(childCtx)).then((cleanup) => {
          cleanups.push(cleanup)
        }).catch(async (error) => {
          await runCleanups()
          throw error
        })
        const fiber = {
          dispose: runCleanups,
          then: (onFulfilled, onRejected) => started.then(() => undefined).then(onFulfilled, onRejected),
        }
        return fiber
      }
      return (async () => {
        calls.plugin.push({ mod, cfg })
        return { dispose: async () => {} }
      })()
    },
    systemPrompt: { section: () => () => {} }, // 返回 dispose 桩
    on: on ?? ((event, cb) => { calls.on.push({ event, cb }) }),
    effect: effect ?? ((fn) => { calls.effectCleanups.push(fn()) }), // cordis 语义：立即执行并回收其返回的清理函数
  }
  return { ctx, logs, calls }
}

// 轮询等待终验落盘：配合 apply(ctx, { debounceMs, maxWaitMs }) 注入的毫秒级防抖（T5/RK3
// 允许项落地），典型几 ms 内返回；timeoutMs 上限仅作防挂死兜底，不是固定等待。
async function waitForReport(path, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      return JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      if (Date.now() > deadline) throw new Error(`等待超时（${timeoutMs}ms）：${path} 未生成`)
      await new Promise((r) => setTimeout(r, 5))
    }
  }
}

await okAsync('apply 接线：ctx.on 抛错 → warn 降级不抛；正常 → 订阅 llm/adapters-updated + effect 清理（AC-29）', async () => {
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = await mkdtemp(join(tmpdir(), 'dsh-rg-apply-')) // 兜底防意外落盘到真实 home
  try {
    const thrown = makeFakeCtx({ on: () => { throw new Error('事件系统不可用') } })
    await assert.doesNotReject(apply(thrown.ctx))
    assert.ok(
      thrown.logs.warn.some((m) => m.includes('事件不可订阅')),
      'ctx.on 抛错时必须 warn 降级（现状为静默 catch），而不是吞掉',
    )
    thrown.calls.effectCleanups.filter((fn) => typeof fn === 'function').forEach((fn) => fn()) // 取消 pending 定时器/回收角色，防串用例

    const normal = makeFakeCtx()
    await assert.doesNotReject(apply(normal.ctx))
    assert.ok(normal.calls.on.some((c) => c.event === 'llm/adapters-updated'), '必须订阅 llm/adapters-updated 回调')
    // v0.6：apply 注册两条 effect——① early dispose roles（preset+fiber，D9 幂等回收）② scheduler cancel。
    assert.equal(normal.calls.effectCleanups.length, 2, 'ctx.effect 必须注册两条清理函数（角色回收 + 调度器）')
    for (const cleanup of normal.calls.effectCleanups) {
      if (typeof cleanup !== 'function') continue
      assert.doesNotThrow(() => cleanup()) // 触发清理不抛、无 unhandled rejection
    }
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('apply W3：终验路由校验抛错仍写报告（registered 全量在册 + invalid:[]）（AC-30）', async () => {
  // T5/RK3 允许项落地：apply(ctx, opts) 把 debounceMs/maxWaitMs 透传给调度器（缺省仍为
  // 生产值 3000/10000，host 的 apply(ctx)/apply(ctx, config) 调用不受影响），本用例注入
  // 毫秒级防抖 + 轮询落盘，消灭原 3.4s 真实等待。
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-w3-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp // 截获 last-startup.json
  try {
    const fake = makeFakeCtx({
      services: {
        llm: { listProviders() { throw new Error('llm 已卸载') } },
        // 桩 loader（评审弱点修复）：此前 fake ctx 不提供 loader，resolveToolSubagent 走
        // 「解析失败 → warn + 跳过注册」分支，ctx.plugin 从未被调用、registered 恒为空，
        // 「全量在册」断言被空集平凡满足。现提供桩 loader 让全部角色真实走完注册
        // （bare import 在本仓库必 ERR_MODULE_NOT_FOUND，已实证，故桩 loader 必定被走到）。
        // 缓存串扰说明：resolveToolSubagent 的 toolSubagent 是模块级变量，本用例成功后
        // 桩模块会被缓存并泄漏给后续用例（AC-31）——AC-31 自带同款桩 loader 且只断言
        // 本次快照字段，缓存串扰不影响其结论；本用例位于所有 apply 用例之尾，无前向污染。
        loader: makeContractLoader(),
      },
    })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(join(tmp, 'plugins', 'dsh-rolegroup', 'last-startup.json'))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '桩 loader 下所有内置角色必须真实走完 ctx.plugin 注册（杜绝空集平凡满足）')
    assert.equal(report.registered.length, BUILTIN_COUNT, '无论校验成败，registered 必须全量在册（未被剪枝/吞没）')
    assert.deepEqual(report.registered.map((r) => r.toolName), Object.keys(DEFAULT_ROLES), 'registered 的 toolName 集合必须 == 内置角色名')
    assert.deepEqual(report.invalid, [], '校验失败时 invalid 必须为空数组')
    assert.deepEqual(report.failed, [], '桩 loader 下不得有注册失败')
    assert.ok(
      fake.logs.warn.some((m) => m.includes('启动终验路由校验失败') && m.includes('llm 已卸载')),
      'logger 必须含 W3 warn：启动终验路由校验失败（llm 已卸载），按全量在册写报告',
    )
    console.log(`    last-startup.json 关键内容: ${JSON.stringify({ registered: report.registered.map((r) => r.toolName), invalid: report.invalid, failed: report.failed, problems: report.problems })}`)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- apply() 快照加性字段 configMtimeMs（plans/startup-hardening.md T3，AC-31）---


// --- doctor: 配置年龄提示（plans/startup-hardening.md T4，AC-32 / AC-33）---
// 口径：提示走 state.anomalies 通道（⚠️ 提示级，与 AC-22/AC-24 同口径），绝不进 reportIssues、
// 不污染 unhealthy 计数（RK5）；与 time 的 stale 判定相互独立——time 非法/缺失（AC-21 分支）
// 时照常评估。一律显式注入 now，不依赖真实当前时间。

await okAsync('doctor: 配置超龄 → anomalies 恰多 1 条 ⚠️ 提示且 unhealthy 计数不变（AC-32）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-cfgage-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  const DAY = 24 * 60 * 60 * 1000
  const now = new Date('2026-09-24T00:00:00.000Z')
  const contentTime = new Date(now.getTime() - DAY) // time 新鲜（1 天），隔离 stale 干扰
  const configSource = '/home/u/.dsh/rolegroup.jsonc'
  const snapshot = {
    time: contentTime.toISOString(),
    configSource,
    configMtimeMs: now.getTime() - 23 * DAY, // 上次改动 2026-09-01（UTC 日历日）
    registered: [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }],
  }
  await writeFile(file, JSON.stringify(snapshot))
  await utimes(file, contentTime, contentTime) // mtime 对齐内容时间，隔离 AC-22 anomaly

  const state = await readStartupReport({ env: { DSH_HOME: tmp }, now })
  assert.equal(state.kind, 'ok')
  assert.equal(state.anomalies.length, 1, JSON.stringify(state.anomalies))
  const hint = state.anomalies[0]
  assert.ok(hint.includes(configSource), hint) // 含 source 路径
  assert.ok(hint.includes('23 天'), hint)
  assert.ok(hint.includes('上次改动 2026-09-01'), hint)
  assert.ok(hint.includes('提示：'), hint) // 提示级前缀，非「修复：」
  assert.ok(!hint.includes('修复：'), hint)

  const audit = auditRoles(state.report, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  const text = renderDoctorText(state, audit)
  // 断言 3：提示只出现在 ⚠️ 行（anomalies 既有渲染出口，renderDoctorText 零改动）
  assert.ok(text.includes(`⚠️ ${hint}`), text)

  // 不污染计数——T5 修订为可证伪断言组合（旧断言「state.report vs 去 configMtimeMs 副本
  // 比较 unhealthy」在类型层面恒真：auditRoles 根本拿不到 state.anomalies，无证伪力）：
  const { configMtimeMs: _dropped, ...withoutAge } = snapshot
  const baselineReport = normalizeReport(withoutAge)
  const baselineAudit = auditRoles(baselineReport, { providers: ['kimi-coding'], modelsOf: () => ['k3'] })
  // 断言 1：提示不得进 reportIssues 通道（RK5）——与无 configMtimeMs 的基线条数相等
  assert.equal(audit.reportIssues.length, baselineAudit.reportIssues.length, '提示不得进 reportIssues 通道（与无 configMtimeMs 基线比对）')
  // 断言 2：渲染产物里 ❌ 行数必须等于 unhealthy 计数（提示若走 ❌ 异常块必破等式）
  const crossCount = text.split('\n').filter((l) => l.startsWith('❌')).length
  assert.equal(crossCount, audit.unhealthy, `渲染产物 ❌ 行数（${crossCount}）必须等于 unhealthy（${audit.unhealthy}）`)
})

await okAsync('doctor: 配置年龄阈值边界与宽容（14 天不出/15 天出/缺字段兼容/time 非法照常）（AC-33）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-cfgage-edge-'))
  const dir = join(tmp, 'plugins', 'dsh-rolegroup')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'last-startup.json')
  const DAY = 24 * 60 * 60 * 1000
  const now = new Date('2026-09-24T00:00:00.000Z')
  const contentTime = new Date(now.getTime() - DAY) // time 新鲜，隔离 stale
  const registered = [{ toolName: 'coder', provider: 'kimi-coding', model: 'k3', readonly: false }]
  const read = () => readStartupReport({ env: { DSH_HOME: tmp }, now })
  const writeSnapshot = async (extra) => {
    await writeFile(file, JSON.stringify({ time: contentTime.toISOString(), registered, ...extra }))
    await utimes(file, contentTime, contentTime) // 隔离 AC-22 anomaly
  }

  // 恰好 CONFIG_AGE_HINT_DAYS（14）天：不大于阈值 → 无提示（须严格大于）
  assert.equal(CONFIG_AGE_HINT_DAYS, 14, 'CONFIG_AGE_HINT_DAYS 须为 2× STALE_AFTER_DAYS = 14')
  await writeSnapshot({ configMtimeMs: now.getTime() - CONFIG_AGE_HINT_DAYS * DAY })
  assert.deepEqual((await read()).anomalies, [])

  // 15 天 → 有提示
  await writeSnapshot({ configMtimeMs: now.getTime() - (CONFIG_AGE_HINT_DAYS + 1) * DAY })
  const over = await read()
  assert.equal(over.anomalies.length, 1, JSON.stringify(over.anomalies))
  assert.ok(over.anomalies[0].includes('15 天'), over.anomalies[0])

  // configMtimeMs 缺失 / null → 无提示（旧快照兼容，RK7：缺 ≠ 异常）
  await writeSnapshot({})
  assert.deepEqual((await read()).anomalies, [])
  await writeSnapshot({ configMtimeMs: null })
  assert.deepEqual((await read()).anomalies, [])

  // normalizeReport 宽容：缺失/null/NaN/Infinity/非 number → 归一 null 且不产生 anomaly；
  // 有限 number 原样保留
  for (const extra of [{}, { configMtimeMs: null }, { configMtimeMs: NaN }, { configMtimeMs: Infinity }, { configMtimeMs: '2026-09-01' }]) {
    const normalized = normalizeReport({ registered, ...extra })
    assert.equal(normalized.configMtimeMs, null, JSON.stringify(extra))
    assert.deepEqual(normalized.anomalies, [], JSON.stringify(extra))
  }
  assert.equal(normalizeReport({ configMtimeMs: 1788220800000 }).configMtimeMs, 1788220800000)

  // time 非法（AC-21 分支）但 configMtimeMs 超龄 → 提示照常出现（独立性）；
  // configSource 为 null 时文案显示「内置默认表」
  await writeFile(file, JSON.stringify({ time: 'not-a-date', configMtimeMs: now.getTime() - 23 * DAY, registered }))
  const badTime = await read()
  assert.equal(badTime.kind, 'ok')
  assert.equal(badTime.ageDays, null)
  assert.equal(badTime.anomalies.length, 1, JSON.stringify(badTime.anomalies))
  assert.ok(badTime.anomalies[0].includes('23 天'), badTime.anomalies[0])
  assert.ok(badTime.anomalies[0].includes('内置默认表'), badTime.anomalies[0])
})

// --- startup-scheduler: run() 兜底 onError（plans/startup-hardening.md §2.1 T5 修订，AC-34）---
// 背景：prune() 内只有 validateRoutes/writeReport 有 try/catch，announce(valid)、summary
// 构造等抛点若冒泡成 void run() 的 unhandled rejection，Node ≥15 默认致命退出。

await okAsync('startup-scheduler: run 同步/异步抛错均由 onError 兜底且不重复触发（AC-34）', async () => {
  // 场景一：run 同步抛错 → onError 收到该错误；ran 已置位，schedule() 不再触发第二次 run
  const f1 = makeFakeTimers()
  const syncErr = new Error('prune 同步爆炸')
  const received = []
  let runCount = 0
  const s1 = createPruneScheduler({
    setTimeoutFn: f1.setTimeoutFn, clearTimeoutFn: f1.clearTimeoutFn, now: f1.now,
    debounceMs: 10, maxWaitMs: 100,
    run: () => { runCount += 1; throw syncErr },
    onError: (e) => received.push(e),
  })
  s1.schedule()
  f1.advance(10) // 同步抛错不得穿透 fire()（否则此处直接炸掉本用例进程）
  assert.equal(runCount, 1)
  assert.deepEqual(received, [syncErr], '同步抛错必须由 onError 收到原错误对象')
  assert.equal(s1.state.ran, true, '抛错不影响一次性语义：ran 仍须置位')
  s1.schedule()
  f1.advance(1000)
  assert.equal(runCount, 1, 'ran 后 schedule() 不得触发第二次 run')
  assert.equal(received.length, 1)

  // 场景二：run 返回 rejected promise → onError 收到 rejection 原因（await 一个 tick）
  const f2 = makeFakeTimers()
  const asyncErr = new Error('prune 异步爆炸')
  const received2 = []
  const s2 = createPruneScheduler({
    setTimeoutFn: f2.setTimeoutFn, clearTimeoutFn: f2.clearTimeoutFn, now: f2.now,
    debounceMs: 10, maxWaitMs: 100,
    run: () => Promise.reject(asyncErr),
    onError: (e) => received2.push(e),
  })
  s2.schedule()
  f2.advance(10)
  await new Promise((r) => setImmediate(r)) // 让 .catch(onError) 链跑完一个 tick
  assert.deepEqual(received2, [asyncErr], 'rejected promise 的原因必须由 onError 收到')

  // 场景三：onError 缺省（no-op）→ 同步/异步抛错都不得让测试进程崩溃
  const f3 = makeFakeTimers()
  const s3 = createPruneScheduler({
    setTimeoutFn: f3.setTimeoutFn, clearTimeoutFn: f3.clearTimeoutFn, now: f3.now,
    debounceMs: 10, maxWaitMs: 100,
    run: () => { throw new Error('缺省 onError 下同步爆炸') },
  })
  s3.schedule()
  assert.doesNotThrow(() => f3.advance(10))
  const f4 = makeFakeTimers()
  const s4 = createPruneScheduler({
    setTimeoutFn: f4.setTimeoutFn, clearTimeoutFn: f4.clearTimeoutFn, now: f4.now,
    debounceMs: 10, maxWaitMs: 100,
    run: () => Promise.reject(new Error('缺省 onError 下异步爆炸')),
  })
  s4.schedule()
  assert.doesNotThrow(() => f4.advance(10))
  await new Promise((r) => setImmediate(r)) // 有 unhandled rejection 时进程会在此时崩溃
})

ok('startup-scheduler: 生产缺省值 debounceMs=3000 / maxWaitMs=10000（AC-34 附，注入时钟不虚等）', () => {
  const f = makeFakeTimers()
  let runCount = 0
  const s = createPruneScheduler({
    setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, now: f.now,
    run: () => { runCount += 1 }, // 不传 debounceMs/maxWaitMs → 必须走生产缺省
  })
  s.schedule()
  assert.equal(s.state.deadlineAt, 10000, '缺省 maxWaitMs 必须为 10000')
  f.advance(2999)
  assert.equal(runCount, 0, '缺省 debounceMs 下 2999ms 不得触发')
  f.advance(1)
  assert.equal(runCount, 1, '缺省 debounceMs 必须为 3000')
})

// --- v0.4 settings 迁移 T1：section 双向映射 + 校验 + Config 层（plans/v0.4-settings-migration.md T2）---
// 纯逻辑离线断言；settings 服务相关用例全部用假 ctx，不触 cordis。
import { rolesToSection, sameSection, sectionToFileConfig, validateSectionProblems } from '../lib/settings-table.js'
import { resolveDeploymentModule } from '../lib/settings.js'
import { CONFIG_UNAVAILABLE_REASON, Config, ROLEGROUP_CONFIG_FIELDS, ROLEGROUP_CONFIG_TOP_FIELDS, ROLEGROUP_ENTRY_ID, rolesFieldOf, rolesFromConfig, settingsSectionOf } from '../lib/config.js'

ok('settings-table: rolesToSection 内置表 → 7 项、首项 analyst 四字段 + persona/summary（v0.3/AC-5）', () => {
  const { roles } = mergeRoles(undefined)
  const section = rolesToSection(roles)
  assert.equal(section.roles.length, BUILTIN_COUNT)
  const first = section.roles[0]
  assert.equal(first.toolName, 'analyst')
  assert.equal(first.provider, 'qwen-token-plan-cn')
  assert.equal(first.model, 'qwen4-max')
  assert.ok(!('readonly' in first), 'v0.5 起 section 不得再带 readonly')
  assert.ok(typeof first.persona === 'string' && first.persona.length > 0, 'persona 必须带出')
  assert.ok(typeof first.summary === 'string' && first.summary.length > 0, 'summary 必须带出')
  // custom 是派生标记，不入 section（D1/§2.1）
  for (const item of section.roles) assert.ok(!('custom' in item), item.toolName)
})

ok('settings-table: round-trip 无损——section 喂回 mergeRoles 后 sameSection 相等（v0.3/AC-6）', () => {
  const { roles } = mergeRoles({ roles: { coder: { reasoningEffort: 'high' } } })
  const original = rolesToSection(roles)
  const roundTripped = rolesToSection(mergeRoles(sectionToFileConfig(original)).roles)
  assert.ok(sameSection(original, roundTripped), '同一条 mergeRoles 管线的 round-trip 必须无损')
  assert.equal(roundTripped.roles.find((r) => r.toolName === 'coder').reasoningEffort, 'high', 'reasoningEffort 也要无损')
  // 非法输入不抛，返回空表（§2.1 契约）
  assert.deepEqual(sectionToFileConfig(undefined), { roles: {} })
  assert.deepEqual(sectionToFileConfig('nope'), { roles: {} })
})

ok('settings-table: validateSectionProblems 各类非法各出一条人话问题，合法表返回 []（v0.3/AC-7）', () => {
  const legal = rolesToSection(mergeRoles(undefined).roles)
  assert.deepEqual(validateSectionProblems(legal), [])
  // ① 根非对象
  assert.equal(validateSectionProblems('nope').length, 1)
  assert.equal(validateSectionProblems(['x']).length, 1)
  // ② roles 非数组
  assert.equal(validateSectionProblems({ roles: {} }).length, 1)
  // ③ toolName 重复
  const dup = validateSectionProblems({ roles: [
    { toolName: 'coder', provider: 'p', model: 'm' },
    { toolName: 'coder', provider: 'p', model: 'm' },
  ] })
  assert.equal(dup.length, 1, JSON.stringify(dup))
  assert.ok(dup[0].includes('coder') && dup[0].includes('重复'), dup[0])
  // ④ toolName 非法（Foo 不匹配 TOOL_NAME_RE）
  const badName = validateSectionProblems({ roles: [{ toolName: 'Foo', provider: 'p', model: 'm' }] })
  assert.equal(badName.length, 1, JSON.stringify(badName))
  assert.ok(badName[0].includes('Foo'), badName[0])
  // ⑤ provider 空白
  const blank = validateSectionProblems({ roles: [{ toolName: 'coder', provider: '   ', model: 'm' }] })
  assert.equal(blank.length, 1, JSON.stringify(blank))
  assert.ok(blank[0].includes('provider'), blank[0])
  // ⑥ v0.5：残留 readonly → 迁移提示（无论其值是什么）
  const legacyRo = validateSectionProblems({ roles: [{ toolName: 'coder', provider: 'p', model: 'm', readonly: true }] })
  assert.equal(legacyRo.length, 1, JSON.stringify(legacyRo))
  assert.ok(legacyRo[0].includes('readonly') && legacyRo[0].includes('permission preset'), legacyRo[0])
})

ok('settings-table: 面板行携带 fallbackModels → 保存后仍保留为显式链（v0.8/AC-4）', () => {
  const section = rolesToSection(mergeRoles(undefined).roles)
  for (const row of section.roles) {
    assert.ok(Array.isArray(row.fallbackModels) && row.fallbackModels.length > 0,
      `${row.toolName} 的 section 行必须携带链（否则面板一保存就丢降级）`)
  }
  const { roles, problems } = mergeRoles(sectionToFileConfig(section))
  assert.deepEqual(problems, [])
  for (const role of roles) {
    assert.ok(Array.isArray(role.fallbackModels) && role.fallbackModels.length > 0,
      `${role.toolName} 经面板投影后必须仍有链`)
  }
  // round-trip 稳定：再投影一次，链不变且 sameSection 相等
  assert.equal(sameSection(rolesToSection(roles), section), true)
  // 非法链必须报问题（不让坏数据静默进 host）
  const bad = { roles: [{ toolName: 'x', provider: 'p', model: 'm', fallbackModels: ['not-a-ref'] }] }
  assert.ok(validateSectionProblems(bad).some((m) => m.includes('fallbackModels')), JSON.stringify(validateSectionProblems(bad)))
})

ok('settings-table: sameSection 顺序无关——乱序同表 true、改一个 model false（v0.3/AC-8）', () => {
  const section = rolesToSection(mergeRoles(undefined).roles)
  assert.ok(sameSection(section, { roles: [...section.roles].reverse() }))
  const changed = { roles: section.roles.map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-x' } : r)) }
  assert.ok(!sameSection(section, changed))
  assert.ok(!sameSection(section, undefined))
})

ok('settings-table: rolesToSection 只序列化显式 teamCompatible:true（v0.15/T1）', () => {
  const legacy = { toolName: 'coder', provider: 'p', model: 'm' }
  const missing = rolesToSection([legacy])
  const disabled = rolesToSection([{ ...legacy, teamCompatible: false }])
  const enabled = rolesToSection([{ ...legacy, teamCompatible: true }])
  assert.deepEqual(disabled, missing)
  assert.equal(Object.hasOwn(disabled.roles[0], 'teamCompatible'), false)
  assert.deepEqual(enabled, { roles: [{ ...legacy, teamCompatible: true }] })
})

ok('settings-table: teamCompatible 原始值透传，null 到 mergeRoles 仍按角色报错（v0.15/T1）', () => {
  for (const value of [true, false, null, 'yes', 1]) {
    const projected = sectionToFileConfig({ roles: [{ toolName: 'coder', provider: 'p', model: 'm', teamCompatible: value }] })
    assert.equal(Object.hasOwn(projected.roles.coder, 'teamCompatible'), true, `原始值 ${String(value)} 不得被白名单吞掉`)
    assert.strictEqual(projected.roles.coder.teamCompatible, value)
  }
  const legacy = { toolName: 'coder', provider: 'p', model: 'm' }
  const falseRoundTrip = rolesToSection(mergeRoles(sectionToFileConfig({ roles: [{ ...legacy, teamCompatible: false }] })).roles)
  const missingRoundTrip = rolesToSection(mergeRoles(sectionToFileConfig({ roles: [legacy] })).roles)
  assert.deepEqual(falseRoundTrip, missingRoundTrip)
  assert.equal(Object.hasOwn(falseRoundTrip.roles.find((role) => role.toolName === 'coder'), 'teamCompatible'), false)

  const trueRoundTrip = rolesToSection(mergeRoles(sectionToFileConfig({ roles: [{ ...legacy, teamCompatible: true }] })).roles)
  assert.equal(trueRoundTrip.roles.find((role) => role.toolName === 'coder').teamCompatible, true)
  const nullResult = mergeRoles(sectionToFileConfig({ roles: [{ ...legacy, teamCompatible: null }] }))
  assert.equal(nullResult.problems.length, 1, JSON.stringify(nullResult.problems))
  assert.ok(nullResult.problems[0].includes('coder') && nullResult.problems[0].includes('teamCompatible'), nullResult.problems[0])
  assert.equal(nullResult.roles.some((role) => role.toolName === 'coder'), false)
})

ok('settings-table: sameSection 将 false 与缺省归一，但 false 与 true 必须不同（v0.15/T1）', () => {
  const legacy = { toolName: 'coder', provider: 'p', model: 'm' }
  const missing = { roles: [legacy] }
  const disabled = { roles: [{ ...legacy, teamCompatible: false }] }
  const enabled = { roles: [{ ...legacy, teamCompatible: true }] }
  assert.equal(sameSection(disabled, missing), true)
  assert.equal(sameSection(missing, disabled), true)
  assert.equal(sameSection(disabled, enabled), false)
  assert.equal(sameSection(missing, enabled), false)
  const invalid = { roles: [{ ...legacy, teamCompatible: null }] }
  assert.equal(sameSection(enabled, invalid), false, 'true → null 必须触发重组装，不得被 sameSection 短路')
  assert.equal(sameSection(invalid, enabled), false, 'null → true 必须触发重组装，不得被 sameSection 短路')
  assert.equal(sameSection(missing, invalid), false, '非法 null 不得与缺省同值而跳过 mergeRoles 诊断')
  assert.equal(sameSection(invalid, missing), false)
})

ok('settings-table: readonly 缺失与 true/null 可区分，重复遗留值仍同值（0.18 审计）', () => {
  const row = { toolName: 'coder', provider: 'p', model: 'm' }
  const missing = { roles: [row] }
  const enabled = { roles: [{ ...row, readonly: true }] }
  const legacyNull = { roles: [{ ...row, readonly: null }] }
  assert.equal(sameSection(missing, enabled), false)
  assert.equal(sameSection(missing, legacyNull), false, 'null 不得归一成缺省')
  assert.equal(sameSection(enabled, { roles: [{ ...row, readonly: true }] }), true)
  assert.equal(sameSection(legacyNull, { roles: [{ ...row, readonly: null }] }), true)
})

ok('settings-table: validateSectionProblems 接受 boolean，逐类型拒绝非法 teamCompatible（v0.15/T1）', () => {
  const legacy = { toolName: 'coder', provider: 'p', model: 'm' }
  for (const value of [true, false, undefined]) {
    const row = { ...legacy, ...(value === undefined ? {} : { teamCompatible: value }) }
    assert.deepEqual(validateSectionProblems({ roles: [row] }), [])
  }
  for (const value of ['yes', 1, null, {}, []]) {
    const problems = validateSectionProblems({ roles: [{ ...legacy, teamCompatible: value }] })
    assert.equal(problems.length, 1, `${String(value)}：${JSON.stringify(problems)}`)
    assert.ok(problems[0].includes('coder') && problems[0].includes('teamCompatible'), problems[0])
  }
})

await okAsync('host 导出面：apply/name/inject/Config 四者齐备且取值正确（v0.4/AC-6，不依赖部署树）', async () => {
  // 这条**故意不依赖 schemastery**：无论部署树是否可达，插件模块都必须能 import 且导出面完整
  //（Config 可以是 undefined —— 那是设计内的降级，不是导出面缺失）。
  const hostMod = await import('../lib/index.js')
  for (const key of ['apply', 'name', 'inject', 'Config']) {
    assert.ok(key in hostMod, `lib/index.js 必须导出 ${key}（cordis 装配契约）`)
  }
  assert.equal(hostMod.name, 'dsh-rolegroup')
  assert.deepEqual(hostMod.inject, ['systemPrompt'])
  assert.equal(typeof resolveDeploymentModule, 'function')
})

await okAsync('config: Config 形状/字段口径/volatile 位置/接管判据（v0.4/AC-5、AC-14）', async () => {
  // 这条**依赖部署树 schemastery**（scripts/link-deployment-deps.mjs 建的软链，pretest 会先建好）。
  // 缺软链是真实的环境错误，必须让测试可见（否则「全绿却没验到 Config」）。
  assert.equal(CONFIG_UNAVAILABLE_REASON, undefined,
    `Config 不可用：${CONFIG_UNAVAILABLE_REASON?.message ?? '(原因未知)'}——请在本仓库跑 \`npm run link:deps\` 后重试`)
  assert.notEqual(Config, undefined, 'Config 必须可用（缺软链时见上一条）')

  // --- AC-5：schema 形状 ---
  assert.equal(typeof Config.toJSON, 'function', 'Config 必须是可序列化的 schemastery schema（S2）')
  // schemastery 的 toJSON 是 { uid, refs } 引用表——取值要先解引用
  const json = Config.toJSON()
  const deref = (node) => (typeof node === 'number' ? json.refs[String(node)] : node)
  const root = deref(json.uid ?? json)
  assert.equal(root.type, 'object')
  assert.deepEqual(Object.keys(root.dict).sort(), ['enabled', 'roles', 'usageEnabled'],
    '顶层只新增独立 usageEnabled 偏好；enabled 仍是角色接管判据，角色行保持不变')
  // lib/index.js 用 ROLEGROUP_CONFIG_TOP_FIELDS 判别「条目 Config vs 测试注入项」：
  // 该清单必须与 schema 顶层字段**严格一致**，否则新增字段后判别会静默失效（收口审查 N-1）。
  assert.deepEqual([...ROLEGROUP_CONFIG_TOP_FIELDS].sort(), Object.keys(root.dict).sort(),
    'ROLEGROUP_CONFIG_TOP_FIELDS 必须与 schema 顶层字段逐字一致（新增字段时同步更新）')
  // 接管判据：enabled 必须是 volatile 布尔位（官方 subagent-model-selection-settings 同款）
  const enabledSchema = deref(root.dict.enabled)
  assert.equal(enabledSchema.type, 'boolean')
  assert.equal(enabledSchema.meta?.volatile, true, 'enabled 必须 volatile（否则面板无法写回接管状态）')
  assert.equal(enabledSchema.meta?.default, false, 'enabled 缺省必须为 false = 未接管')
  const rolesSchema = deref(root.dict.roles)
  assert.ok(rolesSchema, 'roles 字段必须存在')
  assert.equal(rolesSchema.type, 'array')
  // S5：volatile 标在**数组**上
  assert.equal(rolesSchema.meta?.volatile, true, 'roles 必须整数组 volatile（否则条目不进 describe 镜像）')
  // 元素字段一律不得 volatile（schemastery 会抛「enclosing volatile field」）
  const inner = deref(rolesSchema.inner)
  for (const [key, field] of Object.entries(inner.dict ?? {})) {
    assert.ok(deref(field).meta?.volatile !== true, `数组元素字段 "${key}" 不得标 volatile（S5）`)
  }
  // 字段口径与 v0.3 schema 逐字对齐
  assert.deepEqual(Object.keys(inner.dict).sort(), Object.keys(ROLEGROUP_CONFIG_FIELDS).sort())
  assert.equal(ROLEGROUP_ENTRY_ID, 'dsh-rolegroup', '命名空间须等于 Loader 条目 id（S2）')

  // --- AC-14：D4 接管判据由**显式 enabled 位**决定 ---
  // 背景（收口审查 B-1）：schemastery 会把 z.array 自动补成 []，故「字段缺省」与「显式空数组」
  // 在解析值上不可区分，靠长度/缺省判断接管是不可能的 → 必须用显式布尔位。
  assert.equal(settingsSectionOf(undefined), undefined, '无 config = 未接管 → 回落 jsonc')
  assert.equal(settingsSectionOf({}), undefined, 'enabled 缺省 false = 未接管 → 回落 jsonc')
  assert.equal(settingsSectionOf({ enabled: false, roles: [{ toolName: 'a' }] }), undefined,
    'enabled=false 时即便带了 roles 也不得接管（显式位优先）')
  assert.deepEqual(settingsSectionOf({ enabled: true, roles: [] }), { roles: [] },
    'enabled=true + 空表 = 接管且零覆盖（合法意图，不得静默回落）')
  assert.deepEqual(settingsSectionOf({ enabled: true, roles: [{ toolName: 'a' }] }), { roles: [{ toolName: 'a' }] })
  assert.deepEqual(settingsSectionOf({ enabled: { get: () => true }, roles: { get: () => [] } }), { roles: [] },
    'volatile 引用须经 .get() 解包')
  // 防御性：非数组/脏元素不抛
  assert.equal(rolesFieldOf({ roles: 'nope' }), undefined)
  assert.deepEqual(rolesFromConfig(undefined), [])
  assert.deepEqual(rolesFromConfig({ roles: [null, 'x', { toolName: 'a' }] }), [{ toolName: 'a' }], '非对象元素必须被过滤且不抛')
  assert.deepEqual(rolesFromConfig({ roles: { get: () => [{ toolName: 'a' }] } }), [{ toolName: 'a' }], 'volatile 引用须经 .get() 解包')
})

await okAsync('config: teamCompatible 是无默认值 optional boolean；string/number 由 schema 拒绝，null 留给合并层（v0.15/T1）', async () => {
  assert.equal(CONFIG_UNAVAILABLE_REASON, undefined)
  assert.equal(ROLEGROUP_CONFIG_FIELDS.teamCompatible, 'boolean')
  const json = Config.toJSON()
  const deref = (node) => (typeof node === 'number' ? json.refs[String(node)] : node)
  const root = deref(json.uid ?? json)
  const rolesSchema = deref(root.dict.roles)
  const inner = deref(rolesSchema.inner)
  const teamSchema = deref(inner.dict.teamCompatible)
  assert.equal(teamSchema.type, 'boolean')
  assert.equal(Object.hasOwn(teamSchema.meta ?? {}, 'default'), false, '不得给 teamCompatible 配默认值')
  assert.notEqual(teamSchema.meta?.required, true, 'teamCompatible 必须 optional')
  // usageEnabled 是独立的插件级偏好；角色保存载荷仍只写 enabled/roles，不把偏好混进角色行。
  assert.deepEqual(ROLEGROUP_CONFIG_TOP_FIELDS, ['enabled', 'roles', 'usageEnabled'],
    'Config 仅新增跨端 usageEnabled 偏好，Host 角色表仍由 enabled/roles 决定')
  assert.equal(Config({}).usageEnabled.get(), false, '无保存偏好时默认关闭')
  assert.equal(Config({ usageEnabled: true }).usageEnabled.get(), true)
  assert.throws(() => Config({ usageEnabled: 'yes' }), undefined, '偏好只接受 boolean')
  assert.deepEqual(settingsSectionOf({ enabled: true, roles: [], usageEnabled: true }), { roles: [] },
    '额度偏好不得进入角色生效表')

  const legacy = { toolName: 'custom_ok', provider: 'p', model: 'm' }
  const parsedLegacyRows = Config({ roles: [legacy] }).roles.get()
  assert.equal(Object.hasOwn(parsedLegacyRows[0], 'teamCompatible'), false, '旧行不得被 schema 自动补 false')
  for (const value of [true, false]) {
    const parsedRows = Config({ roles: [{ ...legacy, teamCompatible: value }] }).roles.get()
    assert.strictEqual(parsedRows[0].teamCompatible, value)
  }
  for (const value of ['yes', 1]) {
    assert.throws(() => Config({ roles: [{ ...legacy, teamCompatible: value }] }), /teamCompatible|boolean/,
      `string/number 应在 apply 前由 schema 拒绝：${String(value)}`)
  }
  const parsedNullRows = Config({ roles: [{ ...legacy, teamCompatible: null }] }).roles.get()
  assert.equal(Object.hasOwn(parsedNullRows[0], 'teamCompatible'), true)
  assert.strictEqual(parsedNullRows[0].teamCompatible, null, '已实测的 null 穿透路径必须留给 mergeRoles 诊断')
})

// --- v0.4 settings 迁移 T3：compose 抽取 + 保存即重组装（plans/v0.4-settings-migration.md D5/T3）---
// 约定：时间相关断言一律注入假时钟（makeFakeTimers，AC-26..28 先例）——apply 经
// __setTestOverrides 同时喂给 prune 调度器与 volatile 防抖；
// 落盘/轮询沿用 waitForReport 先例（真实文件 IO，不是时间断言）。

// T3 专用 fake ctx：compose 断言面（fiber dispose 记账、systemPrompt 公告捕获）
// + v0.4 生效通道（`loader/volatile-update` 事件的注册与触发）。
// 桩 loader 与 AC-30 同款（bare import 必失败已实证；resolveToolSubagent 模块级缓存此时
// 已被 AC-30 置为桩模块，本桩是双保险）。
// --- v0.6 假宿主：agentPresets 服务 + loader 里的默认 preset 声明（plans/v0.6 §13 T3）---
// 严格复刻 registry 的五条真实语义，否则测试会变成"假绿"：
//   ① register 是 async，返回 async disposer；
//   ② 同 id 重复注册抛错；
//   ③ 激活失败**不抛**，只把 broken 写进 list() 结果（真实 registry 的坑）；
//   ④ list() 是 async；
//   ⑤ dispose 后定义从 roster 消失。
// 用工厂而非 const：makeFakeCtx（定义在本节之前）在模块求值期就会调用 makeContractLoader，
// 用 const 会撞 TDZ（Cannot access before initialization）。
function fakeBaseRows() {
  return [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: '部署默认 persona' } },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    {
      id: 'delegation',
      name: 'cordis:group',
      group: true,
      isolate: { workflowEngine: true },
      config: [
        { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } },
        {
          id: 'tool-subagent',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true },
        },
        { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'fork', toolName: 'subagent_fork' } },
        { id: 'workflow-ptc', name: '@deepseek-ai/dsh-workflow-ptc', config: { provider: 'spawn' } },
        { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow' },
      ],
    },
  ]
}

function makeBasePresetEntry(rows = fakeBaseRows(), id = 'standard') {
  return { options: { id: `preset-${id}`, name: '@deepseek-ai/dsh-agent-preset', config: { id, plugins: rows } } }
}

/**
 * 复刻 @deepseek-ai/dsh-agent-preset-registry 的可观测语义（见本节头注①–⑤）。
 * @param {{ brokenIds?: Set<string>, listGate?: Promise<void> }} [opts]
 */
function makeFakeAgentPresets({ brokenIds = new Set(), listGate, trace } = {}) {
  const calls = []
  const definitions = new Map()
  let gate = listGate
  const record = (event, id) => {
    calls.push([event, id])
    trace?.push([event, id]) // 与 makeComposeCtx 共享同一数组 → 可断跨 helper 的先后顺序
  }
  const service = {
    defaultId: 'standard',
    async register(definition) {
      record('register', definition.id)
      if (definitions.has(definition.id)) throw new Error(`Duplicate agent preset: ${definition.id}`)
      definitions.set(definition.id, {
        ...definition,
        ...(brokenIds.has(definition.id) ? { broken: '模拟的 preset 激活失败' } : {}),
      })
      return async () => { record('preset-dispose', definition.id); definitions.delete(definition.id) }
    },
    async list() {
      record('list')
      if (gate !== undefined) await gate
      return [...definitions.values()].map((record) => ({
        id: record.id,
        ...(record.broken === undefined ? {} : { broken: record.broken }),
      }))
    },
  }
  return {
    service,
    calls,
    definitions,
    /** 让后续 list() 挂起，直到返回的 release() 被调用（死锁 oracle 用）。 */
    holdList() {
      let release
      gate = new Promise((resolve) => { release = resolve })
      return () => { gate = undefined; release?.() }
    },
  }
}

/** 假 loader：提供 tool-subagent / persona 的模块解析 + 默认 preset 声明。 */
function makeContractLoader({ baseRows = fakeBaseRows(), agentPresetId = 'standard' } = {}) {
  return {
    import: async (specifier) => (
      specifier === '@deepseek-ai/dsh-tool-subagent' || specifier === '@deepseek-ai/dsh-persona' ? {} : undefined
    ),
    entries: () => [makeBasePresetEntry(baseRows, agentPresetId)],
  }
}

await okAsync('v0.6 假宿主自测：register 幂等/重复 id 抛/list 形状/dispose（plans/v0.6 §13 T3）', async () => {
  const fake = makeFakeAgentPresets({ brokenIds: new Set(['rolegroup-bad']) })
  assert.equal(fake.service.defaultId, 'standard')
  const dispose = await fake.service.register({ id: 'rolegroup-good', plugins: [] })
  assert.equal(typeof dispose, 'function', 'register 必须返回 disposer')
  assert.equal(fake.definitions.has('rolegroup-good'), true, 'register 后定义必须在 roster 里')
  assert.deepEqual(fake.definitions.get('rolegroup-good').plugins, [], 'fake registry 必须可读注册 definition.plugins')
  await assert.rejects(() => fake.service.register({ id: 'rolegroup-good', plugins: [] }), /Duplicate/)
  await fake.service.register({ id: 'rolegroup-bad', plugins: [] })
  const roster = await fake.service.list()
  assert.deepEqual(roster, [
    { id: 'rolegroup-good' },
    { id: 'rolegroup-bad', broken: '模拟的 preset 激活失败' },
  ])
  await dispose()
  assert.equal(fake.definitions.has('rolegroup-good'), false, 'dispose 后定义必须消失')
  // 失败的重复注册尝试也记账（更贴近真实：调用发生了、但抛了）
  assert.deepEqual(fake.calls.filter((c) => c[0] === 'register').map((c) => c[1]), ['rolegroup-good', 'rolegroup-good', 'rolegroup-bad'])
  assert.deepEqual(fake.calls.filter((c) => c[0] === 'preset-dispose').map((c) => c[1]), ['rolegroup-good'])
})

await okAsync('v0.6 假宿主自测：loader 默认 preset 声明可取到 rows（plans/v0.6 §13 T3）', async () => {
  const loader = makeContractLoader()
  const entries = loader.entries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].options.name, '@deepseek-ai/dsh-agent-preset')
  assert.equal(entries[0].options.config.id, 'standard')
  assert.deepEqual(entries[0].options.config.plugins.map((r) => r.id), ['persona', 'agent-instructions', 'tool-fs', 'delegation'])
  assert.deepEqual(await loader.import('@deepseek-ai/dsh-persona'), {})
  assert.deepEqual(await loader.import('@deepseek-ai/dsh-tool-subagent'), {})
  assert.equal(await loader.import('@deepseek-ai/unknown'), undefined)
})

function makeComposeCtx({
  llm,
  agentPresets = makeFakeAgentPresets().service, // v0.6 默认契约就绪；契约缺席路径显式传 null
  loader = makeContractLoader(),
  injectImpl, // v0.6：契约时序用例可注入 inject 行为（缺省 noop = 永不回调）
  trace, // v0.6：与 makeFakeAgentPresets 共享的时序记录（断言 preset/fiber 的先后顺序）
} = {}) {
  const logs = { info: [], warn: [], error: [] }
  const calls = { plugin: [], disposes: [], announcements: [], effectCleanups: [] }
  const handlers = new Map()
  const fiberIdsByRole = new Map()
  const disposedFiberIds = new Set()
  let nextFiberId = 0
  const ctx = {
    logger: { info: (m) => logs.info.push(m), warn: (m) => logs.warn.push(m), error: (m) => logs.error.push(m) },
    get: (n) => ({
      llm,
      agentPresets, // v0.6：假 registry（undefined = 契约自检不通过路径）
      loader,
    })[n],
    plugin: async (mod, cfg) => { // 桩 fiber：记录注册配置，dispose 记账（AC-12/15 断言面）
      const fiberId = `${cfg.toolName}#${++nextFiberId}`
      calls.plugin.push(cfg)
      trace?.push(['fiber-register', cfg.toolName])
      if (!fiberIdsByRole.has(cfg.toolName)) fiberIdsByRole.set(cfg.toolName, new Set())
      fiberIdsByRole.get(cfg.toolName).add(fiberId)
      return {
        dispose: async () => {
          calls.disposes.push(cfg)
          disposedFiberIds.add(fiberId)
          trace?.push(['fiber-dispose', cfg.toolName])
        },
      }
    },
    systemPrompt: { section: (opts) => { calls.announcements.push(opts.text); return () => {} } },
    on: (event, handler) => {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(handler)
    },
    effect: (fn) => { const cleanup = fn(); calls.effectCleanups.push(cleanup); return cleanup },
    inject: injectImpl ?? (() => {}), // v0.4 起不再用 settings 软接入；v0.6 用 inject 等 agentPresets
  }
  /** 触发一次 cordis volatile 配置提交（面板保存 → configEditor 写 profile patch → loader 提交）。 */
  const fireVolatile = () => { for (const handler of handlers.get('loader/volatile-update') ?? []) handler() }
  return {
    ctx,
    logs,
    calls,
    fiberIdsByRole,
    disposedFiberIds,
    fireVolatile,
    hasVolatileListener: () => (handlers.get('loader/volatile-update')?.length ?? 0) > 0,
  }
}

/**
 * 模拟 cordis 传给 apply 的条目 Config：`enabled` / `roles` 都是 volatile 引用（`.get()` 读当前值）。
 * 缺省 `enabled = true`（= 面板已接管），需要「未接管」形态时显式传 false。
 * @param {Array<object>} roles 初始 roles 数组。
 * @param {boolean} enabled 是否接管（缺省 true）。
 */
function makeEntryConfig(roles = [], enabled = true) {
  let current = { enabled, roles }
  return {
    config: {
      enabled: { get: () => current.enabled },
      roles: { get: () => (Array.isArray(current.roles) ? current.roles : []) },
    },
    setRoles: (next) => { current = { ...current, roles: next } },
    setEnabled: (next) => { current = { ...current, enabled: next } },
  }
}

// 条件轮询（waitForReport 同款风格）：上限仅作防挂死兜底，不是固定等待。
async function waitForCond(cond, label, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (!cond()) {
    if (Date.now() > deadline) throw new Error(`等待超时（${timeoutMs}ms）：${label}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

const reportPathOf = (home) => join(home, 'plugins', 'dsh-rolegroup', 'last-startup.json')
const readReportWhen = (home, cond) => waitForCond(() => {
  try {
    const report = JSON.parse(readFileSync(reportPathOf(home), 'utf8'))
    return cond(report)
  } catch { return false }
}, 'last-startup.json 满足条件')

const sortedNames = (set) => [...set].sort()
const overlap = (a, b) => [...a].filter((name) => b.has(name))

/** T1 只投影假宿主可观察状态；不读取或调用 apply 闭包里的私有 disposeRole。 */
function lifecycleProjection(fake, presets, report) {
  const undisposed = (toolName) => [...(fake.fiberIdsByRole.get(toolName) ?? [])]
    .filter((id) => !fake.disposedFiberIds.has(id))
  const liveFibers = new Set([...fake.fiberIdsByRole.keys()].filter((toolName) => undisposed(toolName).length > 0))
  const livePresets = new Set([...presets.definitions.keys()]
    .filter((id) => id.startsWith(PRESET_ID_PREFIX))
    .map((id) => id.slice(PRESET_ID_PREFIX.length)))
  const announcement = fake.calls.announcements.at(-1) ?? ''
  const announced = new Set([...announcement.matchAll(/^- `([^`]+)`/gm)].map((match) => match[1]))
  return {
    reportRegistered: new Set(report.registered.map((role) => role.toolName)),
    reportInvalid: new Set(report.invalid.map((role) => role.toolName)),
    announced,
    liveFibers,
    livePresets,
    undisposed,
  }
}

function assertLifecycleConsistent(state) {
  assert.deepEqual(sortedNames(state.liveFibers), sortedNames(state.reportRegistered), 'report.registered 必须等于存活 fiber')
  assert.deepEqual(sortedNames(state.livePresets), sortedNames(state.reportRegistered), 'report.registered 必须等于存活 preset')
  assert.deepEqual(sortedNames(state.announced), sortedNames(state.reportRegistered), 'report.registered 必须等于末次公告角色集合')
  assert.deepEqual(overlap(state.reportRegistered, state.reportInvalid), [], 'registered 与 invalid 必须按 toolName 互斥')
}

function assertRoleRemoved(state, toolName) {
  assert.equal(state.reportRegistered.has(toolName), false, `${toolName} 不得留在 registered`)
  assert.equal(state.reportInvalid.has(toolName), true, `${toolName} 必须进入 invalid`)
  assert.equal(state.liveFibers.has(toolName), false, `${toolName} 不得残留 fiber`)
  assert.equal(state.livePresets.has(toolName), false, `${toolName} 不得残留 preset`)
  assert.equal(state.announced.has(toolName), false, `${toolName} 不得留在公告`)
  assert.deepEqual(state.undisposed(toolName), [], `${toolName} 分配过的 fiber 必须全部 dispose`)
}

await okAsync('v0.15/reviewer: standard fake host 正路径分别保留 true control 与 false 旧形状', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-team-standard-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    const entry = makeEntryConfig([
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro', teamCompatible: true },
      { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen4-max', teamCompatible: false },
    ], true)
    await apply(fake.ctx, entry.config)
    const report = await waitForReport(reportPathOf(tmp))
    assert.deepEqual(report.failed, [])
    assert.ok(report.registered.some((role) => role.toolName === 'coder'))
    assert.ok(report.registered.some((role) => role.toolName === 'analyst'))

    const coderPlugins = presets.definitions.get('rolegroup-coder')?.plugins
    assert.ok(Array.isArray(coderPlugins), 'fake registry 必须能读取 coder definition.plugins')
    const delegation = coderPlugins.find((row) => row.id === DELEGATION_GROUP_ID)
    assert.ok(delegation, 'true 角色经 apply 注册后必须保留 delegation')
    assert.deepEqual(delegation.isolate, { workflowEngine: true })
    assert.equal(delegation.config.length, 1, 'true 角色的 delegation 必须恰一条 control')
    assert.equal(delegation.config[0].name, '@deepseek-ai/dsh-tool-subagent-control')
    assert.equal(delegation.config[0].config.interrupt, false)

    const analystPlugins = presets.definitions.get('rolegroup-analyst')?.plugins
    assert.ok(Array.isArray(analystPlugins), 'fake registry 必须能读取 analyst definition.plugins')
    assert.equal(analystPlugins.some((row) => row.id === DELEGATION_GROUP_ID), false,
      'false 角色经 apply 注册后仍须走 0.14 整组删除分支')
    assert.ok(fake.logs.info.some((line) => line.includes('角色 preset 基底 = standard')
      && line.includes('按 teamCompatible 处理 delegation')), JSON.stringify(fake.logs.info))
    assert.equal(fake.logs.info.some((line) => line.includes('剔除 delegation')), false,
      '基底日志不得把 true/false 一概描述为剔除 delegation')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.15/T2: minimal 缺 control 仅 opt-in 角色 failed，诊断可执行且其它角色存活', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-team-minimal-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const minimalRows = [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'minimal' } },
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    ]
    const fake = makeComposeCtx({
      agentPresets: presets.service,
      loader: makeContractLoader({ baseRows: minimalRows }),
    })
    const entry = makeEntryConfig([
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro', teamCompatible: true },
    ], true)
    await apply(fake.ctx, entry.config)
    const report = await waitForReport(reportPathOf(tmp))
    assert.deepEqual(report.failed, ['coder'], '只有显式 opt-in 且基底缺 control 的角色允许失败')
    assert.equal(report.registered.length, BUILTIN_COUNT - 1)
    assert.equal(report.registered.some((role) => role.toolName === 'coder'), false)
    assert.equal(fake.calls.plugin.some((config) => config.toolName === 'coder'), false, '不得注册半成品 fiber')
    assert.equal(presets.definitions.has('rolegroup-coder'), false, '不得留下半成品 preset')
    assert.equal(presets.definitions.size, BUILTIN_COUNT - 1, '其它角色 preset 必须保留')
    const announcement = fake.calls.announcements.at(-1) ?? ''
    assert.equal(announcement.includes('`coder`'), false, '失败角色不得进入在册/Team-compatible 列表')
    assert.equal(announcement.includes('Team-compatible'), false, '没有有效 opt-in 角色时不得追加 Team 段')
    assert.ok(fake.logs.error.some((line) => line.includes('coder')
      && line.includes('默认 preset 缺 control')
      && line.includes('关闭 teamCompatible')
      && line.includes('含 control')), `日志须给出修复路径：${JSON.stringify(fake.logs.error)}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

ok('presets: teamCompatible false/缺省逐字等于 0.14；true 仅保留直接子行 control（v0.15/T2）', () => {
  const legacyRows = [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: PRESET_ROLE.persona } },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
  ]
  for (const value of [undefined, false]) {
    const role = { ...PRESET_ROLE, ...(value === undefined ? {} : { teamCompatible: value }) }
    assert.deepEqual(buildRolePresetRows(fakeBaseRows(), role), legacyRows,
      `teamCompatible=${String(value)} 必须逐字走 0.14 分支`)
  }

  for (const originalInterrupt of [true, undefined]) {
    const baseRows = fakeBaseRows()
    const expr = new FakeJsExpr('process.platform === "win32"')
    baseRows[2].disabled = expr
    const delegation = baseRows.find((row) => row.id === DELEGATION_GROUP_ID)
    const control = delegation.config.find((row) => row.name === '@deepseek-ai/dsh-tool-subagent-control')
    control.id = 'control-with-custom-id'
    control.disabled = false
    control.config = {
      ...(originalInterrupt === undefined ? {} : { interrupt: originalInterrupt }),
      customOption: 'keep',
      nested: { keep: true },
    }
    // id 伪装成 control、包名却是 spawn：实现若按 id 猜测就会保留错行。
    delegation.config.find((row) => row.config?.toolName === 'subagent').id = 'tool-subagent-control'
    const before = cloneEntryList(baseRows)
    const rows = buildRolePresetRows(baseRows, { ...PRESET_ROLE, teamCompatible: true })
    assert.deepEqual(rows.map((row) => row.id), ['persona', 'agent-instructions', 'tool-fs', 'delegation'])
    assert.equal(rows[0].config.prefix, PRESET_ROLE.persona)
    assert.equal(rows[2].disabled, expr, 'true 分支同样必须按引用保留 JsExpr')
    assert.deepEqual(rows[3].isolate, { workflowEngine: true }, 'T0 修订结论：逐字保留 isolate.workflowEngine')
    assert.equal(rows[3].config.length, 1, 'delegation 内必须恰一条 control')
    assert.deepEqual(rows[3].config[0], {
      id: 'control-with-custom-id',
      name: '@deepseek-ai/dsh-tool-subagent-control',
      disabled: false,
      config: { interrupt: false, customOption: 'keep', nested: { keep: true } },
    })
    const serialized = JSON.stringify(rows)
    for (const forbidden of ['tool-subagent-fork', 'workflow-ptc', 'tool-workflow', 'team_task_', 'subagent:identity']) {
      assert.equal(serialized.includes(forbidden), false, `不得保留/新增 ${forbidden}`)
    }
    assert.equal(rows.some((row) => row.name === '@deepseek-ai/dsh-tool-subagent'
      || row.name === '@deepseek-ai/dsh-workflow-ptc' || row.name === '@deepseek-ai/dsh-tool-workflow'), false)
    assert.deepEqual(baseRows, before, '输入 baseRows 不得被修改')
  }
})

ok('presets: teamCompatible 基底无 control 时抛 actionable 错误，不自动补行（v0.15/T2）', () => {
  const minimal = [
    { id: 'persona', name: PERSONA_PLUGIN, config: { prefix: 'minimal' } },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
  ]
  assert.throws(() => buildRolePresetRows(minimal, { ...PRESET_ROLE, teamCompatible: true }), (error) => {
    assert.ok(error.message.includes('默认 preset 缺 control'), error.message)
    assert.ok(error.message.includes('关闭 teamCompatible'), error.message)
    assert.ok(error.message.includes('含 control'), error.message)
    return true
  })
  assert.deepEqual(buildRolePresetRows(minimal, PRESET_ROLE), [
    { id: 'persona', name: PERSONA_PLUGIN, config: { prefix: PRESET_ROLE.persona } },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
  ], '同一 minimal 基底在缺省分支仍走 0.14，不受影响')
})

const noTeamUsage = '使用约定：角色工具仅主会话可用，每次调用创建新的专家子会话（不可再嵌套委派），所有角色子会话在任务完成后均可由父会话用 send_message 续作；委派会立即返回 subagent 名称，任务完成时你会收到完成通知（不要轮询等待）。'
const teamUsage = '使用约定：角色工具仅主会话可用，每次角色工具调用创建新专家子会话（不可再派生子会话）；所有角色子会话在任务完成后均可由父会话用 send_message 续作，Team-compatible 仅表示该子会话保留 control 工具、可主动联系其它会话。委派会立即返回 subagent 名称，任务完成时你会收到完成通知（不要轮询等待）。'

function announcementWithoutTeamForTest(roles) {
  return [
    `本机已安装 dsh-rolegroup 插件（角色化委派层）：${fallbackClaim}按任务性质选用——`,
    ...roles.map((r) => `- \`${r.toolName}\`（${r.provider}/${r.model}）：${r.summary}`),
    noTeamUsage,
    '委派时 `description` 会作为子任务标题显示在页面上；请写成「任务摘要 · provider/model」，例如「登录校验实现 · kimi-coding/k3.1-pro」，方便一眼看出用了哪个模型。',
    '委派前先确认交付边界、写所有权、验收方法和角色收益；没有明确收益就不派。主会话负责执行批次、依赖、集成、最终 diff 与止损；规格或计划中的 checkbox 不等于委派次数。',
    '同一实现需要追加工作时优先用 send_message 续作同一角色；共享文件保持单写者；reviewer 在冻结的集成或高风险检查点介入。重复失败、传输异常或连续无新证据时停止，不自动重试；主会话读取现状后接管。用户质疑范围或耗时后不得再启动新子任务。',
    '把任务简报写完整：背景、目标、约束、验收、已知事实（文件:行号）、待核验命题；角色不继承父会话的对话历史或已加载的技能正文，项目指令与技能目录由角色 preset 按子会话 cwd 重新组合，简报仍须自包含；未分类的轻量任务用 `fallback`。',
    `不要预设结论分布（不要写「应该全真/应该有问题」），引用逐字。${evidenceRule}`,
    '子任务结论是输入，不是裁决：抽查引用。代码定位/事实取证用 scout；带验收标准的收口核对用 reviewer；设计判断用 analyst。',
    '实现任务：代码/测试已有结构化计划或规格、实现单元可独立交付且确有模型收益时才用 coder（路径随简报给出）；小改、同文件连续迭代或需要持续协调的实现由主会话直接做。确需规划时，未形成计划的可先派 planner。文档回填、报告、spec 维护也走 coder；纯文档任务以简报为规格，不要求独立计划文件，简报必须给目标文件、事实来源与风格要求，不得先改派 planner。',
    '角色↔模型搭配由 dsh-rolegroup 配置管理，改配置无需改工作流。',
  ].join('\n')
}

ok('roleAnnouncement: 无 Team / 有 Team 均说明 send_message 续作与 control 边界（v0.15/T2 修订）', () => {
  const falseRoles = mergeRoles({ roles: {
    analyst: { teamCompatible: false },
    coder: { teamCompatible: false },
  } }).roles
  const falseText = roleAnnouncement(falseRoles)
  assert.ok(falseText.includes('send_message'), `无 Team 时公告也须说明 send_message 续作：${falseText}`)
  assert.equal(falseText, announcementWithoutTeamForTest(falseRoles))

  const roles = mergeRoles({ roles: {
    analyst: { teamCompatible: false },
    coder: { teamCompatible: true },
  } }).roles
  const text = roleAnnouncement(roles)
  const lines = text.split('\n')
  const coderLine = lines.find((line) => line.startsWith('- `coder`'))
  const analystLine = lines.find((line) => line.startsWith('- `analyst`'))
  assert.ok(coderLine.includes('Team-compatible'), coderLine)
  assert.equal(analystLine.includes('Team-compatible'), false, analystLine)
  assert.equal(lines.filter((line) => line.startsWith('- `') && line.includes('Team-compatible')).length, 1,
    '只有最终有效列表里的显式 true 角色可加标记')
  assert.equal(lines.find((line) => line.startsWith('使用约定：')), teamUsage,
    '含 Team 时须逐字说明：所有角色均可续作，Team-compatible 只保留 control 工具')
  for (const needle of [
    '根会话 Team mode',
    'team_task_*',
    'send_message',
    '不得借 send_message 要求其它会话绕过写入约束',
    '目标会话自身权限与用户授权',
    '会话 permission preset 是硬边界',
    'lead 抽查',
    'maxDepth:1 不变',
  ]) {
    assert.ok(text.includes(needle), `公告缺少「${needle}」：${text}`)
  }
  const depthLine = lines.find((line) => line.startsWith('再委派边界不变：'))
  assert.ok(depthLine?.includes('不可再嵌套委派') && depthLine.includes('maxDepth:1 不变'),
    `不可再嵌套边界必须留在专门段：${text}`)
  assert.equal(text.includes('每次角色工具调用创建新专家子会话（不可再嵌套委派）'), false,
    'usage 必须使用「不可再派生子会话」，不得保留旧括号')
  for (const obsolete of ['均为一次性委派（不可再嵌套委派）', '该子会话可经消息继续协作']) {
    assert.equal(text.includes(obsolete), false, `公告不得残留误导续作边界的旧文案「${obsolete}」：${text}`)
  }
})

await okAsync('compose 重构等价性：启动快照字段形状与 registered 内容锁定（v0.4/AC-13 起点）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-equiv-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const fake = makeComposeCtx() // 不传条目 Config → settings 未接管形态，行为须与 v0.1 逐字一致
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '启动路径必须立即注册全部内置角色（不等 settings/prune）')
    assert.deepEqual(Object.keys(report).sort(),
      ['configError', 'configMtimeMs', 'configSource', 'failed', 'invalid', 'problems', 'registered', 'time'],
      '快照字段集合必须与重构前逐字一致（锁死重构未改变产物）')
    assert.equal(report.configSource, null)
    assert.equal(report.configError, null)
    assert.equal(report.configMtimeMs, null)
    assert.ok(typeof report.time === 'string')
    assert.equal(report.registered.length, BUILTIN_COUNT)
    assert.deepEqual(report.registered.map((r) => r.toolName), Object.keys(DEFAULT_ROLES))
    // v0.5：registered[] 不再带 readonly（红线 3 的显式例外，见 lib/index.js writeReport）
    assert.deepEqual(report.registered[0], { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen4-max' })
    for (const entry of report.registered) assert.deepEqual(Object.keys(entry).sort(), ['model', 'provider', 'toolName'])
    assert.deepEqual(report.failed, [])
    assert.deepEqual(report.invalid, [])
    assert.deepEqual(report.problems, [])
    console.log(`    快照字段: ${JSON.stringify(Object.keys(report))}`)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})


await okAsync('compose settings **启动**接管路径：残留 readonly 必须给出迁移提示（收口审查 B-1 回归）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-legacy-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    // settings 接管，且表里带一个 v0.5 已移除的 readonly 字段。
    // 关键：sectionToFileConfig 是白名单投影，会在 mergeRoles 之前丢掉 readonly——
    // 故提示必须在投影**之前**单独收集，否则用户 profile patch 里的残留字段被静默忽略。
    const fake = makeComposeCtx()
    __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
    await apply(fake.ctx, makeEntryConfig([
      { toolName: 'scout', provider: 'deepseek-official', model: 'deepseek-flash', readonly: true },
    ], true).config)
    __setTestOverrides(undefined)
    const report = await waitForReport(reportPathOf(tmp))
    assert.equal(report.problems.length, 1, JSON.stringify(report.problems))
    assert.ok(report.problems[0].includes('readonly') && report.problems[0].includes('permission preset'), report.problems[0])
    // 角色本身照常注册（只提示不拒收）
    assert.ok(fake.calls.plugin.some((c) => c.toolName === 'scout'))
    // 提示也必须真的出现在日志里（lib/index.js 对 problems 走 log.error）
    assert.ok(fake.logs.error.some((m) => m.includes('readonly')), JSON.stringify(fake.logs.error))
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose volatile 热更新路径：残留 readonly 也必须给出迁移提示并落报告（收口审查 v0.5 复审 ①.1 回归）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-legacy-hot-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const entry = makeEntryConfig([], true) // 启动即接管，且初始表干净
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    f.advance(3000)
    const startup = await waitForReport(reportPathOf(tmp))
    assert.deepEqual(startup.problems, [], '启动时表干净 → 无问题')
    // 面板保存一张**带残留 readonly** 的表 → volatile 热更新
    entry.setRoles([{ toolName: 'scout', provider: 'deepseek-official', model: 'deepseek-flash', readonly: true }])
    fake.fireVolatile()
    f.advance(300)
    await waitForCond(() => fake.logs.error.some((m) => m.includes('readonly')), '热更新路径必须报出遗留字段')
    // 关键：这条提示必须**落进报告**（不只进日志），否则 doctor 看不到
    await readReportWhen(tmp, (r) => Array.isArray(r.problems) && r.problems.length > 0)
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.equal(report.problems.length, 1, JSON.stringify(report.problems))
    assert.ok(report.problems[0].includes('readonly') && report.problems[0].includes('permission preset'), report.problems[0])
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose volatile：仅 readonly true/null 变化各处理一次，重复同值不重组装（0.18 审计）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-readonly-only-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const base = rolesToSection(mergeRoles(undefined).roles)
  const entry = makeEntryConfig(base.roles, true)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    f.advance(3000)
    await waitForReport(reportPathOf(tmp))
    const withReadonly = (value) => base.roles.map((row) => row.toolName === 'coder' ? { ...row, readonly: value } : row)

    entry.setRoles(withReadonly(true)); fake.fireVolatile(); f.advance(300)
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '仅 readonly:true 变化触发一次重组装')
    fake.fireVolatile(); f.advance(1000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT * 2, '重复 readonly:true 不得重复处理')

    entry.setRoles(base.roles); fake.fireVolatile(); f.advance(300)
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 3, '移除 readonly 后回到干净表')
    entry.setRoles(withReadonly(null)); fake.fireVolatile(); f.advance(300)
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 4, '仅 readonly:null 变化触发一次重组装')
    await readReportWhen(tmp, (report) => report.problems?.length === 1 && fake.calls.plugin.length === BUILTIN_COUNT * 4)
    fake.fireVolatile(); f.advance(1000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT * 4, '重复 readonly:null 不得重复处理')
    assert.equal(fake.logs.error.filter((message) => message.includes('readonly')).length, 2, 'true 与 null 各产生一次迁移提示')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose volatile 触发重组装：旧 fiber 全 dispose、按新表重注册、公告与报告含新模型与 settings 标注（v0.4/AC-9）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-recompose-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers() // prune 3000ms 与 volatile 300ms 全部走假时钟，零真实等待
  const entry = makeEntryConfig([], false) // 初始未接管（enabled=false）→ 生效表 = 文件表
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    assert.ok(fake.hasVolatileListener(), 'v0.4 必须订阅 loader/volatile-update（取代已移除的 SettingsScope.watch）')
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '启动路径立即注册全部内置角色（文件表）')
    f.advance(3000) // 终验跑完（首次校验）
    await waitForReport(reportPathOf(tmp))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '终验不得重复注册')
    assert.ok(!JSON.parse(readFileSync(reportPathOf(tmp), 'utf8')).configSource?.includes?.('settings'), '未接管时 configSource 不得标 settings')
    // 面板保存一张把 coder.model 改掉的表 → cordis 提交 volatile
    const base = rolesToSection(mergeRoles(undefined).roles)
    const changed = { roles: base.roles.map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-recomposed' } : r)) }
    entry.setEnabled(true); entry.setRoles(changed.roles) // 面板保存 = enabled + roles 一起写
    fake.fireVolatile()
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, 'volatile 防抖窗（300ms）内不得立即重组装')
    f.advance(300) // 满防抖 → onTable → recompose
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '重组装后第二轮全量注册（N+N）')
    assert.equal(fake.calls.disposes.length, BUILTIN_COUNT, '旧 fiber 必须全部 dispose')
    const coderCfg = fake.calls.plugin.filter((c) => c.toolName === 'coder').at(-1)
    assert.equal(coderCfg.agentOptions.model, 'k3-recomposed', '第二轮 coder 必须按新表注册')
    const lastAnnouncement = fake.calls.announcements.at(-1)
    assert.ok(lastAnnouncement.includes('kimi-coding/k3-recomposed'), `公告文本须含新模型：${lastAnnouncement}`)
    await readReportWhen(tmp, (r) => typeof r.configSource === 'string' && r.configSource.includes('settings'))
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.ok(report.configSource.includes('settings'), report.configSource)
    assert.ok(report.configSource.includes('rolegroup'), report.configSource)
    assert.equal(report.registered.find((r) => r.toolName === 'coder').model, 'k3-recomposed')
    console.log(`    recompose 后 configSource: ${report.configSource}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose pruned 闸门：终验前表变更只置 pending 不重组装，prune 完成后补做一次（v0.4/AC-10）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-gate-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers() // prune 永不触发除非 advance → pruned 恒 false，全程可控
  const entry = makeEntryConfig([], false)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    const pending = rolesToSection(mergeRoles(undefined).roles).roles
      .map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-pending' } : r))
    entry.setEnabled(true); entry.setRoles(pending) // 面板保存（终验尚未完成）
    fake.fireVolatile()
    f.advance(300) // volatile 防抖满 → onTable；但 pruned===false → 只许记账
    // 全部定时器在假时钟上；若闸门失效（pruned===false 也重组装），其微任务链在
    // setImmediate 排空后必然已推进到 ctx.plugin——这是确定性检测，不是真实等待
    await new Promise((r) => setImmediate(r))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, 'pruned===false 期间表变更只许置 pendingTable，不得重组装')
    assert.equal(fake.calls.disposes.length, 0, 'pruned===false 期间不得 dispose 任何 fiber')
    f.advance(3000) // 终验跑完 → 须补做一次 recompose
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, 'prune 完成后补做的 recompose（N+N）')
    assert.equal(fake.calls.disposes.length, BUILTIN_COUNT)
    await readReportWhen(tmp, (r) => typeof r.configSource === 'string' && r.configSource.includes('settings'))
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.equal(report.registered.find((r) => r.toolName === 'coder').model, 'k3-pending', '补做的 recompose 必须按 pending 表注册')
    console.log(`    闸门补做后 configSource: ${report.configSource}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose pruned 闸门：终验进行中到达的表变更只记账，不与 finalize 并发（2026-12-04）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-inflight-gate-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const entry = makeEntryConfig([], false)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const modelsByProvider = {
    'qwen-token-plan-cn': ['qwen4-max', 'qwen3.8-flash'],
    'kimi-coding': ['k3.1-pro', 'k3.2-flash'],
    'deepseek-official': ['deepseek-flash', 'deepseek-v4-pro'],
    'deepseek-account': ['deepseek-flash'],
  }
  const llm = {
    listProviders: () => Object.keys(modelsByProvider).map((id) => ({ id })),
    listModels: async (providerId) => { await gate; return modelsByProvider[providerId] },
  }
  try {
    const fake = makeComposeCtx({ llm })
    await apply(fake.ctx, entry.config)
    f.advance(3000) // prune 开始，finalize 的 validateRoutes 卡在 listModels
    await new Promise((r) => setImmediate(r))
    const pending = rolesToSection(mergeRoles(undefined).roles).roles
      .map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-during-finalize' } : r))
    entry.setEnabled(true); entry.setRoles(pending)
    fake.fireVolatile()
    f.advance(300) // 防抖满 → onTable；终验尚未结束，只许记账
    await new Promise((r) => setImmediate(r))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '终验期间表变更不得触发重组装')
    assert.equal(fake.calls.disposes.length, 0, '终验期间不得 dispose 任何 fiber')
    release()
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '终验后补做的 recompose', 4000)
    assert.equal(fake.calls.disposes.length, BUILTIN_COUNT)
    await readReportWhen(tmp, (r) => typeof r.configSource === 'string' && r.configSource.includes('settings'))
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.equal(report.registered.find((r) => r.toolName === 'coder').model, 'k3-during-finalize',
      '终验期间的变更必须在终验后补做')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('volatile: 300ms 防抖 + sameSection 短路——同值连发 0 次、异值连发恰好 1 次尾随（v0.4/AC-9）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-debounce-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const base = rolesToSection(mergeRoles(undefined).roles)
  const entry = makeEntryConfig(base.roles, true)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    f.advance(3000) // 先让 pruned===true，把防抖语义与 pruned 闸门隔离开
    await waitForReport(reportPathOf(tmp))
    const v1 = { roles: base.roles.map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-v1' } : r)) }
    const v2 = { roles: base.roles.map((r) => (r.toolName === 'coder' ? { ...r, model: 'k3-v2' } : r)) }
    // ① 同值同来源连发 3 次 → 短路，0 次重组装
    entry.setEnabled(true); entry.setRoles(base.roles)
    fake.fireVolatile(); fake.fireVolatile(); fake.fireVolatile()
    f.advance(1000)
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '同值连发必须被 sameSection 短路（0 次重组装触发）')
    // ② 异值连发（v1 → v2 → v1）→ 防抖后恰好 1 次尾随执行，值为最后一发
    entry.setRoles(v1.roles); fake.fireVolatile(); f.advance(100)
    entry.setRoles(v2.roles); fake.fireVolatile(); f.advance(100)
    entry.setRoles(v1.roles); fake.fireVolatile()
    f.advance(299)
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT, '防抖窗未满（299ms）不得重组装')
    f.advance(1) // 满 300ms
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '异值连发必须恰好 1 次尾随执行')
    f.advance(1000)
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT * 2, '尾随之后不得重复重组装')
    const coderCfg = fake.calls.plugin.filter((c) => c.toolName === 'coder').at(-1)
    assert.equal(coderCfg.agentOptions.model, 'k3-v1', '尾随执行的值必须是最后一发')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('volatile: 相同表从内置切 settings 仍更新 configSource，同表同来源才短路（0.18 审计）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-source-only-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const base = rolesToSection(mergeRoles(undefined).roles)
  const entry = makeEntryConfig(base.roles, false)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx()
    await apply(fake.ctx, entry.config)
    f.advance(3000)
    await waitForReport(reportPathOf(tmp))
    entry.setEnabled(true); fake.fireVolatile(); f.advance(300)
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '仅来源变化也必须重组装')
    await readReportWhen(tmp, (report) => report.configSource?.includes('settings'))
    fake.fireVolatile(); f.advance(1000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(fake.calls.plugin.length, BUILTIN_COUNT * 2, '相同表与相同来源不得重复重组装')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

ok('volatile: onTable 与 composing 尾随共享同表同来源判断（0.18 审计）', () => {
  const src = readFileSync(fileURLToPath(new URL('../lib/index.js', import.meta.url)), 'utf8')
  assert.ok(src.includes('const isCurrentTable = (section, configSource) => sameSection(section, currentSection)\n    && configSource === currentConfigSource'))
  assert.ok(src.includes('if (isCurrentTable(section, configSource)) return'))
  assert.ok(src.includes('if (next !== undefined && !isCurrentTable(next.section, next.configSource)) await recompose(next.section, next.configSource)'),
    'pending 尾随不得退回只比较 section')
})

await okAsync('compose 干净环境（无第三方凭据、模型列表为空）→ 7 角色全在册、5 个降级到 deepseek-account（v0.11.4/AC-1）', async () => {
  // 真机实测（隔离 DSH_HOME + 无任何密钥）暴露过：链上「模型不在广告列表」比主路由严格，
  // 导致整条链不可用、多个角色被剪枝。当前内置表把「7/7 + 5 degraded」锁成离线回归。
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-clean-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const fake = makeComposeCtx({
      loader: makeContractLoader(),
      llm: {
        listProviders: () => [{ id: 'deepseek-account' }, { id: 'deepseek-official' }],
        listModels: async () => [], // 无凭据：模型列表为空
      },
    })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(report.registered.length, BUILTIN_COUNT, '干净环境也必须 7 个角色全在册')
    assert.deepEqual(report.invalid, [], '不得再因为模型列表为空而剪枝角色')
    const degraded = report.registered.filter((r) => r.degraded === true)
    assert.equal(degraded.length, 5, `应有 5 个角色降级（qwen/kimi 系），实际 ${degraded.length}`)
    for (const role of degraded) {
      assert.equal(role.provider, 'deepseek-account', `${role.toolName} 应降级到账号 provider`)
      assert.equal(role.model, 'deepseek-flash')
      assert.ok(typeof role.primary === 'string' && role.primary.length > 0, `${role.toolName} 必须记下原主路由`)
    }
    assert.deepEqual(
      report.registered.filter((r) => r.degraded !== true).map((r) => r.toolName).sort(),
      ['fallback', 'scout'],
      '主路由就是 deepseek-official 的两个角色不算降级',
    )
    const announcement = fake.calls.announcements.at(-1) ?? ''
    assert.ok(announcement.includes('`coder`（deepseek-account/deepseek-flash）'),
      `末次公告必须展示 coder 的实际备用路由：${announcement}`)
    const degradedLine = announcement.split('\n').find((line) => line.includes('已改用备用档'))
    assert.ok(degradedLine?.includes('coder'), `降级条目必须点名 coder：${announcement}`)
    assert.equal(announcement.includes('`coder`（kimi-coding/k3.1-pro）'), false,
      `降级后的末次公告不得继续展示 coder 主路由：${announcement}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose 未广告模型：显式 coder 无备用链时仍在册，但末次公告必须提示预检风险', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-unadvertised-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const fake = makeComposeCtx({
      loader: makeContractLoader(),
      llm: {
        listProviders: () => [{ id: 'kimi-coding' }],
        listModels: async () => [],
      },
    })
    // 显式写 coder 且不写 fallbackModels：不得继承内置链，用于隔离 model-unadvertised 分支。
    // planner 与 coder 共用 kimi-coding；把它显式指向未注册 provider，避免它也成为未广告角色。
    const entry = makeEntryConfig([
      { toolName: 'planner', provider: 'missing-provider', model: 'k3.1-pro' },
      { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro' },
    ], true)
    await apply(fake.ctx, entry.config)
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.deepEqual(report.registered.map((r) => r.toolName), ['coder'], '未广告模型仍应注册，其它 provider 缺席角色被剪枝')
    const announcement = fake.calls.announcements.at(-1) ?? ''
    assert.ok(announcement.includes('模型未在广告列表：coder'),
      `末次公告必须提示 coder 的委派预检风险：${announcement}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('T2：降级与模型未广告预警并存，风险使用实际备用路由', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-degraded-unadvertised-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const fake = makeComposeCtx({
      loader: makeContractLoader(),
      llm: {
        listProviders: () => [{ id: 'deepseek-official' }],
        listModels: async () => [],
      },
    })
    const entry = makeEntryConfig([{
      toolName: 'degraded_unadvertised',
      provider: 'test-primary',
      model: 'main',
      fallbackModels: ['deepseek-official/deepseek-flash'],
      summary: '验证降级与未广告同时公告',
    }], true)
    await apply(fake.ctx, entry.config)
    const report = await waitForReport(reportPathOf(tmp), 8000)
    const actual = 'deepseek-official/deepseek-flash'
    const primary = 'test-primary/main'
    const text = fake.calls.announcements.at(-1) ?? ''
    const degradedLine = text.split('\n').find((line) => line.includes('已改用备用档'))
    const riskLine = text.split('\n').find((line) => line.includes('模型未在广告列表'))
    assert.ok(degradedLine?.includes('degraded_unadvertised'), text)
    assert.ok(riskLine?.includes(`degraded_unadvertised（${actual}）`), text)
    assert.ok(!riskLine.includes(primary), text)
    const routeWarning = fake.logs.warn.find((line) => line.includes('degraded_unadvertised') && line.includes('不在'))
    assert.ok(routeWarning?.includes(actual), JSON.stringify(fake.logs.warn))
    assert.ok(!routeWarning.includes(primary), routeWarning)
    assert.ok(report.registered.some((role) => role.toolName === 'degraded_unadvertised'))
    assert.equal(report.invalid.some((role) => role.toolName === 'degraded_unadvertised'), false)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('compose recompose 的角色校验：新表中未注册 provider 的角色被 dispose 且进报告 invalid[]（v0.4/AC-12）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t2-invalid-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const f = makeFakeTimers()
  const builtinRoles = mergeRoles(undefined).roles
  const fakeLlm = { // 内置表全部 provider 已注册 → 启动终验零剪枝；ghost-provider 不在册
    listProviders: () => [...new Set(builtinRoles.map((r) => r.provider))].map((id) => ({ id })),
    listModels: async (p) => builtinRoles.filter((r) => r.provider === p).map((r) => ({ id: r.model })),
  }
  const entry = makeEntryConfig([], false)
  __setTestOverrides({ debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: f.setTimeoutFn, clearTimeoutFn: f.clearTimeoutFn, watchDebounceMs: 300 })
  try {
    const fake = makeComposeCtx({ llm: fakeLlm })
    await apply(fake.ctx, entry.config)
    f.advance(3000) // 终验：全部 provider 在册 → 无剪枝
    const startup = await waitForReport(reportPathOf(tmp))
    assert.deepEqual(startup.invalid, [], '启动终验不得剪枝（全部 provider 已注册）')
    const base = rolesToSection(builtinRoles)
    // 显式配置**不带链**（模拟 jsonc/旧面板）→ 决策 1「显式配置不自动降级」→ 该角色应被剪枝。
    // （携带链的情形由下一条 A-chain 用例覆盖：会降级而不是剪枝。）
    const ghost = base.roles.map((r) => {
      if (r.toolName !== 'reviewer') return r
      const { fallbackModels: _dropped, ...rest } = { ...r, provider: 'ghost-provider' }
      return rest
    })
    entry.setEnabled(true); entry.setRoles(ghost) // 面板保存一张把 reviewer.provider 改成未注册值的表
    fake.fireVolatile()
    f.advance(300) // 防抖满 → recompose
    await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * 2, '重组装第二轮注册')
    await readReportWhen(tmp, (r) => typeof r.configSource === 'string' && r.configSource.includes('settings'))
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.equal(report.invalid.length, 1, JSON.stringify(report.invalid))
    assert.equal(report.invalid[0].toolName, 'reviewer')
    assert.ok(report.invalid[0].reason.includes('ghost-provider'), report.invalid[0].reason)
    // 剪枝原因不得再让用户去改 rolegroup.jsonc（v0.11 起它不生效），必须指向面板
    assert.equal(report.invalid[0].reason.includes('rolegroup.jsonc'), false,
      `剪枝原因不得再指向已废弃的配置文件：${report.invalid[0].reason}`)
    assert.ok(report.invalid[0].reason.includes('设置'), '剪枝原因必须指向设置面板')
    assert.equal(report.registered.length, BUILTIN_COUNT - 1, 'reviewer 被剪枝后剩 内置角色数 - 1 在册')
    assert.ok(!report.registered.some((r) => r.toolName === 'reviewer'))
    // 记账正确性：内置角色数条旧 fiber + reviewer 在重组装中新建又判 invalid 的 1 条 = N+1 次 dispose
    assert.equal(fake.calls.disposes.length, BUILTIN_COUNT + 1, JSON.stringify(fake.calls.disposes.map((c) => c.toolName)))
    assert.equal(fake.calls.disposes.filter((c) => c.toolName === 'reviewer').length, 2, 'reviewer 新旧两条 fiber 均须 dispose')
    assert.ok(!fake.calls.announcements.at(-1).includes('`reviewer`'), '末次公告不得再含被剪枝的 reviewer')
    console.log(`    invalid[0]: ${JSON.stringify(report.invalid[0])}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- v0.6 T4：agentPresets 契约自检——服务缺席必须 fail-loud 但不抛 ---
await okAsync('v0.6 契约自检：无 agentPresets 服务 → warn + 角色全 failed + 报告仍写出（v0.6/A12/A17）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-contract-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5, presetsReadyTimeoutMs: 20 })
  try {
    // 注意用 null（不是 undefined）：makeComposeCtx 的参数默认值只在 undefined 时生效，
    // 传 null 才能表达「服务缺席」。服务缺席用 inject 通道回传（不用超时路径：超时定时器是
    // unref 的，测试进程没有其它句柄时会直接退出，生产宿主则不存在该问题）。
    const fake = makeComposeCtx({
      agentPresets: null,
      loader: makeContractLoader(),
      injectImpl: (deps, cb) => { setTimeout(() => cb({ agentPresets: undefined }), 5) },
    })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5, presetsReadyTimeoutMs: 20 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(fake.calls.plugin.length, 0, '无 agentPresets 服务时不得注册任何角色')
    assert.deepEqual(report.registered, [], 'registered 必须为空')
    assert.deepEqual(report.failed, Object.keys(DEFAULT_ROLES), '角色必须全部进 failed[]（fail-loud，不静默）')
    assert.ok(
      fake.logs.warn.includes('dsh-rolegroup: agentPresets 服务缺席或超时；角色不注册，其余功能降级'),
      `必须精确报告 agentPresets 服务缺席或超时，实为：${JSON.stringify(fake.logs.warn)}`,
    )
    assert.equal(fake.logs.warn.some((m) => m.includes('0.2.1')), false,
      `运行期诊断不得再把真实故障归因到旧版本：${JSON.stringify(fake.logs.warn)}`)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- v0.6 T5：注册链（preset→fiber）、原子回滚、early effect 回收、重载幂等 ---
await okAsync('v0.6 注册链：预设先于 fiber 注册、cfg 携带正确 presetId（v0.6/A3/A4）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-register-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const trace = []
    const presets = makeFakeAgentPresets({ trace })
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader(), trace })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(report.registered.length, BUILTIN_COUNT)
    // ① 顺序：每个角色都必须「先 register preset，再 ctx.plugin」
    const events = trace.filter((e) => e[0] === 'register' || e[0] === 'fiber-register')
    assert.deepEqual(events.map((e) => e[0]), Array.from({ length: BUILTIN_COUNT }, () => ['register', 'fiber-register']).flat())
    // ② preset id 按生效表顺序，一角色一个
    assert.deepEqual(
      trace.filter((e) => e[0] === 'register').map((e) => e[1]),
      Object.keys(DEFAULT_ROLES).map((n) => `rolegroup-${n}`),
    )
    // ③ cfg 里 presetId 成对且正确
    for (const cfg of fake.calls.plugin) {
      assert.equal(cfg.agentPreset, `rolegroup-${cfg.toolName}`)
      assert.deepEqual(cfg.allowedAgentPresets, [`rolegroup-${cfg.toolName}`])
    }
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 原子回滚：fiber 注册抛 → 该 preset 被 dispose，其余角色不受影响（v0.6/A5）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-rollback-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    const realPlugin = fake.ctx.plugin
    let thrown = false
    fake.ctx.plugin = async (mod, cfg) => {
      if (cfg.toolName === 'planner' && !thrown) { thrown = true; throw new Error('模拟 fiber 失败') }
      return realPlugin(mod, cfg)
    }
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.deepEqual(report.failed, ['planner'])
    assert.equal(report.registered.length, BUILTIN_COUNT - 1)
    assert.deepEqual(
      presets.calls.filter((c) => c[0] === 'preset-dispose').map((c) => c[1]),
      ['rolegroup-planner'],
      '失败角色的 preset 必须被回滚回收',
    )
    assert.equal(presets.definitions.has('rolegroup-planner'), false)
    assert.equal(presets.definitions.size, BUILTIN_COUNT - 1, '其余 preset 仍在')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 回收顺序：重组装时先 fiber 后 preset，一一对应（v0.6/A8）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-recycle-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const timers = makeFakeTimers()
  __setTestOverrides({
    debounceMs: 3000, maxWaitMs: 10000,
    setTimeoutFn: timers.setTimeoutFn, clearTimeoutFn: timers.clearTimeoutFn, watchDebounceMs: 300,
  })
  try {
    const trace = []
    const presets = makeFakeAgentPresets({ trace })
    const entry = makeEntryConfig([], false)
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader(), trace })
    await apply(fake.ctx, entry.config)
    timers.advance(3000)
    await waitForReport(reportPathOf(tmp), 8000)
    // 触发重组装（面板保存 → volatile → recompose）
    entry.setEnabled(true)
    entry.setRoles([{ toolName: 'coder', provider: 'kimi-coding', model: 'k3' }])
    fake.fireVolatile()
    timers.advance(300)
    // mergeRoles 恒以内置表为底：面板新增一行也只覆盖，生效表仍是全部内置角色 → 重组装是 N→N
    await waitForCond(() => presets.calls.filter((c) => c[0] === 'register').length === BUILTIN_COUNT * 2, '重组装完成（N+N）', 8000)
    const idxOf = (event, id) => trace.findIndex((e) => e[0] === event && e[1] === id)
    for (const name of Object.keys(DEFAULT_ROLES)) {
      const fiberIdx = idxOf('fiber-dispose', name)
      const presetIdx = idxOf('preset-dispose', `rolegroup-${name}`)
      assert.ok(fiberIdx >= 0, `${name} 的 fiber 必须被 dispose`)
      assert.ok(presetIdx >= 0, `${name} 的 preset 必须被 dispose`)
      assert.ok(fiberIdx < presetIdx, `${name} 必须先 fiber 后 preset（实际 ${fiberIdx} vs ${presetIdx}）`)
    }
    // A18（泄漏检测）：重组装后 registry 里必须恰是当前角色集的 preset，无残留旧定义
    assert.deepEqual(
      [...presets.definitions.keys()].sort(),
      Object.keys(DEFAULT_ROLES).map((n) => `rolegroup-${n}`).sort(),
    )
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 early effect：apply 开头注册回收 effect，清理时 dispose 全部 fiber+preset（v0.6/A10）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-teardown-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(presets.definitions.size, BUILTIN_COUNT)
    const disposers = fake.calls.effectCleanups.filter((fn) => typeof fn === 'function')
    assert.ok(disposers.length >= 1, 'early effect 必须提供清理函数')
    await Promise.all(disposers.map((fn) => fn()))
    assert.equal(presets.definitions.size, 0, '卸载后不得有孤儿 preset')
    assert.equal(fake.calls.disposes.length, BUILTIN_COUNT, '全部 fiber 都必须 dispose')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 卸载撞在飞注册：ctx.plugin 期间卸载，在飞 preset 必须回收（2026-12-04）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-inflight-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const originalRegister = presets.service.register.bind(presets.service)
    let release
    let analystRegisterStarted = false
    const gate = new Promise((resolve) => { release = resolve })
    presets.service.register = async (definition) => {
      if (definition.id === 'rolegroup-analyst') {
        analystRegisterStarted = true
        await gate
      }
      return originalRegister(definition)
    }
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    const applying = apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    await waitForCond(() => analystRegisterStarted, 'analyst preset 注册开始', 2000)
    // 注册尚未返回时卸载：early effect 看不到在飞角色，必须靠 disposed 标志兜住
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
    release()
    await applying
    await new Promise((r) => setImmediate(r))
    assert.equal(presets.definitions.has('rolegroup-analyst'), false, '在飞 preset 必须在卸载后回收，不得留孤儿')
    assert.equal(fake.calls.plugin.length, 0, '卸载后不得再注册 fiber')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 重载幂等：同一 registry 上二次 apply 不撞重复 id（v0.6/A19）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-reload-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    await waitForReport(reportPathOf(tmp), 8000)
    // 模拟插件卸载：调用全部清理函数
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
    assert.equal(presets.definitions.size, 0)
    // 二次 apply（同 registry 实例）
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    await waitForCond(
      () => presets.calls.filter((c) => c[0] === 'register').length === BUILTIN_COUNT * 2,
      '二次 apply 注册 7 个 preset',
      8000,
    )
    assert.ok(
      !fake.logs.error.some((m) => m.includes('Duplicate agent preset')),
      `不得出现重复 id 错误：${JSON.stringify(fake.logs.error)}`,
    )
    assert.equal(presets.definitions.size, BUILTIN_COUNT)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- v0.6 T6：preset 健康审计（finalize 内）+ 报告/公告一致性 + 剪枝回收 ---
await okAsync('v0.6 审计时机：apply 期间不得调 list()，finalize 恰 1 次（死锁 oracle，v0.6/A6a）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-oracle-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 10 })
  try {
    const presets = makeFakeAgentPresets()
    const release = presets.holdList() // list() 在 finalize 前被调用会挂住 → 死锁 oracle
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 10 })
    assert.equal(
      presets.calls.filter((c) => c[0] === 'list').length, 0,
      'apply 返回时不得调用 list()（在宿主 row activation 内调会自等 loader.await）',
    )
    release()
    await waitForReport(reportPathOf(tmp), 8000)
    await waitForCond(
      () => presets.calls.filter((c) => c[0] === 'list').length === 1,
      'finalize 调 list 恰 1 次',
      8000,
    )
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 审计一致性：preset broken → 移出 registered/公告、进 invalid、回收 preset+fiber（v0.6/A6b）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-broken-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets({ brokenIds: new Set(['rolegroup-analyst']) })
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.deepEqual(report.registered.map((r) => r.toolName).includes('analyst'), false, 'broken 角色不得进 registered')
    assert.deepEqual(report.invalid.map((i) => i.toolName), ['analyst'], 'broken 角色必须进 invalid')
    assert.ok(report.invalid[0].reason.includes('agent preset'), report.invalid[0].reason)
    assert.equal(presets.definitions.has('rolegroup-analyst'), false, 'broken preset 必须回收')
    assert.deepEqual(fake.calls.disposes.map((c) => c.toolName), ['analyst'], 'broken 角色的 fiber 必须 dispose')
    const lastAnnouncement = fake.calls.announcements.at(-1) ?? ''
    assert.ok(!lastAnnouncement.includes('`analyst`'), '公告不得含被审计剔除的角色')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('T1 红1：路由解析后的 broken 角色按 toolName 回收，健康 coder 保持一致', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t1-resolved-broken-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const builtinRoles = mergeRoles(undefined).roles
    const llm = {
      listProviders: () => [...new Set(builtinRoles.map((role) => role.provider))].map((id) => ({ id })),
      listModels: async (provider) => builtinRoles.filter((role) => role.provider === provider).map((role) => ({ id: role.model })),
    }
    const presets = makeFakeAgentPresets({ brokenIds: new Set(['rolegroup-analyst']) })
    const fake = makeComposeCtx({ llm, agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    const state = lifecycleProjection(fake, presets, report)
    assertRoleRemoved(state, 'analyst')
    for (const set of [state.reportRegistered, state.liveFibers, state.livePresets, state.announced]) {
      assert.equal(set.has('coder'), true, '健康 coder 必须保留有效状态、资源与公告')
    }
    assert.equal(state.reportInvalid.has('coder'), false)
    assertLifecycleConsistent(state)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('T1 红2：降级后 broken 的 scout 回收全部新旧资源，健康 coder 不受影响', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-t1-degraded-broken-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const llm = {
      listProviders: () => [{ id: 'deepseek-official' }],
      listModels: async () => [{ id: 'deepseek-flash' }],
    }
    const presets = makeFakeAgentPresets({ brokenIds: new Set(['rolegroup-scout']) })
    const fake = makeComposeCtx({ llm, agentPresets: presets.service, loader: makeContractLoader() })
    const entry = makeEntryConfig([{
      toolName: 'scout',
      provider: 'test-primary',
      model: 'main',
      fallbackModels: ['deepseek-official/deepseek-flash'],
    }], true)
    await apply(fake.ctx, entry.config)
    const report = await waitForReport(reportPathOf(tmp), 8000)
    const state = lifecycleProjection(fake, presets, report)
    assertRoleRemoved(state, 'scout')
    assert.deepEqual(state.undisposed('coder').length, 1, '健康 coder 应保留一个存活 fiber')
    assert.equal(state.livePresets.has('coder'), true)
    assert.equal(state.announced.has('coder'), true)
    assert.equal(state.reportInvalid.has('coder'), false)
    assertLifecycleConsistent(state)
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('T1 红3：重挂失败后审计 reject/timeout 都立即剔除 analyst，健康 coder 保留', async () => {
  for (const auditMode of ['reject', 'timeout']) {
    const tmp = await mkdtemp(join(tmpdir(), `dsh-rg-t1-remount-${auditMode}-`))
    const prevHome = process.env.DSH_HOME
    process.env.DSH_HOME = tmp
    __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
    let releaseList
    try {
      const builtinRoles = mergeRoles(undefined).roles
      const providers = [...new Set(builtinRoles.map((role) => role.provider))].filter((id) => id !== 'qwen-token-plan-cn')
      const llm = {
        listProviders: () => providers.map((id) => ({ id })),
        listModels: async (provider) => {
          const models = builtinRoles.filter((role) => role.provider === provider).map((role) => role.model)
          if (provider === 'deepseek-account' || provider === 'deepseek-official') models.push('deepseek-flash', 'deepseek-v4-pro')
          return [...new Set(models)].map((id) => ({ id }))
        },
      }
      const presets = makeFakeAgentPresets()
      const fake = makeComposeCtx({ llm, agentPresets: presets.service, loader: makeContractLoader() })
      const realPlugin = fake.ctx.plugin
      let analystFiberCount = 0
      fake.ctx.plugin = async (mod, cfg) => {
        if (cfg.toolName === 'analyst') {
          analystFiberCount += 1
          if (analystFiberCount === 2) throw new Error('模拟 analyst 重挂 fiber 失败')
        }
        return realPlugin(mod, cfg)
      }
      if (auditMode === 'reject') {
        presets.service.list = async () => {
          presets.calls.push(['list'])
          throw new Error('模拟 preset 健康审计 reject')
        }
      } else {
        releaseList = presets.holdList()
      }
      await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
      const report = await waitForReport(reportPathOf(tmp), 8000)
      assert.ok(fake.logs.warn.some((line) => line.includes('preset 健康审计')), `${auditMode} 必须实际经过审计失败分支`)
      const state = lifecycleProjection(fake, presets, report)
      assertRoleRemoved(state, 'analyst')
      for (const set of [state.reportRegistered, state.liveFibers, state.livePresets, state.announced]) {
        assert.equal(set.has('coder'), true, `${auditMode}：健康 coder 必须保留有效状态、资源与公告`)
      }
      assert.equal(state.reportInvalid.has('coder'), false, `${auditMode}：健康 coder 不得进入 invalid`)
      assert.deepEqual(state.undisposed('coder').length, 1, `${auditMode}：健康 coder 的 fiber 不得被回收`)
      assertLifecycleConsistent(state)
    } finally {
      releaseList?.()
      __setTestOverrides(undefined)
      if (prevHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevHome
    }
  }
})

// --- 模型链：内置备用档 + 启动期解析（决策 1：显式配置不自动降级）---
ok('roles: parseRouteRef 只认 "provider/model"，首个斜杠切分', () => {
  assert.deepEqual(parseRouteRef('deepseek-official/deepseek-flash'), { provider: 'deepseek-official', model: 'deepseek-flash' })
  assert.deepEqual(parseRouteRef(' a / b '), { provider: 'a', model: 'b' })
  assert.equal(parseRouteRef(''), undefined)
  assert.equal(parseRouteRef('a'), undefined)
  assert.equal(parseRouteRef('/b'), undefined)
  assert.equal(parseRouteRef('a/'), undefined)
  assert.equal(parseRouteRef(42), undefined)
})

ok('roles: resolveRoleRoute —— 主路由可用不降级 / provider 缺失沿链降级 / 全不可用给 tried / 模型未广告仍用主路由', () => {
  const role = { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen3.8-max', fallbackModels: ['deepseek-official/deepseek-v4-pro', 'deepseek-official/deepseek-flash'] }
  let out = resolveRoleRoute(role, { providers: ['qwen-token-plan-cn'], modelsOf: () => ['qwen3.8-max'] })
  assert.equal(out.ok, true)
  assert.equal(out.degraded, false)
  assert.deepEqual([out.role.provider, out.role.model], ['qwen-token-plan-cn', 'qwen3.8-max'])
  out = resolveRoleRoute(role, { providers: ['deepseek-official'], modelsOf: () => ['deepseek-flash'] })
  assert.equal(out.ok, true)
  assert.equal(out.degraded, true)
  assert.equal(out.primary, 'qwen-token-plan-cn/qwen3.8-max', '必须保留原路由供报告标注')
  assert.deepEqual([out.role.provider, out.role.model], ['deepseek-official', 'deepseek-flash'])
  assert.equal(out.tried.length, 2, '第一个备用档模型未广告 → 进 tried，继续试下一个')
  // v0.11.4：provider 已注册但广告列表为空（凭据缺失 / 列表拉取失败）时，链与主路由同等宽容——
  // 记下第一个「provider 在册、模型未广告」的候选，降级过去，而不是把角色剪枝。
  out = resolveRoleRoute(role, { providers: ['deepseek-official'], modelsOf: () => [] })
  assert.equal(out.ok, true, '干净环境（provider 在册、无模型列表）不得整条链不可用')
  assert.equal(out.degraded, true)
  assert.equal(out.warning, 'model-unadvertised')
  assert.deepEqual([out.role.provider, out.role.model], ['deepseek-official', 'deepseek-v4-pro'])
  // 所有 provider 都未注册 → 仍然 fail-loud，不许假装成功
  out = resolveRoleRoute(role, { providers: [], modelsOf: () => [] })
  assert.equal(out.ok, false)
  assert.deepEqual(out.tried.map((t) => t.reason), ['provider', 'provider', 'provider'])
  out = resolveRoleRoute({ toolName: 'x', provider: 'p', model: 'm' }, { providers: ['p'], modelsOf: () => ['other'] })
  assert.equal(out.ok, true)
  assert.equal(out.warning, 'model-unadvertised')
  assert.equal(out.degraded, false)
  out = resolveRoleRoute(role, { providers: ['qwen-token-plan-cn'], modelsOf: () => undefined })
  assert.equal(out.ok, true)
  assert.equal(out.degraded, false)
})

ok('roles: 只有账号登录（没有 API Key）时也能沿链降级到 deepseek-account（v0.11/AC-5）', () => {
  const { roles } = mergeRoles(undefined)
  const analyst = roles.find((r) => r.toolName === 'analyst')
  // 机器上只注册了 deepseek-account（登录态），没有 deepseek-official（API Key）
  const resolved = resolveRoleRoute(analyst, {
    providers: new Set(['deepseek-account']),
    modelsOf: (provider) => (provider === 'deepseek-account' ? ['deepseek-flash', 'deepseek-v4-pro'] : undefined),
  })
  assert.equal(resolved.ok, true, '账号 provider 必须能接住内置角色的降级')
  assert.equal(resolved.degraded, true)
  assert.equal(resolved.role.provider, 'deepseek-account')
  assert.equal(resolved.role.model, 'deepseek-flash', '链首是账号的 flash')
  // 完全不认识的 provider → 仍然 fail-loud
  const dead = resolveRoleRoute(analyst, { providers: new Set(['other']), modelsOf: () => undefined })
  assert.equal(dead.ok, false, '链上没有任何可用 provider 时必须失败（不许假装成功）')
})

ok('roles: 内置表提供跨 provider 备用链；用户覆盖但未写链则不继承（决策 1）', () => {
  const { roles } = mergeRoles(undefined)
  for (const role of roles) {
    if (role.provider === 'deepseek-official') continue
    assert.ok(Array.isArray(role.fallbackModels) && role.fallbackModels.length > 0, `${role.toolName} 必须带备用链`)
    // v0.11：dsh-base 自带两个 DeepSeek provider（账号登录 deepseek-account / API Key deepseek-official），
    // 链只能指向它们——第三方网关/订阅不一定注册。顺序上账号优先（普通用户更可能是登录态）。
    const deepseekProviders = new Set(['deepseek-account', 'deepseek-official'])
    assert.ok(role.fallbackModels.every((ref) => deepseekProviders.has(parseRouteRef(ref)?.provider)),
      `${role.toolName} 的备用链必须兜到 dsh 自带的 DeepSeek provider：${role.fallbackModels}`)
    assert.equal(parseRouteRef(role.fallbackModels[0])?.provider, 'deepseek-account',
      `${role.toolName} 的备用链应当账号优先（登录态更常见）：${role.fallbackModels}`)
  }
  const overridden = mergeRoles({ roles: { analyst: { persona: '自定义' } } }).roles.find((r) => r.toolName === 'analyst')
  assert.equal(overridden.strict, true)
  assert.equal(overridden.fallbackModels, undefined, '显式配置的角色不得自动继承内置备用链')
  const explicit = mergeRoles({ roles: { analyst: { fallbackModels: ['x/y'] } } }).roles.find((r) => r.toolName === 'analyst')
  assert.deepEqual(explicit.fallbackModels, ['x/y'])
  const bad = mergeRoles({ roles: { analyst: { fallbackModels: ['no-slash'] } } })
  assert.equal(bad.roles.some((r) => r.toolName === 'analyst'), false)
  assert.ok(bad.problems.some((p) => p.includes('fallbackModels')), JSON.stringify(bad.problems))
})

await okAsync('v0.6 剪枝路径：只有 deepseek-official 时 5 个角色按内置链降级而非剪枝（chains/A9）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-prune-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const llm = {
      listProviders: () => [{ id: 'deepseek-official' }],
      listModels: async () => [{ id: 'deepseek-flash' }],
    }
    const presets = makeFakeAgentPresets()
    const fake = makeComposeCtx({ llm, agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.deepEqual(report.invalid, [], '内置链应消化 provider 缺失，不剪枝')
    assert.equal(report.registered.length, BUILTIN_COUNT, '所有角色都应注册（不可用主路由走备用档）')
    for (const name of ['analyst', 'planner', 'coder', 'reviewer', 'vision']) {
      const row = report.registered.find((r) => r.toolName === name)
      assert.equal(row.degraded, true, `${name} 必须标记为降级`)
      assert.equal(row.provider, 'deepseek-official', `${name} 必须落到 deepseek-official`)
      assert.ok(typeof row.primary === 'string' && row.primary.includes('/'), `${name} 必须记录原路由`)
    }
    assert.equal(report.registered.find((r) => r.toolName === 'scout').degraded, undefined, '主路由可用的角色不得标降级')
    assert.equal(presets.definitions.size, BUILTIN_COUNT, 'preset 全部保留（模型不属于 preset）')
    assert.deepEqual(fake.calls.disposes.map((c) => c.toolName).sort(), ['analyst', 'coder', 'planner', 'reviewer', 'vision'],
      '降级角色重挂 fiber：旧 fiber 必须 dispose')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- v0.6 T9：补齐 A7/A15/A16（重复 id 隔离 / 服务超时后到达 / 基底取数失败）---
await okAsync('v0.6 重复 id：该角色 failed、其余照常注册（v0.6/A7）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-dup-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets()
    await presets.service.register({ id: 'rolegroup-planner', plugins: [] }) // 预置同 id 冲突
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.deepEqual(report.failed, ['planner'], '只有冲突角色失败，其余不受影响')
    assert.equal(report.registered.length, BUILTIN_COUNT - 1)
    assert.ok(
      fake.logs.error.some((m) => m.includes('planner') && m.includes('Duplicate agent preset')),
      `日志须带 actionable 的重复 id 错误：${JSON.stringify(fake.logs.error)}`,
    )
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 服务超时后才到达：不补注册 + 一条"超时后到达"warn（v0.6/A15）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-late-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const fake = makeComposeCtx({
      agentPresets: null,
      loader: makeContractLoader(),
      // 服务在超时（20ms）之后才到达：apply 必须已按“缺席”降级，只补 warn 不补注册
      injectImpl: (deps, cb) => { setTimeout(() => cb({ agentPresets: makeFakeAgentPresets().service }), 60) },
    })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5, presetsReadyTimeoutMs: 20 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(fake.calls.plugin.length, 0, '超时后到达不得补注册角色')
    assert.deepEqual(report.failed, Object.keys(DEFAULT_ROLES))
    await waitForCond(
      () => fake.logs.warn.some((m) => m.includes('超时后到达')),
      '超时后到达的 warn',
      3000,
    )
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('v0.6 基底取数失败：全 failed + actionable error、不抛（v0.6/A16）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-nobase-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    // persona/tool-subagent 可解析，但 loader 里没有任何 preset 声明 → 基底取数失败
    const loader = {
      import: async (specifier) => (
        specifier === '@deepseek-ai/dsh-tool-subagent' || specifier === '@deepseek-ai/dsh-persona' ? {} : undefined
      ),
      entries: () => [],
    }
    const fake = makeComposeCtx({ loader })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    const report = await waitForReport(reportPathOf(tmp), 8000)
    assert.equal(fake.calls.plugin.length, 0, '基底取数失败时不得注册角色')
    assert.deepEqual(report.failed, Object.keys(DEFAULT_ROLES))
    assert.ok(
      fake.logs.error.some((m) => m.includes('无法读取') && m.includes('agent preset')),
      `必须有 actionable error：${JSON.stringify(fake.logs.error)}`,
    )
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- v0.6 收口自审加固：契约缺席 + 热重组装时 fail-loud 不得丢失 ---
await okAsync('v0.6 契约缺席时重组装：failed[] 仍须全量（fail-loud 不被清空）（v0.6/A12 补充）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v6-fail-loud-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const timers = makeFakeTimers()
  __setTestOverrides({
    debounceMs: 3000, maxWaitMs: 10000,
    setTimeoutFn: timers.setTimeoutFn, clearTimeoutFn: timers.clearTimeoutFn,
    watchDebounceMs: 300, presetsReadyTimeoutMs: 20,
  })
  try {
    const fake = makeComposeCtx({
      agentPresets: null, // agentPresets 服务缺席场景
      loader: makeContractLoader(),
      injectImpl: (deps, cb) => { setTimeout(() => cb({ agentPresets: undefined }), 5) },
    })
    const entry = makeEntryConfig([], true)
    await apply(fake.ctx, entry.config)
    timers.advance(3000) // 首次终验
    await readReportWhen(tmp, (r) => Array.isArray(r.failed) && r.failed.length === BUILTIN_COUNT)
    // 面板保存 → volatile 热重组装（此时契约仍缺席）
    entry.setRoles([{ toolName: 'coder', provider: 'kimi-coding', model: 'k3' }])
    fake.fireVolatile()
    timers.advance(300)
    // 等到第二次 finalize 的摘要日志（第 2 条「N 个角色…」）
    await waitForCond(
      () => fake.logs.info.concat(fake.logs.warn).filter((m) => m.includes('个角色')).length >= 2,
      '热重组装后的 finalize 摘要',
      8000,
    )
    const report = JSON.parse(readFileSync(reportPathOf(tmp), 'utf8'))
    assert.deepEqual(report.registered, [], '契约缺席时不得注册角色')
    assert.deepEqual(report.failed, Object.keys(DEFAULT_ROLES), '重组装后 failed[] 仍须全量（fail-loud 不被清空）')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('apply 降级可见性：preset broken → 系统提示公告含「运行时降级」与角色名（v0.7/AC-12 集成）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-v7-degraded-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  __setTestOverrides({ debounceMs: 1, maxWaitMs: 5 })
  try {
    const presets = makeFakeAgentPresets({ brokenIds: new Set(['rolegroup-analyst']) })
    const fake = makeComposeCtx({ agentPresets: presets.service, loader: makeContractLoader() })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5 })
    await readReportWhen(tmp, (r) => Array.isArray(r.invalid) && r.invalid.length > 0)
    const announcement = fake.calls.announcements.at(-1) ?? ''
    assert.ok(announcement.includes('运行时降级'), `公告必须让模型看见降级：${announcement.slice(0, 200)}`)
    assert.ok(announcement.includes('analyst'), '降级段必须点名具体角色')
    assert.ok(announcement.includes('/rolegroup doctor'), '必须给出排障入口')
    assert.ok(!announcement.includes('`analyst`'), '被剔除的角色不得再出现在在册列表里')
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- T3：client 构建管线（plans/v0.3-gui-panel.md §4 T3，v0.3/AC-17..AC-19）---
await okAsync('build-client: 产物形状与官方 wrapper 同构——首行 load 调用 / id / 尾两行 / 全文无顶层 import/export（v0.3/AC-17）', async () => {
  const { execFileSync } = await import('node:child_process')
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  execFileSync(process.execPath, [join(repoRoot, 'scripts/build-client.mjs')], { stdio: 'pipe' })
  const bundle = readFileSync(join(repoRoot, 'lib/client.js'), 'utf8')
  const lines = bundle.trimEnd().split('\n')
  assert.ok(lines[0].startsWith('window.__ModuleLoader__.load({'), `首行须以 wrapper 开头，实为: ${lines[0]}`)
  assert.ok(/id:\s*["']dsh-rolegroup["']/.test(bundle), '产物须含 id: "dsh-rolegroup"（单引号等价形式亦可）')
  // 收尾三元组 = plan §2.6 footer 逐字形状（与官方产物尾部同构：return → 闭 factory → 闭 load）
  assert.deepEqual(lines.slice(-3).map((l) => l.trim()), ['return module.exports;', '}', '});'], `尾部三行实为: ${JSON.stringify(lines.slice(-3))}`)
  assert.ok(!/^\s*(import|export)\s/m.test(bundle), '产物不得有顶层 import/export 语句')
})

await okAsync('build-client: node 侧模拟 __ModuleLoader__ 消费产物——factory exports 含 apply/inject 且与 src 声明一致（v0.3/AC-18）', async () => {
  const { execFileSync } = await import('node:child_process')
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  execFileSync(process.execPath, [join(repoRoot, 'scripts/build-client.mjs')], { stdio: 'pipe' })
  const bundle = readFileSync(join(repoRoot, 'lib/client.js'), 'utf8')
  let captured
  const fakeWindow = { __ModuleLoader__: { load(r) { captured = r } } }
  new Function('window', bundle)(fakeWindow)
  assert.ok(captured, 'window.__ModuleLoader__.load 未被调用')
  assert.equal(captured.id, 'dsh-rolegroup')
  const stubRequire = (name) => ({ __stub: name }) // 对 'react' 等外部依赖返回桩对象，不得抛
  const exported = captured.factory(stubRequire)
  assert.equal(typeof exported.apply, 'function', 'exports.apply 须为函数')
  const srcMod = await import(new URL('../src/client/index.js', import.meta.url))
  assert.ok(Array.isArray(exported.inject), 'exports.inject 须为数组')
  assert.deepEqual(exported.inject, srcMod.inject, '产物 inject 须与 src/client/index.js 声明一致')
  assert.deepEqual(exported.inject, ['slots', 'locale', 'remote', 'remote:models', 'configForms'],
    '0.20.0 的 5 元素：模型目录关联服务键为 remote:models，属性访问仍是 remote.models')
})

// --- 「配置文件」查看器：host 侧快照纯函数 + 只读路由 ---
// 背景（2026-10-21 用户需求）：设置页加「配置文件」按钮，点击显示当前配置信息。
// 数据必须来自 host（jsonc 文件内容/路径只有 host 读得到）；浏览器侧只渲染快照。
// 纯函数保证 node 可测；路由安装器在没有 webServer 的宿主上必须安静跳过（红线 1）。


// --- v0.3 GUI 面板 T4：client controller 纯逻辑（plans/v0.3-gui-panel.md §2.4/§4 T4，v0.3/AC-20..AC-27）---
// 假 scope 对齐 0.1.7 的 ConfigFormController 契约（`ctx.configForms.get(entryId)` 的返回面：
// getSnapshot() → {status,value,base,user,revision,writable,mode}；subscribe(cb)→退订；
// mutate(ops, expectedRevision)；unset 语义 = 清用户层该路径、解析值回落到 base）。
// 本桩如实模拟「unset → 回落 base」，否则重置用例会假绿。
// 假 ctx 提供 remote.models.catalog()；旧 remote.session.modelCatalog() 是一调就抛的 poison pill。
// 全部离线、零真实计时器（setImmediate 仅作微任务冲刷，沿用既有先例）。
import { RolegroupCardController } from '../src/client/controller.js'

const SECTION_ALL = () => rolesToSection(mergeRoles(undefined).roles) // 全量内置表（每个用例独立拷贝）

function makeFakeScope({ value, base, user, revision = 3, writable = true, status = 'ready' }) {
  let snapshot = { status, value, base, user, revision, writable, mode: 'host' }
  let mutateImplementation
  const listeners = new Set()
  const calls = { mutate: [], unset: [] }
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
  const notify = () => { for (const cb of [...listeners]) cb() }
  const commit = (ops) => {
    const next = clone(snapshot.value) ?? {}
    let nextUser = clone(snapshot.user)
    for (const op of ops) {
      const path = op.path.join('/')
      if (op.op === 'set') {
        next[path] = clone(op.value)
        nextUser = { ...(nextUser ?? {}), [path]: clone(op.value) }
      } else { // unset → 清用户层该路径，解析值回落 base
        const fallback = clone(snapshot.base?.[path])
        if (fallback === undefined) delete next[path]
        else next[path] = fallback
        if (nextUser !== undefined) delete nextUser[path]
      }
    }
    snapshot = { ...snapshot, value: next, user: nextUser, revision: snapshot.revision + 1 }
    notify()
  }
  return {
    calls,
    listenerCount: () => listeners.size,
    getSnapshot: () => snapshot,
    subscribe: (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    mutate: async (ops, expectedRevision) => {
      calls.mutate.push({ ops: clone(ops), expectedRevision })
      if (mutateImplementation) return mutateImplementation(clone(ops), expectedRevision, () => commit(ops))
      commit(ops)
    },
    setMutateImplementation(implementation) { mutateImplementation = implementation },
    setWritable(nextWritable, notifyScope = true) {
      snapshot = { ...snapshot, writable: nextWritable }
      if (notifyScope) notify()
    },
    setStatus(nextStatus) {
      snapshot = { ...snapshot, status: nextStatus }
      notify()
    },
    unset: async (field) => {
      calls.unset.push(field)
      snapshot = { ...snapshot, value: clone(snapshot.base), user: undefined, revision: snapshot.revision + 1 }
      notify()
    },
    // 测试辅助：模拟他处保存——推进 revision 并换新生效值
    advanceExternal(nextValue) {
      snapshot = { ...snapshot, value: nextValue, user: clone(nextValue), revision: snapshot.revision + 1 }
      notify()
    },
  }
}

function makeFakeClientCtx(catalogResult) {
  const calls = []
  return {
    calls,
    remote: {
      models: { catalog: async () => {
        calls.push('models/catalog')
        return typeof catalogResult === 'function' ? catalogResult() : catalogResult
      } },
      session: { modelCatalog: async () => {
        calls.push('session/modelCatalog')
        throw new Error('legacy remote.session.modelCatalog must not be called')
      } },
    },
  }
}

const flushMicrotasks = () => new Promise((r) => setImmediate(r))
const IDLE_CTX = () => makeFakeClientCtx({ ok: true, value: { groups: [], failures: [] } })

// --- refresh-model-catalog-and-add-balances / 1.1：共享夹具（仅测试侧，不实现产品逻辑） ---
// 规格来源：openspec/changes/refresh-model-catalog-and-add-balances/
//   specs/model-catalog-freshness/spec.md、specs/provider-usage-balances/spec.md、design.md D1/D3/D7/D8/D10。
// OpenCode 官方 usage 文档来源：https://opencode.ai/docs/console/go/（Usage 节，2026-12-21 抓取）。
//   文档确认 GET https://opencode.ai/inference/go/v1/usage，响应 usage.rolling/weekly/monthly
//   各含 status(ok|rate-limited) / percent(0–100 已用整数) / resetsAt(ISO 8601)，401=无效 key、403=无权益。
//   文档未定义整请求 429 契约；其 query-rate-limited 映射、401/403/429 的实际语义与实网响应结构，
//   以及 DeepSeek getBalance 实网多币种余额，在 2026-12-21 均为 UNVERIFIED（这里只锁离线 fixture）。

const RG_CATALOG_EVENT_NAMES = frozenFixture([
  { event: 'llm/adapters-updated', transport: 'remote' },
  { event: 'llm/models-updated', transport: 'remote' },
  { event: 'settings/document-updated', transport: 'remote' },
  { event: 'credentials/record-updated', transport: 'remote' },
  { event: 'credentials/reference-updated', transport: 'remote' },
  { event: 'connection/reset', transport: 'ctx' },
])
const RG_CATALOG_REMOTE_EVENT_NAMES = Object.freeze(
  RG_CATALOG_EVENT_NAMES.filter((item) => item.transport === 'remote').map((item) => item.event),
)
const RG_CATALOG_PROVIDER_P = 'provider-p'
const RG_CATALOG_PROVIDER_Q = 'provider-q'
const RG_CATALOG_PROVIDER_R = 'provider-r'
const RG_CATALOG_TIMESTAMP = '2026-12-21T06:00:00.000Z'

function cloneFixture(value) {
  return JSON.parse(JSON.stringify(value))
}

function frozenFixture(value) {
  const clone = cloneFixture(value)
  const freeze = (item) => {
    if (item === null || typeof item !== 'object' || Object.isFrozen(item)) return item
    for (const child of Object.values(item)) freeze(child)
    return Object.freeze(item)
  }
  return freeze(clone)
}

function makeDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function makeDeferredCatalogScenario() {
  const calls = []
  const pending = []
  const rpc = () => {
    calls.push('models/catalog')
    const deferred = makeDeferred()
    pending.push(deferred)
    return deferred.promise
  }
  return { calls, pending, rpc }
}

function makeDeferredCatalogCtx() {
  const scenario = makeDeferredCatalogScenario()
  const ctx = {
    calls: scenario.calls,
    remote: {
      models: { catalog: scenario.rpc },
      session: { modelCatalog: async () => {
        scenario.calls.push('session/modelCatalog')
        throw new Error('legacy remote.session.modelCatalog must not be called')
      } },
    },
  }
  return { ctx, calls: scenario.calls, pending: scenario.pending }
}

const RG_CATALOG_PRIOR_SNAPSHOT = frozenFixture({
  ok: true,
  value: {
    groups: [
      { id: RG_CATALOG_PROVIDER_P, name: 'Provider P', models: [{ id: 'p-old', name: 'P Old' }] },
      { id: RG_CATALOG_PROVIDER_Q, name: 'Provider Q', models: [{ id: 'q-old', name: 'Q Old' }] },
    ],
    default: { provider: RG_CATALOG_PROVIDER_Q, model: 'q-old' },
    failures: [],
  },
})

const RG_CATALOG_PARTIAL_SNAPSHOT = frozenFixture({
  ok: true,
  value: {
    groups: [
      { id: RG_CATALOG_PROVIDER_Q, name: 'Provider Q', models: [{ id: 'q-new', name: 'Q New' }] },
    ],
    default: { provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' },
    failures: [{ id: RG_CATALOG_PROVIDER_P, name: 'Provider P', message: 'provider P query failed' }],
  },
})

const RG_CATALOG_RESPONSE_A = frozenFixture({
  ok: true,
  value: {
    groups: [{ id: 'provider-a', name: 'Provider A', models: [{ id: 'a-model', name: 'A Model' }] }],
    default: { provider: 'provider-a', model: 'a-model' },
    failures: [],
  },
})

const RG_CATALOG_RESPONSE_B = frozenFixture({
  ok: true,
  value: {
    groups: [{ id: 'provider-b', name: 'Provider B', models: [{ id: 'b-model', name: 'B Model' }] }],
    default: { provider: 'provider-b', model: 'b-model' },
    failures: [],
  },
})

const RG_CATALOG_ERROR_RESPONSE = frozenFixture({
  ok: false,
  error: { code: 'catalog-unavailable', message: 'catalog query failed' },
})
const RG_CATALOG_WARM_ERROR_RESPONSE = frozenFixture({
  ok: false,
  error: { code: 'catalog-warm-failure', message: 'catalog refresh failed' },
})
const RG_CATALOG_COLD_ERROR_RESPONSE = frozenFixture({
  ok: false,
  error: { code: 'catalog-cold-failure', message: 'catalog initial load failed' },
})

const RG_USAGE_SECRET_SENTINEL = 'RG_USAGE_SECRET_SENTINEL_DO_NOT_LEAK_7f3a'
const RG_USAGE_PROVIDER_IDS = frozenFixture(['opencode-go', 'deepseek-account'])
const RG_USAGE_KINDS = frozenFixture(['usage-windows', 'wallets', 'unconfigured', 'unsupported', 'error'])
const RG_USAGE_WINDOW_IDS = frozenFixture(['rolling', 'weekly', 'monthly'])
const RG_USAGE_WINDOW_STATUSES = frozenFixture(['ok', 'rate-limited'])
const RG_USAGE_WALLET_KINDS = frozenFixture(['recharge', 'bonus'])
const RG_USAGE_UNCONFIGURED_REASONS = frozenFixture(['missing-profile', 'missing-credentials'])
const RG_USAGE_UNSUPPORTED_REASONS = frozenFixture(['current-auth-not-queryable'])
const RG_USAGE_ERROR_CODES = frozenFixture([
  'invalid-key',
  'no-entitlement',
  'query-rate-limited',
  'timeout',
  'invalid-response',
  'network',
  'unavailable',
])
const RG_USAGE_KIND_FIELDS = frozenFixture({
  'usage-windows': ['kind', 'provider', 'queriedAt', 'windows'],
  wallets: ['kind', 'provider', 'queriedAt', 'wallets'],
  unconfigured: ['kind', 'provider', 'reason'],
  unsupported: ['kind', 'provider', 'reason'],
  error: ['error', 'kind', 'provider', 'queriedAt'],
})
const RG_USAGE_QUERIED_AT = '2026-12-21T06:00:00.000Z'

// 官方文档示例逐字抄录；仅作文档契约 fixture，非实网采样。
const RG_OPENCODE_USAGE_DOC_RESPONSE = frozenFixture({
  usage: {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z' },
  },
})

const RG_OPENCODE_WINDOWS = frozenFixture([
  { window: 'rolling', status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
  { window: 'weekly', status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
  { window: 'monthly', status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z' },
])

// DeepSeek getBalance 成功响应形状来自已安装 dsh 0.3.0-rc.4 的 AccountDetails['balance']
// （status:'ready' + value + bonusWallets；AccountWallet = {currency, balance:string}）。
// 金额含尾零、指数写法与超出普通浮点精度的大数；实网返回值与币种集合 UNVERIFIED。
const RG_DEEPSEEK_BALANCE_FIXTURE = frozenFixture({
  status: 'ready',
  value: [
    { currency: 'CNY', balance: '500.0000' },
    { currency: 'USD', balance: '12345678901234567890.12345678901234567890' },
  ],
  bonusWallets: [
    { currency: 'CNY', balance: '12.3400' },
    { currency: 'USD', balance: '0E-16' },
  ],
})

// 前向兼容 fixture：当前 dsh 契约只列 CNY|USD，但 usage 对外契约 currency 为 string；
// 新增币种必须原样透传，不得过滤或换算（实网尚未采样该币种，UNVERIFIED）。
const RG_DEEPSEEK_BALANCE_EXTRA_CURRENCY = frozenFixture({
  status: 'ready',
  value: [{ currency: 'EUR', balance: '1234.5600' }],
  bonusWallets: [],
})

const RG_DEEPSEEK_WALLETS = frozenFixture([
  { wallet: 'recharge', currency: 'CNY', balance: '500.0000' },
  { wallet: 'recharge', currency: 'USD', balance: '12345678901234567890.12345678901234567890' },
  { wallet: 'bonus', currency: 'CNY', balance: '12.3400' },
  { wallet: 'bonus', currency: 'USD', balance: '0E-16' },
])

const RG_DEEPSEEK_EXTRA_CURRENCY_WALLET = frozenFixture({
  wallet: 'recharge', currency: 'EUR', balance: '1234.5600',
})

const RG_USAGE_WINDOW_ENTRY = frozenFixture({
  provider: 'opencode-go',
  kind: 'usage-windows',
  queriedAt: RG_USAGE_QUERIED_AT,
  windows: RG_OPENCODE_WINDOWS,
})

const RG_USAGE_WALLET_ENTRY = frozenFixture({
  provider: 'deepseek-account',
  kind: 'wallets',
  queriedAt: RG_USAGE_QUERIED_AT,
  wallets: RG_DEEPSEEK_WALLETS,
})

const RG_USAGE_SUCCESS_PAYLOAD = frozenFixture({
  version: 1,
  providers: [RG_USAGE_WINDOW_ENTRY, RG_USAGE_WALLET_ENTRY],
})

const RG_USAGE_ERROR_CASES = frozenFixture([
  {
    status: 401,
    code: 'invalid-key',
    entry: {
      provider: 'opencode-go',
      kind: 'error',
      queriedAt: RG_USAGE_QUERIED_AT,
      error: { code: 'invalid-key', message: 'OpenCode API key is invalid' },
    },
  },
  {
    status: 403,
    code: 'no-entitlement',
    entry: {
      provider: 'opencode-go',
      kind: 'error',
      queriedAt: RG_USAGE_QUERIED_AT,
      error: { code: 'no-entitlement', message: 'OpenCode Go is not available for this key' },
    },
  },
  {
    status: 429,
    code: 'query-rate-limited',
    entry: {
      provider: 'opencode-go',
      kind: 'error',
      queriedAt: RG_USAGE_QUERIED_AT,
      error: { code: 'query-rate-limited', message: 'usage query is rate-limited; retry later' },
    },
  },
  {
    status: null,
    code: 'timeout',
    entry: {
      provider: 'opencode-go',
      kind: 'error',
      queriedAt: RG_USAGE_QUERIED_AT,
      error: { code: 'timeout', message: 'usage query timed out' },
    },
  },
])

const RG_USAGE_UNCONFIGURED_ENTRIES = frozenFixture([
  { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-profile' },
  { provider: 'deepseek-account', kind: 'unconfigured', reason: 'missing-credentials' },
])

const RG_USAGE_UNSUPPORTED_ENTRY = frozenFixture({
  provider: 'deepseek-account',
  kind: 'unsupported',
  reason: 'current-auth-not-queryable',
})

function assertNoUsageSecret(value, label = 'usage payload') {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  assert.equal(text.includes(RG_USAGE_SECRET_SENTINEL), false, `${label} 不得包含 usage secret sentinel`)
  return value
}

function remainingPercentOfUsageWindow(window) {
  return typeof window?.percent === 'number' && Number.isFinite(window.percent)
    ? 100 - window.percent
    : null
}

function validateUsageEntryFixture(entry) {
  assert.ok(entry !== null && typeof entry === 'object' && !Array.isArray(entry), 'usage entry 必须是对象')
  assert.ok(RG_USAGE_PROVIDER_IDS.includes(entry.provider), `不允许的 usage provider：${String(entry.provider)}`)
  assert.ok(RG_USAGE_KINDS.includes(entry.kind), `未知 usage kind：${String(entry.kind)}`)
  assert.deepEqual(
    Object.keys(entry).sort(),
    RG_USAGE_KIND_FIELDS[entry.kind],
    `${entry.provider}/${entry.kind} 判别字段必须精确`,
  )
  if (entry.kind === 'usage-windows') {
    assert.equal(typeof entry.queriedAt, 'string')
    assert.equal(Number.isNaN(Date.parse(entry.queriedAt)), false, 'queriedAt 必须是可解析时间')
    assert.ok(Array.isArray(entry.windows), 'windows 必须是数组')
    assert.deepEqual(entry.windows.map((window) => window.window), [...RG_USAGE_WINDOW_IDS],
      '窗口顺序必须严格为 rolling → weekly → monthly')
    for (const window of entry.windows) {
      assert.deepEqual(Object.keys(window).sort(), ['percent', 'resetsAt', 'status', 'window'],
        '窗口字段必须精确')
      assert.ok(RG_USAGE_WINDOW_STATUSES.includes(window.status), `窗口 status 非法：${String(window.status)}`)
      assert.ok(window.percent === null
        || (typeof window.percent === 'number' && Number.isFinite(window.percent) && window.percent >= 0 && window.percent <= 100),
      `窗口 percent 非法：${String(window.percent)}`)
      assert.ok(window.resetsAt === null
        || (typeof window.resetsAt === 'string' && !Number.isNaN(Date.parse(window.resetsAt))),
      `窗口 resetsAt 非法：${String(window.resetsAt)}`)
    }
  } else if (entry.kind === 'wallets') {
    assert.equal(typeof entry.queriedAt, 'string')
    assert.equal(Number.isNaN(Date.parse(entry.queriedAt)), false, 'queriedAt 必须是可解析时间')
    assert.ok(Array.isArray(entry.wallets), 'wallets 必须是数组')
    for (const wallet of entry.wallets) {
      assert.deepEqual(Object.keys(wallet).sort(), ['balance', 'currency', 'wallet'], '钱包字段必须精确')
      assert.ok(RG_USAGE_WALLET_KINDS.includes(wallet.wallet), `钱包类型非法：${String(wallet.wallet)}`)
      assert.equal(typeof wallet.currency, 'string', 'currency 必须是字符串')
      assert.ok(wallet.currency.length > 0, 'currency 不得为空')
      assert.equal(typeof wallet.balance, 'string', 'balance 必须保持服务端字符串')
      assert.ok(wallet.balance.length > 0, 'balance 不得为空')
    }
  } else if (entry.kind === 'unconfigured') {
    assert.ok(RG_USAGE_UNCONFIGURED_REASONS.includes(entry.reason), `unconfigured reason 非法：${String(entry.reason)}`)
  } else if (entry.kind === 'unsupported') {
    assert.ok(RG_USAGE_UNSUPPORTED_REASONS.includes(entry.reason), `unsupported reason 非法：${String(entry.reason)}`)
  } else if (entry.kind === 'error') {
    assert.equal(typeof entry.queriedAt, 'string')
    assert.equal(Number.isNaN(Date.parse(entry.queriedAt)), false, 'queriedAt 必须是可解析时间')
    assert.deepEqual(Object.keys(entry.error).sort(), ['code', 'message'], 'error 只允许 code/message 安全字段')
    assert.ok(RG_USAGE_ERROR_CODES.includes(entry.error.code), `安全错误 code 非法：${String(entry.error.code)}`)
    assert.equal(typeof entry.error.message, 'string', 'error.message 必须是字符串')
    assert.ok(entry.error.message.length > 0, 'error.message 不得为空')
  }
  return assertNoUsageSecret(entry, `usage entry ${entry.provider}/${entry.kind}`)
}

function validateUsagePayloadFixture(payload) {
  assert.ok(payload !== null && typeof payload === 'object' && !Array.isArray(payload), 'usage payload 必须是对象')
  assert.deepEqual(Object.keys(payload).sort(), ['providers', 'version'], 'usage payload 顶层字段必须精确')
  assert.equal(payload.version, 1)
  assert.ok(Array.isArray(payload.providers), 'providers 必须是数组')
  let lastIndex = -1
  for (const entry of payload.providers) {
    validateUsageEntryFixture(entry)
    const index = RG_USAGE_PROVIDER_IDS.indexOf(entry.provider)
    assert.ok(index > lastIndex, `providers 顺序必须按 ${RG_USAGE_PROVIDER_IDS.join(' → ')} 且不得重复`)
    lastIndex = index
  }
  return assertNoUsageSecret(payload, 'usage payload')
}

const contractFailures = []
async function contractCase(label, fn) {
  try {
    await fn()
    passed += 1
    console.log(`ok - ${label}`)
  } catch (error) {
    contractFailures.push({ label, error })
    console.log(`not ok - ${label}`)
    console.log(`  ${String(error?.stack ?? error).split('\n').slice(0, 10).join('\n  ')}`)
  }
}

ok('fixtures 1.1：目录事件名称表——5 类 Remote 事件 + connection/reset（ctx）', () => {
  assert.deepEqual(RG_CATALOG_EVENT_NAMES, [
    { event: 'llm/adapters-updated', transport: 'remote' },
    { event: 'llm/models-updated', transport: 'remote' },
    { event: 'settings/document-updated', transport: 'remote' },
    { event: 'credentials/record-updated', transport: 'remote' },
    { event: 'credentials/reference-updated', transport: 'remote' },
    { event: 'connection/reset', transport: 'ctx' },
  ])
  assert.deepEqual(RG_CATALOG_REMOTE_EVENT_NAMES, [
    'llm/adapters-updated', 'llm/models-updated', 'settings/document-updated',
    'credentials/record-updated', 'credentials/reference-updated',
  ])
  for (const item of RG_CATALOG_EVENT_NAMES) assert.equal(Object.isFrozen(item), true)
  assert.equal(Object.isFrozen(RG_CATALOG_EVENT_NAMES), true)
})

await okAsync('fixtures 1.1：目录成功/失败/partial 响应与 P+Q 部分快照可实际构造', async () => {
  assert.equal(RG_CATALOG_PRIOR_SNAPSHOT.ok, true)
  assert.deepEqual(RG_CATALOG_PRIOR_SNAPSHOT.value.groups.map((group) => group.id),
    [RG_CATALOG_PROVIDER_P, RG_CATALOG_PROVIDER_Q])
  assert.equal(RG_CATALOG_RESPONSE_A.value.groups[0].id, 'provider-a')
  assert.equal(RG_CATALOG_RESPONSE_B.value.groups[0].models[0].id, 'b-model')

  assert.equal(RG_CATALOG_ERROR_RESPONSE.ok, false)
  assert.equal(RG_CATALOG_ERROR_RESPONSE.error.code, 'catalog-unavailable')
  assert.equal(RG_CATALOG_WARM_ERROR_RESPONSE.error.code, 'catalog-warm-failure')
  assert.equal(RG_CATALOG_COLD_ERROR_RESPONSE.error.code, 'catalog-cold-failure')

  const partial = RG_CATALOG_PARTIAL_SNAPSHOT
  assert.equal(partial.ok, true)
  assert.deepEqual(partial.value.groups.map((group) => group.id), [RG_CATALOG_PROVIDER_Q])
  assert.equal(partial.value.groups[0].models[0].id, 'q-new')
  assert.deepEqual(partial.value.failures.map((failure) => failure.id), [RG_CATALOG_PROVIDER_P])
  assert.equal(partial.value.failures.length > 0, true, 'partial 由 failures 非空可构造')
  assert.deepEqual(partial.value.default, { provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' })

  const copy = cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT)
  copy.value.failures.length = 0
  assert.equal(RG_CATALOG_PARTIAL_SNAPSHOT.value.failures.length, 1, 'cloneFixture 必须与模板解耦')
  assert.equal(Object.isFrozen(RG_CATALOG_PARTIAL_SNAPSHOT), true)
})

await okAsync('fixtures 1.1：deferred 目录 A/B 可控乱序结算，失败与超时响应可构造', async () => {
  const { ctx, calls, pending } = makeDeferredCatalogCtx()
  const order = []
  const promiseA = ctx.remote.models.catalog()
  const promiseB = ctx.remote.models.catalog()
  assert.equal(pending.length, 2)
  assert.deepEqual(calls, ['models/catalog', 'models/catalog'])
  const settledA = promiseA.then((value) => { order.push('A'); return value })
  const settledB = promiseB.then((value) => { order.push('B'); return value })
  pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
  const resultB = await settledB
  pending[0].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
  const resultA = await settledA
  await flushMicrotasks()
  assert.deepEqual(order, ['B', 'A'], 'deferred 结算次序必须为 B→A 乱序')
  assert.deepEqual(resultA, RG_CATALOG_RESPONSE_A)
  assert.deepEqual(resultB, RG_CATALOG_RESPONSE_B)

  const failure = makeDeferredCatalogCtx()
  const failed = failure.ctx.remote.models.catalog()
  const failureError = Object.assign(new Error('catalog timeout'), { code: 'timeout' })
  failure.pending[0].reject(failureError)
  await assert.rejects(failed, (error) => error === failureError && error.code === 'timeout')
  assert.equal(failure.calls.length, 1)
})

await okAsync('fixtures 1.1：usage success tagged union——provider 顺序、窗口顺序与钱包字符串', async () => {
  validateUsagePayloadFixture(RG_USAGE_SUCCESS_PAYLOAD)
  const providers = RG_USAGE_SUCCESS_PAYLOAD.providers
  assert.deepEqual(providers.map((entry) => entry.provider), ['opencode-go', 'deepseek-account'])
  assert.deepEqual(providers.map((entry) => entry.kind), ['usage-windows', 'wallets'])
  assert.deepEqual(providers[0], RG_USAGE_WINDOW_ENTRY, '成功 payload 的 usage-windows 必须与共享窗口 fixture 一致')
  assert.deepEqual(providers[0].windows.map((window) => window.window), ['rolling', 'weekly', 'monthly'])
  assert.deepEqual(providers[0].windows.map((window) => window.status), ['ok', 'rate-limited', 'ok'])
  assert.deepEqual(providers[0].windows.map((window) => window.resetsAt), [
    '2026-11-21T15:00:00.000Z', '2026-11-23T00:00:00.000Z', '2026-12-01T00:00:00.000Z',
  ])
  assert.deepEqual(providers[1].wallets, RG_DEEPSEEK_WALLETS)
  for (const wallet of providers[1].wallets) {
    assert.equal(typeof wallet.currency, 'string')
    assert.equal(typeof wallet.balance, 'string')
  }
  assert.equal(assertNoUsageSecret(RG_USAGE_SUCCESS_PAYLOAD) === RG_USAGE_SUCCESS_PAYLOAD, true)
})

await okAsync('fixtures 1.1：usage 401/403/429/timeout、unconfigured/unsupported 与 secret 安全扫描', async () => {
  assert.deepEqual(RG_USAGE_ERROR_CASES.map((item) => [item.status, item.code]), [
    [401, 'invalid-key'],
    [403, 'no-entitlement'],
    [429, 'query-rate-limited'],
    [null, 'timeout'],
  ])
  for (const item of RG_USAGE_ERROR_CASES) {
    validateUsagePayloadFixture({ version: 1, providers: [item.entry] })
    assert.equal(item.entry.kind, 'error')
    assert.equal(item.entry.error.code, item.code)
  }
  for (const entry of RG_USAGE_UNCONFIGURED_ENTRIES) {
    validateUsagePayloadFixture({ version: 1, providers: [entry] })
    assert.equal(entry.kind, 'unconfigured')
  }
  validateUsagePayloadFixture({ version: 1, providers: [RG_USAGE_UNSUPPORTED_ENTRY] })
  assert.equal(RG_USAGE_UNSUPPORTED_ENTRY.reason, 'current-auth-not-queryable')

  const errorThenSuccess = validateUsagePayloadFixture({
    version: 1,
    providers: [RG_USAGE_ERROR_CASES[0].entry, RG_USAGE_WALLET_ENTRY],
  })
  assert.deepEqual(errorThenSuccess.providers.map((entry) => entry.kind), ['error', 'wallets'])

  const queryRateLimited = RG_USAGE_ERROR_CASES[2]
  const windowRateLimited = RG_USAGE_WINDOW_ENTRY.windows[1]
  assert.equal(queryRateLimited.entry.kind, 'error')
  assert.equal(queryRateLimited.code, 'query-rate-limited')
  assert.equal(RG_USAGE_WINDOW_ENTRY.kind, 'usage-windows')
  assert.equal(windowRateLimited.status, 'rate-limited')
  assert.notEqual(queryRateLimited.code, windowRateLimited.status)

  assert.throws(() => assertNoUsageSecret({ error: { code: 'timeout', message: RG_USAGE_SECRET_SENTINEL } }),
    /secret/i, 'secret 扫描必须有证伪力')
  assert.throws(() => validateUsagePayloadFixture({
    version: 1,
    providers: [{ ...RG_USAGE_ERROR_CASES[0].entry, error: { code: 'invalid-key', message: RG_USAGE_SECRET_SENTINEL } }],
  }), /secret/i)
})

await okAsync('fixtures 1.1：OpenCode 文档响应——已用/剩余/重置/窗口 rate-limited 可区分', async () => {
  const raw = RG_OPENCODE_USAGE_DOC_RESPONSE.usage
  assert.deepEqual(Object.keys(raw), ['rolling', 'weekly', 'monthly'])
  for (const [index, window] of RG_OPENCODE_WINDOWS.entries()) {
    assert.equal(window.window, RG_USAGE_WINDOW_IDS[index])
    assert.equal(window.status, raw[window.window].status)
    assert.equal(window.percent, raw[window.window].percent)
    assert.equal(window.resetsAt, raw[window.window].resetsAt)
  }
  assert.deepEqual(RG_OPENCODE_WINDOWS.map((window) => window.percent), [30, 100, 50])
  assert.deepEqual(RG_OPENCODE_WINDOWS.map((window) => remainingPercentOfUsageWindow(window)), [70, 0, 50])
  assert.equal(RG_OPENCODE_WINDOWS[0].percent !== remainingPercentOfUsageWindow(RG_OPENCODE_WINDOWS[0]), true,
    '30% 已用与 70% 剩余必须可区分')
  assert.equal(RG_OPENCODE_WINDOWS[1].status, 'rate-limited')
  assert.equal(remainingPercentOfUsageWindow({ percent: null }), null)
  assert.equal(remainingPercentOfUsageWindow({}), null)
  assert.equal(remainingPercentOfUsageWindow({ percent: '30' }), null)
})

await okAsync('fixtures 1.1：DeepSeek 多币种钱包——钱包类型/币种/金额字符串逐字保留', async () => {
  validateUsagePayloadFixture({ version: 1, providers: [RG_USAGE_WALLET_ENTRY] })
  const raw = RG_DEEPSEEK_BALANCE_FIXTURE
  assert.equal(raw.status, 'ready')
  assert.deepEqual(raw.value.map((wallet) => [wallet.currency, wallet.balance]), [
    ['CNY', '500.0000'],
    ['USD', '12345678901234567890.12345678901234567890'],
  ])
  assert.deepEqual(raw.bonusWallets.map((wallet) => [wallet.currency, wallet.balance]), [
    ['CNY', '12.3400'],
    ['USD', '0E-16'],
  ])
  assert.deepEqual(RG_USAGE_WALLET_ENTRY.wallets.map((wallet) => wallet.wallet), [
    'recharge', 'recharge', 'bonus', 'bonus',
  ])
  assert.deepEqual(RG_USAGE_WALLET_ENTRY.wallets.map((wallet) => wallet.currency), ['CNY', 'USD', 'CNY', 'USD'])
  assert.deepEqual(RG_USAGE_WALLET_ENTRY.wallets.map((wallet) => wallet.balance), [
    '500.0000', '12345678901234567890.12345678901234567890', '12.3400', '0E-16',
  ])
  for (const wallet of RG_USAGE_WALLET_ENTRY.wallets) assert.equal(typeof wallet.balance, 'string')
  assert.ok(JSON.stringify(RG_USAGE_WALLET_ENTRY).includes('"500.0000"'), '尾零必须按字符串原样保留')
  assert.ok(JSON.stringify(RG_USAGE_WALLET_ENTRY).includes('"0E-16"'), '指数写法不得被数值化')

  const extra = validateUsagePayloadFixture({
    version: 1,
    providers: [{
      provider: 'deepseek-account',
      kind: 'wallets',
      queriedAt: RG_USAGE_QUERIED_AT,
      wallets: [RG_DEEPSEEK_EXTRA_CURRENCY_WALLET],
    }],
  })
  assert.deepEqual(extra.providers[0].wallets, [
    { wallet: 'recharge', currency: 'EUR', balance: '1234.5600' },
  ])
  assert.deepEqual(RG_DEEPSEEK_BALANCE_EXTRA_CURRENCY.value, [{ currency: 'EUR', balance: '1234.5600' }])
})

ok('controller: 投影初始态——available/writable 取自 scope、rows=生效值 7 行、dirty:false、basePresent、catalog 懒加载（v0.3/AC-20）', () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined })
  const ctx = IDLE_CTX()
  const controller = new RolegroupCardController(scope, ctx)
  const face = controller.inject()
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.available, true)
  assert.equal(proj.writable, true)
  assert.equal(proj.dirty, false)
  assert.equal(proj.saving, false)
  assert.equal(proj.failed, false)
  assert.equal(proj.conflicted, false)
  assert.equal(proj.rows.length, BUILTIN_COUNT)
  const first = proj.rows[0]
  assert.equal(first.toolName, 'analyst')
  assert.equal(first.provider, 'qwen-token-plan-cn')
  assert.equal(first.model, 'qwen4-max')
  assert.ok(!('readonly' in first), 'v0.5 起投影行不得再带 readonly')
  assert.ok(typeof first.persona === 'string' && first.persona.length > 0, 'persona 必须投影')
  assert.ok(typeof first.summary === 'string' && first.summary.length > 0, 'summary 必须投影')
  assert.equal(first.reasoningEffort, '')
  assert.equal(first.isCustom, false)
  assert.deepEqual(first.invalidFields, [])
  assert.equal(proj.basePresent, true)
  // v0.5+：接管位必须被投影出来——卡片据此决定是否显示「尚未接管」说明
  assert.equal(proj.takeover, false, 'snapshot.value 无 enabled → 未接管（生效表来自 jsonc/内置表）')
  // 2.1 新契约：初始无 last-good 统一为 stale（旧状态词 idle 废弃）；零预取语义不变。
  assert.equal(proj.catalog.status, 'stale')
  assert.equal(proj.catalog.error, null)
  assert.deepEqual(proj.catalog.staleProviders, [])
  assert.deepEqual(proj.catalog.groups, [])
  assert.equal(proj.catalog.partial, false)
  assert.equal(ctx.calls.length, 0, '未订阅（卡片未展开）前不得拉取模型目录')
})

ok('controller: editRole 更新该行投影并置 dirty；discard 回落生效值（v0.3/AC-21）', () => {
  const section = SECTION_ALL()
  const origModel = section.roles.find((r) => r.toolName === 'coder').model
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('coder', 'model', 'k3-x')
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.find((r) => r.toolName === 'coder').model, 'k3-x')
  assert.equal(proj.dirty, true)
  face.discard()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.find((r) => r.toolName === 'coder').model, origModel)
  assert.equal(proj.dirty, false)
})

await okAsync('controller: teamCompatible 勾选只新增 true 键，取消保存恢复原行并清 dirty（v0.15/T3）', async () => {
  const section = SECTION_ALL()
  const original = section.roles.find((row) => row.toolName === 'analyst')
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined, revision: 3 })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  assert.equal(face.hooks.rolegroupCard.getSnapshot().rows.every((row) => row.teamCompatible === false), true,
    'projection 必须给每行显式 boolean 值，缺省为 false')

  face.editRole('analyst', 'teamCompatible', true)
  let projection = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(projection.rows.find((row) => row.toolName === 'analyst').teamCompatible, true)
  assert.equal(projection.dirty, true)
  assert.equal(projection.dirtyRoleCount, 1)
  await face.save()
  assert.equal(scope.calls.mutate.length, 1, JSON.stringify(scope.calls.mutate))
  const enabledRow = scope.calls.mutate[0].ops[1].value.find((row) => row.toolName === 'analyst')
  assert.deepEqual(enabledRow, { ...original, teamCompatible: true }, '勾选后只能新增 teamCompatible:true')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().dirty, false)

  face.editRole('analyst', 'teamCompatible', false)
  projection = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(projection.rows.find((row) => row.toolName === 'analyst').teamCompatible, false)
  assert.equal(Object.hasOwn(controller.draftRows().find((row) => row.toolName === 'analyst'), 'teamCompatible'), false,
    'false 必须从草稿删除键，而不是序列化 false')
  assert.equal(projection.dirty, true)
  await face.save()
  assert.equal(scope.calls.mutate.length, 2)
  const restoredRow = scope.calls.mutate[1].ops[1].value.find((row) => row.toolName === 'analyst')
  assert.deepEqual(restoredRow, original, '取消并保存后必须回到原行')
  assert.equal(Object.hasOwn(restoredRow, 'teamCompatible'), false)
  assert.equal(face.hooks.rolegroupCard.getSnapshot().dirty, false)

  face.editRole('analyst', 'teamCompatible', false)
  assert.equal(face.hooks.rolegroupCard.getSnapshot().dirty, false, '缺省行再次 false 不得制造差异')
  await face.save()
  assert.equal(scope.calls.mutate.length, 2, 'clean 草稿不得再发 mutate')
})

ok('controller: teamCompatible 补全/新增/跨角色保留 true，不自动补 false，非 boolean 完整 no-op（v0.15/T3）', () => {
  const value = { enabled: true, roles: [
    { toolName: 'analyst', provider: 'p', model: 'm', teamCompatible: true },
    { toolName: 'custom_true', provider: 'p', model: 'm', teamCompatible: true },
    { toolName: 'custom_false', provider: 'p', model: 'm', teamCompatible: false },
    { toolName: 'custom_plain', provider: 'p', model: 'm' },
  ] }
  const scope = makeFakeScope({ value, base: SECTION_ALL(), user: value })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const effective = controller.effectiveRows()
  assert.equal(effective.find((row) => row.toolName === 'analyst').teamCompatible, true)
  assert.equal(effective.find((row) => row.toolName === 'custom_true').teamCompatible, true)
  for (const row of effective.filter((row) => !['analyst', 'custom_true', 'custom_false'].includes(row.toolName))) {
    assert.equal(Object.hasOwn(row, 'teamCompatible'), false, `${row.toolName} 不得被补 false`)
  }
  const projected = face.hooks.rolegroupCard.getSnapshot().rows
  assert.equal(projected.every((row) => typeof row.teamCompatible === 'boolean'), true)
  assert.equal(projected.find((row) => row.toolName === 'custom_false').teamCompatible, false)
  assert.equal(projected.find((row) => row.toolName === 'custom_plain').teamCompatible, false)

  face.selectRole('custom_true')
  face.editRole('custom_true', 'summary', 'draft')
  face.selectRole('analyst')
  face.selectRole('custom_true')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedRow.teamCompatible, true, '跨角色切换不得丢 true')
  face.addRole()
  const added = controller.draftRows().find((row) => row.toolName === 'role_1')
  assert.equal(Object.hasOwn(added, 'teamCompatible'), false, 'addRole 不得携带 teamCompatible')
  face.editRole('role_1', 'teamCompatible', true)
  face.selectRole('analyst')
  face.selectRole('role_1')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedRow.teamCompatible, true)
  assert.equal(scope.calls.mutate.length, 0, '所有草稿动作都不得直接 mutate')

  const cleanScope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const clean = new RolegroupCardController(cleanScope, IDLE_CTX())
  const cleanFace = clean.inject()
  for (const invalid of ['true', 1, null, undefined, {}, []]) {
    cleanFace.editRole('analyst', 'teamCompatible', invalid)
    assert.equal(clean.drafts, undefined, `非 boolean ${String(invalid)} 不得开始草稿`)
    assert.equal(cleanFace.hooks.rolegroupCard.getSnapshot().dirty, false)
  }
  assert.equal(cleanScope.calls.mutate.length, 0)
})

await okAsync('controller: save 恰好一次 mutate——ops=[set enabled, set roles 整表]、expectedRevision=起草时 revision（v0.4/AC-14）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined, revision: 3 })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('coder', 'model', 'k3-x')
  face.save()
  await flushMicrotasks()
  assert.equal(scope.calls.mutate.length, 1, `mutate 必须恰好一次：${JSON.stringify(scope.calls.mutate)}`)
  const { ops, expectedRevision } = scope.calls.mutate[0]
  assert.equal(expectedRevision, 3, 'expectedRevision 必须是起草时的 revision（栅栏）')
  // v0.4：保存 = enabled(true) + roles 两个 op 一次提交（enabled 是 host 的接管判据，D4）
  assert.equal(ops.length, 2, JSON.stringify(ops.map((o) => o.path)))
  assert.equal(ops[0].op, 'set')
  assert.deepEqual(ops[0].path, ['enabled'])
  assert.equal(ops[0].value, true, '保存必须同时置 enabled=true，否则 host 仍视为未接管')
  assert.equal(ops[1].op, 'set')
  assert.deepEqual(ops[1].path, ['roles'])
  assert.equal(ops[1].value.length, BUILTIN_COUNT)
  assert.deepEqual(ops[1].value.map((r) => r.toolName), section.roles.map((r) => r.toolName))
  const coder = ops[1].value.find((r) => r.toolName === 'coder')
  assert.equal(coder.model, 'k3-x')
  assert.equal(coder.provider, 'kimi-coding')
  assert.ok(!('readonly' in coder), 'v0.5 起保存的行不得再带 readonly')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.failed, false)
  assert.equal(proj.dirty, false, '落地成功后草稿应清空')
})

await okAsync('controller: 起草后外部推进 revision（模拟他人保存）→ save 不发起 mutate 且 conflicted:true（v0.3/AC-23）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined, revision: 3 })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('coder', 'model', 'k3-x')
  const external = SECTION_ALL()
  external.roles.find((r) => r.toolName === 'reviewer').model = 'other-model'
  scope.advanceExternal(external)
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true, 'revision 漂移必须置 conflicted')
  face.save()
  await flushMicrotasks()
  assert.equal(scope.calls.mutate.length, 0, '冲突时 save 不得发起 mutate')
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true)
  assert.equal(proj.dirty, true, '草稿必须保留，不得静默丢弃')
})


await okAsync('controller: catalog 懒加载 + 合并——ready/partial、已存路由不在目录 → 保留为 available:false 选项（v0.3/AC-25）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined })
  const ctx = makeFakeClientCtx({ ok: true, value: {
    groups: [{ id: 'kimi-coding', name: 'Kimi Coding', models: [{ id: 'k3', name: 'K3' }] }],
    // 2.1 迁移：failures 按真实 models.catalog 契约使用 {id,name,message}，不再是旧字符串示例。
    failures: [{ id: 'ghost-provider', name: 'Ghost', message: 'provider x 超时' }],
  } })
  const controller = new RolegroupCardController(scope, ctx)
  const face = controller.inject()
  // 2.1 新契约：初始 stale（旧 idle 废弃）；zero-prefetch 回归仍由下一行锁定。
  assert.equal(face.hooks.rolegroupCard.getSnapshot().catalog.status, 'stale')
  assert.equal(ctx.calls.length, 0, '订阅前（卡片未展开）不得拉取')
  const notices = []
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
  assert.equal(typeof unsubscribe, 'function', 'subscribe 必须返回退订函数')
  await flushMicrotasks()
  assert.deepEqual(ctx.calls, ['models/catalog'], '卡片展开（首次订阅）后必须且只能调用 models/catalog')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  // 2.1 新契约：成功快照为 fresh；partial（failures 非空）仍是成功快照并保留防回归。
  assert.equal(proj.catalog.status, 'fresh')
  assert.equal(proj.catalog.partial, true, 'failures 非空必须 partial 警示（不阻断）')
  assert.deepEqual(proj.catalog.staleProviders, ['ghost-provider'])
  const kimi = proj.catalog.groups.find((g) => g.id === 'kimi-coding')
  assert.ok(kimi.models.some((m) => m.id === 'k3' && m.available === true), '目录内路由必须标 available:true')
  const qwen = proj.catalog.groups.find((g) => g.id === 'qwen-token-plan-cn')
  assert.ok(qwen, '已存 provider 不在目录时必须保留该组（不静默丢配置）')
  assert.ok(qwen.models.some((m) => m.id === 'qwen4-max' && m.available === false), JSON.stringify(qwen))
  assert.ok(notices.length >= 1, '投影变化必须通知订阅者')
})

// --- refresh-model-catalog-and-add-balances / 1.2：目录新契约失败断言（对旧实现验红，保留至 2.x 实现） ---
// 事件桥与测试统一通过 controller.invalidateCatalog() 通知目录失效：同步推进 catalogInvalidation、
// 标记 stale，并在可见时以微任务合并启动刷新（design D2/D3）。投影 catalog 暴露：
//   { status: fresh|stale|refreshing|error, groups, partial, error: null|{kind,code}, staleProviders: string[] }

async function makeFreshCatalogControllerForContract(snapshot = RG_CATALOG_PRIOR_SNAPSHOT) {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const { ctx, calls, pending } = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(scope, ctx)
  const face = controller.inject()
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  assert.equal(pending.length, 1, '首次订阅应发起一次目录请求')
  pending[0].resolve(cloneFixture(snapshot))
  await flushMicrotasks()
  return { scope, ctx, calls, pending, controller, face, unsubscribe }
}

await contractCase('catalog 1.2a：初始 stale 不预取；首订阅懒加载 refreshing → fresh，last-good 与投影字段完整', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const { ctx, calls, pending } = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(scope, ctx)
  let unsubscribe
  try {
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(controller.lastGoodCatalog, null)
    assert.equal(controller.catalogVisible, false)
    assert.equal(controller.catalogError, null)
    assert.equal(controller.catalogInvalidation, 0)
    const face = controller.inject()
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'stale')
    assert.deepEqual(proj.catalog.groups, [])
    assert.deepEqual(proj.catalog.error, null)
    assert.deepEqual(proj.catalog.staleProviders, [])
    assert.deepEqual(calls, [], '首次订阅前不得预取目录')

    const notices = []
    unsubscribe = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(controller.catalogVisible, true)
    await flushMicrotasks()
    assert.deepEqual(calls, ['models/catalog'])
    assert.equal(pending.length, 1)
    assert.equal(controller.catalogStatus, 'refreshing')
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'refreshing')
    assert.deepEqual(proj.catalog.groups, [])

    pending[0].resolve(cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.equal(controller.catalogGeneration, 1)
    assert.equal(controller.catalogInvalidation, 0)
    const lastGood = controller.lastGoodCatalog
    assert.ok(lastGood !== null && typeof lastGood === 'object')
    assert.deepEqual(Object.keys(lastGood).sort(), ['default', 'failures', 'groups', 'partial', 'updatedAt'])
    assert.deepEqual(lastGood.groups, RG_CATALOG_PRIOR_SNAPSHOT.value.groups)
    assert.deepEqual(lastGood.default, RG_CATALOG_PRIOR_SNAPSHOT.value.default)
    assert.deepEqual(lastGood.failures, [])
    assert.equal(lastGood.partial, false)
    assert.equal(typeof lastGood.updatedAt, 'string')
    assert.equal(Number.isNaN(Date.parse(lastGood.updatedAt)), false, 'updatedAt 必须是可解析时间')
    assert.equal(Object.isFrozen(lastGood), true, 'last-good 目录快照必须不可变')

    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.partial, false)
    assert.deepEqual(proj.catalog.error, null)
    assert.deepEqual(proj.catalog.staleProviders, [])
    const qwen = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(qwen, 'fresh 投影必须含快照内 provider')
    assert.ok(qwen.models.some((model) => model.id === 'q-old' && model.available === true))
    assert.ok(notices.length >= 1)
  } finally {
    unsubscribe?.()
    controller.dispose()
  }
})

await contractCase('catalog 1.2b：SWR——刷新中保留旧 groups，成功新快照整体替换并清除 stale', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, face, pending } = setup
  try {
    assert.equal(controller.catalogStatus, 'fresh')
    const refreshPromise = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 2, '手动刷新必须发起新请求')
    assert.equal(controller.catalogStatus, 'refreshing')
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'refreshing')
    const pDuring = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_P)
    const qDuring = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(pDuring, '刷新中旧 provider P 仍须可见')
    assert.deepEqual(pDuring.models.map((model) => model.id), ['p-old'])
    assert.ok(qDuring, '刷新中旧 provider Q 仍须可见')
    assert.deepEqual(qDuring.models.map((model) => model.id), ['q-old'])
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_PRIOR_SNAPSHOT.value.groups)

    pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await refreshPromise
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    assert.deepEqual(controller.lastGoodCatalog.default, RG_CATALOG_RESPONSE_B.value.default)
    assert.equal(controller.lastGoodCatalog.partial, false)
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.partial, false)
    assert.equal(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_P), false,
      '新快照必须替换旧目录，不得留旧 provider P')
    assert.equal(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q), false,
      '新快照必须替换旧目录，不得留旧 provider Q')
    const b = proj.catalog.groups.find((group) => group.id === 'provider-b')
    assert.ok(b, '新快照 provider B 必须可见')
    assert.ok(b.models.some((model) => model.id === 'b-model' && model.available === true))
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('catalog 1.2c：暖失败——保留旧 last-good，error.kind=warm 且标可能过期', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, face, pending } = setup
  try {
    const refreshPromise = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 2)
    pending[1].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await refreshPromise
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'error')
    assert.deepEqual(controller.catalogError, { kind: 'warm', code: 'catalog-warm-failure' })
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_PRIOR_SNAPSHOT.value.groups,
      '暖失败不得清空 last-good')
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'error')
    assert.deepEqual(proj.catalog.error, { kind: 'warm', code: 'catalog-warm-failure' })
    const p = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_P)
    assert.ok(p, '暖失败旧 provider P 仍应展示')
    assert.deepEqual(p.models.map((model) => model.id), ['p-old'])
    const q = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(q, '暖失败旧 provider Q 仍应展示')
    assert.deepEqual(q.models.map((model) => model.id), ['q-old'])
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('catalog 1.2d：冷失败——error.kind=cold、last-good 为空且不伪造 fresh 空目录（含 reject 错误码）', async () => {
  const first = { ctx: makeDeferredCatalogCtx() }
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, first.ctx.ctx)
  let unsubscribe
  try {
    const face = controller.inject()
    unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
    await flushMicrotasks()
    assert.equal(first.ctx.pending.length, 1)
    first.ctx.pending[0].resolve(cloneFixture(RG_CATALOG_COLD_ERROR_RESPONSE))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'error')
    assert.equal(controller.lastGoodCatalog, null)
    assert.deepEqual(controller.catalogError, { kind: 'cold', code: 'catalog-cold-failure' })
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'error')
    assert.deepEqual(proj.catalog.error, { kind: 'cold', code: 'catalog-cold-failure' })
    assert.deepEqual(proj.catalog.groups, [], '冷失败不得伪造成功空目录')
  } finally {
    unsubscribe?.()
    controller.dispose()
  }

  const secondDeferred = makeDeferredCatalogCtx()
  const thrown = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    secondDeferred.ctx,
  )
  let unsubscribeSecond
  try {
    const face = thrown.inject()
    unsubscribeSecond = face.hooks.rolegroupCard.subscribe(() => {})
    await flushMicrotasks()
    assert.equal(secondDeferred.pending.length, 1)
    secondDeferred.pending[0].reject(Object.assign(new Error('catalog network down'), { code: 'network' }))
    await flushMicrotasks()
    assert.equal(thrown.catalogStatus, 'error')
    assert.equal(thrown.lastGoodCatalog, null)
    assert.deepEqual(thrown.catalogError, { kind: 'cold', code: 'network' })
  } finally {
    unsubscribeSecond?.()
    thrown.dispose()
  }
})

await contractCase('catalog 1.2e：latest-wins——B 后发先成功，A 晚到成功不得覆盖 B', async () => {
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  let unsubscribe
  try {
    const face = controller.inject()
    unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
    await flushMicrotasks()
    assert.equal(ctxBundle.pending.length, 1, '首轮请求 A 应在飞')
    const manual = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(ctxBundle.pending.length, 2, 'A 在飞时手动刷新仍须发起 B')
    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups,
      'A 晚到成功不得覆盖 B 的 last-good')
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.ok(proj.catalog.groups.some((group) => group.id === 'provider-b' && group.models.some((model) => model.id === 'b-model')),
      'B 的目录必须保留')
    assert.equal(proj.catalog.groups.some((group) => group.id === 'provider-a'), false,
      'A 的目录不得进入投影')
  } finally {
    unsubscribe?.()
    controller.dispose()
  }
})

await contractCase('catalog 1.2f：latest-wins——A 晚到失败不得污染 B 的 fresh 状态与目录', async () => {
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  let unsubscribe
  try {
    const face = controller.inject()
    unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
    await flushMicrotasks()
    assert.equal(ctxBundle.pending.length, 1)
    const manual = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(ctxBundle.pending.length, 2)
    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.error, null)
    assert.deepEqual(proj.catalog.staleProviders, [])
    assert.ok(proj.catalog.groups.some((group) => group.id === 'provider-b'))
    assert.deepEqual(ctxBundle.calls, ['models/catalog', 'models/catalog'], '迟到的 A 不得触发额外请求')
  } finally {
    unsubscribe?.()
    controller.dispose()
  }
})

await contractCase('catalog 1.2g：在飞失效不丢失——标记 stale、启动尾随请求，旧 A 不转 fresh，尾随 B 才接受为 fresh', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, face, pending } = setup
  try {
    const refreshPromise = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 2)
    const before = controller.catalogInvalidation
    controller.invalidateCatalog()
    assert.equal(controller.catalogInvalidation, before + 1)
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(pending.length, 2, '失效在微任务中合并调度，不得同步多发 RPC')
    await flushMicrotasks()
    assert.equal(pending.length, 3, '在飞期间的失效必须产生尾随刷新请求')

    pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await flushMicrotasks()
    assert.notEqual(controller.catalogStatus, 'fresh', '失效前发出的 A 不得把目录停在 fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_PRIOR_SNAPSHOT.value.groups,
      'A 属于旧 generation，不得覆盖 last-good')
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.groups.some((group) => group.id === 'provider-a'), false)

    pending[2].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.ok(proj.catalog.groups.some((group) => group.id === 'provider-b' && group.models.some((model) => model.id === 'b-model')))
    assert.equal(pending.length, 3, '单次失效只能产生一个尾随请求')
    void refreshPromise
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('catalog: 隐藏期失效且旧请求在飞，重进必须调度尾随；旧请求成功/失败均不得卡 stale', async () => {
  for (const oldOutcome of ['success', 'failure']) {
    const setup = await makeFreshCatalogControllerForContract()
    const { controller, face, pending } = setup
    let unsubscribe = setup.unsubscribe
    try {
      const oldRequest = controller.retryCatalog()
      assert.equal(pending.length, 2)
      unsubscribe() // 旧请求仍在飞时隐藏
      unsubscribe = () => {}
      controller.invalidateCatalog() // 隐藏期只记 invalidation，不发 RPC
      await flushMicrotasks()
      assert.equal(pending.length, 2, `${oldOutcome}: 隐藏期不得新增请求`)
      assert.equal(controller.catalogStatus, 'stale')

      unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
      assert.equal(pending.length, 2, `${oldOutcome}: 重进先在 microtask 合并尾随`)
      if (oldOutcome === 'success') pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
      else pending[1].reject(Object.assign(new Error('old request failed'), { code: 'offline-old-failure' }))
      await oldRequest
      await flushMicrotasks()
      assert.equal(pending.length, 3, `${oldOutcome}: 重进后必须产生恰好一个尾随请求`)

      pending[2].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
      await flushMicrotasks()
      assert.equal(controller.catalogStatus, 'fresh', `${oldOutcome}: 尾随成功后才能恢复 fresh`)
      assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
      assert.equal(pending.length, 3, `${oldOutcome}: 不得重复追加尾随`)
    } finally {
      unsubscribe()
      controller.dispose()
    }
  }
})

await contractCase('catalog 1.2h：修订 partial 语义——P 失败整体仍 fresh，Q 新快照，P 保留旧信息且仅 P 标可能过期、不入确认未注册', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, face, pending } = setup
  try {
    const refreshPromise = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 2)
    pending[1].resolve(cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT))
    await refreshPromise
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh', 'P 查询失败时整体刷新仍可完成并脱离 stale')
    assert.equal(controller.catalogError, null)
    assert.equal(controller.lastGoodCatalog.partial, true)
    assert.deepEqual(controller.lastGoodCatalog.failures, RG_CATALOG_PARTIAL_SNAPSHOT.value.failures)
    assert.deepEqual(controller.lastGoodCatalog.default, { provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' })
    const qInLastGood = controller.lastGoodCatalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(qInLastGood, 'Q 必须来自新快照')
    assert.deepEqual(qInLastGood.models.map((model) => model.id), ['q-new'])

    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.partial, true)
    assert.equal(proj.catalog.error, null)
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P],
      '仅失败的 provider P 标可能过期')
    const q = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(q, 'Q 新快照必须在投影中')
    assert.deepEqual(q.models.map((model) => model.id), ['q-new'])
    assert.ok(q.models.every((model) => model.available === true))
    const p = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_P)
    assert.ok(p, 'P 的旧信息必须保留')
    assert.deepEqual(p.models.map((model) => model.id), ['p-old'], 'P 保留自身旧模型而非新快照')
    assert.equal(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q
      && group.models.some((model) => model.id === 'q-old')), false, 'Q 的旧模型应被新快照替换')

    const gaps = controller.routeGapsOf([
      { toolName: 'role-p', provider: RG_CATALOG_PROVIDER_P, model: 'p-old' },
      { toolName: 'role-q', provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' },
      { toolName: 'role-r', provider: RG_CATALOG_PROVIDER_R, model: 'r-old' },
    ])
    assert.deepEqual(gaps, [{ toolName: 'role-r', provider: RG_CATALOG_PROVIDER_R }],
      'P 失败不得被当作已确认未注册；只有从未确认出现的 R 才是缺口')
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 2.1：last-good 整体替换与状态字段精确断言 ---
await contractCase('controller 2.1：成功快照整体替换 groups/default/failures/partial，不跨代混合字段', async () => {
  const setup = await makeFreshCatalogControllerForContract(RG_CATALOG_PARTIAL_SNAPSHOT)
  const { controller, face, pending } = setup
  try {
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.lastGoodCatalog.partial, true)
    assert.deepEqual(controller.lastGoodCatalog.failures.map((failure) => failure.id), [RG_CATALOG_PROVIDER_P])
    assert.deepEqual(controller.lastGoodCatalog.groups.map((group) => group.id), [RG_CATALOG_PROVIDER_Q])
    assert.deepEqual(controller.lastGoodCatalog.default, { provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' })
    assert.equal(proj.catalog.partial, true)
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
    const firstUpdatedAt = controller.lastGoodCatalog.updatedAt
    assert.equal(typeof firstUpdatedAt, 'string')

    const manual = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 2)
    pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()

    const lastGood = controller.lastGoodCatalog
    assert.deepEqual(lastGood.groups, RG_CATALOG_RESPONSE_B.value.groups,
      '新快照 groups 必须整体替换，不能与旧 Q/P 混合')
    assert.deepEqual(lastGood.default, RG_CATALOG_RESPONSE_B.value.default)
    assert.deepEqual(lastGood.failures, [], '旧 failures 必须清空，不能跨代残留')
    assert.equal(lastGood.partial, false, '旧 partial 标记必须随新快照清除')
    assert.equal(typeof lastGood.updatedAt, 'string')
    assert.equal(Object.isFrozen(lastGood), true)
    assert.equal(Object.isFrozen(lastGood.groups), true)
    assert.deepEqual(Object.keys(lastGood).sort(), ['default', 'failures', 'groups', 'partial', 'updatedAt'])

    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.partial, false)
    assert.deepEqual(proj.catalog.error, null)
    assert.deepEqual(proj.catalog.staleProviders, [])
    assert.equal(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q), false)
    assert.equal(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_P), false)
    assert.ok(proj.catalog.groups.some((group) => group.id === 'provider-b'
      && group.models.some((model) => model.id === 'b-model' && model.available === true)))
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 2.2：latest-wins、同 tick 合并、必有尾随与 dispose ---
await contractCase('controller 2.2a：A 在飞时同 tick 三次失效只合并一个尾随批次（精确 RPC 与发布次数）', async () => {
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  let unsubscribe
  try {
    const face = controller.inject()
    const notices = []
    unsubscribe = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(ctxBundle.pending.length, 1)
    assert.deepEqual(ctxBundle.calls, ['models/catalog'])
    assert.equal(notices.length, 1, '首轮 refreshing 发布一次')
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(notices.length, 2, '首轮 fresh 发布一次')
    assert.equal(controller.catalogGeneration, 1)

    const manual = controller.retryCatalog()
    assert.equal(ctxBundle.pending.length, 2, '手动刷新立即发起 B（A 在飞不早退）')
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(notices.length, 3, '手动刷新刷新中发布一次')
    const invalidationBefore = controller.catalogInvalidation
    controller.invalidateCatalog()
    controller.invalidateCatalog()
    controller.invalidateCatalog()
    assert.equal(controller.catalogInvalidation, invalidationBefore + 3)
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(notices.length, 4, '同 tick 后续失效不重复发布仍为 stale 的投影')
    assert.equal(ctxBundle.pending.length, 2, '失效只安排微任务，不同步发第二个请求')
    await flushMicrotasks()
    assert.equal(ctxBundle.pending.length, 3, '同 tick 三次失效只产生一个尾随请求')
    assert.equal(ctxBundle.calls.length, 3)
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(notices.length, 5, '尾随请求启动发布一次')
    assert.equal(controller.catalogGeneration, 3)

    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await manual
    await flushMicrotasks()
    assert.notEqual(controller.catalogStatus, 'fresh', '旧 A 成功不得把目录停在 fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_PRIOR_SNAPSHOT.value.groups)
    assert.equal(notices.length, 5, '旧 generation 结算不得发布')

    ctxBundle.pending[2].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    assert.equal(notices.length, 6, '尾随 B 成功发布一次 fresh')
    assert.equal(ctxBundle.calls.length, 3, '全过程精确 3 次 models.catalog')
    assert.equal(ctxBundle.pending.length, 3)
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.groups.some((group) => group.id === 'provider-b'), true)
    assert.equal(proj.catalog.groups.some((group) => group.id === 'provider-a'), false)
  } finally {
    unsubscribe?.()
    controller.dispose()
  }
})

await contractCase('controller 2.2b：dispose 后迟到成功/失败/partial 零发布、投影与状态不变且不再发 RPC', async () => {
  const cases = [
    {
      name: '成功',
      settle: (deferred) => deferred.resolve(cloneFixture(RG_CATALOG_RESPONSE_B)),
    },
    {
      name: '失败',
      settle: (deferred) => deferred.reject(Object.assign(new Error('late failure'), { code: 'late-failure' })),
    },
    {
      name: 'partial',
      settle: (deferred) => deferred.resolve(cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT)),
    },
  ]
  for (const item of cases) {
    const ctxBundle = makeDeferredCatalogCtx()
    const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
    const controller = new RolegroupCardController(scope, ctxBundle.ctx)
    const face = controller.inject()
    const notices = []
    const unsubscribe = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(ctxBundle.pending.length, 1, `${item.name} 前置：请求在飞`)
    assert.equal(notices.length, 1)
    controller.dispose()
    const afterDispose = {
      snapshot: cloneFixture(face.hooks.rolegroupCard.getSnapshot()),
      status: controller.catalogStatus,
      lastGood: controller.lastGoodCatalog,
      error: controller.catalogError,
      generation: controller.catalogGeneration,
      calls: [...ctxBundle.calls],
      pending: ctxBundle.pending.length,
      notices: notices.length,
      invalidations: controller.catalogInvalidation,
    }
    controller.retryCatalog()
    controller.invalidateCatalog()
    await flushMicrotasks()
    assert.equal(ctxBundle.calls.length, afterDispose.calls.length, `${item.name}：dispose 后不得再发 RPC`)
    assert.equal(ctxBundle.pending.length, afterDispose.pending, `${item.name}：dispose 后不得追加 deferred 请求`)
    assert.equal(controller.catalogInvalidation, afterDispose.invalidations, `${item.name}：dispose 后失效无效`)

    item.settle(ctxBundle.pending[0])
    await flushMicrotasks()
    assert.equal(notices.length, afterDispose.notices, `${item.name}：dispose 后迟到结算零发布`)
    assert.deepEqual(face.hooks.rolegroupCard.getSnapshot(), afterDispose.snapshot, `${item.name}：投影快照不变`)
    assert.equal(controller.catalogStatus, afterDispose.status, `${item.name}：状态不变`)
    assert.equal(controller.lastGoodCatalog, afterDispose.lastGood, `${item.name}：last-good 引用不变`)
    assert.equal(controller.catalogError, afterDispose.error, `${item.name}：error 不变`)
    assert.equal(controller.catalogGeneration, afterDispose.generation, `${item.name}：generation 不变`)
    assert.equal(scope.calls.mutate.length, 0)
    assert.equal(controller.selectedToolName, 'analyst')
    unsubscribe()
  }
})

await contractCase('controller 2.2c：隐藏期失效只标 stale、不发 RPC，旧 last-good 与 groups 保留', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, face, calls, pending, unsubscribe } = setup
  try {
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogVisible, true)
    unsubscribe()
    assert.equal(controller.catalogVisible, false)
    const before = controller.lastGoodCatalog
    const invalidationBefore = controller.catalogInvalidation
    controller.invalidateCatalog()
    await flushMicrotasks()
    assert.equal(controller.catalogInvalidation, invalidationBefore + 1)
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(controller.lastGoodCatalog, before, '隐藏失效不得清空 last-good')
    assert.deepEqual(calls, ['models/catalog'], '隐藏期失效不得发目录 RPC')
    assert.equal(pending.length, 1)
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'stale')
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_P))
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q))
  } finally {
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 2.3：partial 逐 provider 合并与 stale 安全判据 ---
function makePartialMergeSnapshots() {
  const prior = cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT)
  prior.value.groups[0].models[0].reasoning = { efforts: [{ id: 'low', name: 'Low' }] } // P 旧元数据
  const partial = cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT)
  partial.value.groups[0].models[0].reasoning = { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] }
  return { prior, partial }
}

function makePartialMergeScope() {
  const base = SECTION_ALL()
  const roles = base.roles.map((row) => {
    if (row.toolName === 'analyst') return { ...row, provider: RG_CATALOG_PROVIDER_P, model: 'p-old', reasoningEffort: 'high' }
    if (row.toolName === 'planner') return { ...row, provider: RG_CATALOG_PROVIDER_Q, model: 'q-new', reasoningEffort: 'bogus' }
    if (row.toolName === 'coder') return { ...row, provider: RG_CATALOG_PROVIDER_Q, model: 'q-old', reasoningEffort: 'high' }
    if (row.toolName === 'reviewer') return { ...row, provider: RG_CATALOG_PROVIDER_R, model: 'r-old' }
    if (row.toolName === 'scout') return { ...row, provider: RG_CATALOG_PROVIDER_P, model: 'p-old' }
    if (row.toolName === 'vision') return { ...row, provider: RG_CATALOG_PROVIDER_Q, model: 'q-new' }
    if (row.toolName === 'fallback') return { ...row, provider: 'provider-s', model: 's-old' }
    return row
  })
  return { value: { enabled: true, roles }, base }
}

async function makeFreshPartialMergeSetup() {
  const snapshots = makePartialMergeSnapshots()
  const fixture = makePartialMergeScope()
  const scope = makeFakeScope({ value: fixture.value, base: SECTION_ALL(), user: undefined })
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(scope, ctxBundle.ctx)
  const face = controller.inject()
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  ctxBundle.pending[0].resolve(cloneFixture(snapshots.prior))
  await flushMicrotasks()
  const refresh = controller.retryCatalog()
  await flushMicrotasks()
  ctxBundle.pending[1].resolve(cloneFixture(snapshots.partial))
  await refresh
  await flushMicrotasks()
  return { scope, ctxBundle, pending: ctxBundle.pending, controller, face, unsubscribe, snapshots }
}

await contractCase('controller 2.3a：partial P/Q/R/S 三组结果——仅 P stale、Q 新快照、Q旧/R/S 确认缺失 available:false 且 P 不入 gap', async () => {
  const setup = await makeFreshPartialMergeSetup()
  const { controller, face, scope, ctxBundle } = setup
  try {
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'fresh')
    assert.equal(proj.catalog.partial, true)
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
    assert.deepEqual(proj.routeGaps, [
      { toolName: 'reviewer', provider: RG_CATALOG_PROVIDER_R },
      { toolName: 'fallback', provider: 'provider-s' },
    ], '只有已确认缺失的 R/S 是 gap；失败的 P 不是确认未注册')

    const p = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_P)
    assert.ok(p, 'P 旧 group 必须保留')
    assert.deepEqual(p.models.map((model) => model.id), ['p-old'])
    assert.equal(p.models[0].available, true, 'P 旧信息保留为旧值，不是确认缺失的 available:false')
    const q = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_Q)
    assert.ok(q, 'Q 新 group 必须存在')
    assert.equal(q.models.find((model) => model.id === 'q-new').available, true)
    assert.equal(q.models.find((model) => model.id === 'q-old').available, false,
      'Q old 已被新快照确认缺失，绑定旧模型保留为 available:false')
    const r = proj.catalog.groups.find((group) => group.id === RG_CATALOG_PROVIDER_R)
    assert.equal(r.models.find((model) => model.id === 'r-old').available, false)
    const s = proj.catalog.groups.find((group) => group.id === 'provider-s')
    assert.equal(s.models.find((model) => model.id === 's-old').available, false)

    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_P, 'p-old'), undefined,
      'provider 级 stale 关闭 P 的旧 reasoning 硬校验')
    assert.deepEqual(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), ['low', 'high'],
      'Q 已 fresh 确认，reasoning 硬校验恢复')
    assert.equal(proj.rows.find((row) => row.toolName === 'analyst').invalidFields.includes('reasoningEffort'), false)
    assert.equal(proj.rows.find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), true)

    controller.fillUnavailableRoutes()
    proj = face.hooks.rolegroupCard.getSnapshot()
    const analyst = proj.rows.find((row) => row.toolName === 'analyst')
    const coder = proj.rows.find((row) => row.toolName === 'coder')
    const reviewer = proj.rows.find((row) => row.toolName === 'reviewer')
    const fallback = proj.rows.find((row) => row.toolName === 'fallback')
    assert.deepEqual([analyst.provider, analyst.model], [RG_CATALOG_PROVIDER_P, 'p-old'], 'P 缺口不得被补齐/改绑')
    assert.deepEqual([coder.provider, coder.model], [RG_CATALOG_PROVIDER_Q, 'q-old'], '已存但模型缺失的绑定不得被改绑')
    assert.deepEqual([reviewer.provider, reviewer.model], [RG_CATALOG_PROVIDER_Q, 'q-new'],
      '已确认缺失的 R 可按新默认路由补齐草稿')
    assert.deepEqual([fallback.provider, fallback.model], [RG_CATALOG_PROVIDER_Q, 'q-new'])
    assert.deepEqual(proj.routeGaps, [], '补齐已确认缺失后无剩余 provider gap')
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
    assert.equal(scope.calls.mutate.length, 0, '目录合并/补齐只改草稿，零 scope.mutate')
    assert.equal(ctxBundle.calls.length, 2)
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('controller 2.3b：全局 stale/refreshing/暖 error 关闭全部补齐与 reasoning 硬校验，fresh 且确认后只恢复 Q', async () => {
  const setup = await makeFreshPartialMergeSetup()
  const { controller, face, pending, scope, snapshots } = setup
  try {
    face.editRole('coder', 'summary', 'partial draft survives stale')
    const draftSnapshot = JSON.stringify(controller.draftRows())
    const selection = controller.selectedToolName
    assert.equal(face.hooks.rolegroupCard.getSnapshot().rows
      .find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), true)
    assert.equal(face.hooks.rolegroupCard.getSnapshot().rows
      .find((row) => row.toolName === 'analyst').invalidFields.includes('reasoningEffort'), false)

    controller.invalidateCatalog()
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), undefined)
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_P, 'p-old'), undefined)
    let proj = face.hooks.rolegroupCard.getSnapshot()
    // 3.3 依据：stale 下仍需向 UI 展示旧 last-good 的已确认缺口，好让补齐按钮以真实 disabled 呈现；
    // 展示（routeGaps）与可操作（catalog.actionable/fill 门槛）分离：fill 仍必须 no-op，草稿不变。
    assert.equal(proj.catalog.actionable, false, '全局 stale 不可操作')
    assert.deepEqual(proj.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'],
      '全局 stale 保留旧 last-good 缺口只读展示；P 失败仍不产生 gap')
    assert.equal(proj.rows.find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), false,
      'stale 下旧 reasoning 元数据只展示，不新增 invalidFields')
    assert.equal(proj.rows.find((row) => row.toolName === 'analyst').invalidFields.includes('reasoningEffort'), false)
    controller.fillUnavailableRoutes()
    assert.equal(JSON.stringify(controller.draftRows()), draftSnapshot, 'stale 下 fill 前后草稿序列化必须完全相同')
    assert.equal(controller.selectedToolName, selection)
    assert.equal(scope.calls.mutate.length, 0)

    await flushMicrotasks()
    assert.equal(pending.length, 3, 'setup 已有 2 次（初载 + partial），失效再发第 3 个请求')
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), undefined,
      '带未处理失效的 refreshing 同等关闭硬校验')
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.actionable, false)
    assert.deepEqual(proj.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'])
    controller.fillUnavailableRoutes()
    assert.equal(JSON.stringify(controller.draftRows()), draftSnapshot, 'refreshing 下 fill 仍须 no-op')

    pending[2].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'error')
    assert.deepEqual(controller.catalogError, { kind: 'warm', code: 'catalog-warm-failure' })
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), undefined)
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_P, 'p-old'), undefined)
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.actionable, false)
    assert.deepEqual(proj.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'])
    assert.equal(proj.rows.find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), false,
      '暖 error 下旧元数据不得新增 reasoningEffort 错误')
    controller.fillUnavailableRoutes()
    assert.equal(JSON.stringify(controller.draftRows()), draftSnapshot, '暖 error 下 fill 也不得改草稿')

    const retry = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 4)
    pending[3].resolve(cloneFixture(snapshots.partial))
    await retry
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.deepEqual(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), ['low', 'high'])
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_P, 'p-old'), undefined,
      '恢复 fresh 后 P 仍为 provider 级 stale，只禁用 P')
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
    assert.equal(proj.rows.find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), true,
      'fresh 且 Q 已确认后恢复 reasoningEffort 硬校验')
    assert.equal(proj.rows.find((row) => row.toolName === 'analyst').invalidFields.includes('reasoningEffort'), false)
    assert.deepEqual(proj.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'])

    controller.fillUnavailableRoutes()
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.deepEqual([proj.rows.find((row) => row.toolName === 'analyst').provider,
      proj.rows.find((row) => row.toolName === 'analyst').model], [RG_CATALOG_PROVIDER_P, 'p-old'])
    assert.deepEqual([proj.rows.find((row) => row.toolName === 'reviewer').provider,
      proj.rows.find((row) => row.toolName === 'reviewer').model], [RG_CATALOG_PROVIDER_Q, 'q-new'])
    assert.equal(scope.calls.mutate.length, 0)
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('controller 2.3c：手动从 fresh 刷新且无新失效时旧 last-good 仍可用，不误当全局 stale', async () => {
  const setup = await makeFreshPartialMergeSetup()
  const { controller, face, pending, scope } = setup
  try {
    const invalidationBefore = controller.catalogInvalidation
    const manual = controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(pending.length, 3)
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(controller.catalogInvalidation, invalidationBefore)
    let proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'refreshing')
    assert.deepEqual(proj.catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_P))
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q
      && group.models.some((model) => model.id === 'q-new' && model.available === true)))
    assert.deepEqual(proj.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'],
      '无新失效的 refreshing 仍可操作旧 last-good 的已确认缺口')
    assert.deepEqual(controller.effortsOf(RG_CATALOG_PROVIDER_Q, 'q-new'), ['low', 'high'],
      'Q 仍处于已确认 fresh 版本，硬校验可用')
    assert.equal(controller.effortsOf(RG_CATALOG_PROVIDER_P, 'p-old'), undefined,
      'P 仍处于 provider 级 stale')
    assert.equal(proj.rows.find((row) => row.toolName === 'planner').invalidFields.includes('reasoningEffort'), true,
      '手动刷新的无失效 refreshing 不得误删确认元数据的硬校验')
    assert.equal(scope.calls.mutate.length, 0)

    controller.fillUnavailableRoutes()
    proj = face.hooks.rolegroupCard.getSnapshot()
    assert.deepEqual([proj.rows.find((row) => row.toolName === 'analyst').provider,
      proj.rows.find((row) => row.toolName === 'analyst').model], [RG_CATALOG_PROVIDER_P, 'p-old'])
    assert.deepEqual([proj.rows.find((row) => row.toolName === 'reviewer').provider,
      proj.rows.find((row) => row.toolName === 'reviewer').model], [RG_CATALOG_PROVIDER_Q, 'q-new'],
    '无新失效的 refreshing 仍可按旧 last-good 补齐已确认缺口')
    assert.equal(scope.calls.mutate.length, 0)

    pending[2].resolve(cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.deepEqual(face.hooks.rolegroupCard.getSnapshot().catalog.staleProviders, [RG_CATALOG_PROVIDER_P])
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 2.4：目录刷新与角色配置隔离、无 TTL ---
function makeCatalogIsolationScope() {
  const base = SECTION_ALL()
  const roles = base.roles.map((row, index) => ({
    ...row,
    provider: row.toolName === 'analyst' ? RG_CATALOG_PROVIDER_P
      : row.toolName === 'coder' ? RG_CATALOG_PROVIDER_Q : row.provider,
    model: row.toolName === 'analyst' ? 'p-old'
      : row.toolName === 'coder' ? 'q-new' : row.model,
    fallbackModels: [
      `backup-${index}-a/model-a`,
      `backup-${index}-b/model-b`,
      'deepseek-account/deepseek-flash',
    ],
  }))
  return makeFakeScope({ value: { enabled: true, roles }, base: SECTION_ALL(), user: undefined })
}

await contractCase('controller 2.4a：刷新成功/暖失败/partial/乱序/dispose 均不改草稿、已存 rows、选择、主路由与多条 fallbackModels', async () => {
  const scope = makeCatalogIsolationScope()
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(scope, ctxBundle.ctx)
  const face = controller.inject()
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT))
  await flushMicrotasks()
  assert.equal(controller.catalogStatus, 'fresh')

  face.selectRole('coder')
  face.editRole('coder', 'summary', 'unsaved catalog isolation draft')
  face.editRole('analyst', 'model', 'p-old-edited')
  const expected = {
    draftSerialized: JSON.stringify(controller.draftRows()),
    draftRows: cloneFixture(controller.draftRows()),
    selectedToolName: controller.selectedToolName,
    effectiveRows: cloneFixture(controller.effectiveRows()),
    savedValue: cloneFixture(scope.getSnapshot().value),
    routes: controller.draftRows().map((row) => [row.toolName, row.provider, row.model]),
    fallbacks: new Map(controller.draftRows().map((row) => [row.toolName, cloneFixture(row.fallbackModels)])),
  }
  assert.equal(expected.selectedToolName, 'coder')
  assert.equal(expected.draftRows.find((row) => row.toolName === 'coder').summary, 'unsaved catalog isolation draft')
  assert.equal(expected.draftRows.find((row) => row.toolName === 'analyst').model, 'p-old-edited')
  for (const row of expected.draftRows) assert.equal(row.fallbackModels.length, 3, 'fixture 必须含多条备用链')

  let repairCalls = 0
  const originalRepair = controller.repairSelection.bind(controller)
  controller.repairSelection = (...args) => {
    repairCalls += 1
    return originalRepair(...args)
  }
  const assertIsolation = (stage) => {
    assert.equal(repairCalls, 0, `${stage}：目录刷新不得调用 repairSelection`)
    assert.equal(scope.calls.mutate.length, 0, `${stage}：不得调用 scope.mutate`)
    assert.equal(scope.calls.unset.length, 0, `${stage}：不得 unset 配置`)
    assert.equal(JSON.stringify(controller.draftRows()), expected.draftSerialized, `${stage}：草稿序列化不变`)
    assert.deepEqual(controller.draftRows(), expected.draftRows, `${stage}：未保存编辑逐项不变`)
    assert.equal(controller.selectedToolName, expected.selectedToolName, `${stage}：当前选择不变`)
    assert.deepEqual(controller.effectiveRows(), expected.effectiveRows, `${stage}：已存/生效 rows 不变`)
    assert.deepEqual(scope.getSnapshot().value, expected.savedValue, `${stage}：scope 已存配置不变`)
    assert.deepEqual(controller.draftRows().map((row) => [row.toolName, row.provider, row.model]),
      expected.routes, `${stage}：主路由与模型不得自动改绑`)
    for (const row of controller.draftRows()) {
      assert.deepEqual(row.fallbackModels, expected.fallbacks.get(row.toolName),
        `${stage}：${row.toolName} 多条 fallbackModels 逐项不变`)
    }
  }
  try {
    let manual = controller.retryCatalog()
    await flushMicrotasks()
    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assertIsolation('刷新成功')

    manual = controller.retryCatalog()
    await flushMicrotasks()
    ctxBundle.pending[2].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'error')
    assertIsolation('暖失败')

    manual = controller.retryCatalog()
    await flushMicrotasks()
    ctxBundle.pending[3].resolve(cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT))
    await manual
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.lastGoodCatalog.partial, true)
    assertIsolation('partial')

    const first = controller.retryCatalog()
    await flushMicrotasks()
    const second = controller.retryCatalog()
    await flushMicrotasks()
    ctxBundle.pending[5].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await second
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assertIsolation('乱序 B 成功')
    ctxBundle.pending[4].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await first
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    assertIsolation('乱序 A 迟到')

    const late = controller.retryCatalog()
    await flushMicrotasks()
    controller.dispose()
    ctxBundle.pending[6].resolve(cloneFixture(RG_CATALOG_PARTIAL_SNAPSHOT))
    await late
    await flushMicrotasks()
    assertIsolation('dispose 迟到 partial')
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(scope.calls.mutate.length, 0)
  } finally {
    unsubscribe?.()
    controller.dispose()
  }
})

await contractCase('controller 2.4b：无 TTL/定时器——假时钟推进 7 天不增加 RPC，路由/备用链不变', async () => {
  const fakeTimers = makeFakeTimers()
  const realSetTimeout = globalThis.setTimeout
  const realSetInterval = globalThis.setInterval
  const registrations = []
  globalThis.setTimeout = (fn, delay) => {
    registrations.push(['setTimeout', delay])
    return fakeTimers.setTimeoutFn(fn, delay)
  }
  globalThis.setInterval = (fn, delay) => {
    registrations.push(['setInterval', delay])
    return fakeTimers.setTimeoutFn(fn, delay)
  }
  let setup
  try {
    setup = await makeFreshCatalogControllerForContract()
    const { controller, scope, face, calls, pending } = setup
    assert.equal(registrations.length, 0, '目录 controller 生命周期内不得注册 setTimeout/setInterval')
    const callsBefore = [...calls]
    const pendingBefore = pending.length
    const lastGoodBefore = controller.lastGoodCatalog
    const savedValueBefore = cloneFixture(scope.getSnapshot().value)
    const effectiveBefore = cloneFixture(controller.effectiveRows())
    const selectedBefore = controller.selectedToolName
    const projBefore = cloneFixture(face.hooks.rolegroupCard.getSnapshot().catalog)

    fakeTimers.advance(7 * 24 * 60 * 60 * 1000)
    await flushMicrotasks()
    assert.deepEqual(calls, callsBefore, '假时钟推进不得触发目录 RPC')
    assert.equal(pending.length, pendingBefore)
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.lastGoodCatalog, lastGoodBefore)
    assert.deepEqual(face.hooks.rolegroupCard.getSnapshot().catalog, projBefore)
    assert.deepEqual(scope.getSnapshot().value, savedValueBefore)
    assert.deepEqual(controller.effectiveRows(), effectiveBefore)
    assert.equal(controller.selectedToolName, selectedBefore)

    const controllerSrc = readFileSync(fileURLToPath(new URL('../src/client/controller.js', import.meta.url)), 'utf8')
    assert.equal(/setTimeout|setInterval/.test(controllerSrc), false, 'controller 不得含定时器/TTL 分支')
    assert.equal(controllerSrc.includes('Date.now'), false, 'controller 不得做基于时钟的 TTL 过期判断')
  } finally {
    globalThis.setTimeout = realSetTimeout
    globalThis.setInterval = realSetInterval
    setup?.unsubscribe()
    setup?.controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 3.1：可见性驱动、重进门控与常驻手动刷新 ---
await contractCase('controller 3.1a：未打开零预取；隐藏期五类事件+reset 只标 stale 不 RPC；listener 计数与退订幂等', async () => {
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  const face = controller.inject()
  try {
    assert.equal(controller.catalogVisible, false)
    for (const { event } of RG_CATALOG_EVENT_NAMES) {
      controller.invalidateCatalog()
      assert.equal(controller.catalogStatus, 'stale', `${event}：未打开时只标 stale`)
      assert.equal(controller.catalogVisible, false)
    }
    await flushMicrotasks()
    assert.equal(controller.catalogInvalidation, RG_CATALOG_EVENT_NAMES.length)
    assert.deepEqual(ctxBundle.calls, [], '从未订阅/打开时事件不得预取目录')
    assert.equal(ctxBundle.pending.length, 0)
    assert.equal(controller.lastGoodCatalog, null)

    const firstNotices = []
    const unsubFirst = face.hooks.rolegroupCard.subscribe(() => firstNotices.push(1))
    assert.equal(controller.catalogVisible, true)
    assert.deepEqual(ctxBundle.calls, ['models/catalog'], '首次订阅只发一次懒加载')
    assert.equal(ctxBundle.pending.length, 1)
    assert.equal(firstNotices.length, 1, '首次 refreshing 发布一次')

    const secondNotices = []
    const unsubSecond = face.hooks.rolegroupCard.subscribe(() => secondNotices.push(1))
    assert.equal(ctxBundle.pending.length, 1, '已有在飞请求时增加订阅不得重复 RPC')
    assert.equal(secondNotices.length, 0)
    unsubFirst()
    unsubFirst()
    assert.equal(controller.catalogVisible, true, '重复退订无副作用，仍有第二个 listener')
    unsubSecond()
    assert.equal(controller.catalogVisible, false, '末次退订后可见性关闭')

    const thirdNotices = []
    const unsubThird = face.hooks.rolegroupCard.subscribe(() => thirdNotices.push(1))
    assert.equal(controller.catalogVisible, true)
    assert.equal(ctxBundle.pending.length, 1, '在飞请求期间离开再重进不得重复发 RPC')
    assert.deepEqual(ctxBundle.calls, ['models/catalog'])
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(thirdNotices.length, 1, '重进后 onFirst 不发布，结果 fresh 发布一次')
    unsubThird()
    assert.equal(controller.catalogVisible, false)

    const noticesAtHide = thirdNotices.length
    const lastGood = controller.lastGoodCatalog
    const invalidationBefore = controller.catalogInvalidation
    for (const { event } of RG_CATALOG_EVENT_NAMES) {
      controller.invalidateCatalog()
      assert.equal(controller.catalogStatus, 'stale', `${event}：隐藏期失效只标 stale`)
    }
    await flushMicrotasks()
    assert.equal(controller.catalogInvalidation, invalidationBefore + RG_CATALOG_EVENT_NAMES.length)
    assert.equal(controller.catalogStatus, 'stale')
    assert.equal(controller.lastGoodCatalog, lastGood, '隐藏期失效不得清空 last-good')
    assert.equal(ctxBundle.calls.length, 1, '隐藏期五类事件与 connection/reset 均不得发 RPC')
    assert.equal(ctxBundle.pending.length, 1)
    assert.equal(thirdNotices.length, noticesAtHide, '末次退订后 listener 不再收到发布')
    const proj = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(proj.catalog.status, 'stale')
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_P))
    assert.ok(proj.catalog.groups.some((group) => group.id === RG_CATALOG_PROVIDER_Q))

    controller.dispose()
    const invalidationAfterDispose = controller.catalogInvalidation
    controller.invalidateCatalog()
    controller.retryCatalog()
    await flushMicrotasks()
    assert.equal(controller.catalogInvalidation, invalidationAfterDispose)
    assert.equal(ctxBundle.calls.length, 1, 'dispose 后事件/手动动作不得再发 RPC')
    assert.equal(ctxBundle.pending.length, 1)
  } finally {
    controller.dispose()
  }
})

await contractCase('controller 3.1b：fresh 重进零额外请求，不发布不重复', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  try {
    assert.equal(setup.controller.catalogStatus, 'fresh')
    setup.unsubscribe()
    assert.equal(setup.controller.catalogVisible, false)
    const notices = []
    const unsub = setup.face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(setup.controller.catalogVisible, true)
    assert.equal(setup.calls.length, 1, 'fresh 重进不得新增 models/catalog')
    assert.equal(setup.pending.length, 1)
    assert.equal(setup.controller.catalogStatus, 'fresh')
    assert.equal(notices.length, 0, 'fresh 重进不发布新状态')
    unsub()
    assert.equal(setup.controller.catalogVisible, false)
  } finally {
    setup.controller.dispose()
  }
})

await contractCase('controller 3.1c：隐藏失效 stale 后重进恰好一次请求并恢复 fresh', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  try {
    setup.unsubscribe()
    setup.controller.invalidateCatalog()
    await flushMicrotasks()
    assert.equal(setup.controller.catalogStatus, 'stale')
    assert.equal(setup.calls.length, 1, '隐藏失效不发 RPC')
    const notices = []
    const unsub = setup.face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(setup.controller.catalogVisible, true)
    assert.equal(setup.controller.catalogStatus, 'refreshing')
    assert.equal(setup.calls.length, 2, 'stale 重进恰好新增一次请求')
    assert.equal(setup.pending.length, 2)
    assert.equal(notices.length, 1, '重进启动 refreshing 发布一次')
    setup.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await flushMicrotasks()
    assert.equal(setup.controller.catalogStatus, 'fresh')
    assert.equal(notices.length, 2, 'fresh 结果发布一次')
    assert.equal(setup.calls.length, 2)
    assert.deepEqual(setup.controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    unsub()
  } finally {
    setup.controller.dispose()
  }
})

await contractCase('controller 3.1d：冷 error 重进恰好一次请求并脱离 error', async () => {
  const ctxBundle = makeDeferredCatalogCtx()
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  const face = controller.inject()
  try {
    const first = face.hooks.rolegroupCard.subscribe(() => {})
    assert.equal(ctxBundle.pending.length, 1)
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_COLD_ERROR_RESPONSE))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'error')
    assert.equal(controller.lastGoodCatalog, null)
    assert.equal(ctxBundle.calls.length, 1)
    first()
    assert.equal(controller.catalogVisible, false)

    const notices = []
    const second = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(controller.catalogVisible, true)
    assert.equal(controller.catalogStatus, 'refreshing')
    assert.equal(ctxBundle.calls.length, 2, '冷 error 重进恰好新增一次请求')
    assert.equal(ctxBundle.pending.length, 2)
    assert.equal(notices.length, 1)
    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await flushMicrotasks()
    assert.equal(controller.catalogStatus, 'fresh')
    assert.equal(controller.catalogError, null)
    assert.equal(notices.length, 2)
    assert.equal(ctxBundle.calls.length, 2)
    assert.deepEqual(controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    second()
  } finally {
    controller.dispose()
  }
})

await contractCase('controller 3.1e：暖 error 保留旧值；重进恰好一次请求并恢复 fresh', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  try {
    const priorGroups = cloneFixture(setup.controller.lastGoodCatalog.groups)
    const manual = setup.controller.retryCatalog()
    await flushMicrotasks()
    setup.pending[1].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await manual
    await flushMicrotasks()
    assert.equal(setup.controller.catalogStatus, 'error')
    assert.deepEqual(setup.controller.catalogError, { kind: 'warm', code: 'catalog-warm-failure' })
    assert.deepEqual(setup.controller.lastGoodCatalog.groups, priorGroups)
    assert.equal(setup.calls.length, 2)
    setup.unsubscribe()
    assert.equal(setup.controller.catalogVisible, false)

    const notices = []
    const unsub = setup.face.hooks.rolegroupCard.subscribe(() => notices.push(1))
    assert.equal(setup.controller.catalogVisible, true)
    assert.equal(setup.controller.catalogStatus, 'refreshing')
    assert.equal(setup.calls.length, 3, '暖 error 重进恰好新增一次请求')
    assert.equal(setup.pending.length, 3)
    assert.equal(notices.length, 1)
    setup.pending[2].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await flushMicrotasks()
    assert.equal(setup.controller.catalogStatus, 'fresh')
    assert.equal(setup.controller.catalogError, null)
    assert.equal(notices.length, 2)
    assert.equal(setup.calls.length, 3)
    assert.deepEqual(setup.controller.lastGoodCatalog.groups, RG_CATALOG_RESPONSE_B.value.groups)
    unsub()
  } finally {
    setup.controller.dispose()
  }
})

await contractCase('controller 3.1f：无 last-good 的 fresh/refreshing 防御状态重进也必须重拉一次', async () => {
  for (const status of ['fresh', 'refreshing']) {
    const ctxBundle = makeDeferredCatalogCtx()
    const controller = new RolegroupCardController(
      makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
      ctxBundle.ctx,
    )
    const face = controller.inject()
    try {
      // 防御性损坏状态：名义上 fresh/refreshing，但缺 last-good 且当前无在飞请求。
      controller.catalogStatus = status
      controller.lastGoodCatalog = null
      controller.catalogRequestPending = false
      const notices = []
      const unsub = face.hooks.rolegroupCard.subscribe(() => notices.push(1))
      assert.equal(controller.catalogVisible, true)
      assert.equal(controller.catalogStatus, 'refreshing', `${status}/无 last-good 必须启动刷新`)
      assert.deepEqual(ctxBundle.calls, ['models/catalog'], `${status}/无 last-good 必须恰好发一次请求`)
      assert.equal(ctxBundle.pending.length, 1)
      assert.equal(notices.length, 1)
      ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_PRIOR_SNAPSHOT))
      await flushMicrotasks()
      assert.equal(controller.catalogStatus, 'fresh')
      assert.ok(controller.lastGoodCatalog !== null)
      unsub()
    } finally {
      controller.dispose()
    }
  }
})

await contractCase('controller 3.1g：手动刷新在 fresh/stale/error 三态都立即新增一次请求', async () => {
  const fresh = await makeFreshCatalogControllerForContract()
  try {
    assert.equal(fresh.calls.length, 1)
    const manual = fresh.controller.retryCatalog()
    assert.equal(fresh.calls.length, 2, 'fresh 手动刷新立即 +1')
    assert.equal(fresh.pending.length, 2)
    assert.equal(fresh.controller.catalogStatus, 'refreshing')
    fresh.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(fresh.controller.catalogStatus, 'fresh')
  } finally {
    fresh.controller.dispose()
  }

  const stale = await makeFreshCatalogControllerForContract()
  try {
    stale.unsubscribe()
    stale.controller.invalidateCatalog()
    assert.equal(stale.controller.catalogStatus, 'stale')
    assert.equal(stale.calls.length, 1)
    const manual = stale.controller.retryCatalog()
    assert.equal(stale.calls.length, 2, 'stale 手动刷新立即 +1')
    assert.equal(stale.pending.length, 2)
    assert.equal(stale.controller.catalogStatus, 'refreshing')
    stale.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(stale.controller.catalogStatus, 'fresh')
  } finally {
    stale.controller.dispose()
  }

  const ctxBundle = makeDeferredCatalogCtx()
  const errored = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined }),
    ctxBundle.ctx,
  )
  const face = errored.inject()
  try {
    const unsub = face.hooks.rolegroupCard.subscribe(() => {})
    ctxBundle.pending[0].resolve(cloneFixture(RG_CATALOG_COLD_ERROR_RESPONSE))
    await flushMicrotasks()
    assert.equal(errored.catalogStatus, 'error')
    assert.equal(ctxBundle.calls.length, 1)
    const manual = errored.retryCatalog()
    assert.equal(ctxBundle.calls.length, 2, 'error 手动刷新立即 +1')
    assert.equal(ctxBundle.pending.length, 2)
    assert.equal(errored.catalogStatus, 'refreshing')
    ctxBundle.pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await manual
    await flushMicrotasks()
    assert.equal(errored.catalogStatus, 'fresh')
    assert.equal(ctxBundle.calls.length, 2)
    unsub()
  } finally {
    errored.dispose()
  }
})

// --- v0.8：接管态面板显示**整张生效表**（未列出的内置角色补成普通行，携带内置备用链）---
ok('controller: 接管态 rows = 整张生效表（含未覆盖的内置角色，带内置路由与备用链）（v0.8/AC-1）', () => {
  const withoutVision = SECTION_ALL().roles.filter((r) => r.toolName !== 'vision') // 模拟老用户：当前 7 行里只覆盖 6 行
  const scope = makeFakeScope({ value: { roles: withoutVision, enabled: true }, base: SECTION_ALL() })
  const snap = new RolegroupCardController(scope, IDLE_CTX()).inject().hooks.rolegroupCard.getSnapshot()
  assert.equal(snap.takeover, true)
  assert.equal(snap.rows.length, BUILTIN_COUNT, '接管态必须显示整张生效表（6 覆盖 + 1 内置补全）')
  assert.deepEqual(snap.rows.map((r) => r.toolName), Object.keys(DEFAULT_ROLES), '顺序按内置表')
  const vision = snap.rows.find((r) => r.toolName === 'vision')
  assert.equal(vision.provider, 'qwen-token-plan-cn')
  assert.equal(vision.model, 'qwen3.8-flash')
  assert.deepEqual(vision.fallbackModels, DEFAULT_ROLES.vision.fallbackModels, '补全的行必须带上内置备用链')
  assert.equal(vision.isCustom, false, 'vision 是内置角色，不是自定义行（因此没有删除按钮）')
  assert.equal(snap.dirty, false, '补全不得把自己算成「有改动」')
})

ok('controller: 历史遗留的「fallbackModels 字段缺失」内置行会被补回内置链（v0.8/AC-5）', () => {
  // 真实场景：0.7.0 之前面板保存的 7 行没有 fallbackModels（面板层当时不携带链）→ 字段缺失。
  // 显式 fallbackModels:[] 是另一种用户语义，不得走这条历史迁移。
  const legacy = SECTION_ALL().roles
    .filter((r) => r.toolName !== 'vision')
    .map((r) => { const { fallbackModels: _dropped, ...rest } = r; return rest })
  assert.equal(legacy.some((r) => r.fallbackModels !== undefined), false, '前置：这批行确实没有链')
  const snap = new RolegroupCardController(
    makeFakeScope({ value: { roles: legacy, enabled: true }, base: SECTION_ALL() }), IDLE_CTX(),
  ).inject().hooks.rolegroupCard.getSnapshot()
  assert.equal(snap.rows.length, BUILTIN_COUNT)
  for (const row of snap.rows) {
    assert.ok(Array.isArray(row.fallbackModels) && row.fallbackModels.length > 0,
      `${row.toolName} 必须补回内置链（否则主路由不可用即剪枝）`)
  }
  // 期望值直接引用内置表：链顺序/内容调整时不用再改测试
  assert.deepEqual(snap.rows.find((r) => r.toolName === 'vision').fallbackModels,
    DEFAULT_ROLES.vision.fallbackModels)
  assert.deepEqual(snap.rows.find((r) => r.toolName === 'analyst').fallbackModels,
    DEFAULT_ROLES.analyst.fallbackModels)
  assert.equal(snap.dirty, false, '补链不得把投影算成「有改动」')
})

ok('controller: 保存整表时**每行都带 fallbackModels**（显式配置不再丢链）（v0.8/AC-2）', async () => {
  const withoutVision = SECTION_ALL().roles.filter((r) => r.toolName !== 'vision')
  const calls = []
  const scope = makeFakeScope({ value: { roles: withoutVision, enabled: true }, base: SECTION_ALL() })
  scope.mutate = async (ops, revision) => { calls.push({ ops, revision }); return revision + 1 }
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('coder', 'model', 'k3-edited')
  await face.save()
  assert.equal(calls.length, 1)
  const roles = calls[0].ops.find((op) => op.path.join('.') === 'roles').value
  assert.equal(roles.length, BUILTIN_COUNT, '整表保存')
  for (const row of roles) {
    assert.ok(Array.isArray(row.fallbackModels) && row.fallbackModels.length > 0,
      `${row.toolName} 必须随行带回备用链（否则保存即丢降级）`)
  }
  assert.deepEqual(roles.find((r) => r.toolName === 'vision').fallbackModels,
    DEFAULT_ROLES.vision.fallbackModels)
})

ok('controller: 自定义角色追加在内置之后；未接管时不做补全（v0.8/AC-1 边界）', () => {
  const withCustom = [
    ...SECTION_ALL().roles,
    { toolName: 'my_role', provider: 'kimi-coding', model: 'k3', persona: 'p', summary: 's' },
  ]
  const taken = new RolegroupCardController(
    makeFakeScope({ value: { roles: withCustom, enabled: true }, base: SECTION_ALL() }), IDLE_CTX(),
  )
  const rows = taken.inject().hooks.rolegroupCard.getSnapshot().rows
  assert.deepEqual(rows.map((r) => r.toolName), [...Object.keys(DEFAULT_ROLES), 'my_role'])
  assert.equal(rows.at(-1).isCustom, true)

  // 未接管：rows 来自 host 快照预填（本来就是整张表），不得再补一遍
  const plain = new RolegroupCardController(makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX())
  assert.equal(plain.inject().hooks.rolegroupCard.getSnapshot().rows.length, BUILTIN_COUNT)
})

ok('controller: 遗留 scribe 作为自定义行保留、旧 coder persona 不变且零自动 mutate', () => {
  const rows = legacyPanelRows()
  const before = JSON.stringify(rows)
  const scope = makeFakeScope({ value: { enabled: true, roles: rows }, base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.length, 8)
  assert.deepEqual(proj.rows.map((r) => r.toolName), [...BUILTIN_ROLE_NAMES, 'scribe'])
  const scribe = proj.rows.at(-1)
  assert.equal(scribe.isCustom, true)
  assert.equal(scribe.provider, LEGACY_SCRIBE_ROW.provider)
  assert.equal(scribe.model, LEGACY_SCRIBE_ROW.model)
  assert.equal(scribe.persona, LEGACY_SCRIBE_ROW.persona)
  assert.equal(scribe.summary, LEGACY_SCRIBE_ROW.summary)
  assert.deepEqual(scribe.fallbackModels, LEGACY_SCRIBE_ROW.fallbackModels)
  assert.equal(proj.rows.find((r) => r.toolName === 'coder').persona, LEGACY_CODER_PERSONA)
  assert.equal(scope.calls.mutate.length, 0, '构造与投影不得自动迁移配置')
  assert.equal(scope.calls.unset.length, 0)
  assert.equal(JSON.stringify(rows), before, '投影不得改写遗留输入行')

  face.selectRole('scribe')
  face.removeRole('scribe')
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(proj.rows.map((r) => r.toolName), BUILTIN_ROLE_NAMES,
    'legacy scribe 必须走自定义删除路径，不得被内置行保护挡住')
  assert.equal(proj.dirty, true)
  assert.equal(scope.calls.mutate.length, 0, '删除只起草稿，不自动保存')
})

// --- v0.17 role-card pure projections: grouping/model counts/status combinations ---
ok('v0.17/bindings: providerGroups 保持组内原序、空 provider 沉底，不再接收 pin', () => {
  const rows = [
    { toolName: 'empty', provider: '', model: 'none' },
    { toolName: 'a', provider: 'p1', model: 'm1' },
    { toolName: 'b', provider: 'p2', model: 'm2' },
    { toolName: 'c', provider: 'p1', model: 'm3' },
  ]
  assert.deepEqual(providerGroups(rows), [
    { provider: 'p1', rows: [rows[1], rows[3]] },
    { provider: 'p2', rows: [rows[2]] },
    { provider: '', rows: [rows[0]] },
  ])
  assert.equal(providerGroups.length, 1, 'pin 只服务行内展开；卡片墙不得保留该参数')
  assert.deepEqual(providerGroups(rows).find((group) => group.provider === 'p1').rows.map((row) => row.toolName), ['a', 'c'],
    '纯函数不得改写输入行的 provider')
})

ok('v0.16/bindings: distinctModels 按 provider+model 去重，fallbackCount/routeText 精确', () => {
  const rows = [
    { toolName: 'a', provider: 'p1', model: 'm1', fallbackModels: ['f/1', 'f/2'] },
    { toolName: 'b', provider: 'p1', model: 'm1' },
    { toolName: 'c', provider: 'p1', model: 'm2', fallbackModels: [] },
    { toolName: 'd', provider: 'p2', model: 'm1' },
    { toolName: 'new', provider: '', model: '' },
  ]
  assert.equal(distinctModels(rows), 3)
  assert.equal(fallbackCount(rows[0]), 2)
  assert.equal(fallbackCount(rows[1]), 0)
  assert.equal(fallbackCount(rows[2]), 0)
  assert.equal(routeText(rows[0]), 'p1/m1')
})

ok('v0.16/bindings: rowTags 只标自定义/修改/目录外/非法例外', () => {
  const row = { toolName: 'custom', provider: 'ghost', isCustom: true, modified: true, invalidFields: ['model'] }
  assert.deepEqual(rowTags(row, [{ toolName: 'custom', provider: 'ghost' }]), [
    { key: 'customRole', tone: 'neutral', chip: true },
    { key: 'modified', tone: 'warn', chip: false },
    { key: 'statusOutOfCatalog', tone: 'error', chip: false },
    { key: 'statusNeedsCorrect', tone: 'error', chip: false },
  ])
  assert.deepEqual(rowTags({ toolName: 'analyst', provider: 'p', isCustom: false, modified: false, invalidFields: [] }), [])
})

ok('client-card: 模型不可用时不得断言「不支持推理档位」（v0.11.6/AC-7）', async () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  // 目录里没有该模型（available:false）≠ 该模型不支持推理；两者必须用不同词条
  assert.ok(/modelInfo\.available === false \? t\('modelUnavailable'\) : t\('reasoningEffortUnsupported'\)/.test(card),
    '可用性未知时必须用「模型不可用」，只有目录明确声明无档位时才说「不支持」')
  for (const [name, dict] of [['zh', zh], ['en', en]]) {
    assert.ok(dict.modelUnavailable && dict.reasoningEffortUnsupported, `${name} 两个词条都必须存在`)
    assert.notEqual(dict.modelUnavailable, dict.reasoningEffortUnsupported, `${name} 两个词条不得复用于同一含义`)
  }
})

await okAsync('client-card: 不再有特殊「继承区」——所有角色都渲染成行；文案词典同步移除（v0.8/AC-3）', async () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  assert.equal(card.includes('state.inherited'), false, 'card 不得再有继承区的特殊分支')
  assert.equal(/dsh-rg-inherited/.test(card), false, '继承区样式/节点必须删除')
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  for (const [name, dict] of [['zh', zh], ['en', en]]) {
    for (const key of ['inheritedNotice', 'inheritedShow', 'inheritedBadge']) {
      assert.equal(Object.hasOwn(dict, key), false, `${name}.${key} 必须删除（不再有特殊处理）`)
    }
  }
})

await okAsync('controller: restoreOfficial = 零覆盖接管（只写 enabled=true + roles=[]，不写模型名）（v0.10/AC-1）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: { ...section, enabled: true }, base: section, revision: 7 })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  await face.restoreOfficial()
  await flushMicrotasks()
  assert.equal(scope.calls.mutate.length, 1, '必须恰好一次 mutate')
  assert.deepEqual(scope.calls.mutate[0].ops, [
    { op: 'set', path: ['enabled'], value: true },
    { op: 'set', path: ['roles'], value: [] },
  ], '恢复官方推荐 = 零覆盖接管；不得把 7 行模型名抄进配置（否则以后内置默认变了也不跟随）')
  assert.equal(scope.calls.mutate[0].expectedRevision, 7, '恢复官方推荐必须带起草时的 revision 栅栏')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.mode, 'official', '零覆盖接管后投影必须是 official')
})




await okAsync('controller: 恢复官方成功反馈不跨面板会期；重开清提示且不改配置/选择', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: { ...section, enabled: true }, base: section, revision: 7 })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  let unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  await face.restoreOfficial()
  await flushMicrotasks()
  assert.equal(face.hooks.rolegroupCard.getSnapshot().saveFeedback, 'success')
  const valueBefore = cloneFixture(scope.getSnapshot().value)
  const selectedBefore = controller.selectedToolName

  unsubscribe()
  unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  const reopened = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(reopened.succeeded, false)
  assert.equal(reopened.saveFeedback, 'clean', '重开后不得再显示上一会期的保存成功')
  assert.deepEqual(scope.getSnapshot().value, valueBefore, '重开不得改角色配置')
  assert.equal(controller.selectedToolName, selectedBefore, '重开不得改当前选择')
  assert.equal(scope.calls.mutate.length, 1, '清提示不得新增配置写入')
  unsubscribe()
  controller.dispose()
})

await okAsync('client-card: 「恢复官方推荐」只在自定义态渲染（官方态不显示灰按钮）（v0.11.4/AC-6）', async () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  // 与「补齐」按钮同一条规则：没活干就不渲染，而不是灰着让人问"为什么点不了"
  assert.ok(/state\.mode === 'custom' \? \([\s\S]*?restoreOfficial[\s\S]*?\) : null/.test(card),
    '恢复官方推荐必须只在 mode==="custom" 时渲染')
  assert.equal(/disabled=\{disabled \|\| state\.mode === 'official'\}/.test(card), false,
    '不得再用「官方态禁用」的灰按钮形式')
})

ok('controller: projection.mode 两态（official / custom）+ overrides 计数（v0.11/AC-3）', () => {
  const section = SECTION_ALL()
  const modeOf = (value) => new RolegroupCardController(
    makeFakeScope({ value, base: section }), IDLE_CTX(),
  ).projection()
  const official = modeOf({ ...section, enabled: true, roles: [] })
  assert.equal(official.mode, 'official', '接管 + 零覆盖 = 跟随官方推荐')
  assert.equal(official.overrides, 0)
  assert.equal(official.rows.length, 7)
  assert.deepEqual(official.rows.map((r) => r.toolName), BUILTIN_ROLE_NAMES)
  assert.equal(official.rows.some((r) => r.toolName === 'scribe'), false)
  const custom = modeOf({ ...section, enabled: true })
  assert.equal(custom.mode, 'custom', '接管 + 有行 = 面板自定义')
  assert.equal(custom.overrides, section.roles.length)
  assert.equal(modeOf(section).mode, 'official', '未接管 = 没有任何覆盖 = 官方推荐')
})

ok('controller: 未接管时 rows 直接来自内置表（客户端自带 DEFAULT_ROLES，不发请求）（v0.11/AC-4）', () => {
  let fetched = 0
  const controller = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }),
    IDLE_CTX(),
    { fetch: async () => { fetched += 1; throw new Error('不应发请求') } },
  )
  const rows = controller.inject().hooks.rolegroupCard.getSnapshot().rows
  assert.deepEqual(rows.map((r) => r.toolName), Object.keys(DEFAULT_ROLES), '未接管必须直接渲染内置表')
  assert.equal(rows.length, BUILTIN_COUNT)
  assert.equal(fetched, 0, '未接管时不得再请求宿主（配置文件层已删除）')
})

ok('controller: 未接管恒忽略残留 roles，新增角色改名 analyst 被唯一性拒绝（0.18 审计）', () => {
  const stale = { toolName: 'stale_role', provider: 'ghost', model: 'old' }
  const scope = makeFakeScope({ value: { enabled: false, roles: [stale] }, base: SECTION_ALL() })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const expected = Object.entries(DEFAULT_ROLES).map(([toolName, role]) => [toolName, role.provider, role.model])
  assert.deepEqual(face.hooks.rolegroupCard.getSnapshot().rows.map((row) => [row.toolName, row.provider, row.model]), expected)
  face.addRole()
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'role_1')
  face.editRole('role_1', 'toolName', 'analyst')
  const projection = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(projection.selectedToolName, 'role_1', '撞内置名时选择不得丢失')
  assert.equal(projection.rows.filter((row) => row.toolName === 'analyst').length, 1)
  assert.ok(projection.rows.some((row) => row.toolName === 'role_1'), '被拒绝的改名不得覆盖原草稿行')
  controller.dispose()
})

// --- role-settings-ui-0.13.0 / T1：selection、跨角色草稿与逐行 modified（AC-01..06）---
function assertRoleSelection(proj) {
  if (proj.selectedRow === null) assert.equal(proj.selectedToolName, null)
  else {
    assert.equal(proj.selectedRow.toolName, proj.selectedToolName)
    assert.ok(proj.rows.some((row) => row.toolName === proj.selectedToolName), '选中项必须属于可见 rows')
  }
}

ok('role-settings-ui-0.13.0/T1-1: 默认 analyst，7 个内置角色均可选择且表单数据不串（AC-01）', () => {
  const section = SECTION_ALL()
  const face = new RolegroupCardController(
    makeFakeScope({ value: section, base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedToolName, 'analyst')
  assert.equal(proj.selectedRow, proj.rows[0])
  assertRoleSelection(proj)
  for (const expected of section.roles) {
    face.selectRole(expected.toolName)
    proj = face.hooks.rolegroupCard.getSnapshot()
    assertRoleSelection(proj)
    assert.equal(proj.selectedRow.toolName, expected.toolName)
    assert.equal(proj.selectedRow.provider, expected.provider)
    assert.equal(proj.selectedRow.model, expected.model)
    assert.equal(proj.selectedRow.summary, expected.summary)
    assert.equal(proj.dirty, false, '单纯选择不得起草稿')
  }
})

ok('role-settings-ui-0.13.0/T1-2: analyst/coder 草稿跨切换保留，select 自身不 dirty（AC-02）', () => {
  const section = SECTION_ALL()
  const face = new RolegroupCardController(
    makeFakeScope({ value: section, base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  face.editRole('analyst', 'summary', 'analyst draft')
  face.selectRole('coder')
  face.editRole('coder', 'model', 'coder-draft-model')
  face.selectRole('analyst')
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedRow.summary, 'analyst draft')
  assert.equal(proj.rows.find((row) => row.toolName === 'coder').model, 'coder-draft-model')
  assert.equal(proj.rows.find((row) => row.toolName === 'planner').summary,
    section.roles.find((row) => row.toolName === 'planner').summary)
  face.selectRole('coder')
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedRow.model, 'coder-draft-model')
  assert.equal(proj.rows.find((row) => row.toolName === 'analyst').summary, 'analyst draft')
  assert.equal(proj.dirtyRoleCount, 2)
  face.discard()
  face.selectRole('vision')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().dirty, false)
})

ok('role-settings-ui-0.13.0/T1-3: 新增选中/聚焦/校验，其它草稿不丢；新增后撤销回到 clean（AC-03/04）', () => {
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  face.editRole('analyst', 'summary', 'keep me')
  face.addRole()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedToolName, 'role_1')
  assert.equal(proj.focusToolName, 'role_1')
  assert.equal(proj.selectedRow.provider, '')
  assert.equal(proj.selectedRow.model, '')
  assert.deepEqual(proj.selectedRow.invalidFields, ['provider', 'model'])
  assert.equal(proj.rows.find((row) => row.toolName === 'analyst').summary, 'keep me')
  face.selectRole('coder')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().focusToolName, null)
  face.selectRole('role_1')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedRow.toolName, 'role_1')

  const cleanFace = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  cleanFace.addRole()
  cleanFace.removeRole('role_1')
  proj = cleanFace.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.dirty, false)
  assert.equal(proj.dirtyRoleCount, 0)
  assert.equal(proj.selectedToolName, Object.keys(DEFAULT_ROLES).at(-1))
})

ok('role-settings-ui-0.13.0/T1-4: 自定义 rename 跟 selection/origin，逐行 dirty 仍只算一个（AC-03/06）', () => {
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  face.addRole()
  face.editRole('role_1', 'provider', 'kimi-coding')
  face.editRole('role_1', 'model', 'k3.1-pro')
  face.editRole('role_1', 'toolName', 'renamed_role')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedToolName, 'renamed_role')
  assert.equal(proj.selectedRow.provider, 'kimi-coding')
  assert.equal(proj.dirtyRoleCount, 1)
  assert.equal(proj.rows.find((row) => row.toolName === 'renamed_role').modified, true)
})

ok('role-settings-ui-0.13.0/T1-5: 删除非当前/中间/末项/唯一行时选择规则精确（AC-04/05）', () => {
  const customRoles = [
    { toolName: 'one', provider: 'p1', model: 'm1' },
    { toolName: 'two', provider: 'p2', model: 'm2' },
    { toolName: 'three', provider: 'p3', model: 'm3' },
  ]
  const makeFace = () => new RolegroupCardController(makeFakeScope({
    value: { enabled: true, roles: [...SECTION_ALL().roles, ...customRoles] }, base: SECTION_ALL(),
  }), IDLE_CTX()).inject()
  let face = makeFace()
  face.selectRole('one')
  face.removeRole('three')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'one')
  face = makeFace()
  face.selectRole('two')
  face.removeRole('two')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'three')
  face = makeFace()
  face.selectRole('three')
  face.removeRole('three')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'two')
  face = new RolegroupCardController(makeFakeScope({
    value: { enabled: true, roles: [customRoles[0]] }, base: SECTION_ALL(),
  }), IDLE_CTX()).inject()
  face.removeRole('one')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(proj.rows.map((row) => row.toolName), BUILTIN_ROLE_NAMES)
  assert.equal(proj.selectedToolName, 'analyst')
})

ok('role-settings-ui-0.13.0/T1-6: controller 对内置 removeRole 直接 no-op（AC-04）', () => {
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  face.selectRole('coder')
  face.removeRole('coder')
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.ok(proj.rows.some((row) => row.toolName === 'coder'))
  assert.equal(proj.selectedToolName, 'coder')
  assert.equal(proj.dirty, false)
})

ok('role-settings-ui-0.13.0/T1-7: 外部删除当前名字与冲突草稿均修复 selection，discard 后再修复（AC-05）', () => {
  const initial = { enabled: true, roles: [
    ...SECTION_ALL().roles,
    { toolName: 'one', provider: 'p1', model: 'm1' },
    { toolName: 'two', provider: 'p2', model: 'm2' },
  ] }
  let scope = makeFakeScope({ value: initial, base: SECTION_ALL() })
  let face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('two')
  scope.advanceExternal({ enabled: true, roles: initial.roles.filter((row) => row.toolName !== 'two') })
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedToolName, 'analyst')
  assertRoleSelection(proj)

  scope = makeFakeScope({ value: initial, base: SECTION_ALL() })
  face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('two')
  face.editRole('two', 'summary', 'conflicted draft')
  scope.advanceExternal({ enabled: true, roles: initial.roles.filter((row) => row.toolName !== 'two') })
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true)
  assert.equal(proj.selectedToolName, 'two')
  assertRoleSelection(proj)
  face.discard()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.selectedToolName, 'analyst')
  assertRoleSelection(proj)
})

ok('role-settings-ui-0.13.0/T1-8: 配置来源/角色来源/modified 分离（AC-02/06）', () => {
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), IDLE_CTX(),
  ).inject()
  face.editRole('analyst', 'summary', 'local only')
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.mode, 'official', 'official 上起草不得提前显示 custom')
  let row = proj.rows.find((candidate) => candidate.toolName === 'analyst')
  assert.equal(row.isCustom, false)
  assert.equal(row.modified, true)
  assert.equal(proj.dirtyRoleCount, 1)
  face.addRole()
  proj = face.hooks.rolegroupCard.getSnapshot()
  row = proj.rows.find((candidate) => candidate.toolName === 'role_1')
  assert.equal(row.isCustom, true)
  assert.equal(row.modified, true)
  assert.equal(proj.mode, 'official')
  assert.equal(proj.dirtyRoleCount, 2)
})

ok('role-settings-ui-0.13.0/T1-9: 外部 revision 冲突后的无 origin foreign 行不计 modified/count（AC-02/06）', () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL() })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('analyst', 'summary', 'local draft')
  const foreign = { toolName: 'foreign_external', provider: 'ghost-provider', model: 'foreign-model' }
  scope.advanceExternal({ enabled: true, roles: [...SECTION_ALL().roles, foreign] })
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true)
  assert.equal(proj.rows.some((row) => row.toolName === foreign.toolName), false,
    '公开外部更新路径保留本地 drafts，不会自动并入 foreign row')
  assert.equal(proj.dirtyRoleCount, 1)

  // 防御性投影夹具：公开 inject 动作无法产生 origin===undefined 的草稿行，故显式把同一外部对象
  // 放进现有 drafts。这里验证的是 dirtyRoleCount/projection 对 foreign row 的处理，不声称 scope 会这样合并。
  controller.drafts.set(foreign.toolName, foreign)
  controller.publish()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.find((row) => row.toolName === foreign.toolName).modified, false)
  assert.deepEqual(proj.rows.filter((row) => row.modified).map((row) => row.toolName), ['analyst'])
  assert.equal(proj.dirtyRoleCount, 1, '无 origin 的 foreign row 不得新增 modified 计数')
  assert.equal(proj.conflicted, true, 'foreign 夹具不得清掉已有冲突')
})

// --- role-settings-ui-0.13.0 / T2：fallbackModels 三态与旧路由不变量（AC-07/08/10）---
await okAsync('role-settings-ui-0.13.0/T2-1: 自定义缺字段在编辑/补齐/保存后仍无 fallbackModels 键（AC-07/10）', async () => {
  const custom = { toolName: 'custom_plain', provider: 'ghost-provider', model: 'old-model' }
  const scope = makeFakeScope({
    value: { enabled: true, roles: [...SECTION_ALL().roles, custom] }, base: SECTION_ALL(),
  })
  const face = new RolegroupCardController(scope, makeFakeClientCtx({ ok: true, value: {
    groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-flash' }] }],
    default: { provider: 'deepseek-official', model: 'deepseek-flash' }, failures: [],
  } })).inject()
  face.selectRole('custom_plain')
  assert.equal(Object.hasOwn(face.hooks.rolegroupCard.getSnapshot().selectedRow, 'fallbackModels'), false)
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  face.fillUnavailableRoutes()
  assert.equal(Object.hasOwn(face.hooks.rolegroupCard.getSnapshot().selectedRow, 'fallbackModels'), false)
  face.editRole('custom_plain', 'model', 'deepseek-v4-pro')
  await face.save()
  await flushMicrotasks()
  const saved = scope.calls.mutate[0].ops.find((op) => op.path.join('.') === 'roles').value
    .find((row) => row.toolName === 'custom_plain')
  assert.equal(Object.hasOwn(saved, 'fallbackModels'), false)
})

await okAsync('role-settings-ui-0.13.0/T2-2: 自定义显式空链在投影/保存/merge round-trip 后仍为 []（AC-07）', async () => {
  const custom = { toolName: 'custom_empty', provider: 'kimi-coding', model: 'k3.1-pro', fallbackModels: [] }
  const scope = makeFakeScope({
    value: { enabled: true, roles: [...SECTION_ALL().roles, custom] }, base: SECTION_ALL(),
  })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  let row = face.hooks.rolegroupCard.getSnapshot().rows.find((candidate) => candidate.toolName === 'custom_empty')
  assert.ok(Object.hasOwn(row, 'fallbackModels'))
  assert.deepEqual(row.fallbackModels, [])
  face.editRole('custom_empty', 'summary', 'empty chain draft')
  await face.save()
  await flushMicrotasks()
  const saved = scope.calls.mutate[0].ops.find((op) => op.path.join('.') === 'roles').value
  row = saved.find((candidate) => candidate.toolName === 'custom_empty')
  assert.ok(Object.hasOwn(row, 'fallbackModels'))
  assert.deepEqual(row.fallbackModels, [])
  const merged = mergeRoles(sectionToFileConfig({ roles: saved }))
  const roundTrip = rolesToSection(merged.roles).roles.find((candidate) => candidate.toolName === 'custom_empty')
  assert.ok(Object.hasOwn(roundTrip, 'fallbackModels'))
  assert.deepEqual(roundTrip.fallbackModels, [])
})

await okAsync('role-settings-ui-0.13.0/T2-3: 内置显式空链不触历史补链且全链路 round-trip（AC-07）', async () => {
  const roles = SECTION_ALL().roles
  roles.find((row) => row.toolName === 'analyst').fallbackModels = []
  const scope = makeFakeScope({ value: { enabled: true, roles }, base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  let row = face.hooks.rolegroupCard.getSnapshot().rows.find((candidate) => candidate.toolName === 'analyst')
  assert.deepEqual(row.fallbackModels, [])
  face.editRole('analyst', 'summary', 'explicit empty')
  await face.save()
  await flushMicrotasks()
  const saved = scope.calls.mutate[0].ops.find((op) => op.path.join('.') === 'roles').value
  assert.deepEqual(saved.find((candidate) => candidate.toolName === 'analyst').fallbackModels, [])
  const roundTrip = rolesToSection(mergeRoles(sectionToFileConfig({ roles: saved })).roles).roles
  row = roundTrip.find((candidate) => candidate.toolName === 'analyst')
  assert.ok(Object.hasOwn(row, 'fallbackModels'))
  assert.deepEqual(row.fallbackModels, [])
  assert.deepEqual(roundTrip.find((candidate) => candidate.toolName === 'coder').fallbackModels,
    DEFAULT_ROLES.coder.fallbackModels, '其它内置多元素链内容与顺序不变')
})

await okAsync('role-settings-ui-0.13.0/T2-4: 非空自定义链逐项同序，目录不参与过滤排序（AC-07）', async () => {
  const chain = ['ghost-z/model-b', 'deepseek-account/deepseek-flash', 'ghost-a/model-a']
  const custom = { toolName: 'custom_chain', provider: 'kimi-coding', model: 'k3.1-pro', fallbackModels: [...chain] }
  const scope = makeFakeScope({
    value: { enabled: true, roles: [...SECTION_ALL().roles, custom] }, base: SECTION_ALL(),
  })
  const face = new RolegroupCardController(scope, makeFakeClientCtx({ ok: true, value: {
    groups: [{ id: 'deepseek-account', models: [{ id: 'deepseek-flash' }] }], failures: [],
  } })).inject()
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  assert.deepEqual(face.hooks.rolegroupCard.getSnapshot().rows.find((row) => row.toolName === 'custom_chain').fallbackModels, chain)
  face.editRole('custom_chain', 'summary', 'ordered')
  await face.save()
  await flushMicrotasks()
  const saved = scope.calls.mutate[0].ops.find((op) => op.path.join('.') === 'roles').value
  assert.deepEqual(saved.find((row) => row.toolName === 'custom_chain').fallbackModels, chain)
  const roundTrip = rolesToSection(mergeRoles(sectionToFileConfig({ roles: saved })).roles).roles
  assert.deepEqual(roundTrip.find((row) => row.toolName === 'custom_chain').fallbackModels, chain)
})

await okAsync('role-settings-ui-0.13.0/T2-5: 切选中角色不移除其它行的未知旧 provider/model（AC-08）', async () => {
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }),
    makeFakeClientCtx({ ok: true, value: { groups: [{ id: 'kimi-coding', models: [{ id: 'k3.1-pro' }] }], failures: [] } }),
  ).inject()
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  for (const selected of ['analyst', 'coder', 'vision']) {
    face.selectRole(selected)
    const groups = face.hooks.rolegroupCard.getSnapshot().catalog.groups
    const qwen = groups.find((group) => group.id === 'qwen-token-plan-cn')
    assert.ok(qwen.models.some((model) => model.id === 'qwen4-max' && model.available === false))
    assert.ok(qwen.models.some((model) => model.id === 'qwen3.8-flash' && model.available === false))
  }
})

await okAsync('role-settings-ui-0.13.0/T2-6: 补齐只改缺口主路由/档位，链与 selection 不变且零 mutate（AC-10）', async () => {
  const custom = { toolName: 'custom_plain', provider: 'ghost-provider', model: 'old-model' }
  const scope = makeFakeScope({
    value: { enabled: true, roles: [...SECTION_ALL().roles, custom] }, base: SECTION_ALL(),
  })
  const face = new RolegroupCardController(scope, makeFakeClientCtx({ ok: true, value: {
    groups: [{ id: 'deepseek-official', models: [{ id: 'deepseek-flash' }] }],
    default: { provider: 'deepseek-official', model: 'deepseek-flash' }, failures: [],
  } })).inject()
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  face.selectRole('coder')
  face.editRole('analyst', 'reasoningEffort', 'legacy-effort')
  const before = face.hooks.rolegroupCard.getSnapshot()
  const chains = new Map(before.rows.map((row) => [row.toolName, row.fallbackModels]))
  face.fillUnavailableRoutes()
  const after = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(after.selectedToolName, 'coder')
  assert.equal(scope.calls.mutate.length, 0)
  for (const row of after.rows) assert.deepEqual(row.fallbackModels, chains.get(row.toolName))
  assert.equal(Object.hasOwn(after.rows.find((row) => row.toolName === 'custom_plain'), 'fallbackModels'), false)
  for (const gap of before.routeGaps) {
    const row = after.rows.find((candidate) => candidate.toolName === gap.toolName)
    assert.equal(row.provider, 'deepseek-official')
    assert.equal(row.model, 'deepseek-flash')
    assert.equal(row.reasoningEffort, '')
  }
})

// --- role-settings-ui-0.13.0 / T3：保存生命周期、失败反馈与草稿保留（AC-11..13）---
function deferMutation(scope, { commitOnResolve = true } = {}) {
  let pending
  scope.setMutateImplementation((_ops, _revision, commit) => new Promise((resolve, reject) => {
    pending = {
      resolve: () => { if (commitOnResolve) commit(); resolve() },
      reject,
    }
  }))
  return {
    resolve: () => pending.resolve(),
    reject: (error) => pending.reject(error),
  }
}

await okAsync('role-settings-ui-0.13.0/T3-1: deferred save 的 saving/双 op/revision/success/custom 全生命周期（AC-11）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), revision: 11 })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('coder')
  face.editRole('coder', 'model', 'deferred-model')
  const deferred = deferMutation(scope)
  const savingPromise = face.save()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, true)
  assert.equal(proj.saveFeedback, 'saving')
  assert.equal(typeof savingPromise?.then, 'function', 'inject().save 必须返回可 await 的 Promise')
  assert.equal(scope.calls.mutate.length, 1)
  assert.equal(scope.calls.mutate[0].expectedRevision, 11)
  assert.deepEqual(scope.calls.mutate[0].ops.map((op) => [op.op, op.path]), [
    ['set', ['enabled']], ['set', ['roles']],
  ])
  assert.equal(scope.calls.mutate[0].ops[0].value, true)
  assert.equal(scope.calls.mutate[0].ops[1].value.length, BUILTIN_COUNT)
  deferred.resolve()
  await savingPromise
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.succeeded, true)
  assert.equal(proj.saveFeedback, 'success')
  assert.equal(proj.dirty, false)
  assert.equal(proj.mode, 'custom')
  assertRoleSelection(proj)
})

await okAsync('role-settings-ui-0.13.0/T3-2: mutate reject 被吞为可见 write error，草稿/选择保留并可重试（AC-12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('coder')
  face.editRole('coder', 'summary', 'do not lose')
  scope.setMutateImplementation(() => Promise.reject(new Error('disk full')))
  await face.save()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.failed, true)
  assert.equal(proj.failureKind, 'write')
  assert.equal(proj.saveFeedback, 'write-error')
  assert.equal(proj.dirty, true)
  assert.equal(proj.selectedToolName, 'coder')
  assert.equal(proj.selectedRow.summary, 'do not lose')
  face.editRole('coder', 'summary', 'retry draft')
  scope.setMutateImplementation(undefined)
  await face.save()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saveFeedback, 'success')
  assert.equal(proj.dirty, false)
  assert.equal(scope.calls.mutate.length, 2)
})

await okAsync('role-settings-ui-0.13.0/T3-3: SettingsConflictError 与等待中 revision 漂移均保留冲突草稿（AC-12）', async () => {
  let scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  let face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.editRole('analyst', 'summary', 'conflict rejection')
  const conflict = new Error('revision mismatch')
  conflict.name = 'SettingsConflictError'
  scope.setMutateImplementation(() => Promise.reject(conflict))
  await face.save()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.conflicted, true)
  assert.equal(proj.saveFeedback, 'conflict')
  assert.equal(proj.selectedRow.summary, 'conflict rejection')
  assert.equal(proj.dirty, true)

  scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('coder')
  face.editRole('coder', 'summary', 'revision drift')
  const deferred = deferMutation(scope, { commitOnResolve: false })
  const savingPromise = face.save()
  scope.advanceExternal({ ...SECTION_ALL(), roles: SECTION_ALL().roles.map((row) => row.toolName === 'reviewer'
    ? { ...row, summary: 'external change' } : row) })
  deferred.resolve()
  await savingPromise
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true)
  assert.equal(proj.saveFeedback, 'conflict')
  assert.equal(proj.selectedRow.summary, 'revision drift')
  assert.equal(proj.dirty, true)
  assert.equal(scope.calls.mutate.length, 1, '漂移后不得补发第二次写入')
})

await okAsync('role-settings-ui-0.13.0/T3-4: 本地非法字段给 validation error，零 mutate 且选择不动（AC-12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.addRole()
  await face.save()
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(scope.calls.mutate.length, 0)
  assert.equal(proj.failureKind, 'validation')
  assert.equal(proj.saveFeedback, 'validation-error')
  assert.equal(proj.selectedToolName, 'role_1')
  assert.deepEqual(proj.selectedRow.invalidFields, ['provider', 'model'])
  assert.equal(proj.dirty, true)
})

await okAsync('role-settings-ui-0.13.0/T3-5: 起草后不可写仍显示同一草稿，恢复可写后可保存（AC-12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('reviewer')
  face.editRole('reviewer', 'summary', 'writable draft')
  scope.setWritable(false)
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.writable, false)
  assert.equal(proj.selectedToolName, 'reviewer')
  assert.equal(proj.selectedRow.summary, 'writable draft')
  await face.save()
  assert.equal(scope.calls.mutate.length, 0)
  assert.equal(face.hooks.rolegroupCard.getSnapshot().dirty, true)
  scope.setWritable(true)
  await face.save()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.dirty, false)
  assert.equal(scope.calls.mutate.length, 1)
})

await okAsync('role-settings-ui-0.13.0/T3-6: 目录 reject 可文本编辑，重试目录不清草稿（AC-09/12）', async () => {
  let attempts = 0
  const ctx = makeFakeClientCtx(() => {
    attempts += 1
    if (attempts === 1) throw new Error('catalog unavailable')
    return { ok: true, value: { groups: [{ id: 'kimi-coding', models: [{ id: 'k3.1-pro' }] }], failures: [] } }
  })
  const face = new RolegroupCardController(
    makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() }), ctx,
  ).inject()
  face.editRole('coder', 'summary', 'catalog draft')
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.catalog.status, 'error')
  assert.equal(proj.selectedRow.toolName, 'analyst')
  assert.equal(proj.rows.find((row) => row.toolName === 'coder').summary, 'catalog draft')
  face.selectRole('coder')
  face.editRole('coder', 'model', 'text-fallback-model')
  await face.retryCatalog()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(ctx.calls, ['models/catalog', 'models/catalog'], '初次拉取与重试都必须走 models/catalog')
  // 2.1 新契约：冷失败后重试成功回到 fresh（旧 ready 废弃）；错误态可编辑/重试不清草稿的语义保留。
  assert.equal(proj.catalog.status, 'fresh')
  assert.equal(proj.selectedToolName, 'coder')
  assert.equal(proj.selectedRow.summary, 'catalog draft')
  assert.equal(proj.selectedRow.model, 'text-fallback-model')
  assert.equal(attempts, 2)
})

await okAsync('role-settings-ui-0.13.0/T3-7: mutate resolve 但未落地给 write error 且 saving 不卡死（AC-12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('planner')
  face.editRole('planner', 'summary', 'not landed')
  scope.setMutateImplementation(() => Promise.resolve())
  await face.save()
  const proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.conflicted, false)
  assert.equal(proj.failureKind, 'write')
  assert.equal(proj.saveFeedback, 'write-error')
  assert.equal(proj.dirty, true)
  assert.equal(proj.selectedRow.summary, 'not landed')
})

await okAsync('role-settings-ui-0.13.0/T3-8: restore  deferred/成功/失败均守 roles=[] 与草稿清理时机（AC-13）', async () => {
  let scope = makeFakeScope({ value: { ...SECTION_ALL(), enabled: true }, base: SECTION_ALL() })
  let face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.editRole('analyst', 'summary', 'restore success draft')
  let deferred = deferMutation(scope)
  let pending = face.restoreOfficial()
  assert.equal(face.hooks.rolegroupCard.getSnapshot().saving, true)
  assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedRow.summary, 'restore success draft', 'pending 时不得提前清草稿')
  deferred.resolve()
  await pending
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(scope.calls.mutate[0].ops, [
    { op: 'set', path: ['enabled'], value: true },
    { op: 'set', path: ['roles'], value: [] },
  ])
  assert.equal(proj.mode, 'official')
  assert.equal(proj.dirty, false)
  assert.equal(proj.saveFeedback, 'success')
  assertRoleSelection(proj)

  scope = makeFakeScope({ value: { ...SECTION_ALL(), enabled: true }, base: SECTION_ALL() })
  face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.selectRole('coder')
  face.editRole('coder', 'summary', 'restore failure draft')
  scope.setMutateImplementation(() => Promise.reject(new Error('restore denied')))
  await face.restoreOfficial()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saving, false)
  assert.equal(proj.failureKind, 'restore')
  assert.equal(proj.saveFeedback, 'restore-error')
  assert.equal(proj.dirty, true)
  assert.equal(proj.selectedToolName, 'coder')
  assert.equal(proj.selectedRow.summary, 'restore failure draft')
})

await okAsync('role-settings-ui-0.13.0/T3-9: saving 中编辑/选择/放弃被挡，dispose 后迟到结算不发布（AC-05/12）', async () => {
  for (const outcome of ['resolve', 'reject']) {
    const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
    const controller = new RolegroupCardController(scope, IDLE_CTX())
    const face = controller.inject()
    face.selectRole('coder')
    face.editRole('coder', 'summary', 'pending draft')
    const deferred = deferMutation(scope, { commitOnResolve: false })
    let notices = 0
    face.hooks.rolegroupCard.subscribe(() => { notices += 1 })
    const pending = face.save()
    const before = face.hooks.rolegroupCard.getSnapshot()
    face.editRole('coder', 'summary', 'blocked edit')
    face.addRole()
    face.selectRole('analyst')
    face.discard()
    const blockedRestore = face.restoreOfficial()
    assert.equal(typeof blockedRestore?.then, 'function')
    assert.equal(scope.calls.mutate.length, 1, 'saving 中 restoreOfficial 必须被挡且零新增 mutate')
    assert.equal(face.hooks.rolegroupCard.getSnapshot().saving, true)
    assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'coder')
    assert.equal(face.hooks.rolegroupCard.getSnapshot().selectedRow.summary, 'pending draft')
    assert.equal(scope.calls.mutate.length, 1)
    const publishedAtDispose = notices
    controller.dispose()
    if (outcome === 'resolve') deferred.resolve()
    else deferred.reject(new Error('late rejection'))
    await pending
    assert.equal(notices, publishedAtDispose, `${outcome} 迟到后不得发布新状态`)
    assert.equal(face.hooks.rolegroupCard.getSnapshot(), before, 'dispose 后不得替换 store 快照')
  }
})

await okAsync('role-settings-ui-0.13.0/T3-10: save 成功后 discard 清 success，保留已落地值与 clean（AC-05/11/13）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.editRole('analyst', 'summary', 'landed summary')
  await face.save()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.saveFeedback, 'success')
  assert.equal(proj.succeeded, true)
  const landedRevision = scope.getSnapshot().revision
  face.discard()
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.succeeded, false)
  assert.equal(proj.saveFeedback, 'clean')
  assert.equal(proj.conflicted, false)
  assert.equal(proj.dirty, false)
  assert.equal(proj.dirtyRoleCount, 0)
  assert.equal(proj.selectedRow.summary, 'landed summary', 'discard 不得回滚已经落地的值')
  assert.equal(scope.getSnapshot().revision, landedRevision)
  assert.equal(scope.calls.mutate.length, 1, 'discard 不得再写')
})

await okAsync('role-settings-ui-0.13.0/T3-11: success 后新草稿遇外部不同值 revision，清 success 并冲突（AC-05/12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.editRole('analyst', 'summary', 'first landed draft')
  await face.save()
  assert.equal(face.hooks.rolegroupCard.getSnapshot().saveFeedback, 'success')

  // 成功保存会 clearDraft。直接调用 controller 已有的 beginDraft() 开一份同值新草稿，
  // 才能单独观察 onScopeChange 是否清掉旧 success；若先 editRole，markEdited 会提前清 success， mutation 就失去证伪力。
  controller.beginDraft()
  controller.publish()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.hasDrafts, true)
  assert.equal(proj.dirty, false)
  assert.equal(proj.succeeded, true)
  const external = { ...SECTION_ALL(), enabled: true }
  external.roles = external.roles.map((row) => row.toolName === 'reviewer'
    ? { ...row, summary: 'external different value' } : row)
  scope.advanceExternal(external)
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.conflicted, true)
  assert.equal(proj.succeeded, false, '外部冲突必须撤销旧 success 标志')
  assert.equal(proj.saveFeedback, 'conflict')
  assert.equal(proj.dirty, true)
  assert.equal(proj.selectedToolName, 'analyst')
  assert.equal(proj.selectedRow.summary, 'first landed draft', '外部不同值不得覆盖本地新草稿')
  await face.save()
  assert.equal(scope.calls.mutate.length, 1, 'revision 冲突不得再发第二次 mutate')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().saveFeedback, 'conflict')
})

await okAsync('role-settings-ui-0.13.0/T3-12: clean 草稿调 save 严格零 mutate，状态仍 clean（AC-11/12）', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL() })
  const face = new RolegroupCardController(scope, IDLE_CTX()).inject()
  face.addRole()
  face.removeRole('role_1')
  const before = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(before.hasDrafts, true, '新增后撤销保留一份 clean drafts，专门覆盖 !isDirty 早退')
  assert.equal(before.dirty, false)
  assert.equal(before.dirtyRoleCount, 0)
  const revision = scope.getSnapshot().revision
  await face.save()
  const after = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(scope.calls.mutate.length, 0, 'clean 状态不得白写整表')
  assert.equal(scope.getSnapshot().revision, revision)
  assert.equal(after.saveFeedback, 'clean')
  assert.equal(after.succeeded, false)
  assert.equal(after.dirty, false)
  assert.deepEqual(after.rows, before.rows)
})

await okAsync('controller: addRole/removeRole 增删草稿行；非法行（空 provider）投影 invalidFields 且 save 本地拦截（v0.3/AC-26）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  face.addRole()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.length, BUILTIN_COUNT + 1)
  const added = proj.rows[BUILTIN_COUNT]
  assert.ok(TOOL_NAME_RE.test(added.toolName), `生成的工具名必须合法：${added.toolName}`)
  assert.equal(added.isCustom, true)
  assert.ok(added.invalidFields.includes('provider'), JSON.stringify(added.invalidFields))
  assert.ok(added.invalidFields.includes('model'), JSON.stringify(added.invalidFields))
  assert.equal(proj.dirty, true)
  face.save()
  await flushMicrotasks()
  assert.equal(scope.calls.mutate.length, 0, '非法行必须本地拦截，不得发起 mutate')
  assert.equal(face.hooks.rolegroupCard.getSnapshot().failed, true)
  face.editRole(added.toolName, 'provider', 'kimi-coding')
  face.editRole(added.toolName, 'model', 'k3')
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(proj.rows[7].invalidFields, [])
  face.removeRole(added.toolName)
  proj = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(proj.rows.length, BUILTIN_COUNT)
  assert.equal(proj.dirty, false, '增后又删回必须与生效值一致')
})





await okAsync('controller: 推理档位按模型目录校验——非法值标红并拦截保存；切模型清掉不支持的旧档位（reasoning-effort/AC-1）', async () => {
  const section = SECTION_ALL()
  const scope = makeFakeScope({ value: section, base: SECTION_ALL(), user: undefined })
  const ctx = makeFakeClientCtx({
    ok: true,
    value: {
      groups: [{
        id: 'kimi-coding',
        name: 'Kimi Coding',
        models: [
          { id: 'k3', name: 'K3', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' } },
          { id: 'k3.1-pro', name: 'K3.1 Pro', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' } },
          { id: 'k3.2-flash', name: 'K3.2 Flash', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' } },
          { id: 'k3-256k', name: 'K3-256K', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
          { id: 'kimi-for-coding', name: 'Kimi For Coding' },
        ],
      }],
      failures: [],
    },
  })
  const controller = new RolegroupCardController(scope, ctx)
  const face = controller.inject()
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  // 2.1 新契约：成功目录为 fresh（旧 ready 废弃）；非法/合法档位校验语义不变。
  assert.equal(face.hooks.rolegroupCard.getSnapshot().catalog.status, 'fresh')

  // 非法档位：行级 invalid + 保存拦截
  face.editRole('coder', 'reasoningEffort', 'bogus')
  let proj = face.hooks.rolegroupCard.getSnapshot()
  let row = proj.rows.find((candidate) => candidate.toolName === 'coder')
  assert.ok(row.invalidFields.includes('reasoningEffort'), JSON.stringify(row))
  face.save()
  await flushMicrotasks()
  assert.equal(scope.calls.mutate.length, 0, '非法推理档位必须拦截保存')

  // 合法档位 → invalid 清掉
  face.editRole('coder', 'reasoningEffort', 'max')
  proj = face.hooks.rolegroupCard.getSnapshot()
  row = proj.rows.find((candidate) => candidate.toolName === 'coder')
  assert.ok(!row.invalidFields.includes('reasoningEffort'))

  // 切到只支持 high 的模型：旧档位 max 必须被清掉
  face.editRole('coder', 'model', 'k3-256k')
  proj = face.hooks.rolegroupCard.getSnapshot()
  row = proj.rows.find((candidate) => candidate.toolName === 'coder')
  assert.equal(row.reasoningEffort, '', '新模型不支持的旧档位必须在切模型时清空')

  // 切到明确不支持推理的模型：档位同样清空
  face.editRole('coder', 'reasoningEffort', 'high')
  face.editRole('coder', 'model', 'kimi-for-coding')
  proj = face.hooks.rolegroupCard.getSnapshot()
  row = proj.rows.find((candidate) => candidate.toolName === 'coder')
  assert.equal(row.reasoningEffort, '', '不支持推理的模型必须清空档位')
  unsubscribe()
})

await okAsync('controller: provider 未注册 → routeGaps + 一键补齐到默认/首个可用模型；无缺口时按钮不渲染（fill/AC-1）', async () => {
  // v0.11：接管态显示整张表（内置补全），所以缺口 = 所有 provider 不在目录里的内置角色。
  // 目录里给 deepseek + kimi，缺的只有 qwen → 缺口应恰好是 3 个 qwen 角色。
  const mkCatalog = (withDefault) => ({
    groups: [
      { id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'deepseek-flash' }, { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' }] },
      { id: 'kimi-coding', name: 'Kimi', models: [{ id: 'k3.1-pro', name: 'k3.1-pro' }] },
    ],
    failures: [],
    ...(withDefault ? { default: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } } : {}),
  })
  const makeController = (catalog) => {
    const scope = makeFakeScope({ value: { enabled: true, roles: [] }, base: SECTION_ALL(), user: undefined })
    return new RolegroupCardController(scope, makeFakeClientCtx({ ok: true, value: catalog }))
  }

  // ① 有部署默认路由 → 补到默认
  const controller = makeController(mkCatalog(true))
  const face = controller.inject()
  const unsubscribe = face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  let proj = face.hooks.rolegroupCard.getSnapshot()
  assert.deepEqual(proj.routeGaps.map((g) => g.toolName), ['analyst', 'reviewer', 'vision'],
    '只标 provider 未注册的行（qwen 系 3 个）')
  face.fillUnavailableRoutes()
  proj = face.hooks.rolegroupCard.getSnapshot()
  for (const name of ['analyst', 'reviewer', 'vision']) {
    const row = proj.rows.find((r) => r.toolName === name)
    assert.equal(row.provider, 'deepseek-official', `${name} 必须补到已注册 provider`)
    assert.equal(row.model, 'deepseek-v4-pro', `${name} 必须优先用部署默认路由`)
    assert.equal(row.reasoningEffort, '', '换模型后清掉旧推理档位')
  }
  assert.equal(proj.dirty, true, '补齐只改草稿，不自动保存')
  assert.deepEqual(proj.routeGaps, [], '补齐后不再有缺口')
  assert.equal(proj.rows.find((r) => r.toolName === 'scout').provider, 'deepseek-official', '可用行不得被改动')
  unsubscribe()

  // ② 没有默认路由 → 取第一个可用 provider 的第一个模型
  const noDefault = makeController(mkCatalog(false)).inject()
  noDefault.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  noDefault.fillUnavailableRoutes()
  const proj2 = noDefault.hooks.rolegroupCard.getSnapshot()
  const row = proj2.rows.find((r) => r.toolName === 'analyst')
  assert.deepEqual([row.provider, row.model], ['deepseek-official', 'deepseek-flash'])
})

// settings-nav-icon.js 现在 import react（浏览器侧真组件），node 不能直接 import 本模块
// （link: 形态裸导入 react 必失败，2026-11-19 实证）——纯函数部分改为源码求值：剥掉 react import、
// 把 NavGlyph 体内的 React 换成注入的替身。
const navIconSrc = readFileSync(fileURLToPath(new URL('../src/client/settings-nav-icon.js', import.meta.url)), 'utf8')
// ESM → 可求值文本：剥 react import、export 改普通声明，React 作形参注入。
const navIconFactory = new Function('React', navIconSrc
  .replace(/^import \* as React from 'react'$/m, '')
  .replace(/^export (const|function) /gm, '$1 ')
  + '\nreturn { buildNavGlyph, renderNavGlyph };')
const { buildNavGlyph, renderNavGlyph } = navIconFactory({ createElement: () => null })

ok('settings-nav-icon: 图标描述为 svg + currentColor 线稿；size 取 owner props（rc.5 槽位版）', () => {
  const glyph = buildNavGlyph({ size: 16 })
  assert.equal(glyph.tag, 'svg')
  assert.equal(glyph.props.width, 16)
  assert.equal(glyph.props.stroke, 'currentColor')
  assert.deepEqual(glyph.children.map((c) => c.tag), ['path', 'circle', 'path'])
  // 缺省 size = 16；非法值回落 16（不抛）
  assert.equal(buildNavGlyph().props.width, 16)
  assert.equal(buildNavGlyph({ size: 0 }).props.width, 16)
  assert.equal(buildNavGlyph({ size: 'x' }).props.width, 16)
})

ok('settings-nav-icon: renderNavGlyph 用 React.createElement 展开 children（浏览器侧渲染路径）', () => {
  const calls = []
  const fakeReact = { createElement: (...a) => { calls.push(a); return a } }
  const node = renderNavGlyph(fakeReact, buildNavGlyph({ size: 16 }))
  assert.equal(node[0], 'svg')
  assert.equal(calls.length, 4, 'svg + 3 个子节点各 createElement 一次')
})

// 真根因锁（2026-11-19 浏览器截图实证）：React 必须经模块系统 import——globalThis.React /
// ctx.react 在 client 环境不存在，上一版那么取导致图标渲染为空。
ok('settings-nav-icon: React 走模块 import，不得回到 globalThis.React 取值', () => {
  assert.ok(navIconSrc.includes("import * as React from 'react'"), 'settings-nav-icon.js 必须静态 import react')
  const idxSrc = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.ok(!idxSrc.includes('globalThis.React'), 'index.js 不得再用 globalThis.React 取 React')
})

// 旧装饰 hack 必须彻底消失（否则是半迁移状态）。
ok('settings-nav-icon: 退役 CSS mask / data-dsh-rg-nav / MutationObserver 装饰通道', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/client/settings-nav-icon.js', import.meta.url)), 'utf8')
  for (const dead of ['NAV_ICON_CSS', 'data-dsh-rg-nav', 'MutationObserver', 'mask-image']) {
    assert.ok(!src.includes(dead), `settings-nav-icon.js 仍残留已退役的装饰实现：${dead}`)
  }
})




ok('controller: 零浏览器依赖——controller.js 全文无 document/window/react 字样（v0.3/AC-27）', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/client/controller.js', import.meta.url)), 'utf8')
  assert.ok(!/document|window|react/.test(src), 'controller.js 不得出现 document/window/react')
})

// --- v0.4 settings 迁移 T5：client 组件 + 槽位注册（plans/v0.4-settings-migration.md D7/T5）---
// AC-27/28/29 为实测类（需重启 dsh web + 人工操作），本文件只落源码文本级断言。
// 纪律：node 解析不了 JSX——src/client/card.jsx 一律 readFileSync 原文断言，不得 import。

await okAsync('client-index: 槽位注册参数与 v0.4 契约一致——5 元素 inject / settings.section / id / whileServed 门控（v0.4/AC-17、AC-18）', async () => {
  const src = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  const srcMod = await import(new URL('../src/client/index.js', import.meta.url))
  assert.deepEqual(srcMod.inject, ['slots', 'locale', 'remote', 'remote:models', 'configForms'],
    'inject 服务清单须为 0.20.0 的 5 元素：关联服务键为 remote:models，属性访问仍是 remote.models')
  for (const needle of [
    "ctx.locale.register('rolegroup', { zh, en })",
    "'dsh-rolegroup: dictionaries'",
    "ctx.configForms.get(ROLEGROUP_CLIENT_NS)",
    "ctx.configForms.whileServed([ROLEGROUP_CLIENT_NS]",
    "ctx.slots.inject('settings.section'",
    "name: 'settings.section'",
    "id: 'rolegroup'",
    "locale: 'rolegroup'",
    'inject: () => controller.inject()',
    'RolegroupCard',
  ]) {
    assert.ok(src.includes(needle), `src/client/index.js 缺少 v0.4 契约片段：${needle}`)
  }
  // 旧契约必须彻底消失（否则是半迁移状态）
  for (const dead of ['settingsScope', 'settings.plugin.item', "key: 'rolegroup'"]) {
    assert.ok(!src.includes(dead), `src/client/index.js 仍残留已失效的旧契约：${dead}`)
  }
  assert.equal(srcMod.inject.includes('settingsScope'), false)
})

await okAsync('docs: MODELS 表 = 内置默认（单一事实源）+ 中英一致 + README 各链各版（models-doc/AC-1..4）', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const parse = (file) => {
    const md = readFileSync(join(root, file), 'utf8')
    const rows = [...md.matchAll(/^\| `([a-z][a-z0-9_]*)` \| `([^`]+)` \|/gm)]
      .map((m) => ({ toolName: m[1], model: m[2] }))
    return { md, rows }
  }
  const zh = parse('MODELS.md')
  const en = parse('MODELS.en.md')
  for (const [file, doc] of [['MODELS.md', zh], ['MODELS.en.md', en]]) {
    // AC-1：角色集合必须与 DEFAULT_ROLES 完全一致（新增角色忘了写文档 → 红）
    assert.deepEqual(doc.rows.map((r) => r.toolName).sort(), Object.keys(DEFAULT_ROLES).sort(),
      `${file} 的角色集合必须与 DEFAULT_ROLES 一致`)
    // AC-2：推荐模型必须逐字等于代码里的内置默认（用户 2026-11-13 决定：两者不该是两个值）
    for (const row of doc.rows) {
      assert.equal(row.model, DEFAULT_ROLES[row.toolName].model,
        `${file} 中 ${row.toolName} 的推荐模型与 lib/roles.js 不一致（文档 ${row.model} vs 代码 ${DEFAULT_ROLES[row.toolName].model}）`)
      assert.equal(row.model.includes('/'), false, `${file} 不得写 provider（如 kimi-coding/k3）：用户的使用方式不同，provider 由配置决定`)
    }
  }
  // AC-2b：两版必须一致
  assert.deepEqual(zh.rows.map((r) => [r.toolName, r.model]).sort(), en.rows.map((r) => [r.toolName, r.model]).sort(),
    'MODELS.md 与 MODELS.en.md 的推荐值必须一致')
  // AC-3：中文 README 链中文表，英文 README 链英文表
  assert.ok(readFileSync(join(root, 'README.md'), 'utf8').includes('MODELS.md'), 'README.md 必须链接 MODELS.md')
  assert.ok(readFileSync(join(root, 'README.en.md'), 'utf8').includes('MODELS.en.md'), 'README.en.md 必须链接 MODELS.en.md')
  // AC-4：文档自身不得链接私有目录，且保持一屏内
  for (const [file, doc] of [['MODELS.md', zh], ['MODELS.en.md', en]]) {
    const leaked = [...doc.md.matchAll(/\]\(((?:docs|plans|evals|\.handoff|\.dsh)\/[^)]*)\)/g)].map((m) => m[1])
    assert.deepEqual(leaked, [], `${file} 不得链接未公开目录：${leaked.join(', ')}`)
    // 不锁行数（用户 2026-11-13：行数不是问题，废话才是）。改为锁「别写死内部实现」：
    // 文档会公开，出现源码路径 / 内部术语就说明写错了对象。
    for (const banned of ['lib/', 'src/client/', 'mergeRoles', 'fillBuiltinRows', 'projection.']) {
      assert.equal(doc.md.includes(banned), false, `${file} 面向用户，不得出现内部实现细节「${banned}」`)
    }
  }
  // AC-6：README 里的角色数/测试数必须跟着代码走；版本徽章与 package.json 一致。
  const zhReadme = readFileSync(join(root, 'README.md'), 'utf8')
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.ok(zhReadme.includes(`${BUILTIN_COUNT} 个在册角色`), `README 的 doctor 示例必须写 ${BUILTIN_COUNT} 个在册角色`)
  assert.ok(!/8 个(在册角色|「角色)/.test(zhReadme), 'README 不得残留「8 个角色」的旧数字')
  assert.ok(!zhReadme.includes('156 项'), 'README 不得残留 156 项测试的旧数字')
  const enReadme = readFileSync(join(root, 'README.en.md'), 'utf8')
  const zhAdvanced = readFileSync(join(root, 'ADVANCED.md'), 'utf8')
  const enAdvanced = readFileSync(join(root, 'ADVANCED.en.md'), 'utf8')
  assert.ok(!/156 cases/.test(enReadme), 'README.en.md 不得残留 156 cases')
  for (const [file, md] of [['README.md', zhReadme], ['README.en.md', enReadme]]) {
    assert.ok(md.includes('badge/roles-7-0f766e'), `${file} 的 roles badge 必须是 7`)
    assert.ok(md.includes('alt="7 roles"'), `${file} 的 roles badge alt 必须是 7`)
    assert.equal(md.includes('badge/roles-8-0f766e'), false, `${file} 不得保留 8 人 badge`)
    assert.equal(md.includes('alt="8 roles"'), false, `${file} 不得保留 8 人 badge alt`)
    const badge = `<img src="https://img.shields.io/badge/version-${pkg.version}-4D6BFE" alt="version ${pkg.version}">`
    assert.ok(md.includes(badge), `${file} 的 badge URL 与 alt 必须逐字跟随 package.json version`)
  }
  assert.ok(zhReadme.includes(`本文描述 **${pkg.version}**`), '中文顶部版本必须随 package.json 更新')
  assert.ok(enReadme.includes(`This README describes **${pkg.version}**`), '英文顶部版本必须随 package.json 更新')
  assert.ok(zhAdvanced.includes('文档回填、报告、spec 维护也走 `coder`'), '中文 ADVANCED 必须写清文档改道')
  assert.ok(zhAdvanced.includes('纯文档任务以简报为规格') && zhAdvanced.includes('目标文件、事实来源与风格要求'),
    '中文 ADVANCED 必须写清纯文档简报合同')
  assert.ok(enAdvanced.includes('Documentation backfill, reports, and spec maintenance also go to `coder`'),
    '英文 ADVANCED 必须写清文档改道')
  assert.ok(enAdvanced.includes('a documentation-only brief is the spec')
    && enAdvanced.includes('target files, factual sources, and style requirements'),
    '英文 ADVANCED 必须写清纯文档简报合同')
  // AC-7：写作风格笔记是本机文件，不得入库
  assert.equal(existsSync(join(root, 'STYLE.md')), false, 'STYLE.md 不得出现在仓库里（应放 AGENTS.local.md）')
})

await okAsync('docs: README dsh 徽章/要求与 package/lock engines.dsh 下界一致', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  const range = pkg.engines?.dsh
  const lowerBound = /^\s*>=\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/.exec(range)?.[1]
  const badgeRe = /^  <img src="https:\/\/img\.shields\.io\/badge\/dsh-[^"]+" alt="dsh >= (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)">$/m
  const requirementRes = {
    'README.md': /^> 本文描述 \*\*[^*]+\*\*。要求 dsh \*\*≥ (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\*\*（实测 [^）]+）。$/m,
    'README.en.md': /^> This README describes \*\*[^*]+\*\*\. Requires dsh \*\*≥ (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\*\* \(verified on [^)]+\)\.$/m,
  }
  const readBounds = (file) => {
    const md = readFileSync(join(root, file), 'utf8')
    return {
      badgeAlt: badgeRe.exec(md)?.[1],
      requirement: requirementRes[file].exec(md)?.[1],
    }
  }
  assert.deepEqual({
    lockRange: lock.packages?.['']?.engines?.dsh,
    'README.md': readBounds('README.md'),
    'README.en.md': readBounds('README.en.md'),
  }, {
    lockRange: range,
    'README.md': { badgeAlt: lowerBound, requirement: lowerBound },
    'README.en.md': { badgeAlt: lowerBound, requirement: lowerBound },
  }, `README 徽章/要求与 package-lock 根包必须跟随 package.json engines.dsh=${range}`)
})

await okAsync('docs: ADVANCED 双版链接、文件存在与公开面卫生', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  for (const [readme, advanced] of [['README.md', 'ADVANCED.md'], ['README.en.md', 'ADVANCED.en.md']]) {
    const md = readFileSync(join(root, readme), 'utf8')
    const link = new RegExp(`\\]\\((?:\\./)?${advanced.replaceAll('.', '\\.')}(?:#[^)]+)?\\)`)
    assert.match(md, link, `${readme} 必须链接 ${advanced}`)
    assert.ok(existsSync(join(root, advanced)), `${advanced} 必须存在于仓库根目录`)
    const doc = readFileSync(join(root, advanced), 'utf8')
    const leaked = [...doc.matchAll(/\]\(((?:docs|plans|evals|\.handoff|\.dsh)\/[^)]*)\)/g)].map((m) => m[1])
    assert.deepEqual(leaked, [], `${advanced} 不得链接未公开目录：${leaked.join(', ')}`)
  }
})

await okAsync('docs: stats 写盘防抖双语文档与中文词典精确为 1 秒（0.18 审计）', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  const store = readFileSync(join(root, 'lib/stats-store.js'), 'utf8')
  const zhDoc = readFileSync(join(root, 'ADVANCED.md'), 'utf8')
  const enDoc = readFileSync(join(root, 'ADVANCED.en.md'), 'utf8')
  assert.ok(store.includes('options.debounceMs ?? 1000'))
  assert.ok(zhDoc.includes('写盘有 1 秒防抖窗口'))
  assert.ok(enDoc.includes('Disk writes have a one-second debounce window'))
  assert.equal(zhDoc.includes('写盘有数秒防抖窗口'), false)
  assert.equal(enDoc.includes('multi-second debounce window'), false)
  assert.equal(zh.statsFooter, '自启用起累计 · 防抖 1 秒窗口 · 非审计级 · 本机 stats.json')
  assert.equal(en.statsFooter, 'Accumulated locally · debounced writes · not audit-grade · stats.json')
})

await okAsync('docs: README.md 与 README.en.md 章节编号 parity（双语防漂移）', async () => {
  // 双语 README 最大的风险是"只改一份"。用**语言无关的章节编号**做锚：
  // 两份必须节数相同、编号逐项相同、且每节都有实质正文（防占位空节漂移）。
  const read = (f) => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8')
  const sectionsOf = (md) => [...md.matchAll(/^## (\d+)\./gm)].map((m) => Number(m[1]))
  const zhMd = read('README.md')
  const enMd = read('README.en.md')
  const zh = sectionsOf(zhMd)
  const en = sectionsOf(enMd)
  assert.ok(zh.length >= 8, `README.md 的编号章节只有 ${zh.length} 个——是否漏了 "## N. " 编号格式？`)
  assert.deepEqual(zh, zh.map((_, i) => i + 1), 'README.md 章节编号必须从 1 起连续')
  assert.deepEqual(en, zh, 'README.en.md 的章节编号必须与 README.md 逐项一致（数量与顺序）')
  // 每节都要有实质正文（防"一边写了、另一边留空"）。License 这类天然短节按标题豁免。
  const SHORT_OK = /^\s*(?:\d+\.\s*)?(?:License|许可)/i
  for (const [file, md] of [['README.md', zhMd], ['README.en.md', enMd]]) {
    for (const m of md.matchAll(/^## (\d+)\.\s*(.*)$/gm)) {
      const [, num, title] = m
      const body = md.slice(m.index + m[0].length).split(/^## \d+\./m)[0]
      assert.ok(body.trim().length > 0, `${file} §${num} 是空节`)
      if (!SHORT_OK.test(title)) {
        assert.ok(body.trim().length > 40, `${file} §${num}（${title.trim()}）正文过短（疑似占位漂移）`)
      }
    }
  }
  // 公开面纪律（2026-09-30 定）：README 必须**自包含**——docs/ plans/ evals/ 不随仓库公开，
  // 所以两份 README 都不得出现指向它们的链接（否则公开后是死链）。这条锁防止以后又加回去。
  for (const [file, md] of [['README.md', zhMd], ['README.en.md', enMd]]) {
    const leaked = [...md.matchAll(/\]\(((?:docs|plans|evals|\.dsh)\/[^)]*)\)/g)].map((m) => m[1])
    assert.deepEqual(leaked, [], `${file} 不得链接未公开目录（docs/ plans/ evals/ .dsh/）：${leaked.join(', ')}`)
  }
})

ok('docs: README 中英图片引用落到 assets/（防止搬图/改名后公开面出死链）', () => {
  // 2026-12-17：锁品牌/其它 README 图片的 alt 与存在性，保留「至少引用一张、alt 非空、文件存在」检查；
  // 不锁具体文件名或版式。
  const root = fileURLToPath(new URL('..', import.meta.url))
  for (const file of ['README.md', 'README.en.md']) {
    const md = readFileSync(join(root, file), 'utf8')
    const refs = [
      ...[...md.matchAll(/!\[([^\]]*)\]\((assets\/[^)\s]+)\)/g)].map(([, alt, rel]) => ({ alt, rel })),
      ...[...md.matchAll(/<img\b[^>]*>/g)].map(([tag]) => ({
        alt: tag.match(/\balt="([^"]*)"/)?.[1] ?? '',
        rel: tag.match(/\bsrc="([^"]+)"/)?.[1],
      })).filter((ref) => ref.rel?.startsWith('assets/')),
    ]
    assert.ok(refs.length > 0, `${file} 应至少引用一张 assets/ 图片`)
    for (const { alt, rel } of refs) {
      assert.ok(alt.trim().length > 0, `${file} 的图片 ${rel} 缺少 alt 文本`)
      assert.ok(existsSync(join(root, rel)), `${file} 引用的图片不存在：${rel}`)
    }
  }
})

await okAsync('docs: ADVANCED 锁 Team/备用链用户语义，当前文档删除 init，CHANGELOG 保留历史', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const zhReadme = readFileSync(join(root, 'README.md'), 'utf8')
  const enReadme = readFileSync(join(root, 'README.en.md'), 'utf8')
  const zhAdvanced = readFileSync(join(root, 'ADVANCED.md'), 'utf8')
  const enAdvanced = readFileSync(join(root, 'ADVANCED.en.md'), 'utf8')
  const zhModels = readFileSync(join(root, 'MODELS.md'), 'utf8')
  const enModels = readFileSync(join(root, 'MODELS.en.md'), 'utf8')
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
  const headingBlock = (md, heading) => {
    const start = md.indexOf(heading)
    assert.notEqual(start, -1, `缺少文档小节 ${heading}`)
    const tail = md.slice(start + heading.length)
    const next = tail.search(/^#{2,3} /m)
    return next === -1 ? tail : tail.slice(0, next)
  }
  const zhFallback = headingBlock(zhAdvanced, '### 备用模型链')
  const enFallback = headingBlock(enAdvanced, '### Fallback chains')
  for (const [file, block, patterns] of [
    ['ADVANCED.md', zhFallback, [
      /备用链仅在角色配置提供 fallbackModels 时生效/, /不继承内置链/,
      /降级与模型未广告预警可并存/, /预检风险使用实际备用路由/,
      /启动时/, /面板变更触发重组装/,
      /子任务开始执行后[^。\n]*429[^。\n]*不会自动换模型重试/,
    ]],
    ['ADVANCED.en.md', enFallback, [
      /Fallback chains apply only when a role configuration provides fallbackModels/,
      /does not inherit the built-in chain/, /degraded and model-unadvertised warnings can coexist/,
      /preflight risk names the actual fallback route/, /at startup/, /panel change triggers recomposition/,
      /Once a subtask has started[^\n]*429[^\n]*does not automatically switch models and retry/,
    ]],
  ]) {
    for (const pattern of patterns) assert.match(block, pattern, `${file} 备用链缺少用户语义 ${pattern}`)
  }
  assert.match(zhAdvanced, /无法复现的按 UNVERIFIED 处理/)
  assert.match(enAdvanced, /unreproducible facts are marked UNVERIFIED/)

  const zhTeam = headingBlock(zhAdvanced, '### Team 兼容（按角色开启）')
  const enTeam = headingBlock(enAdvanced, '### Team compatibility (per-role opt-in)')
  for (const [file, block, patterns] of [
    ['ADVANCED.md', zhTeam, [
      /`teamCompatible` 默认关闭/, /普通委派保持关闭/, /Team 消息或共享任务/, /按角色勾选/,
      /保存后对新会话生效/, /不会自动开启根会话 Team mode/,
      /`team_task_\*`/, /只在根会话 Team mode 下出现/, /角色仍不能再派生子会话/,
      /会话 permission preset 仍是写权限的硬边界/, /默认 Agent 预设需包含 control/,
      /实测环境中/, /`standard` 可用/, /`minimal` 缺 control/, /缺失时仅该角色注册失败/,
      /日志给出具体原因/, /`\/rolegroup doctor` 报告失败/, /其它角色继续/,
    ]],
    ['ADVANCED.en.md', enTeam, [
      /`teamCompatible` is off by default/, /ordinary delegation/, /Team messages or shared tasks/, /per role/,
      /Saving applies to new sessions/, /does not turn on Team mode for the root session/,
      /`team_task_\*`/, /only in root session Team mode/, /roles still cannot spawn child sessions/,
      /session permission preset remains the hard boundary for writes/,
      /default Agent preset must include control/, /in the tested environment/,
      /`standard` works/, /`minimal` lacks control/, /only that role fails registration/, /log states the reason/,
      /`\/rolegroup doctor` reports the failure/, /other roles continue/,
    ]],
  ]) {
    for (const pattern of patterns) assert.match(block, pattern, `${file} Team 小节缺少用户语义 ${pattern}`)
  }

  for (const [file, md] of [
    ['README.md', zhReadme], ['README.en.md', enReadme],
    ['ADVANCED.md', zhAdvanced], ['ADVANCED.en.md', enAdvanced],
    ['MODELS.md', zhModels], ['MODELS.en.md', enModels],
  ]) assert.equal(md.includes('/rolegroup init'), false, `${file} 不得再宣传已删除的 init`)

  assert.ok(zhReadme.includes('设置 → 角色配置'), '中文设置入口保持「角色配置」')
  assert.ok(enReadme.includes('Settings → Role Routing'), '英文设置入口必须与 en.title 一致')
  assert.equal(enReadme.includes('Settings → 角色配置'), false, '英文 README 不得回潮中文设置入口')
  for (const [file, md, layout, legacyDirections] of [
    ['README.md', zhReadme, ['按 provider 分组的两列角色卡片', '独立编辑页', '返回列表不丢草稿'], /点行在原地展开编辑|左侧角色列表|右侧单角色编辑器/],
    ['README.en.md', enReadme, ['provider-grouped role cards', 'standalone editor', 'returning from the detail page to the list keeps every draft'], /expand its editor in place|role list on the left|one-role editor on the right/i],
  ]) {
    for (const phrase of layout) {
      assert.ok(md.includes(phrase), `${file} §5 必须保留卡片墙 + 独立编辑页 + 草稿说明：${phrase}`)
    }
    assert.doesNotMatch(md, legacyDirections, `${file} §5 不得回潮行内展开或左右方向布局：${legacyDirections}`)
  }
  for (const [file, md] of [['README.md', zhReadme], ['README.en.md', enReadme]]) {
    for (const pattern of [
      /@deepseek-ai\/dsh-tool-subagent-control/, /delegation\.config\[\]/, /control schema/i,
      /interrupt:false/, /maxDepth:1/, /interrupt_agent/, /单次专家委派|one-off specialist delegation/,
    ]) {
      assert.doesNotMatch(md, pattern, `${file} 公开面不得出现内部实现或旧表述 ${pattern}`)
    }
    assert.ok(md.includes('[CONTRIBUTING.md](CONTRIBUTING.md)'), `${file} 源码安装必须链接贡献指南`)
    assert.doesNotMatch(md, /ln -sfn|cordis\.patch\.yml|home 层|home layer/i, `${file} 不得恢复 home 层备用安装`)
  }
  assert.ok(zhReadme.includes('<summary>从源码安装（开发或本地修改）</summary>'), '中文源码安装必须折叠')
  assert.ok(enReadme.includes('<summary>Install from source (for development or local changes)</summary>'), '英文源码安装必须折叠')

  const firstVersion = changelog.indexOf('## [')
  assert.ok(firstVersion > 0, 'CHANGELOG 必须有版本块')
  const preamble = changelog.slice(0, firstVersion)
  assert.doesNotMatch(preamble, /0\.7\.0|dist-tags|npm[^\n]*latest/i, 'CHANGELOG 顶部不得保留内部里程碑史或动态 npm 注记')
  const versionHeadings = [...changelog.matchAll(/^## \[[^\]]+\].*$/gm)].map((match) => match[0])
  assert.deepEqual(versionHeadings.slice(0, 2), ['## [0.21.1] — 2026-12-28', '## [0.21.0] — 2026-12-28'],
    'CHANGELOG 前两个版本块必须依次是最新与上一个 release')

  const changelogBlock = (version) => {
    const heading = `## [${version}]`
    const start = changelog.indexOf(heading)
    assert.notEqual(start, -1, `CHANGELOG 缺少 ${heading}`)
    const next = changelog.indexOf('\n## [', start + heading.length)
    return changelog.slice(start, next === -1 ? changelog.length : next)
  }
  // 0.14 的历史 Breaking 仍保留旧 persona 不自动迁移的保护，不要求 README 重复。
  const v014 = changelogBlock('0.14.0')
  assert.ok(v014.includes('### Breaking'), '0.14.0 必须保留内置 scribe 合并的 Breaking 记录')
  for (const needle of ['内置 `scribe` 并入 `coder`', '8 个降为 7 个', '旧 coder persona 不自动更新']) {
    assert.ok(v014.includes(needle), `CHANGELOG 0.14.0 历史块缺少「${needle}」`)
  }
  assert.ok(v014.includes('Built-in `scribe` is merged into `coder`'), '0.14.0 历史块必须保留英文摘要')

  const v015 = changelogBlock('0.15.0')
  for (const heading of ['### Added', '### Changed', '### Fixed', '### 验证']) {
    assert.ok(v015.includes(heading), `CHANGELOG 0.15.0 缺少 ${heading}`)
  }
  for (const needle of [
    '默认关闭', '设置面板可按角色勾选', '保存后对新会话生效',
    '`/rolegroup init` 的 JSONC 快照导出显式 `teamCompatible:true`',
    'control-only', 'Host', '根会话 Team mode', '仅该角色注册失败',
    '非法 `teamCompatible` 值不再被面板投影静默丢弃',
    '角色标签省略「角色：」前缀以减少模型名截断', '委派标题与完整路由语义不变',
    '220 passed', '连续两次 `npm run build:client` 产物一致', 'npm pack --dry-run',
    'DSH 0.2.2-rc.5 隔离实例验证 Team 核心链路', 'claim/complete', 'lead reassign', 'child→lead',
    '`minimal` 失败与 `standard` 恢复', 'UNVERIFIED：其它 DSH 版本、headless/SDK、浏览器 console',
  ]) {
    assert.ok(v015.includes(needle), `CHANGELOG 0.15.0 缺少「${needle}」`)
  }
  const v015Fixed = headingBlock(v015, '### Fixed')
  for (const pattern of [/日志给出具体原因/, /`\/rolegroup doctor` 报告该角色失败/, /其它角色继续/]) {
    assert.match(v015Fixed, pattern, `CHANGELOG 0.15.0 Fixed 必须区分日志原因与 doctor 失败报告：${pattern}`)
  }
  assert.doesNotMatch(v015Fixed, /日志与\s*`\/rolegroup doctor`\s*给出具体原因/,
    'doctor 只报告失败并提示看日志，不得声称它也给出具体原因')
  assert.doesNotMatch(v015, /\bT0\b|\bT6\b|dist-tags|A\/B|Team modelSelection|control schema|README 中英补充/,
    'CHANGELOG 0.15.0 不得保留内部验证编号、动态发布注记或含混文案')
  const englishSummary = v015.replace(/\n---\s*$/, '').trim().split(/\n\s*\n/).at(-1)
  const sentenceCount = (englishSummary.match(/[.!?](?=\s|$)/g) || []).length
  assert.ok(sentenceCount >= 2 && sentenceCount <= 3, `0.15.0 英文摘要应为 2–3 句，实为 ${sentenceCount}`)
  assert.doesNotMatch(englishSummary, /Verification:/, '英文摘要不得重复完整验证清单')
})

await okAsync('公开面卫生：追踪文件不得来自过程档案目录、不得含个人绝对路径（公开面纪律）', async () => {
  // 2026-09-30 起开发主场在本仓库；过程档案是**本机未跟踪**的 .handoff/（见 AGENTS.local.md）。
  // 这条锁防止档案内容漏进版本库 —— 它替代了原先的「导出公开子集」流程（那个方向已不存在）。
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  let tracked
  try {
    tracked = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' })
      .split('\n').map((f) => f.trim()).filter(Boolean)
  } catch {
    return // 非 git 工作树（如 tarball）跳过，不误报
  }
  // 判别式：本机存在 .handoff/ ⇒ 这是**公开仓的开发工作区**（档案以本机目录形式并存）。
  // 此时 docs/ plans/ evals/ .dsh/ 一律不得入库；否则只需保证 .handoff/ 本身不被跟踪。
  // 这样同一条断言在两种上下文里都成立，不必分叉测试文件。
  const publicDevHome = existsSync(join(repoRoot, '.handoff'))
  const PRIVATE_DIR = publicDevHome
    ? /^(\.handoff|docs|plans|evals|\.dsh)\//
    : /^\.handoff\//
  const fromArchive = tracked.filter((f) => PRIVATE_DIR.test(f))
  assert.deepEqual(fromArchive, [], `以下追踪文件来自过程档案目录，不应入库：${fromArchive.join(', ')}`)

  const persons = []
  for (const f of tracked) {
    if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf)$/i.test(f)) continue
    let text
    try { text = readFileSync(join(repoRoot, f), 'utf8') } catch { continue }
    for (const m of text.matchAll(/\/Users\/[A-Za-z0-9_.-]+\//g)) persons.push(`${f}: ${m[0]}`)
  }
  assert.deepEqual(persons, [], `追踪文件含个人绝对路径：${persons.slice(0, 5).join(' | ')}`)
})

await okAsync('client-locales: 词典 zh/en parity，card/cards 每个静态 t() key 均在词典中（v0.17 组件拆分）', async () => {
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'zh/en 词典 key 集必须 parity')
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const cards = readFileSync(fileURLToPath(new URL('../src/client/views/cards.jsx', import.meta.url)), 'utf8')
  const stats = readFileSync(fileURLToPath(new URL('../src/client/views/stats.jsx', import.meta.url)), 'utf8')
  const usageBalance = readFileSync(fileURLToPath(new URL('../src/client/views/usage-balance.jsx', import.meta.url)), 'utf8')
  // 卡片/统计文案拆到 views/；词典检查必须随组件边界扩展，不能只查页壳。
  const keys = [...`${card}\n${cards}\n${stats}\n${usageBalance}`.matchAll(/(?:^|[^\w.])t\(\s*'([A-Za-z][\w]*)'/g)].map((m) => m[1])
  assert.ok(keys.length > 0, 'card/cards 必须经 t() 读取文案')
  for (const key of new Set(keys)) {
    assert.ok(Object.hasOwn(zh, key), `card.jsx 的 t('${key}') 缺 zh 词条`)
    assert.ok(Object.hasOwn(en, key), `card.jsx 的 t('${key}') 缺 en 词条`)
  }
})

await okAsync('client-locales: 反向锁——词典不得新增死键（静态未用且不在豁免集即红）', async () => {
  // 静态正则扫不到动态 t()：t(tag.key)（rowTags）、t(ERROR_KEYS[field])、t(cond ? 'a' : 'b')。
  // 这些 key 与「被测试当负向断言/parity 清单引用而保留」的 key 一并豁免；豁免之外新增的死键会红。
  const { zh } = await import(new URL('../src/client/locales.js', import.meta.url))
  const src = ['src/client/card.jsx', 'src/client/views/cards.jsx', 'src/client/views/stats.jsx', 'src/client/views/usage-balance.jsx', 'src/client/ui.jsx']
    .map((f) => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8')).join('\n')
  const used = new Set([...src.matchAll(/(?:^|[^\w.])t\(\s*'([A-Za-z][\w]*)'/g)].map((m) => m[1]))
  const exempt = new Set([
    // 动态 t() 使用（rowTags / ERROR_KEYS / 三元选 key）
    'customRole', 'statusNeedsCorrect', 'statusOutOfCatalog',
    'catalogReadyRoute', 'catalogTextRoute',
    'fieldToolNameError', 'fieldProviderError', 'fieldModelError', 'fieldReasoningEffortError',
    // 测试保留：负向「不得渲染」断言或 zh/en parity 清单引用
    'dirtyBadge', 'modifiedBadge', 'dirtyRoles', 'advancedSummary',
    'sectionIdentity', 'sectionPersona', 'fallbackEmpty', 'statusClean', 'statusDirty', 'github', 'layerSummary',
  ])
  const dead = Object.keys(zh).filter((key) => !used.has(key) && !exempt.has(key))
  assert.deepEqual(dead, [], `词典出现死键（静态未用且不在豁免集）：${dead.join(', ')}；请删除或加入豁免并说明理由`)
})

ok('plugin-meta: 插件市场/插件页的说明来自 locale/{en,zh}.json 的 meta 块，exports/files 必须放行（market-meta/AC-1）', () => {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
  // dsh 的 readPluginMeta 用 `<pkg>/locale/<lang>.json` 解析本地化标题与说明；exports 不放行则解析失败
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json', 'exports 必须导出 locale/*.json')
  assert.ok(pkg.files.includes('locale'), 'files 必须包含 locale（否则打包漏掉）')
  assert.ok(typeof pkg.description === 'string' && pkg.description.trim() !== '', 'package.json 必须有回退 description')

  const zh = JSON.parse(readFileSync(join(repoRoot, 'locale/zh.json'), 'utf8'))
  const en = JSON.parse(readFileSync(join(repoRoot, 'locale/en.json'), 'utf8'))
  for (const [lang, doc] of [['zh', zh], ['en', en]]) {
    assert.equal(typeof doc?.meta?.title, 'string', `${lang}.json 必须有 meta.title`)
    assert.equal(typeof doc?.meta?.description, 'string', `${lang}.json 必须有 meta.description`)
    assert.ok(doc.meta.title.trim() !== '' && doc.meta.description.trim() !== '', `${lang}.json 的 meta 字段不得为空`)
  }
  // 语言不得写串：中文版含 CJK、英文版不含
  assert.ok(/[\u4e00-\u9fff]/.test(zh.meta.description), 'zh.json 说明必须是中文')
  assert.equal(/[\u4e00-\u9fff]/.test(en.meta.description), false, 'en.json 说明不得含中文')
})

// --- 设置页头部：插件名 + 版本号 + GitHub 入口 ---
// 参考设置页惯例（同生态插件截图）：标题旁标版本号、右上角 GitHub 入口。
// 版本号的唯一真源是 package.json —— 浏览器 bundle 读不到包文件，只能构建期注入；
// 这里锁两端：源码直跑时安全回落 + 产物真的内联了真版本。
await okAsync('client-meta: 版本号唯一真源 = package.json，仓库地址与 package.json 一致，头部三要素进 card（settings-header/AC-1）', async () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))
  const meta = await import(new URL('../src/client/meta.js', import.meta.url))
  // ① 仓库地址与 package.json 的 repository 同源（同一个地址写两处必然漂移——本断言在防这个）
  assert.equal(meta.PLUGIN_REPO_URL, pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''),
    'PLUGIN_REPO_URL 必须与 package.json 的 repository 一致')
  // ② node 直跑源码没有构建期注入 → 必须安全回落 'dev'（裸引用会 ReferenceError，整条 suite 直接挂）
  assert.equal(meta.PLUGIN_VERSION, 'dev', '源码直跑必须回落 dev（构建产物的真值由下一条 bundle 断言锁）')

  // ③ 头部三要素：插件名沿用既有 title 词条；版本号/仓库地址不得在 card 里写死
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  assert.ok(/import \{\s*PLUGIN_REPO_URL,\s*PLUGIN_VERSION\s*\} from '\.\/meta\.js'/.test(card),
    "card.jsx 必须从 './meta.js' 取版本号与仓库地址")
  assert.ok(card.includes('`v${PLUGIN_VERSION}`'), '头部必须渲染 v<version>（版本号来自构建注入）')
  assert.ok(/<h2 className="dsh-rg-title">\{t\('title'\)\}<\/h2>/.test(card),
    '头部标题必须是插件名（t(title)），不得写死')
  assert.ok(card.includes('href={PLUGIN_REPO_URL}'), 'GitHub 入口必须链接到仓库地址')
  assert.ok(/target="_blank"/.test(card) && /rel="noreferrer"/.test(card),
    'GitHub 入口必须新窗口打开且带 rel="noreferrer"')
  assert.ok(/t\('githubAria'\)/.test(card), 'GitHub 入口须有可访问名（t(githubAria)）')
})

ok('controller: takeover 投影随 host 的 enabled 位变化（v0.5/AC-14）', () => {
  const section = SECTION_ALL()
  const off = new RolegroupCardController(makeFakeScope({ value: section, base: section }), IDLE_CTX())
  assert.equal(off.inject().hooks.rolegroupCard.getSnapshot().takeover, false)
  const on = new RolegroupCardController(makeFakeScope({ value: { ...section, enabled: true }, base: section }), IDLE_CTX())
  assert.equal(on.inject().hooks.rolegroupCard.getSnapshot().takeover, true)
  const explicitFalse = new RolegroupCardController(makeFakeScope({ value: { ...section, enabled: false }, base: section }), IDLE_CTX())
  assert.equal(explicitFalse.inject().hooks.rolegroupCard.getSnapshot().takeover, false)
})

ok('client-card: 必须按 props.view 分流——summary 只渲染一行，page 才渲染表单（重复卡片 bug 回归锁）', () => {
  // 2026-09-30 实测 bug：0.2.0 的插件页对同一卡片渲染三次（list/summary、detail-desc/summary、
  // detail-section/page）。卡片原先不区分 view → 详情页叠出两张完整卡片（用户截图）。
  // 契约见 $NM/dsh-client-ui-plugin-manager/lib/types/client/slot-contract.d.ts：
  //   "`summary` renders the one-liner alone ... `page` renders the form with its save control."
  // 官方卡片同款写法：if (props.view === "summary") return t("...")
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  assert.ok(/props\.view\s*===\s*'summary'/.test(card), 'card.jsx 必须在 props.view === "summary" 时提前返回一行文案')
  assert.ok(/props\.view\s*===\s*'summary'\s*\)\s*return\s+t\(/.test(card), 'summary 分支必须 return t(...)（不得渲染表单）')
})

await okAsync('client-card: 未接管 → 一行状态 + 空态引导；长层级说明收进折叠块（信息密度回归锁）', async () => {
  // 2026-10-21 用户反馈：面板里整段「优先级 / 空白≠没有角色 / 整层让位」太长，直接用户不会看。
  // 新结构：可见文案只留一行状态 + 空态引导；层级语义放进默认收起的 <details>，完整版在 README §5。
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  for (const [name, dict] of [['zh', zh], ['en', en]]) {
    for (const key of ['statusOfficial', 'statusCustom', 'emptyNotTakeover', 'emptyTakeover', 'layerSummary', 'layerNote']) {
      assert.ok(typeof dict[key] === 'string' && dict[key] !== '', `${name}.${key} 必须存在且非空`)
    }
    // 旧的整段说明词条必须删除——防止以后又把长段落加回页面
    assert.ok(!Object.hasOwn(dict, 'notTakeover') && !Object.hasOwn(dict, 'takeoverNote'),
      `${name} 词典不得保留整段说明词条（notTakeover / takeoverNote）`)
  }
  // 一行状态挂在 takeover 分支上；空态也分两种模式
  assert.ok(/state\.mode === 'custom'/.test(card) && card.includes("t('statusOfficial')"),
    '状态行必须按两态渲染（official / custom），且只渲染一行')
  assert.ok(card.includes("t('emptyTakeover')") && card.includes("t('emptyNotTakeover')"),
    '空表必须给出空态引导（两种模式各一句）')
  // 常驻描述行不得再塞优先级链（2026-10-21 用户：描述太长；优先级属于折叠说明/README）
  assert.ok(!zh.description.includes('优先级') && !/Precedence/i.test(en.description),
    `常驻描述行不得再含优先级链：zh=${zh.description} / en=${en.description}`)
  // 长层级说明只在 <details> 折叠块内，默认不占版面
  assert.ok(/<details className="dsh-rg-layer">/.test(card), '层级说明必须是 <details> 折叠块')
  assert.ok(card.includes("t('layerNote')"), '折叠块内必须承载完整层级说明')
  // 信息没有丢：优先级链 / 整层让位 / doctor 仍在折叠说明里
  assert.ok(zh.layerNote.includes('内置表') && zh.layerNote.includes('面板') && zh.layerNote.includes('/rolegroup doctor'),
    `中文折叠说明须保留两层模型与 doctor 入口：${zh.layerNote}`)
  assert.ok(/built-in/i.test(en.layerNote) && /panel/i.test(en.layerNote) && en.layerNote.includes('/rolegroup doctor'),
    `英文折叠说明须保留优先级/整层/doctor：${en.layerNote}`)
})

await okAsync('client-card: 已接管 → 状态行与空态都切到接管语义（"以为 jsonc 还在生效" 回归锁）', async () => {
  // 2026-10-15：接管后必须明确「生效表 = 本表 + 内置表补底、jsonc 整层让位」，
  // 否则用户会以为只写在 jsonc 里的角色还在沿用。现在该语义由状态行 + 折叠说明共同承载。
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const { zh, en } = await import(new URL('../src/client/locales.js', import.meta.url))
  assert.ok(zh.statusCustom.includes('面板自定义'), zh.statusCustom)
  assert.ok(/panel overrides/i.test(en.statusCustom), en.statusCustom)
  assert.ok(zh.emptyTakeover.includes('内置表'), zh.emptyTakeover)
  assert.ok(/built-in table/i.test(en.emptyTakeover), en.emptyTakeover)
  // 只有「面板自定义」态点亮状态点；官方推荐/文件配置是跟随状态，不该显得像需要处理
  assert.ok(card.includes("tone={state.mode === 'custom' ? 'on' : 'neutral'}"), '状态点必须只在自定义覆盖态使用 on tone')
})

ok('client-styles: StatusPill 的实际 on tone 精确使用 success-primary（0.18 审计）', () => {
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  assert.ok(styles.includes('.dsh-rg-status-on .dsh-rg-statusDot{background:var(--dsw-alias-state-success-primary)}'))
  assert.equal(styles.includes('.dsh-rg-statusOn .dsh-rg-statusDot'), false, 'CSS 不得继续锁定不存在的 tone 类')
})

ok('client-styles: qwen gap 选择器压过亮/暗 provider 品牌色（0.18 审计）', () => {
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  const rule = '.dsh-rg-providerGroup .dsh-rg-providerDot.dsh-rg-groupGap{background:var(--dsw-alias-state-error-primary)}'
  assert.ok(styles.includes(`  + '${rule}'`), '亮色的三类缺口选择器必须压过两类 qwen 品牌规则')
  assert.ok(styles.includes(`  + 'body[data-ds-dark-theme] ${rule}'`), '暗色需带主题前缀以压过 body[data-ds-dark-theme] qwen 规则')
  assert.ok(styles.includes('.dsh-rg-provider-qwen .dsh-rg-providerDot{background:#4d6bfe}'), '回归夹具必须确实包含 qwen 品牌规则')
})

ok('client-card: 内置卡片无删除，自定义删除只留在独立详情页（v0.17 AC-4）', () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const cards = readFileSync(fileURLToPath(new URL('../src/client/views/cards.jsx', import.meta.url)), 'utf8')
  assert.equal(/dsh-rg-remove/.test(cards), false, '角色卡片不得嵌套列表级删除按钮')
  assert.ok(/detailRow\.isCustom \? \(/.test(card), '详情删除必须由 detailRow.isCustom 守卫')
  assert.ok(card.includes('dsh-rg-removeEditor'), '自定义角色详情删除入口必须存在')
  assert.equal(existsSync(fileURLToPath(new URL('../src/client/views/table.jsx', import.meta.url))), false,
    '行内表格组件必须删除')
})

ok('client-card: card.jsx 全文无硬编码 CJK——所有文案走 t()（v0.3/AC-28）', () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const hits = card.match(/[一-鿿]/g)
  assert.equal(hits, null, `card.jsx 不得出现 CJK 字符（命中 ${hits?.length} 处，如 ${hits?.slice(0, 5)?.join('')}）——文案一律走 t()`)
})

ok('client-card: 卡片墙只留宿主滚动，savebar 贴底 sticky 且条件渲染（v0.17 AC-1/3/6）', () => {
  const card = readFileSync(fileURLToPath(new URL('../src/client/card.jsx', import.meta.url)), 'utf8')
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  assert.ok(!/\.dsh-rg-card\{[^}]*border/.test(styles), 'dsh-rg-card 不得再有外框')
  assert.ok(!/\.dsh-rg-card\{[^}]*padding/.test(styles), 'dsh-rg-card 不得再留外框内边距')
  assert.ok(/\.dsh-rg-card\{[^}]*display:flex[^}]*flex-direction:column/.test(styles), '根容器必须是 flex 列')
  assert.ok(!/\.dsh-rg-card\{[^}]*[;{]height:100%/.test(styles), '卡片根不得用定高形成内滚动（min-height 铺满允许）')
  assert.ok(/\.dsh-rg-card\{[^}]*min-height:100%/.test(styles), '卡片根必须至少铺满设置页内容高度，保存条才能贴底')
  assert.equal(/overflow-y:auto/.test(styles), false, '卡内不得保留任何纵向滚动容器')
  assert.equal(/routeSummary\{display:none\}/.test(styles), false, '任何断点都不得隐藏绑定摘要')
  assert.equal(/minmax\(220px,264px\)/.test(styles), false, '旧双栏网格必须删除')
  assert.ok(/\.dsh-rg-savebar\{[^}]*position:sticky[^}]*bottom:16px/.test(styles),
    '保存条必须 sticky 贴底（absolute 会钉在卡片末端，短页面时悬空）')
  assert.equal(/dsh-rg-saveScrim|dsh-rg-saveSpace/.test(styles), false, '不再用 scrim/占位块伪装悬浮条')
  assert.ok(/showSavebar \? \([\s\S]*?<footer className="dsh-rg-savebar" data-savebar="true">[\s\S]*?\) : null/.test(card),
    '保存条必须整体条件渲染，干净态不能留下常驻文案')
})

ok('client-card: 路由下拉自绘 chevron，关闭原生箭头并让两列留出间隙（2026-12-04 位置修正）', () => {
  const ui = readFileSync(fileURLToPath(new URL('../src/client/ui.jsx', import.meta.url)), 'utf8')
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  assert.ok(ui.includes('dsh-rg-selectWrap') && ui.includes('dsh-rg-selectChevron'),
    'SelectField 必须包一层定位容器并渲染自绘 chevron')
  assert.ok(/\.dsh-rg-selectWrap select\{[^}]*appearance:none/.test(styles), '必须关闭原生下拉箭头')
  assert.ok(/\.dsh-rg-selectChevron\{[^}]*right:12px/.test(styles), '自绘 chevron 必须固定在右侧 12px')
  assert.ok(/\.dsh-rg-routeFields\{[^}]*gap:16px/.test(styles), '两列路由字段间距 16px，避免箭头贴着下一列标签')
})

await okAsync('client-bundle: 重建产物仍满足 wrapper 形状且内联 v0.4 注册痕迹（v0.4/AC-17）', async () => {
  const { execFileSync } = await import('node:child_process')
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const bundlePath = join(repoRoot, 'lib/client.js')
  execFileSync(process.execPath, [join(repoRoot, 'scripts/build-client.mjs')], { stdio: 'pipe' })
  const bundle = readFileSync(bundlePath, 'utf8')
  assert.ok(bundle === CHECKED_IN_CLIENT_BUNDLE, '提交的 lib/client.js 必须与当前源码重建结果逐字一致；改了 roles/client 源码后不得漏跑 build:client')
  const lines = bundle.trimEnd().split('\n')
  assert.ok(lines[0].startsWith('window.__ModuleLoader__.load({'), `首行须以 wrapper 开头，实为: ${lines[0]}`)
  assert.ok(/id:\s*["']dsh-rolegroup["']/.test(bundle), '产物须含 id: "dsh-rolegroup"（单引号等价形式亦可）')
  assert.deepEqual(lines.slice(-3).map((l) => l.trim()), ['return module.exports;', '}', '});'], `尾部三行实为: ${JSON.stringify(lines.slice(-3))}`)
  assert.ok(!/^\s*(import|export)\s/m.test(bundle), '产物不得有顶层 import/export 语句')
  // v0.4 注册痕迹：新槽位/新服务/门控必须真的进产物
  assert.ok(/name:\s*["']settings\.section["']/.test(bundle), '产物须内联 settings.section 槽位名')
  assert.ok(bundle.includes('whileServed'), '产物须含 configForms.whileServed 门控')
  assert.ok(bundle.includes('configForms'), '产物须含 configForms 服务用法')
  assert.ok(bundle.includes('remote:models'), '产物须含 5 元素 inject 清单（remote:models）')
  assert.equal(/["']remote\.(?:models|rolegroupStats|rolegroupUsage)["']/.test(bundle), false,
    '产物不得残留旧点号关联服务键；ctx.remote.models 属性访问不在此列')
  assert.ok(/this\.ctx\.remote\.models\.catalog\s*\(/.test(bundle), '产物须调用 remote.models.catalog()')
  assert.equal(/this\.ctx\.remote\.session\.modelCatalog\s*\(/.test(bundle), false,
    '产物不得保留 remote.session.modelCatalog() 可执行调用')
  assert.ok(bundle.includes('dsh-rolegroup: dictionaries'), '产物须含词典注册 effect 标签')
  // 旧契约必须彻底消失（0.1.7 全树已不存在这些名字）
  for (const dead of ['settings.plugin.item', 'settingsScope']) {
    assert.ok(!bundle.includes(dead), `产物仍残留已失效的旧契约：${dead}`)
  }
})

// --- 设置页头部：构建产物的版本号必须来自 package.json ---
// 上一条用例刚重建过产物。若忘了在 scripts/build-client.mjs 里接 esbuild define，
// 产物只会含 `typeof __ROLEGROUP_VERSION__` / 'dev'，设置页头部就会显示 vdev。
ok('client-bundle: 头部版本号由构建期 define 注入（package.json 唯一真源，产物不得回落 dev）', () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  assert.ok(bundle.includes(JSON.stringify(pkg.version)),
    `产物必须内联 package.json 的版本号 ${pkg.version}——否则设置页头部会显示 vdev`)
  assert.ok(bundle.includes('https://github.com/zhouxnsz/dsh-rolegroup'), '产物必须内联 GitHub 仓库地址')
  assert.ok(bundle.includes('dsh-rg-action'), '产物必须内联头部动作按钮样式（GitHub 入口共用）')
  // v0.11：配置文件查看器整条链路（右侧栏 / 只读路由）已删除，产物里不得再出现
  assert.equal(bundle.includes('dsh-resource://file/'), false, '配置文件查看器已删除，产物不得再内联右侧栏前缀')
  assert.equal(bundle.includes('sidebarRight'), false, '配置文件查看器已删除，产物不得再内联右侧栏接线')
  assert.equal(bundle.includes('/api/dsh-rolegroup/config'), false, '只读路由已删除，产物不得再引用')
})

// --- 设置页头部：真实产物的渲染文本 ---
// 字符串断言只能证明「产物里出现了版本号」，不能证明「组件把它渲染到了头部」。
// 这里模拟 __ModuleLoader__ 消费真实产物（同 v0.3/AC-18 的加载方式）+ 最小 jsx-runtime，
// 直接调用注册出来的组件并遍历渲染树，钉死标题/版本号/GitHub 入口的**渲染文本与属性**。
// Direct component probes need just enough React state to click a row and render again. State is
// isolated per projection object, so separate test fixtures cannot leak their expansion state.
const renderHookRecords = new WeakMap()
let activeRenderHookRecord = null
function beginRenderHooks(owner) {
  let record = renderHookRecords.get(owner)
  if (record === undefined) {
    record = { values: [], cursor: 0, effects: [], effectCursor: 0, pendingEffects: [] }
    renderHookRecords.set(owner, record)
  }
  record.cursor = 0
  record.effectCursor = 0
  activeRenderHookRecord = record
}
function renderUseState(initialValue) {
  const record = activeRenderHookRecord
  assert.ok(record, 'useState 必须在 beginRenderHooks 后调用')
  const index = record.cursor++
  if (index >= record.values.length) record.values[index] = typeof initialValue === 'function' ? initialValue() : initialValue
  const setValue = (next) => {
    record.values[index] = typeof next === 'function' ? next(record.values[index]) : next
  }
  return [record.values[index], setValue]
}

function renderUseEffect(setup, deps) {
  const record = activeRenderHookRecord
  assert.ok(record, 'useEffect 必须在 beginRenderHooks 后调用')
  const index = record.effectCursor++
  const previous = record.effects[index]
  const changed = previous === undefined || deps === undefined || previous.deps === undefined
    || deps.length !== previous.deps.length || deps.some((value, depIndex) => !Object.is(value, previous.deps[depIndex]))
  const effect = previous ?? { cleanup: undefined }
  effect.setup = setup
  effect.deps = deps
  record.effects[index] = effect
  if (changed) record.pendingEffects.push(index)
}

function flushRenderEffects(owner) {
  const record = renderHookRecords.get(owner)
  if (!record) return
  for (const index of record.pendingEffects.splice(0)) {
    const effect = record.effects[index]
    if (typeof effect.cleanup === 'function') effect.cleanup()
    effect.cleanup = effect.setup()
  }
}

function unmountRenderHooks(owner) {
  const record = renderHookRecords.get(owner)
  if (!record) return
  for (const effect of record.effects) {
    if (typeof effect.cleanup === 'function') effect.cleanup()
  }
  renderHookRecords.delete(owner)
}

await okAsync('client-bundle: 真实产物的头部渲染出「角色配置 v<版本> + GitHub 图标按钮」（v0.16 页头）', async () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  let captured
  new Function('window', bundle)({ __ModuleLoader__: { load(r) { captured = r } } })
  assert.ok(captured, 'window.__ModuleLoader__.load 未被调用')
  // 最小 jsx-runtime 桩：把 JSX 调用变成可遍历的 { type, props } 树。
  const jsx = (type, props) => ({ type, props: props ?? {} })
  // react 桩：NavGlyph 用 createElement；v0.17 页壳用 useState 管理列表/详情导航。
  const stubRequire = (name) => name === 'react/jsx-runtime'
    ? { jsx, jsxs: jsx, Fragment: 'Fragment' }
    : name === 'react'
      ? { default: { createElement: jsx }, createElement: jsx, useEffect: renderUseEffect, useState: renderUseState }
      : { __stub: name }
  const client = captured.factory(stubRequire)

  // 假 ctx：让 apply 走完 whileServed → slots.inject → 动态加载 card → slots.register 的完整链。
  const section = rolesToSection(mergeRoles(undefined).roles)
  const scope = {
    getSnapshot: () => ({ status: 'ready', value: section, base: section, user: undefined, revision: 1, writable: true, mode: 'host' }),
    subscribe: () => () => {},
  }
  const { zh } = await import(new URL('../src/client/locales.js', import.meta.url))
  let registered
  let injectCb
  client.apply({
    locale: { register() {}, bind: () => (key) => zh[key] },
    effect: (fn) => { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
    configForms: {
      get: () => scope,
      whileServed: (namespaces, register) => { register(new Set(namespaces)); return () => {} },
    },
    slots: {
      inject: (name, cb) => { injectCb = cb },
      // icon 通道的异步注册也走这里：按槽位名分流，卡片只认 settings.section。
      register: (options, component) => { if (options?.name === 'settings.section') registered = { options, component } },
    },
    remote: { models: { catalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) } },
  })
  await injectCb()
  assert.ok(registered, 'inject 回调必须注册设置页组件')

  // 渲染一次卡片：投影桩只提供组件读取的字段；返回可遍历的 { type, props } 节点表。
  const cardActions = { openConfig() {}, closeConfig() {}, refreshConfig() {} }
  const renderCard = (projection) => {
    beginRenderHooks(projection)
    const tree = registered.component({
      t: (key) => zh[key],
      view: 'page',
      useRolegroupCard: (selector) => selector(projection),
      editRole() {}, addRole() {}, removeRole() {}, save() {}, discard() {}, restoreOfficial() {}, retryCatalog() {},
      openConfig: cardActions.openConfig, closeConfig: cardActions.closeConfig, refreshConfig: cardActions.refreshConfig,
    })
    const nodes = []
    const walk = (node) => {
      if (node === null || typeof node !== 'object') return
      // 嵌套数组（条件 + map 的常见形状）必须逐项展开，否则深层 option 不在节点表里。
      if (Array.isArray(node)) { for (const child of node) walk(child); return }
      // 函数组件（GitHubMark / FileMark）按 React 语义展开。
      if (typeof node.type === 'function') {
        walk(node.type(node.props))
        return
      }
      nodes.push(node)
      const children = node.props?.children
      if (Array.isArray(children)) for (const child of children) walk(child)
      else walk(children)
    }
    walk(tree)
    return nodes
  }
  const baseProjection = {
    available: true, writable: true, takeover: false, dirty: true, saving: false,
    dirtyRoleCount: 2, saveFeedback: 'dirty', hasDrafts: true,
    mode: 'official', overrides: 0,
    failed: false, conflicted: false, rows: [],
    catalog: { status: 'idle', groups: [], partial: false }, routeGaps: [], basePresent: true,
    config: { status: 'idle', error: undefined, notice: undefined },
  }
  const nodes = renderCard(baseProjection)
  const textOf = (node) => node?.props?.children
  const collectTexts = (node, out = []) => {
    if (node === null || node === undefined || typeof node === 'boolean') return out
    if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
    if (typeof node !== 'object') return out
    const children = node.props?.children
    if (Array.isArray(children)) for (const child of children) collectTexts(child, out)
    else collectTexts(children, out)
    return out
  }
  /** 收集一整份渲染节点表的文本（节点表是数组，collectTexts 不能直接吃数组）。 */
  const textsOfNodes = (nodeList) => nodeList.flatMap((node) => collectTexts(node))

  const title = nodes.find((node) => node.type === 'h2')
  assert.equal(title?.props?.children, zh.title, '头部标题必须渲染词典 title（角色配置）')
  const version = nodes.find((node) => node.type === 'span' && typeof node.props?.children === 'string'
    && node.props.children.startsWith('v'))
  assert.equal(version?.props?.children, `v${pkg.version}`, '头部必须渲染 v<package.json version>')
  const repo = nodes.find((node) => node.type === 'a')
  assert.ok(repo, '头部必须渲染 GitHub 链接')
  assert.equal(repo.props.href, pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''),
    'GitHub 链接必须指向 package.json 的仓库')
  assert.equal(repo.props.target, '_blank')
  assert.equal(repo.props.rel, 'noreferrer')
  assert.equal(repo.props['aria-label'], zh.githubAria, 'GitHub 链接的可访问名必须走词典')
  assert.ok(nodes.some((node) => node.type === 'svg' && node.props?.['aria-hidden'] === 'true'),
    'v0.16 头部 GitHub 入口必须是图标按钮')
  assert.ok(nodes.some((node) => node.props?.className === 'dsh-rg-saveFeedback'
    && collectTexts(node).join('').includes(`2 ${zh.unsavedCount}`)),
  'dirty=true 时未保存计数只在保存条出现')
  // v0.16 页头只保留 28×28 GitHub 图标；dirty 不再复制到头部或配置来源区。
  const actions = nodes.find((node) => node.props?.className === 'dsh-rg-headActions')
  assert.equal(actions.props.children, repo, '头部动作区必须保留 GitHub 链接')
  const actionTexts = collectTexts(actions)
  assert.equal(actionTexts.includes(zh.github), false, '图标按钮不得再渲染额外 GitHub 文案')
  assert.equal(actionTexts.includes(zh.dirtyBadge), false, '头部动作区不得再混放 dirty 状态')
  assert.equal(actionTexts.some((text) => text === '配置文件'), false, '头部不得再有「配置文件」按钮')
  assert.equal(nodes.some((node) => node.type === 'button' && collectTexts(node).includes('配置文件')), false,
    '配置文件查看器已删除，不得再渲染该按钮')

  // 未接管：可见文案只有一行状态 + 空态引导；长层级说明必须在默认收起的 <details> 里。
  assert.ok(nodes.some((node) => collectTexts(node).join('').includes(zh.statusOfficial)), '未接管（官方推荐态）必须渲染一行状态')
  assert.ok(nodes.some((node) => textOf(node) === zh.emptyNotTakeover), '空表必须渲染未接管空态引导')
  assert.ok(nodes.some((node) => textOf(node) === zh.cardsEmptyHint), '空卡片墙必须渲染补充引导')
  assert.ok(nodes.some((node) => node.type === 'button' && collectTexts(node).includes(zh.addRole)), '空卡片墙必须保留新增按钮')
  const layer = nodes.find((node) => node.type === 'details' && node.props?.className === 'dsh-rg-layer')
  assert.ok(layer, '层级说明必须是 <details> 折叠块')
  assert.equal(layer.props.open, undefined, '层级说明默认必须收起（不得默认展开长文）')
  const layerTexts = collectTexts(layer)
  assert.ok(layerTexts.includes(zh.aboutHeading), '底部折叠块必须渲染「高级与关于」摘要')
  assert.ok(layerTexts.includes(zh.layerNote), '完整层级说明必须在折叠块内')

  // 已接管：同一组件换投影后，状态行与空态都切到接管语义。
  const takeoverNodes = renderCard({
    ...baseProjection,
    takeover: true,
    mode: 'custom',
    overrides: 7,
  })
  assert.ok(takeoverNodes.some((node) => collectTexts(node).join('').includes(zh.statusCustom)), '自定义态必须渲染自定义状态行')
  assert.ok(takeoverNodes.some((node) => textOf(node) === zh.emptyTakeover), '接管态空表必须渲染接管空态')
  const customStatus = takeoverNodes.find((node) => node.props?.className?.includes('dsh-rg-status-on'))
  assert.ok(customStatus, '接管态状态胶囊必须保留自定义态类名')
  // v0.16 的「恢复官方推荐」按钮也包含「官方推荐」四字；状态断言必须锁定胶囊本身，
  // 不能用全页 substring 把合法的恢复按钮误判成残留状态。
  assert.equal(collectTexts(customStatus).join('').includes(zh.statusOfficial), false,
    '自定义态胶囊不得残留官方推荐状态文案')


})

// --- role-settings-ui-0.13.0 / T4：真实 bundle 的 master–detail、反馈与可访问性 ---
const renderBundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
let renderCapture
new Function('window', renderBundle)({ __ModuleLoader__: { load(registration) { renderCapture = registration } } })
const renderJsx = (type, props) => ({ type, props: props ?? {} })
const renderClient = renderCapture.factory((name) => name === 'react/jsx-runtime'
  ? { jsx: renderJsx, jsxs: renderJsx, Fragment: 'Fragment' }
  : name === 'react'
    ? { default: { createElement: renderJsx }, createElement: renderJsx, useEffect: renderUseEffect, useState: renderUseState }
    : { __stub: name })
const renderSection = SECTION_ALL()
const renderScope = {
  getSnapshot: () => ({ status: 'ready', value: renderSection, base: renderSection, user: undefined, revision: 1, writable: true, mode: 'host' }),
  subscribe: () => () => {},
}
const { zh: renderZh, en: renderEn } = await import(new URL('../src/client/locales.js', import.meta.url))
let renderRegistration
let renderInject
renderClient.apply({
  locale: { register() {}, bind: () => (key) => renderZh[key] },
  effect: (fn) => { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
  configForms: {
    get: () => renderScope,
    whileServed: (namespaces, register) => { register(new Set(namespaces)); return () => {} },
  },
  slots: {
    inject: (_name, cb) => { renderInject = cb },
    register: (options, component) => { if (options?.name === 'settings.section') renderRegistration = { options, component } },
  },
  remote: { models: { catalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) } },
})
await renderInject()
assert.ok(renderRegistration, 'T4 前置：真实产物必须注册 settings.section')

function collectRenderedText(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { for (const child of node) collectRenderedText(child, out); return out }
  if (typeof node !== 'object') return out
  const children = node.props?.children
  if (Array.isArray(children)) for (const child of children) collectRenderedText(child, out)
  else collectRenderedText(children, out)
  return out
}

const renderedTextOf = (node) => collectRenderedText(node).join('')
const renderBaseProjection = {
  available: true, writable: true, takeover: false, dirty: true, hasDrafts: true, dirtyRoleCount: 2,
  saving: false, failed: false, failureKind: null, succeeded: false, conflicted: false,
  saveFeedback: 'dirty', mode: 'official', overrides: 0, rows: [], selectedToolName: null,
  selectedRow: null, focusToolName: null,
  catalog: { status: 'idle', groups: [], partial: false }, routeGaps: [], basePresent: true,
}

function renderRoleCard(projection, dict = renderZh, options = {}) {
  const calls = []
  const actions = {}
  for (const name of ['selectRole', 'editRole', 'addRole', 'removeRole', 'save', 'discard', 'restoreOfficial', 'retryCatalog',
    'fillUnavailableRoutes', 'setStatsActive', 'refreshStats', 'setUsageEnabled', 'setUsageActive', 'refreshUsage']) {
    actions[name] = (...args) => { calls.push([name, ...args]) }
  }
  if (typeof options.onOpenModelSettings === 'function') {
    actions.onOpenModelSettings = (...args) => {
      calls.push(['onOpenModelSettings', ...args])
      return options.onOpenModelSettings(...args)
    }
  }
  beginRenderHooks(projection)
  const tree = renderRegistration.component({
    t: (key) => dict[key], view: 'page', useRolegroupCard: (selector) => selector(projection), ...actions,
  })
  const nodes = []
  const parents = new Map()
  const walk = (node, parent = null) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) walk(child, parent); return }
    if (node.type === 'Fragment') { walk(node.props?.children, parent); return }
    if (typeof node.type === 'function') { walk(node.type(node.props), parent); return }
    nodes.push(node)
    parents.set(node, parent)
    const children = node.props?.children
    if (Array.isArray(children)) for (const child of children) walk(child, node)
    else walk(children, node)
  }
  walk(tree)
  return { tree, nodes, parents, calls }
}

function makeRenderProjection() {
  const rows = SECTION_ALL().roles.map((row) => ({
    reasoningEffort: '', persona: '', summary: '', ...row,
    isCustom: false, modified: false, invalidFields: [],
  }))
  return {
    ...renderBaseProjection,
    dirty: false, hasDrafts: false, dirtyRoleCount: 0, saveFeedback: 'clean',
    rows, selectedToolName: 'analyst', selectedRow: rows[0],
  }
}

// v0.17：controller 虽默认选中 analyst，但默认页始终是卡片墙。所有保留的字段探针
// 先回到列表、点击目标卡片、再渲染并确认独立详情；setup 的 selectRole 调用随后清零。
function renderExpandedRoleCard(projection, dict = renderZh, toolName = projection.selectedToolName) {
  let rendered = renderRoleCard(projection, dict)
  const back = rendered.nodes.find((node) => node.props?.['data-back-to-list'])
  if (back) {
    back.props.onClick()
    rendered = renderRoleCard(projection, dict)
  }
  const trigger = rendered.nodes.find((node) => node.props?.['data-role-card'] === toolName)
  assert.ok(trigger, `详情前置：找不到 ${toolName} 角色卡片`)
  trigger.props.onClick()
  rendered = renderRoleCard(projection, dict)
  rendered.calls.length = 0
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === toolName),
    `${toolName} 卡片点击后必须进入独立详情页`)
  return rendered
}

// G1 接线锁：用真实 controller.inject() 的 face 喂组件（而非只记录不回写的 stub），
// 证明「卡片 onClick → props.selectRole → controller 状态」这条接缝真的通电。任何一侧改名即红。
function renderWiredCard(controller, dict = renderZh) {
  const face = controller.inject()
  beginRenderHooks(controller) // 以 controller 为稳定 owner 存 hook，快照对象每次 publish 会换
  const tree = renderRegistration.component({
    t: (key) => dict[key], view: 'page',
    useRolegroupCard: (selector) => selector(face.hooks.rolegroupCard.getSnapshot()),
    editRole: face.editRole, selectRole: face.selectRole, addRole: face.addRole,
    removeRole: face.removeRole, save: face.save, discard: face.discard,
    restoreOfficial: face.restoreOfficial, retryCatalog: face.retryCatalog,
    fillUnavailableRoutes: face.fillUnavailableRoutes,
    setStatsActive: face.setStatsActive, refreshStats: face.refreshStats,
    setUsageEnabled: face.setUsageEnabled, setUsageActive: face.setUsageActive, refreshUsage: face.refreshUsage,
  })
  const nodes = []
  const walk = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) walk(child); return }
    if (node.type === 'Fragment') { walk(node.props?.children); return }
    if (typeof node.type === 'function') { walk(node.type(node.props)); return }
    nodes.push(node)
    const children = node.props?.children
    if (Array.isArray(children)) for (const child of children) walk(child)
    else walk(children)
  }
  walk(tree)
  return { nodes, face }
}

ok('v0.15.2/G1: 真 face 接线——点卡片真的改 controller 选中并进详情（接缝通电）', () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  let rendered = renderWiredCard(controller)
  assert.equal(rendered.face.hooks.rolegroupCard.getSnapshot().selectedToolName, 'analyst', '初始选中第一行')
  const coderCard = rendered.nodes.find((node) => node.props?.['data-role-card'] === 'coder')
  assert.ok(coderCard, '卡片墙必须渲染 coder 卡片')
  coderCard.props.onClick()
  assert.equal(controller.selectedToolName, 'coder', '点卡片必须经 props.selectRole 真的改 controller 选中')
  rendered = renderWiredCard(controller)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'coder'), '接线后必须进入 coder 详情')
  controller.dispose()
})

ok('v0.15.2/G2: pendingAdd 中间帧——add 后投影未更新不得进详情，更新后才进', () => {
  const projection = makeRenderProjection()
  let rendered = renderRoleCard(projection)
  rendered.nodes.find((node) => node.props.className === 'dsh-rg-add').props.onClick()
  // addRole 已触发但 projection 尚未带新角色（selectedRow 仍是内置行）→ 不得凭空进详情
  rendered = renderRoleCard(projection)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-detail']), false, 'pendingAdd 中间帧不得进详情')
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card']), '中间帧仍应是卡片墙')
  const added = { toolName: 'role_1', provider: '', model: '', summary: '', persona: '', reasoningEffort: '',
    isCustom: true, modified: true, invalidFields: ['provider', 'model'], fallbackModels: [] }
  projection.rows.push(added)
  projection.selectedToolName = 'role_1'
  projection.selectedRow = added
  projection.focusToolName = 'role_1'
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'role_1'), '投影带新角色后必须进其详情')
})

ok('v0.15.2/G3: catalog error / routeGaps / notWritable 的渲染与按钮接线', () => {
  // catalog error：alert + retry 按钮真的派发 retryCatalog
  const errProjection = { ...makeRenderProjection(), catalog: { status: 'error', groups: [], partial: false } }
  let rendered = renderRoleCard(errProjection)
  const alert = rendered.nodes.find((node) => node.props?.role === 'alert'
    && collectRenderedText(node).includes(renderZh.catalogError))
  assert.ok(alert, 'catalog error 必须渲染 role=alert 提示')
  const retry = rendered.nodes.find((node) => node.type === 'button'
    && collectRenderedText(node).includes(renderZh.retryCatalog))
  assert.ok(retry, 'catalog error 必须渲染重试按钮')
  retry.props.onClick()
  assert.ok(rendered.calls.some((c) => c[0] === 'retryCatalog'), '重试按钮必须派发 retryCatalog')

  // routeGaps 非空：补齐提示 + fill 按钮真的派发 fillUnavailableRoutes
  const gapProjection = { ...makeRenderProjection(), routeGaps: [{ toolName: 'analyst', provider: 'ghost' }] }
  rendered = renderRoleCard(gapProjection)
  assert.ok(rendered.nodes.some((node) => collectRenderedText(node).includes(renderZh.routeGapNotice)),
    'routeGaps 非空必须渲染补齐提示')
  const fill = rendered.nodes.find((node) => node.type === 'button'
    && collectRenderedText(node).includes(renderZh.fillRoutes))
  assert.ok(fill, 'routeGaps 非空必须渲染一键补齐按钮')
  fill.props.onClick()
  assert.ok(rendered.calls.some((c) => c[0] === 'fillUnavailableRoutes'), '补齐按钮必须派发 fillUnavailableRoutes')

  // notWritable：提示 + save/discard 禁用
  const roProjection = { ...makeRenderProjection(), writable: false, dirty: true, hasDrafts: true, dirtyRoleCount: 1, saveFeedback: 'dirty' }
  rendered = renderRoleCard(roProjection)
  assert.ok(rendered.nodes.some((node) => node.props?.role === 'status'
    && collectRenderedText(node).includes(renderZh.notWritable)), '不可写必须渲染提示')
  const saveBtn = rendered.nodes.find((node) => node.type === 'button' && node.props.className === 'dsh-rg-save')
  assert.ok(saveBtn && saveBtn.props.disabled === true, '不可写时保存必须禁用')
})

await okAsync('models.catalog 缺席：目录进入 error，真实面板仍渲染错误提示且不回落旧 API', async () => {
  let legacyCalls = 0
  const ctx = { remote: { session: { modelCatalog: async () => {
    legacyCalls += 1
    return { ok: true, value: { groups: [], failures: [] } }
  } } } }
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, ctx)
  const face = controller.inject()
  face.hooks.rolegroupCard.subscribe(() => {})
  await flushMicrotasks()
  const projection = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(projection.catalog.status, 'error', 'remote.models 缺席必须留在目录 error 态')
  assert.equal(legacyCalls, 0, 'remote.models 缺席时不得回落 remote.session.modelCatalog')
  assert.equal(projection.rows.length, BUILTIN_COUNT, '目录服务缺席不得丢掉角色投影')
  const rendered = renderWiredCard(controller)
  const alert = rendered.nodes.find((node) => node.props?.role === 'alert'
    && collectRenderedText(node).includes(renderZh.catalogError))
  assert.ok(alert, '目录服务缺席时真实面板必须渲染原有错误提示')
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card'] === 'coder'),
    '目录服务缺席时角色卡片墙仍须渲染')
  controller.dispose()
})

ok('v0.15.2/G4: save/discard/restore 按钮 onClick 真的派发对应动作', () => {
  const dirtyProjection = { ...makeRenderProjection(), dirty: true, hasDrafts: true, dirtyRoleCount: 1, saveFeedback: 'dirty' }
  let rendered = renderRoleCard(dirtyProjection)
  const save = rendered.nodes.find((node) => node.type === 'button' && node.props.className === 'dsh-rg-save')
  assert.ok(save, '脏态必须渲染保存按钮')
  save.props.onClick()
  assert.deepEqual(rendered.calls.filter((c) => c[0] === 'save'), [['save']], '保存按钮必须派发 save')
  const discard = rendered.nodes.find((node) => node.type === 'button' && collectRenderedText(node).includes(renderZh.discard))
  assert.ok(discard, '脏态必须渲染放弃按钮')
  discard.props.onClick()
  assert.ok(rendered.calls.some((c) => c[0] === 'discard'), '放弃按钮必须派发 discard')

  const customProjection = { ...makeRenderProjection(), mode: 'custom', takeover: true, overrides: 7 }
  rendered = renderRoleCard(customProjection)
  const restore = rendered.nodes.find((node) => node.type === 'button' && collectRenderedText(node).includes(renderZh.restoreOfficial))
  assert.ok(restore, 'custom 列表尾必须渲染恢复官方推荐')
  restore.props.onClick()
  assert.ok(rendered.calls.some((c) => c[0] === 'restoreOfficial'), '恢复按钮必须派发 restoreOfficial')
})

ok('v0.15.2/M1: 零档位模型带存量非法 effort 时，档位字段必须可见可清（不得死锁）', () => {
  const projection = makeRenderProjection()
  projection.catalog = { status: 'ready', partial: false, groups: [
    { id: 'qwen-token-plan-cn', name: 'Qwen', models: [{ id: 'qwen4-max', name: 'Max', available: true, reasoning: { efforts: [] } }] },
  ] }
  const analyst = projection.rows.find((row) => row.toolName === 'analyst')
  analyst.reasoningEffort = 'high'
  analyst.invalidFields = ['reasoningEffort']
  const rendered = renderExpandedRoleCard(projection)
  const field = rendered.nodes.find((node) => node.props?.['data-field'] === 'reasoningEffort')
  assert.ok(field, 'efforts=[] 但存量 effort 非空时，必须渲染档位字段供用户清空')
  assert.ok(rendered.nodes.some((node) => node.props?.className === 'dsh-rg-fieldError'
    && collectRenderedText(node).includes(renderZh.fieldReasoningEffortError)), '必须渲染档位错误文案')
  // effort 为空时维持不渲染控件
  analyst.reasoningEffort = ''
  analyst.invalidFields = []
  const clean = renderExpandedRoleCard(projection)
  assert.equal(clean.nodes.filter((node) => node.props?.['data-field'] === 'reasoningEffort').length, 0,
    'efforts=[] 且 effort 为空时不得渲染档位控件')
})

await okAsync('v0.15.2/fill-failures: 拉取失败的 provider 不算未注册，不得被一键补齐', async () => {
  const section = SECTION_ALL()
  section.roles = section.roles.map((row) => (row.toolName === 'analyst' ? { ...row, provider: 'ghost' } : row))
  const scope = makeFakeScope({ value: { ...section, enabled: true }, base: SECTION_ALL(), user: undefined })
  const ctx = makeFakeClientCtx({ ok: true, value: {
    groups: [
      { id: 'qwen-token-plan-cn', models: [{ id: 'qwen4-max' }] },
      { id: 'kimi-coding', models: [{ id: 'k3.1-pro' }] },
      { id: 'deepseek-official', models: [{ id: 'deepseek-flash' }] },
    ],
    default: undefined,
    failures: [{ id: 'ghost', name: 'Ghost', message: 'fetch failed' }],
  } })
  const controller = new RolegroupCardController(scope, ctx)
  await controller.retryCatalog()
  const face = controller.inject()
  const proj = face.hooks.rolegroupCard.getSnapshot()
  // 2.1 新契约：partial 成功为 fresh（旧 ready 废弃）；失败 provider 不算未注册的语义保留。
  assert.equal(proj.catalog.status, 'fresh')
  assert.deepEqual(proj.routeGaps, [], '拉取失败的 provider 是未知而非未注册，不得计入 gap')
  controller.fillUnavailableRoutes()
  const after = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(after.rows.find((row) => row.toolName === 'analyst').provider, 'ghost',
    'fill 不得改掉拉取失败 provider 的绑定')
  controller.dispose()
})

// --- refresh-model-catalog-and-add-balances / 3.3：目录新鲜度 UI、禁用补齐与自动刷新降级渲染 ---
function makeCatalogRenderProjection(overrides = {}) {
  const projection = makeRenderProjection()
  projection.catalog = {
    status: 'fresh',
    groups: [{
      id: 'qwen-token-plan-cn',
      name: 'Qwen',
      models: [{ id: 'qwen4-max', name: 'Qwen4 Max', available: true, reasoning: { efforts: [{ id: 'high', name: 'High' }] } }],
    }],
    partial: false,
    error: null,
    staleProviders: [],
    hasLastGood: true,
    actionable: true,
    autoRefreshAvailable: true,
    ...overrides,
  }
  return projection
}

await contractCase('client-card 3.3a：fresh/stale/error 均常驻手动刷新入口；SWR 旧值与全局过期/暖失败同屏，冷错误独立', async () => {
  const textOfRendered = (rendered) => renderedTextOf({ props: { children: rendered.nodes } })
  let rendered = renderRoleCard(makeCatalogRenderProjection())
  let refresh = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-refresh'])
  assert.ok(refresh, 'fresh 必须有常驻手动刷新入口')
  assert.equal(refresh.props.disabled, false)
  refresh.props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'retryCatalog'), 'fresh 刷新按钮必须派发 retryCatalog')
  assert.equal(textOfRendered(rendered).includes(renderZh.catalogPossiblyExpired), false, 'fresh 不显示过期文案')

  rendered = renderRoleCard(makeCatalogRenderProjection({ status: 'stale', actionable: false }))
  refresh = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-refresh'])
  assert.ok(refresh, 'stale（SWR）必须有常驻手动刷新入口')
  assert.equal(refresh.props.disabled, false)
  rendered.calls.length = 0
  refresh.props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'retryCatalog'), 'stale 刷新按钮必须派发 retryCatalog')
  const staleText = textOfRendered(rendered)
  assert.ok(staleText.includes('qwen4-max'), 'stale 仍展示旧目录/已存模型值')
  assert.ok(staleText.includes(renderZh.catalogPossiblyExpired), 'stale 旧值与全局可能过期文案必须同屏')
  assert.ok(staleText.includes(renderZh.catalogRefresh))

  rendered = renderRoleCard(makeCatalogRenderProjection({
    status: 'error', error: { kind: 'warm', code: 'catalog-warm-failure' }, actionable: false,
  }))
  refresh = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-refresh'])
  assert.ok(refresh, '暖 error 必须有常驻手动刷新入口')
  assert.equal(refresh.props.disabled, false)
  const warmText = textOfRendered(rendered)
  assert.ok(warmText.includes('qwen4-max'), '暖失败保留旧 last-good 展示')
  assert.ok(warmText.includes(renderZh.catalogWarmError), '暖失败提示刷新失败继续旧结果')
  assert.ok(warmText.includes(renderZh.catalogPossiblyExpired), '暖失败旧值与过期文案同屏')
  const warmAlert = rendered.nodes.find((node) => node.props?.role === 'alert')
  assert.ok(warmAlert && collectRenderedText(warmAlert).includes(renderZh.catalogWarmError))
  const warmRetry = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-retry'])
  assert.ok(warmRetry, '暖失败仍保留重试按钮')
  rendered.calls.length = 0
  warmRetry.props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'retryCatalog'))

  rendered = renderRoleCard(makeCatalogRenderProjection({
    status: 'error',
    error: { kind: 'cold', code: 'catalog-cold-failure' },
    hasLastGood: false,
    groups: [],
    actionable: false,
  }))
  refresh = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-refresh'])
  assert.ok(refresh, '冷 error 必须有常驻手动刷新入口')
  const coldText = textOfRendered(rendered)
  const coldAlert = rendered.nodes.find((node) => node.props?.role === 'alert'
    && collectRenderedText(node).includes(renderZh.catalogError))
  assert.ok(coldAlert, '冷错误必须展示目录拉取失败')
  assert.equal(coldText.includes(renderZh.catalogPossiblyExpired), false, '冷错误无旧值不得伪造过期旧值文案')
  assert.ok(rendered.nodes.some((node) => node.type === 'button' && node.props?.['data-catalog-retry']))
})

await contractCase('client-card: 刷新目录归入摘要/详情操作组，不再独占目录行', async () => {
  const list = renderRoleCard(makeCatalogRenderProjection())
  const listRefresh = list.nodes.find((node) => node.props?.['data-catalog-refresh'])
  assert.ok(listRefresh)
  const listAncestors = ancestorOf(list, listRefresh)
  assert.ok(listAncestors.some((node) => node.props?.className?.includes('dsh-rg-summaryActions')),
    '列表刷新按钮必须位于摘要操作组')
  assert.ok(listAncestors.some((node) => node.props?.className?.includes('dsh-rg-summaryLine')),
    '列表刷新按钮必须与角色/目录摘要同一行容器')
  assert.equal(listAncestors.some((node) => node.props?.className?.includes('dsh-rg-catalogBar')), false,
    '不得再使用会留下独立空行的旧 catalogBar')
  assert.equal(list.nodes.filter((node) => node.props?.['data-catalog-refresh']).length, 1)
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  assert.ok(/\.dsh-rg-summaryActions\{[^}]*gap:12px/.test(styles), '状态徽标与刷新按钮必须有 12px 间距')

  const detail = renderExpandedRoleCard(makeCatalogRenderProjection(), renderZh, 'analyst')
  const detailRefresh = detail.nodes.find((node) => node.props?.['data-catalog-refresh'])
  assert.ok(detailRefresh, '详情页保留同一个刷新入口')
  assert.ok(ancestorOf(detail, detailRefresh).some((node) => node.props?.className?.includes('dsh-rg-detailBadges')),
    '详情页刷新按钮必须归入角色徽标操作区')
  assert.equal(detail.nodes.filter((node) => node.props?.['data-catalog-refresh']).length, 1)
})

await contractCase('client-card: 手动刷新中显示 loading，完成后恢复刷新目录，可再次刷新；失败保留错误', async () => {
  const setup = await makeFreshCatalogControllerForContract()
  const { controller, pending } = setup
  try {
    let rendered = renderWiredCard(controller)
    let button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    const refreshPromise = button.props.onClick()
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.equal(button.props.disabled, false, '刷新中仍允许显式启动新一代，latest-wins 接管')
    assert.equal(button.props['aria-busy'], 'true')
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefreshing), '请求中必须明确显示刷新中')

    const inFlightRefresh = button.props.onClick()
    assert.equal(pending.length, 3, '在飞再次点击必须启动新 generation')
    pending[1].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await refreshPromise
    pending[2].resolve(cloneFixture(RG_CATALOG_RESPONSE_B))
    await inFlightRefresh
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.equal(button.props.disabled, false)
    assert.equal(button.props['aria-busy'], 'false')
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefresh), '完成后恢复最初的刷新目录')

    const secondRefresh = button.props.onClick()
    assert.equal(pending.length, 4, '成功后再次点击必须发起一个新请求')
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.equal(button.props.disabled, false)
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefreshing))
    pending[3].resolve(cloneFixture(RG_CATALOG_RESPONSE_A))
    await secondRefresh
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.equal(button.props.disabled, false)
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefresh))

    controller.invalidateCatalog()
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefresh))

    // 用手动刷新接管已排队的失效微任务，得到可精确 reject 的新一代。
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    const failedRefresh = button.props.onClick()
    const error = new Error('offline fixture failure')
    error.code = 'catalog-warm-failure'
    pending[4].reject(error)
    await failedRefresh
    rendered = renderWiredCard(controller)
    button = rendered.nodes.find((node) => node.props?.['data-catalog-refresh'])
    assert.equal(button.props.disabled, false)
    assert.ok(renderedTextOf(button).includes(renderZh.catalogRefresh), '失败后刷新入口必须恢复')
    assert.ok(rendered.nodes.some((node) => node.props?.role === 'alert'
      && collectRenderedText(node).includes(renderZh.catalogWarmError)), '失败仍显示现有暖错误')
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

await contractCase('client-card 3.3b：partial 单 provider 可能过期、自动刷新降级仅在失败时显示，缺新字段夹具不报错', async () => {
  const partial = makeCatalogRenderProjection({ partial: true, staleProviders: ['provider-p'] })
  const rendered = renderRoleCard(partial)
  const partialText = renderedTextOf({ props: { children: rendered.nodes } })
  assert.ok(partialText.includes(renderZh.catalogPartial), 'partial 必须显示部分提供方不可用')
  const expectedStale = renderZh.catalogProviderStale.replace('{provider}', 'provider-p')
  assert.ok(partialText.includes(expectedStale), '单 provider stale 必须点名 provider-p 并标可能过期')
  assert.ok(rendered.nodes.some((node) => node.props?.['data-provider-stale'] === 'provider-p'))
  assert.equal(partialText.includes(renderZh.catalogPossiblyExpired), false, 'fresh partial 不应误报全局过期')
  assert.equal(partialText.includes(renderZh.catalogAutoRefreshUnavailable), false, '自动刷新可用/默认不显示降级')

  const degraded = renderRoleCard(makeCatalogRenderProjection({ autoRefreshAvailable: false }))
  const degradedText = renderedTextOf({ props: { children: degraded.nodes } })
  assert.ok(degradedText.includes(renderZh.catalogAutoRefreshUnavailable), '事件桥失败必须提示自动刷新不可用')
  assert.ok(degraded.nodes.some((node) => node.props?.['data-auto-refresh-unavailable']))
  assert.ok(degraded.nodes.some((node) => node.props?.['data-catalog-refresh']), '降级时手动刷新入口仍常驻')

  const legacy = makeRenderProjection()
  legacy.catalog = {
    status: 'ready', partial: false,
    groups: [{ id: 'qwen-token-plan-cn', name: 'Qwen', models: [{ id: 'qwen4-max', name: 'Max', available: true }] }],
  }
  let legacyRendered
  assert.doesNotThrow(() => { legacyRendered = renderRoleCard(legacy) })
  assert.ok(legacyRendered.nodes.some((node) => node.props?.['data-catalog-refresh']))
  const legacyText = renderedTextOf({ props: { children: legacyRendered.nodes } })
  assert.equal(legacyText.includes(renderZh.catalogAutoRefreshUnavailable), false, '缺新字段旧夹具不得误报降级')
})

await contractCase('client-card 3.3c：真实 controller 投影——fresh 补齐可用，stale/暖 error 旧缺口仍展示但补齐按钮真实 disabled', async () => {
  const setup = await makeFreshPartialMergeSetup()
  const { controller, face, pending } = setup
  try {
    const freshProjection = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(freshProjection.catalog.actionable, true)
    assert.deepEqual(freshProjection.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'])
    let rendered = renderRoleCard(freshProjection)
    let fill = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-fill-routes'])
    assert.ok(fill, 'fresh 有缺口时必须渲染补齐按钮')
    assert.equal(fill.props.disabled, false, 'fresh 已确认 provider 的补齐按钮应可用')
    fill.props.onClick()
    assert.ok(rendered.calls.some((call) => call[0] === 'fillUnavailableRoutes'))

    controller.invalidateCatalog()
    const staleProjection = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(staleProjection.catalog.status, 'stale')
    assert.equal(staleProjection.catalog.actionable, false)
    assert.deepEqual(staleProjection.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'],
      'stale 仍展示旧 last-good 的已确认缺口')
    rendered = renderRoleCard(staleProjection)
    fill = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-fill-routes'])
    assert.ok(fill, 'stale 缺口旧值必须仍渲染按钮供用户看到禁用状态')
    assert.equal(fill.props.disabled, true, 'stale 补齐按钮必须真实 disabled')
    const staleText = renderedTextOf({ props: { children: rendered.nodes } })
    assert.ok(staleText.includes(renderZh.catalogPossiblyExpired))
    const staleRefresh = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-catalog-refresh'])
    assert.ok(staleRefresh && staleRefresh.props.disabled === false, 'stale 手动刷新入口可用')

    await flushMicrotasks()
    assert.equal(pending.length, 3)
    pending[2].resolve(cloneFixture(RG_CATALOG_WARM_ERROR_RESPONSE))
    await flushMicrotasks()
    const errorProjection = face.hooks.rolegroupCard.getSnapshot()
    assert.equal(errorProjection.catalog.status, 'error')
    assert.equal(errorProjection.catalog.actionable, false)
    assert.deepEqual(errorProjection.routeGaps.map((gap) => gap.toolName), ['reviewer', 'fallback'])
    rendered = renderRoleCard(errorProjection)
    fill = rendered.nodes.find((node) => node.type === 'button' && node.props?.['data-fill-routes'])
    assert.ok(fill)
    assert.equal(fill.props.disabled, true, '暖 error 补齐按钮同样真实 disabled')
    const errorText = renderedTextOf({ props: { children: rendered.nodes } })
    assert.ok(errorText.includes(renderZh.catalogWarmError))
    assert.ok(errorText.includes(renderZh.catalogPossiblyExpired))
  } finally {
    setup.unsubscribe()
    controller.dispose()
  }
})

ok('v0.15.2/host: reasoningEffort 空白串归一为缺省；genericPersona 已导出可作回退', async () => {
  const { mergeRoles, genericPersona } = await import(new URL('../lib/roles.js', import.meta.url))
  const merged = mergeRoles({ roles: { analyst: { provider: 'p', model: 'm', reasoningEffort: '   ' } } })
  const analyst = merged.roles.find((row) => row.toolName === 'analyst')
  assert.ok(analyst, 'analyst 必须在册')
  assert.equal(analyst.reasoningEffort, undefined, '空白串 reasoningEffort 必须归一为缺省，不得拖到注册期才炸')
  assert.equal(typeof genericPersona, 'function', 'genericPersona 必须导出供 personaFile 回退')
  assert.ok(genericPersona('custom_x').includes('custom_x'), 'genericPersona 必须含角色名')
})

ok('v0.15/T3: 进入 analyst 详情，再验 teamCompatible boolean 与高级短/长帮助（v0.16 IA §10.3）', () => {
  const projection = makeRenderProjection()
  projection.selectedRow.teamCompatible = true
  let rendered = renderExpandedRoleCard(projection)
  let checkbox = rendered.nodes.find((node) => node.type === 'input' && node.props.id === 'dsh-rg-analyst-teamCompatible')
  assert.ok(checkbox, '真实 lib/client.js 必须渲染单角色 teamCompatible checkbox')
  assert.equal(checkbox.props.type, 'checkbox')
  assert.equal(checkbox.props.checked, true)
  assert.equal(checkbox.props.disabled, false)
  const helpId = 'dsh-rg-analyst-teamCompatible-help'
  assert.equal(checkbox.props['aria-describedby'], helpId)
  const label = rendered.nodes.find((node) => node.type === 'label' && node.props.htmlFor === checkbox.props.id)
  assert.ok(label, 'label/htmlFor 必须指向 checkbox')
  assert.ok(collectRenderedText(label).includes(renderZh.fieldTeamCompatible))
  assert.ok(rendered.nodes.some((node) => node.props.id === helpId
    && collectRenderedText(node).includes(renderZh.teamCompatibleShort)))
  const teamWhy = rendered.nodes.find((node) => node.type === 'details' && node.props.className === 'dsh-rg-teamWhy')
  assert.ok(teamWhy, 'Team 长帮助必须收进嵌套 details')
  assert.equal(teamWhy.props.open ?? false, false, 'Team 嵌套说明默认收起')
  assert.ok(collectRenderedText(teamWhy).includes(renderZh.teamCompatibleHelp), '原长帮助不得丢失或改写')
  checkbox.props.onChange({ target: { checked: false, value: 'false' } })
  assert.deepEqual(rendered.calls, [['editRole', 'analyst', 'teamCompatible', false]],
    '必须传 event.target.checked 的 boolean，不得传字符串 value')

  projection.selectedRow.teamCompatible = false
  rendered = renderRoleCard(projection)
  checkbox = rendered.nodes.find((node) => node.type === 'input' && node.props.id === 'dsh-rg-analyst-teamCompatible')
  assert.equal(checkbox.props.checked, false)
  checkbox.props.onChange({ target: { checked: true, value: 'on' } })
  assert.deepEqual(rendered.calls.at(-1), ['editRole', 'analyst', 'teamCompatible', true])
  projection.saving = true
  rendered = renderRoleCard(projection)
  checkbox = rendered.nodes.find((node) => node.type === 'input' && node.props.id === 'dsh-rg-analyst-teamCompatible')
  assert.equal(checkbox.props.disabled, true, 'saving 时 checkbox 必须禁用')

  assert.equal(renderZh.title, '角色配置')
  assert.equal(renderEn.title, 'Role Routing')
  for (const [lang, dict, needles] of [
    ['zh', renderZh, ['默认关闭', 'Team 消息或共享任务', '根会话 Team mode', '保存后新会话生效', '默认 Agent 预设缺 control', '该角色注册失败', '/rolegroup doctor', '日志']],
    ['en', renderEn, ['Off by default', 'Team messages or shared tasks', 'root session Team mode', 'Saving applies to new sessions', 'default Agent preset lacks control', 'role fails registration', '/rolegroup doctor', 'log']],
  ]) {
    assert.ok(typeof dict.fieldTeamCompatible === 'string' && dict.fieldTeamCompatible.length > 0, `${lang} label 缺失`)
    for (const needle of needles) assert.ok(dict.teamCompatibleHelp.includes(needle), `${lang} 帮助缺少「${needle}」：${dict.teamCompatibleHelp}`)
    for (const pattern of [/@deepseek-ai\/dsh-tool-subagent-control/, /delegation\.config\[\]/, /direct child/i, /control schema|schema cost/i]) {
      assert.doesNotMatch(dict.teamCompatibleHelp, pattern, `${lang} 帮助不得恢复内部实现细节 ${pattern}`)
    }
    assert.doesNotMatch(dict.teamCompatibleHelp, /[<>`*]/, `${lang} 帮助必须保持纯文本`)
  }
})

ok('v0.17/T4-1: 默认 7 张卡片、3 个 provider 组，每卡有 model；点击只 select 并导航', () => {
  const projection = makeRenderProjection()
  const rendered = renderRoleCard(projection)
  const { nodes, calls, parents } = rendered
  const selectors = nodes.filter((node) => node.props?.['data-role-card'])
  assert.equal(selectors.length, BUILTIN_COUNT)
  assert.deepEqual(selectors.map((node) => node.props['data-tool-name']),
    ['analyst', 'reviewer', 'vision', 'planner', 'coder', 'scout', 'fallback'])
  const providerSections = nodes.filter((node) => node.props?.['data-provider-group'] !== undefined)
  assert.equal(providerSections.length, 3, '默认卡片墙必须恰好三个 provider 组')
  assert.deepEqual(providerSections.map((node) => node.props['data-provider-tone']), ['qwen', 'kimi', 'deepseek'],
    'qwen/kimi/deepseek 必须映射到各自色组')
  assert.equal(nodes.some((node) => node.props?.['data-role-detail']), false, '默认视图不得进入详情')
  assert.equal(nodes.filter((node) => ['input', 'select', 'textarea'].includes(node.type)).length, 0,
    '默认视图不得渲染编辑控件')
  assert.equal(nodes.filter((node) => node.props?.['data-savebar']).length, 0, '干净态不得渲染保存条')
  for (const selector of selectors) {
    const row = projection.rows.find((candidate) => candidate.toolName === selector.props['data-tool-name'])
    assert.ok(collectRenderedText(selector).includes(row.model), `${row.toolName} 卡片必须渲染 model`)
    assert.ok(selector.props['aria-label'].includes(row.toolName) && selector.props['aria-label'].includes(row.model),
      '卡片可访问名必须包含角色与模型')
    let group = parents.get(selector)
    while (group && group.props?.['data-provider-group'] === undefined) group = parents.get(group)
    assert.ok(group, `${row.toolName} 必须属于 provider 分组`)
    assert.equal(group.props['data-provider-group'], row.provider)
    assert.ok(nodes.some((node) => node.props?.className === 'dsh-rg-groupProvider'
      && collectRenderedText(node).includes(row.provider)), `${row.toolName} 所在组必须渲染 provider`)
  }
  const coder = selectors.find((node) => node.props['data-tool-name'] === 'coder')
  coder.props.onClick()
  // 5.3 依据：进入详情页切换回 config，必须同时复位 stats/usage 两个 active 位。
  assert.deepEqual(calls, [['selectRole', 'coder'], ['setStatsActive', false], ['setUsageActive', false]])

  const unknownProjection = makeRenderProjection()
  unknownProjection.rows.push({ toolName: 'custom_unknown', provider: 'ghost', model: 'm', summary: '', persona: '',
    reasoningEffort: '', isCustom: true, modified: true, invalidFields: [], fallbackModels: [] })
  const unknown = renderRoleCard(unknownProjection)
  const unknownGroup = unknown.nodes.find((node) => node.props?.['data-provider-group'] === 'ghost')
  assert.equal(unknownGroup.props['data-provider-tone'], 'neutral', '未知 provider 必须使用中性灰色组')
})

ok('v0.17/T4-2: 点 analyst 卡片进入单详情，标题/路线/aria/高级默认收起', () => {
  const projection = makeRenderProjection()
  projection.rows.find((row) => row.toolName === 'coder').modified = true
  const rendered = renderExpandedRoleCard(projection)
  const { nodes } = rendered
  const detail = nodes.find((node) => node.props?.['data-role-detail'] === 'analyst')
  assert.ok(detail, 'analyst 独立详情必须存在')
  const editor = nodes.find((node) => node.props.id === 'dsh-rg-editor-analyst')
  assert.ok(editor, '详情表单必须保留原 editor id')
  assert.equal(editor.props.role, 'group')
  assert.ok(nodes.some((node) => node.props.id === editor.props['aria-labelledby']))
  assert.ok(nodes.some((node) => node.props.className === 'dsh-rg-detailName'
    && collectRenderedText(node).includes('analyst')))
  assert.ok(nodes.some((node) => node.props.className === 'dsh-rg-detailRoute'
    && collectRenderedText(node).includes(routeText(projection.selectedRow))))
  assert.equal(nodes.find((node) => node.props.id === 'dsh-rg-analyst-summary').props.value, projection.selectedRow.summary)
  const advanced = nodes.find((node) => node.type === 'details' && node.props?.['data-advanced'] === 'analyst')
  assert.ok(advanced, '详情必须有高级 details')
  assert.equal(advanced.props.open ?? false, false, '高级 details 默认 open=false')
  assert.equal(nodes.some((node) => node.props?.['data-role-card']), false, '详情页不得同时渲染卡片墙')
  assert.equal(nodes.some((node) => node.props.id === 'dsh-rg-coder-summary'), false)
  detail && nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
  const list = renderRoleCard(projection)
  const coder = list.nodes.find((node) => node.props?.['data-role-card'] === 'coder')
  assert.ok(collectRenderedText(coder).includes(renderZh.modified), '返回列表后 modified 例外标签仍在卡片上')
})

ok('v0.17/T4-3: 内置详情无删除；自定义详情只有一个删除，点击后回列表', () => {
  let rendered = renderRoleCard(makeRenderProjection())
  assert.equal(rendered.nodes.filter((node) => node.props.className?.includes('dsh-rg-remove')).length, 0)
  rendered = renderExpandedRoleCard(makeRenderProjection(), renderZh, 'analyst')
  assert.equal(rendered.nodes.filter((node) => node.props.className?.includes('dsh-rg-remove')).length, 0,
    '内置角色详情不得渲染删除按钮')
  const projection = makeRenderProjection()
  const customs = [
    { toolName: 'custom_one', provider: 'p1', model: 'm1', summary: 'one', persona: '', reasoningEffort: '', isCustom: true, modified: true, invalidFields: [], fallbackModels: [] },
    { toolName: 'custom_two', provider: 'p2', model: 'm2', summary: 'two', persona: '', reasoningEffort: '', isCustom: true, modified: true, invalidFields: [] },
  ]
  projection.rows.push(...customs)
  projection.selectedToolName = 'custom_one'
  projection.selectedRow = customs[0]
  rendered = renderRoleCard(projection)
  assert.equal(rendered.nodes.filter((node) => node.props.className?.includes('dsh-rg-remove')).length, 0)
  rendered = renderExpandedRoleCard(projection, renderZh, 'custom_one')
  assert.equal(rendered.nodes.filter((node) => node.props.className?.includes('dsh-rg-removeList')).length, 0)
  assert.equal(rendered.nodes.filter((node) => node.props.className?.includes('dsh-rg-removeEditor')).length, 1)
  for (const button of rendered.nodes.filter((node) => node.type === 'button')) {
    let ancestor = rendered.parents.get(button)
    while (ancestor) {
      assert.notEqual(ancestor.type, 'button', `button 不得嵌套 button：${button.props.className ?? '(no class)'}`)
      ancestor = rendered.parents.get(ancestor)
    }
  }
  rendered.nodes.find((node) => node.props.className?.includes('dsh-rg-removeEditor')).props.onClick()
  // 5.3 依据：删除自定义角色后 backToList 同步复位 stats/usage active 位。
  assert.deepEqual(rendered.calls, [['removeRole', 'custom_one'], ['setStatsActive', false], ['setUsageActive', false]])
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card']), '删除自定义角色后必须回卡片列表')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-detail']), false)
})

ok('v0.17/T4-4: 进入 analyst 详情，高级备用链 ul 原序只读，空数组/缺字段均有说明', () => {
  const projection = makeRenderProjection()
  let rendered = renderExpandedRoleCard(projection)
  let list = rendered.nodes.find((node) => node.type === 'ul' && node.props.className === 'dsh-rg-fallbackList')
  assert.deepEqual(list.props.children.map((item) => renderedTextOf(item)), DEFAULT_ROLES.analyst.fallbackModels)
  let section = rendered.nodes.find((node) => node.props.className?.includes('dsh-rg-fallbackSection'))
  const fallbackNodes = []
  const collectInside = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectInside); return }
    fallbackNodes.push(node)
    collectInside(node.props?.children)
  }
  collectInside(section.props.children)
  assert.equal(fallbackNodes.some((node) => ['input', 'button', 'select', 'textarea'].includes(node.type)), false)
  assert.ok(collectRenderedText(section).includes(renderZh.fallbackReadOnly))
  for (const fallback of [undefined, []]) {
    const custom = { toolName: 'custom_empty', provider: 'p', model: 'm', summary: '', persona: '', reasoningEffort: '', isCustom: true, modified: true, invalidFields: [], ...(fallback === undefined ? {} : { fallbackModels: fallback }) }
    projection.rows.push(custom)
    projection.selectedToolName = custom.toolName
    projection.selectedRow = custom
    rendered = renderExpandedRoleCard(projection, renderZh, custom.toolName)
    assert.ok(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.noFallback))
    assert.equal(rendered.nodes.some((node) => node.type === 'ul' && node.props.className === 'dsh-rg-fallbackList'), false)
    projection.rows.pop()
  }
})

ok('v0.17/T4-5: 配置来源留在列表，角色来源/modified 留在详情，三类文案仍独立', () => {
  assert.ok(renderedTextOf(renderRoleCard(makeRenderProjection()).tree).includes(renderZh.statusOfficial))
  const projection = makeRenderProjection()
  projection.selectedRow.modified = true
  let rendered = renderExpandedRoleCard(projection)
  assert.equal(rendered.nodes.some((node) => node.props.className === 'dsh-rg-summaryLine'), false,
    '详情页不显示统计条与配置来源')
  assert.ok(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.roleBuiltin))
  assert.ok(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.modifiedBadge))
  const custom = { toolName: 'custom_source', provider: 'p', model: 'm', summary: '', persona: '', reasoningEffort: '', isCustom: true, modified: false, invalidFields: [] }
  projection.rows.push(custom)
  projection.selectedToolName = custom.toolName
  projection.selectedRow = custom
  projection.mode = 'custom'
  projection.takeover = true
  rendered.nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
  rendered = renderRoleCard(projection)
  assert.ok(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.statusCustom))
  rendered = renderExpandedRoleCard(projection, renderZh, 'custom_source')
  assert.ok(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.roleCustom))
})

ok('role-settings-ui-0.13.0/T4-6: saving/success/validation/write/conflict 保存栏逐态且 saving 全禁用（AC-11/12/14）', () => {
  const cases = [
    ['saving', renderZh.statusSaving, 'status'],
    ['success', renderZh.statusSuccess, 'status'],
    ['validation-error', renderZh.validationFailed, 'alert'],
    ['write-error', renderZh.writeFailed, 'alert'],
    ['restore-error', renderZh.restoreFailed, 'alert'],
    ['conflict', renderZh.conflicted, 'alert'],
  ]
  for (const [saveFeedback, copy, role] of cases) {
    const projection = { ...makeRenderProjection(), saveFeedback, saving: saveFeedback === 'saving',
      failed: ['validation-error', 'write-error', 'restore-error'].includes(saveFeedback), conflicted: saveFeedback === 'conflict' }
    const { nodes } = renderRoleCard(projection)
    const savebar = nodes.find((node) => node.props.className === 'dsh-rg-savebar')
    assert.ok(collectRenderedText(savebar).includes(copy), `${saveFeedback} 应显示对应词典文案`)
    assert.ok(nodes.some((node) => node.props.className === 'dsh-rg-saveFeedback' && node.props.role === role))
    if (saveFeedback === 'saving') {
      for (const control of nodes.filter((node) => ['input', 'select', 'textarea', 'button'].includes(node.type))) {
        assert.equal(control.props.disabled, true, `saving 时 ${control.type}#${control.props.id ?? ''} 必须禁用`)
      }
    }
  }
})

ok('client-bundle: 冲突非 dirty 可放弃，writable=false 也可本地退出（0.18 审计）', () => {
  const initial = { enabled: true, roles: [] }
  const scope = makeFakeScope({ value: initial, base: initial, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const originalCoder = controller.effectiveRows().find((row) => row.toolName === 'coder')
  face.editRole('coder', 'summary', 'draft before conflict')
  scope.advanceExternal({ enabled: true, roles: [{ ...originalCoder, summary: 'external landed' }] })
  face.editRole('coder', 'summary', 'external landed')
  let projection = face.hooks.rolegroupCard.getSnapshot()
  assert.equal(projection.conflicted, true)
  assert.equal(projection.dirty, false)
  assert.equal(projection.hasDrafts, true)

  let rendered = renderWiredCard(controller)
  let discard = rendered.nodes.find((node) => node.type === 'button' && renderedTextOf(node) === renderZh.discard)
  let save = rendered.nodes.find((node) => node.type === 'button' && node.props.className === 'dsh-rg-save')
  assert.ok(discard && save, '冲突非 dirty 也必须渲染两个动作')
  assert.equal(discard.props.disabled, false)
  assert.equal(save.props.disabled, true)

  scope.setWritable(false, false)
  rendered = renderWiredCard(controller)
  discard = rendered.nodes.find((node) => node.type === 'button' && renderedTextOf(node) === renderZh.discard)
  save = rendered.nodes.find((node) => node.type === 'button' && node.props.className === 'dsh-rg-save')
  assert.equal(discard.props.disabled, false, '本地放弃不受 writable 限制')
  assert.equal(save.props.disabled, true)
  discard.props.onClick()
  projection = controller.projection()
  assert.equal(projection.conflicted, false)
  assert.equal(projection.hasDrafts, false)
  assert.equal(renderWiredCard(controller).nodes.some((node) => node.props?.['data-savebar']), false)
  controller.dispose()
})

ok('v0.17/T4-7: 进入 custom_fields 详情，label/help/error id 与 invalid aria 全关联', () => {
  const projection = makeRenderProjection()
  const custom = { toolName: 'custom_fields', provider: '', model: '', summary: '', persona: '', reasoningEffort: 'bogus', isCustom: true, modified: true, invalidFields: ['toolName', 'provider', 'model', 'reasoningEffort'], fallbackModels: [] }
  projection.rows.push(custom)
  projection.selectedToolName = custom.toolName
  projection.selectedRow = custom
  projection.saveFeedback = 'validation-error'
  const { nodes } = renderExpandedRoleCard(projection, renderZh, 'custom_fields')
  const ids = new Set(nodes.map((node) => node.props.id).filter(Boolean))
  for (const label of nodes.filter((node) => node.type === 'label')) {
    assert.ok(ids.has(label.props.htmlFor), `label ${label.props.htmlFor} 必须指向真实控件`)
  }
  for (const field of ['toolName', 'provider', 'model', 'reasoningEffort']) {
    const control = nodes.find((node) => node.props.id === `dsh-rg-custom_fields-${field}`)
    assert.equal(control.props['aria-invalid'], 'true')
    const descriptions = control.props['aria-describedby'].split(/\s+/)
    assert.ok(descriptions.some((id) => id.endsWith(`-${field}-error`)), `${field} 错误 id 未关联`)
    for (const id of descriptions) assert.ok(ids.has(id), `describedby 目标不存在：${id}`)
  }
  const toolName = nodes.find((node) => node.props.id === 'dsh-rg-custom_fields-toolName')
  assert.ok(toolName.props['aria-describedby'].includes('dsh-rg-custom_fields-toolName-help'))
  assert.ok(renderedTextOf({ props: { children: nodes } }).includes(renderZh.fieldProviderError))
})

ok('v0.17/T4-8: 进入 analyst 详情，内置名只读静态行；autoFocus 仅新自定义工具名', () => {
  const projection = makeRenderProjection()
  let { nodes } = renderExpandedRoleCard(projection)
  assert.equal(nodes.some((node) => node.props.id === 'dsh-rg-analyst-toolName'), false,
    '内置工具名不得再渲染 readOnly 输入框')
  assert.ok(nodes.some((node) => node.props.className?.includes('dsh-rg-toolStatic')
    && collectRenderedText(node).includes('analyst')))
  assert.ok(renderedTextOf({ props: { children: nodes } }).includes(renderZh.builtinNameReadonly))
  assert.equal(nodes.some((node) => node.props.autoFocus === true), false)
  const custom = { toolName: 'role_1', provider: '', model: '', summary: '', persona: '', reasoningEffort: '', isCustom: true, modified: true, invalidFields: ['provider', 'model'], fallbackModels: [] }
  projection.rows.push(custom)
  projection.selectedToolName = 'role_1'
  projection.selectedRow = custom
  projection.focusToolName = 'role_1'
  ;({ nodes } = renderExpandedRoleCard(projection, renderZh, 'role_1'))
  const input = nodes.find((node) => node.props.id === 'dsh-rg-role_1-toolName')
  assert.equal(input.props.autoFocus, true)
  assert.notEqual(input.props.readOnly, true)
  assert.equal(nodes.filter((node) => node.props.autoFocus === true).length, 1)
})

ok('v0.17/T4-9: 进入 analyst 详情，旧模型保留；零 efforts 控件为 0 且 help 区分不可用/无档位', () => {
  const projection = makeRenderProjection()
  projection.catalog = { status: 'ready', partial: false, groups: [{ id: 'qwen-token-plan-cn', name: 'Legacy Qwen', models: [{ id: 'qwen4-max', name: 'Legacy max', available: false }] }] }
  let { nodes } = renderExpandedRoleCard(projection)
  const model = nodes.find((node) => node.props.id === 'dsh-rg-analyst-model')
  assert.ok(model.props.children.some((option) => option?.props?.value === 'qwen4-max'))
  const legacy = model.props.children.find((option) => option?.props?.value === 'qwen4-max')
  assert.ok(renderedTextOf(legacy).includes(renderZh.routeUnavailable))
  assert.equal(nodes.filter((node) => node.props?.['data-field'] === 'reasoningEffort').length, 0,
    'efforts.length===0 时推理 Field/控件必须整条不渲染')
  let help = nodes.find((node) => node.props.id === 'dsh-rg-analyst-efforts-help')
  assert.equal(renderedTextOf(help), renderZh.modelUnavailable)
  assert.ok(renderedTextOf({ props: { children: nodes } }).includes(renderZh.catalogReadyRoute))
  projection.catalog = { status: 'ready', partial: false, groups: [{ id: 'qwen-token-plan-cn', name: 'Qwen', models: [{ id: 'qwen4-max', name: 'Max', available: true, reasoning: { efforts: [] } }] }] }
  ;({ nodes } = renderRoleCard(projection))
  assert.equal(nodes.filter((node) => node.props?.['data-field'] === 'reasoningEffort').length, 0)
  help = nodes.find((node) => node.props.id === 'dsh-rg-analyst-efforts-help')
  assert.equal(renderedTextOf(help), renderZh.reasoningEffortUnsupported)
  // 目录未就绪仍是可编辑文本框：未知可用性不得冒充「模型明确不支持档位」。
  projection.catalog = { status: 'idle', partial: false, groups: [] }
  ;({ nodes } = renderRoleCard(projection))
  assert.equal(nodes.find((node) => node.props.id === 'dsh-rg-analyst-reasoningEffort').props.placeholder,
    renderZh.reasoningEffortDefault)
})

ok('v0.17/T4-10: analyst 详情与悬浮 savebar 同根；460 单列、430 保存按钮两列', () => {
  const projection = { ...makeRenderProjection(), dirty: true, hasDrafts: true, dirtyRoleCount: 1, saveFeedback: 'dirty' }
  const { nodes, parents } = renderExpandedRoleCard(projection)
  const footer = nodes.find((node) => node.props.className === 'dsh-rg-savebar')
  assert.ok(footer)
  assert.equal(parents.get(footer)?.props?.className, 'dsh-rg-card', 'savebar 必须直接在卡片根下，不在表格/编辑器内')
  assert.equal(nodes.some((node) => ['dsh-rg-roleListScroll', 'dsh-rg-editorScroll'].includes(node.props?.className)), false,
    '旧双滚动区必须消失')
  assert.equal(nodes.find((node) => node.props.id === 'dsh-rg-analyst-summary').props.className,
    'dsh-rg-summaryInput', '真实 bundle 的 summary 必须带独立高度 class')
  assert.ok(nodes.some((node) => node.props.className === 'dsh-rg-routeFields'))
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  for (const [sourceName, css] of [['styles.js', styles], ['lib/client.js', bundle]]) {
    assert.ok(/\.dsh-rg-field textarea\{[^}]*resize:vertical;scrollbar-gutter:stable/.test(css),
      `${sourceName}: textarea 必须保留纵向 resize 和滚动条 gutter`)
    assert.ok(/textarea\.dsh-rg-summaryInput\{field-sizing:content;min-height:88px;max-height:220px/.test(css),
      `${sourceName}: summary content sizing 必须进入产物`)
    assert.ok(/\.dsh-rg-routeFields\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(css),
      `${sourceName}: 常用提供方/模型使用两列网格`)
    assert.ok(!/\.dsh-rg-routeFields\{[^}]*repeat\(3,/.test(css), `${sourceName}: 不得退回固定三列`)
    assert.ok(/\.dsh-rg-chip\{[^}]*color:var\(--dsw-alias-label-secondary\)/.test(css),
      `${sourceName}: chip 文字必须使用 label-secondary`)
    assert.ok(/\.dsh-rg-modelChip\{[^}]*font-size:12px/.test(css), `${sourceName}: model chip 使用 12px mono`)
    assert.ok(/--dsw-focus-ring-color,var\(--dsw-alias-state-business-primary\)/.test(css),
      `${sourceName}: 焦点环必须使用宿主 focus token 与 business 兜底`)
  }
  assert.ok(/\.dsh-rg-card\{[^}]*container-type:inline-size/.test(styles), 'card 必须作为容器查询宿主')
  assert.ok(styles.includes('@container (max-width: 460px)'), '提供方/模型窄容器断点必须是 460px')
  assert.ok(styles.includes('@container (max-width: 430px)'), '保存条超窄容器断点必须是 430px')
  assert.equal(styles.includes('@container (max-width: 720px)'), false, '旧 720px 双栏降级规则必须删除')
  assert.equal(/@media \(max-width: 760px\)/.test(styles), false, '不得退回视口断点')
  const narrowStart = styles.indexOf('@container (max-width: 460px)')
  const narrowEnd = styles.indexOf('@container (max-width: 430px)')
  const narrow = styles.slice(narrowStart, narrowEnd)
  assert.ok(narrow.includes('.dsh-rg-cardGrid,.dsh-rg-routeFields{grid-template-columns:minmax(0,1fr)}'),
    '460px 下角色卡片与常用字段都改单列')
  assert.ok(/@container \(max-width: 430px\)[\s\S]*?\.dsh-rg-actions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(styles),
    '430px 下保存/放弃必须两列')
  assert.equal(/(?:modelChip|fallbackShort|groupProvider|routeSummary)\{[^}]*display:none/.test(styles), false,
    '任何断点都不得隐藏 provider/model/备用链绑定信息')
  assert.equal(styles.includes('position:fixed'), false)
  assert.equal(/min-width:\s*1600px/.test(styles), false)
})

ok('v0.17/T4-11: 汇总/状态/高级/动态错误新词条中英完整，英文渲染无 undefined', () => {
  const keys = ['roleBuiltin', 'roleCustom', 'modifiedBadge', 'selectRole', 'dirtyRoles', 'dirtyRoleOne',
    'providerCount', 'modelCount', 'roleUnit', 'fallbacksShort', 'customRole', 'modified', 'unsavedCount',
    'statusNeedsCorrect', 'statusOutOfCatalog', 'advancedHeading', 'advancedSummary', 'aboutHeading',
    'teamCompatibleShort', 'teamCompatibleWhy', 'builtinNameReadonly', 'fallbackReadonlyTag',
    'restoreOfficialHint', 'unconfiguredGroup', 'noFallback',
    'sectionIdentity', 'sectionRouting', 'sectionSummary', 'sectionFallback', 'sectionPersona',
    'backToList', 'roleCardsAria', 'routeLabel', 'cardsEmptyHint', 'deleteRoleHint', 'pageDescription',
    'fallbackReadOnly', 'fallbackEmpty', 'toolNameHelp', 'catalogReadyRoute', 'catalogTextRoute',
    'fieldToolNameError', 'fieldProviderError', 'fieldModelError', 'fieldReasoningEffortError',
    'statusSaving', 'statusSuccess', 'statusClean', 'statusDirty', 'validationFailed', 'writeFailed',
    'restoreFailed', 'notWritable']
  for (const key of keys) {
    assert.ok(typeof renderZh[key] === 'string' && renderZh[key] !== '', `zh.${key}`)
    assert.ok(typeof renderEn[key] === 'string' && renderEn[key] !== '', `en.${key}`)
  }
  const rendered = renderRoleCard(makeRenderProjection(), renderEn)
  assert.equal(renderedTextOf({ props: { children: rendered.nodes } }).includes('undefined'), false)
  const single = { ...makeRenderProjection(), dirty: true, hasDrafts: true, dirtyRoleCount: 1, saveFeedback: 'dirty' }
  single.selectedRow.modified = true
  const singleEn = renderRoleCard(single, renderEn)
  assert.ok(renderedTextOf({ props: { children: singleEn.nodes } }).includes(renderEn.dirtyRoleOne))
  assert.equal(renderedTextOf({ props: { children: singleEn.nodes } }).includes('1 roles have unsaved changes'), false)
})

ok('v0.17/T4-12: scope 不可用但有草稿，进 analyst 详情后摘要仍禁用可见；无草稿降级为空提示', () => {
  const projection = { ...makeRenderProjection(), available: false, hasDrafts: true, dirty: true,
    dirtyRoleCount: 1, saveFeedback: 'dirty' }
  projection.selectedRow.summary = 'offline draft'
  const rendered = renderExpandedRoleCard(projection)
  const { nodes } = rendered
  const summary = nodes.find((node) => node.props.id === 'dsh-rg-analyst-summary')
  assert.equal(summary.props.value, 'offline draft')
  assert.equal(summary.props.disabled, true)
  assert.equal(renderedTextOf({ props: { children: nodes } }).includes(renderZh.scopeUnavailable), false)
  nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
  const list = renderRoleCard(projection)
  assert.ok(list.nodes.some((node) => node.props.className === 'dsh-rg-roleCards'), '不可写时返回列表仍可用')
  const empty = renderRoleCard({ ...projection, hasDrafts: false })
  assert.equal(empty.nodes.some((node) => node.props.className === 'dsh-rg-roleCards'), false)
  assert.ok(renderedTextOf(empty.tree).includes(renderZh.scopeUnavailable))
})

ok('v0.17/T4-13: 列表/详情脏态均有 savebar；放弃后消失，恢复只在 custom 列表表尾', () => {
  const clean = renderRoleCard(makeRenderProjection())
  assert.equal(clean.nodes.filter((node) => node.props?.['data-savebar']).length, 0)
  assert.equal(renderedTextOf(clean.tree).includes(renderZh.statusClean), false, '常驻干净文案必须删除')
  assert.equal(clean.nodes.some((node) => collectRenderedText(node).includes(renderZh.restoreOfficial)), false,
    'official 态不得渲染恢复按钮')

  const dirtyProjection = { ...makeRenderProjection(), dirty: true, hasDrafts: true, dirtyRoleCount: 3,
    saveFeedback: 'dirty', mode: 'custom', takeover: true, overrides: 7 }
  const dirty = renderRoleCard(dirtyProjection)
  const savebar = dirty.nodes.find((node) => node.props?.['data-savebar'])
  assert.ok(savebar, '脏态必须渲染保存条')
  const statuses = []
  const collectStatuses = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectStatuses); return }
    if (node.props?.role === 'status') statuses.push(node)
    collectStatuses(node.props?.children)
  }
  collectStatuses(savebar)
  assert.equal(statuses.length, 1, '保存条内只能有一个 role=status 计数')
  assert.ok(collectRenderedText(statuses[0]).includes(`3 ${renderZh.unsavedCount}`))
  const saveButtons = dirty.nodes.filter((node) => node.type === 'button'
    && [renderZh.discard, renderZh.save].includes(renderedTextOf(node)))
  assert.deepEqual(saveButtons.map((node) => renderedTextOf(node)), [renderZh.discard, renderZh.save])
  const restore = dirty.nodes.find((node) => node.type === 'button' && renderedTextOf(node) === renderZh.restoreOfficial)
  assert.ok(restore, 'custom 态必须渲染恢复按钮')
  assert.equal(restore.props.title, renderZh.restoreOfficialHint)
  let ancestor = dirty.parents.get(restore)
  while (ancestor && ancestor !== savebar) ancestor = dirty.parents.get(ancestor)
  assert.notEqual(ancestor, savebar, '恢复官方推荐不得留在保存条里')

  const detailProjection = { ...makeRenderProjection(), dirty: true, hasDrafts: true, dirtyRoleCount: 1,
    saveFeedback: 'dirty', mode: 'custom', takeover: true }
  const detail = renderExpandedRoleCard(detailProjection)
  assert.ok(detail.nodes.some((node) => node.props?.['data-savebar']), '详情脏态必须渲染保存条')
  assert.equal(detail.nodes.some((node) => node.type === 'button' && renderedTextOf(node) === renderZh.restoreOfficial), false,
    '恢复官方推荐只能留在列表页')
  const discard = detail.nodes.find((node) => node.type === 'button' && renderedTextOf(node) === renderZh.discard)
  discard.props.onClick()
  assert.deepEqual(detail.calls, [['discard']])
  detailProjection.dirty = false
  detailProjection.hasDrafts = false
  detailProjection.dirtyRoleCount = 0
  detailProjection.saveFeedback = 'clean'
  const cleanDetail = renderRoleCard(detailProjection)
  assert.equal(cleanDetail.nodes.some((node) => node.props?.['data-savebar']), false, '放弃后详情保存条必须消失')
})

ok('v0.17/T4-14: 返回列表保留摘要草稿并显示脏态，再进详情值不丢', () => {
  const projection = makeRenderProjection()
  let rendered = renderExpandedRoleCard(projection)
  rendered.nodes.find((node) => node.props.id === 'dsh-rg-analyst-summary').props.onChange({ target: { value: 'draft summary' } })
  assert.deepEqual(rendered.calls, [['editRole', 'analyst', 'summary', 'draft summary']])
  projection.selectedRow.summary = 'draft summary'
  projection.selectedRow.modified = true
  projection.dirty = true
  projection.hasDrafts = true
  projection.dirtyRoleCount = 1
  projection.saveFeedback = 'dirty'
  rendered = renderRoleCard(projection)
  rendered.nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card'] === 'analyst'), '返回后必须出现卡片墙')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-detail']), false)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-savebar']), '返回列表后草稿仍脏，保存条必须出现')
  rendered = renderExpandedRoleCard(projection, renderZh, 'analyst')
  assert.equal(rendered.nodes.find((node) => node.props.id === 'dsh-rg-analyst-summary').props.value, 'draft summary')
})

ok('v0.17/T4-15a: 新增角色后直接进新详情，工具名 autoFocus；详情行丢失回落列表', () => {
  const projection = makeRenderProjection()
  let rendered = renderRoleCard(projection)
  rendered.nodes.find((node) => node.props.className === 'dsh-rg-add').props.onClick()
  assert.deepEqual(rendered.calls, [['addRole']])
  const added = { toolName: 'role_1', provider: '', model: '', summary: '', persona: '', reasoningEffort: '',
    isCustom: true, modified: true, invalidFields: ['provider', 'model'], fallbackModels: [] }
  projection.rows.push(added)
  projection.selectedToolName = 'role_1'
  projection.selectedRow = added
  projection.focusToolName = 'role_1'
  projection.dirty = true
  projection.hasDrafts = true
  projection.dirtyRoleCount = 1
  projection.saveFeedback = 'dirty'
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'role_1'), '新增后必须直接进新角色详情')
  const input = rendered.nodes.find((node) => node.props.id === 'dsh-rg-role_1-toolName')
  assert.equal(input.props.autoFocus, true)
  assert.equal(rendered.nodes.filter((node) => node.props.autoFocus === true).length, 1)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-card']), false)

  projection.rows = projection.rows.filter((row) => row.toolName !== 'role_1')
  projection.selectedToolName = null
  projection.selectedRow = null
  rendered = renderRoleCard(projection)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-detail']), false, '详情行丢失必须回落列表')
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card'] === 'analyst'))
})

ok('v0.17/T4-15b: 已保存自定义角色改名后详情页跟随新名字（2026-12-04 修复）', () => {
  const projection = makeRenderProjection()
  const custom = {
    toolName: 'custom_one', provider: 'qwen-token-plan-cn', model: 'qwen4-max', summary: '', persona: '',
    reasoningEffort: '', isCustom: true, modified: false, invalidFields: [], fallbackModels: [],
  }
  projection.rows.push(custom)
  let rendered = renderRoleCard(projection)
  rendered.nodes.find((node) => node.props?.['data-role-card'] === 'custom_one').props.onClick()
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'custom_one'), '先进入自定义角色详情')

  // controller.renameRole 会把 rows 与 selectedToolName 一起换键，但 card 的 detailName 仍是旧名。
  projection.rows = projection.rows.map((row) => row.toolName === 'custom_one' ? { ...row, toolName: 'custom_two' } : row)
  projection.selectedToolName = 'custom_two'
  projection.selectedRow = projection.rows.find((row) => row.toolName === 'custom_two')
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'custom_two'),
    '改名后详情必须跟随新名字，不得弹回列表')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-card']), false, '改名后不应回到卡片墙')
})

ok('v0.17/T4-15: efforts>0 时推理 select 恢复，常用控件顺序为 provider/model/effort/summary', () => {
  const projection = makeRenderProjection()
  projection.catalog = { status: 'ready', partial: false, groups: [{
    id: 'qwen-token-plan-cn', name: 'Qwen', models: [{
      id: 'qwen4-max', name: 'Qwen4 Max', available: true,
      reasoning: { defaultEffort: 'medium', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
    }],
  }] }
  const { nodes } = renderExpandedRoleCard(projection)
  const effort = nodes.find((node) => node.props.id === 'dsh-rg-analyst-reasoningEffort')
  assert.equal(effort.type, 'select')
  assert.deepEqual(effort.props.children.map((option) => option.props.value), ['', 'low', 'high'])
  assert.equal(nodes.filter((node) => node.props?.['data-field'] === 'reasoningEffort').length, 1)
  assert.equal(nodes.some((node) => node.props.id === 'dsh-rg-analyst-efforts-help'), false)
  const commonIds = nodes.filter((node) => ['input', 'select', 'textarea'].includes(node.type))
    .map((node) => node.props.id).filter((id) => /^dsh-rg-analyst-(?:provider|model|reasoningEffort|summary)$/.test(id))
  assert.deepEqual(commonIds, [
    'dsh-rg-analyst-provider', 'dsh-rg-analyst-model', 'dsh-rg-analyst-reasoningEffort', 'dsh-rg-analyst-summary',
  ])
})

ok('v0.17/styles: 字号含 18，圆角严格落在 8/12/16/20/999，且无隐藏绑定/内滚动规则', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  const fontSizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((match) => Number(match[1]))
  assert.ok(fontSizes.length > 0)
  assert.deepEqual([...new Set(fontSizes)].sort((a, b) => a - b), [11, 12, 14, 16, 18])
  const radii = [...css.matchAll(/border-radius:\s*(\d+px|50%)/g)].map((match) => match[1])
  const allowedRadii = new Set(['8px', '12px', '16px', '20px', '999px'])
  assert.ok(radii.length > 0)
  assert.deepEqual([...new Set(radii.filter((radius) => !allowedRadii.has(radius)))], [])
  assert.ok(radii.includes('16px') && radii.includes('999px'), '卡片 16 与胶囊 999 必须实际使用')
  for (const tone of ['qwen', 'kimi', 'deepseek']) {
    assert.ok(css.includes(`body[data-ds-dark-theme] .dsh-rg-avatar.dsh-rg-provider-${tone}`),
      `${tone} 暗色头像必须有提亮规则`)
  }
  assert.ok(/\.dsh-rg-avatar\{[^}]*background:var\(--dsw-alias-interactive-bg-hover\)/.test(css),
    '未知 provider 的中性灰必须来自宿主 token')
  assert.equal(/overflow-y\s*:\s*auto/.test(css), false)
  assert.equal(/routeSummary\{display:none\}/.test(css), false)
  assert.equal(/minmax\(220px,264px\)/.test(css), false)
})

// --- v0.4 settings 迁移 T5：client apply 时序与门控（plans/v0.4-settings-migration.md D7/T5）---
// 官方范式（$NM/dsh-client-ui-settings-subagent/lib/client.js:839-846）：卡片注册包在
// `configForms.whileServed([ns], register)` 里——**host 未 serve 该命名空间时不留痕迹**。
// 本条用例用**源码模块**（不是产物）直接调 apply，钉死「未 serve 不注册 / serve 后恰好注册一次」
// 的门控语义；因此**绝不触发** slots.inject 回调——源码 card.jsx 是 JSX，node 直接 import 会撞
// 解析错误（产物里它已被编译成 JS，上一条渲染用例走的就是产物）。

await okAsync('client-index 门控时序：未 serve 不注册、serve 后 slots.inject 恰 1 次、use 参数为 id（v0.4/AC-19）', async () => {
  const srcMod = await import(new URL('../src/client/index.js', import.meta.url))
  const calls = { localeRegister: [], effect: [], effectLabels: [], formGet: [], whileServed: [], slotsInject: [], slotsRegister: [], warnings: [] }
  const fakeCtx = {
    logger: { warn: (message) => { calls.warnings.push(String(message)) } },
    locale: {
      bind: () => () => '',
      register: (...a) => { calls.localeRegister.push(a) },
    },
    effect: (fn, label) => { calls.effect.push(fn); calls.effectLabels.push(label); return fn() },
    configForms: {
      // controller 构造即建快照 store（需 getSnapshot）并订阅 scope（需 subscribe 退订函数）
      get: (...a) => { calls.formGet.push(a); return { getSnapshot: () => ({ status: 'ready', value: undefined, revision: 0, writable: true }), subscribe: () => () => {} } },
      whileServed: (...a) => { calls.whileServed.push(a); return () => {} },
    },
    slots: {
      inject: (...a) => { calls.slotsInject.push(a) },
      register: (...a) => { calls.slotsRegister.push(a) },
    },
  }
  // icon 通道的动态 import('./settings-nav-icon.js') 在 node 会 reject（裸导入 react 必失败）——
  // 与 card.jsx 同款红线。桩一个即时 reject 的同名 specifier 让 async effect 有头地走完失败分支，
  // 否则未处理的 rejection 会在套件末尾把进程掀翻。
  const prevLoader = globalThis.__dshRgStubImport
  globalThis.__dshRgStubImport = () => Promise.reject(new Error('node: no react'))
  srcMod.apply(fakeCtx)
  // ① configForms.get 恰好 1 次，参数是命名空间（=== host 条目 id）
  assert.equal(calls.formGet.length, 1, 'configForms.get 须被调用恰好 1 次（controller 构造）')
  assert.deepEqual(calls.formGet[0], ['dsh-rolegroup'], '命名空间须为 host 条目 id')
  // ② whileServed 恰好 1 次，监听的命名空间正确；register 回调尚未触发前不得注册
  assert.equal(calls.whileServed.length, 1, 'configForms.whileServed 须被调用恰好 1 次')
  assert.deepEqual(calls.whileServed[0][0], ['dsh-rolegroup'])
  assert.equal(calls.slotsInject.length, 0, 'host 未 serve 命名空间时不得注册卡片（whileServed 门控）')
  // icon 注册不受 whileServed 门控（apply 期即注册），此处 slotsRegister 只允许那 1 次 icon
  assert.equal(calls.slotsRegister.filter((a) => a[0]?.name === 'settings.section').length, 0)
  // ③ 模拟 host 开始 serve → 触发 register 回调 → slots.inject 恰 1 次，参数为 settings.section + AsyncFunction
  const registerFn = calls.whileServed[0][1]
  registerFn(new Set(['dsh-rolegroup']))
  assert.equal(calls.slotsInject.length, 1, 'serve 后 slots.inject 须恰好调用 1 次')
  assert.equal(calls.slotsInject[0][0], 'settings.section', '槽位名须为 settings.section（设置页导航一节）')
  const injectCb = calls.slotsInject[0][1]
  assert.equal(typeof injectCb, 'function', 'slots.inject 第二参数须为函数')
  assert.equal(injectCb.constructor.name, 'AsyncFunction', 'inject 回调须为 async 函数')
  // ④ 组件注册延迟到回调内：未触发 whileServed 回调时 settings.section 的 register 为 0；
  //    导航图标注册走异步通道（见上注），node 侧 slotsRegister 恒空属预期。
  const sectionRegs = calls.slotsRegister.filter((a) => a[0]?.name === 'settings.section')
  assert.equal(sectionRegs.length, 0, '卡片组件注册须延迟到 inject 回调内')
  // icon 通道的形状改由源码文本锁死（第 39-45 行）：async effect + 动态 import + 槽位名/id。
  const idxSrc = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.ok(/ctx\.effect\(\(\) => \{[\s\S]{0,600}?settings\.section\.icon/.test(idxSrc), 'icon 注册须在独立 ctx.effect 内（同步返回带 catch 的 Promise）')
  assert.ok(idxSrc.includes("import('./settings-nav-icon.js')"), 'icon 组件须经动态 import 取 settings-nav-icon.js')
  assert.ok(idxSrc.includes("name: 'settings.section.icon'"), 'icon 须注册进 settings.section.icon 槽位')
  assert.ok(idxSrc.includes("ctx.slots.inject('settings.section.icon'"), 'icon 必须等槽位声明后再注册（直接 register 会 throw）')
  assert.ok(/id:\s*'rolegroup'/.test(idxSrc), "icon 的 registration id 必须等于目标 section 的 id")
  // ⑤ 5.2 新增独立「usage Remote」effect：精确 7 次（词典 + 导航图标 + controller + stats Remote + 目录事件桥 + usage Remote + whileServed 门控），标签逐项核对而非放宽上限。
  assert.equal(calls.effect.length, 7, 'ctx.effect 须被调用恰好 7 次（词典 + 导航图标 + controller + 目录事件桥 + stats Remote + usage Remote + whileServed 门控）')
  assert.deepEqual([...calls.effectLabels].sort(), [
    'dsh-rolegroup: card controller',
    'dsh-rolegroup: catalog events',
    'dsh-rolegroup: dictionaries',
    'dsh-rolegroup: settings nav icon',
    'dsh-rolegroup: settings.section',
    'dsh-rolegroup: stats remote',
    'dsh-rolegroup: usage remote',
  ], '七条 effect 标签必须精确包含目录事件桥与 usage Remote，而不是放宽上限')
  assert.equal(calls.warnings.length, 6, '旧 fake ctx 缺 remote.$on/ctx.on 时六项独立 warn 降级且不抛')
  assert.ok(calls.localeRegister.length >= 1, '词典必须注册')
  await flushMicrotasks() // 等 icon effect 的失败分支落定再撤桩
  globalThis.__dshRgStubImport = prevLoader
})

await okAsync('client-index: 同 scope 两轮 apply/cleanup 后 listener=0，dispose 后 stats reader 不触发（0.18 审计）', async () => {
  const srcMod = await import(new URL('../src/client/index.js', import.meta.url))
  const value = { enabled: false, roles: [] }
  const scope = makeFakeScope({ value, base: value, user: undefined })
  const originalSetChannel = RolegroupCardController.prototype.setStatsChannel
  const previousStub = globalThis.__dshRgStubImport
  let capturedController
  let reads = 0
  const controllers = []
  RolegroupCardController.prototype.setStatsChannel = function (reader) {
    capturedController = this
    return originalSetChannel.call(this, reader)
  }
  globalThis.__dshRgStubImport = () => Promise.reject(new Error('node: no react'))
  try {
    for (let round = 0; round < 2; round += 1) {
      capturedController = undefined
      const cleanups = []
      const labels = []
      const warnings = []
      const fakeCtx = {
        logger: { warn: (message) => { warnings.push(String(message)) } },
        locale: { bind: () => () => '', register: () => () => {} },
        effect: (fn, label) => { labels.push(label); const cleanup = fn(); cleanups.push(cleanup); return cleanup },
        configForms: { get: () => scope, whileServed: () => () => {} },
        slots: { inject: () => () => {}, register: () => () => {} },
        remote: { $mount: async () => () => {}, models: { catalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) } },
        get: (name) => name === 'remote:rolegroupStats' ? {
          read: async () => { reads += 1; return { ok: true, value: { version: 1, statsEpoch: `round-${round}`, roles: [], effectiveRoutes: [] } } },
        } : undefined,
      }
      srcMod.apply(fakeCtx)
      await flushMicrotasks()
      assert.equal(scope.listenerCount(), 1, `第 ${round + 1} 轮 apply 只能有一个 scope listener`)
      // 5.2 新增独立「usage Remote」effect：精确 7 条（词典/图标/controller/stats/目录事件/usage Remote/whileServed）。
      assert.equal(labels.length, 7)
      assert.ok(labels.includes('dsh-rolegroup: card controller'))
      assert.ok(labels.includes('dsh-rolegroup: catalog events'))
      assert.ok(labels.includes('dsh-rolegroup: usage remote'))
      assert.deepEqual([...labels].sort(), [
        'dsh-rolegroup: card controller',
        'dsh-rolegroup: catalog events',
        'dsh-rolegroup: dictionaries',
        'dsh-rolegroup: settings nav icon',
        'dsh-rolegroup: settings.section',
        'dsh-rolegroup: stats remote',
        'dsh-rolegroup: usage remote',
      ])
      assert.equal(warnings.length, 6, '缺 on/$on 的旧 fake ctx 只 warn 六项，不影响其它 effect')
      assert.ok(capturedController, 'stats mount 后应捕获本轮 controller')
      controllers.push(capturedController)
      capturedController.setStatsActive(true)
      await flushMicrotasks()
      assert.equal(reads, round + 1, '本轮进入 stats 必须读一次')
      for (const cleanup of cleanups) await cleanup?.()
      assert.equal(scope.listenerCount(), 0, `第 ${round + 1} 轮 cleanup 必须退订 scope`)
      const before = reads
      scope.advanceExternal(scope.getSnapshot().value)
      capturedController.setStatsActive(true)
      await capturedController.refreshStats()
      assert.equal(reads, before, 'dispose 后 revision/动作不得再触发 stats reader')
    }
    assert.notEqual(controllers[0], controllers[1], '第二轮必须是新 controller，旧实例已回收')
  } finally {
    RolegroupCardController.prototype.setStatsChannel = originalSetChannel
    globalThis.__dshRgStubImport = previousStub
  }
})

// --- refresh-model-catalog-and-add-balances / 3.2：独立目录事件桥逐项降级与幂等清理 ---
function makeCatalogEventBridgeProbe({
  mode = 'ok',
  targetEvent = null,
  cleanupThrow = null,
  omitRemoteOn = false,
  omitCtxOn = false,
} = {}) {
  const warnings = []
  const registrations = []
  const offCalls = []
  const remoteListeners = new Map()
  const ctxListeners = new Map()
  const register = (transport, event, callback) => {
    registrations.push({ transport, event })
    if (mode === 'no-disposer' && event === targetEvent) return undefined
    if (mode === 'throw' && event === targetEvent) throw new Error(`subscribe ${event} exploded`)
    if (mode === 'all-throw') throw new Error(`subscribe ${event} exploded`)
    const map = transport === 'remote' ? remoteListeners : ctxListeners
    map.set(event, callback)
    return () => {
      map.delete(event)
      offCalls.push({ transport, event })
      if (cleanupThrow === event) throw new Error(`cleanup ${event} exploded`)
    }
  }
  const ctx = {
    logger: { warn: (message) => { warnings.push(String(message)) } },
  }
  if (!omitRemoteOn) ctx.remote = { $on: (event, callback) => register('remote', event, callback) }
  if (!omitCtxOn) ctx.on = (event, callback) => register('ctx', event, callback)
  return { ctx, warnings, registrations, offCalls, remoteListeners, ctxListeners }
}

function makeBridgeProbeController() {
  let catalogCalls = 0
  const clientCtx = {
    remote: {
      models: {
        catalog: async () => {
          catalogCalls += 1
          return { ok: true, value: { groups: [], failures: [] } }
        },
      },
    },
  }
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, clientCtx)
  return { controller, catalogCalls: () => catalogCalls }
}

await contractCase('client-index 3.2a：目录事件桥——五类 Remote 事件逐项 remote.$on，connection/reset 走 ctx.on；成功注册不显降级', async () => {
  const indexModule = await import(new URL('../src/client/index.js', import.meta.url))
  assert.equal(typeof indexModule.installCatalogEvents, 'function')
  const probe = makeCatalogEventBridgeProbe()
  const { controller, catalogCalls } = makeBridgeProbeController()
  try {
    const cleanup = indexModule.installCatalogEvents(probe.ctx, controller)
    assert.equal(typeof cleanup, 'function')
    assert.deepEqual(probe.registrations, RG_CATALOG_EVENT_NAMES.map((item) => ({
      transport: item.transport, event: item.event,
    })), '六项订阅必须逐项注册到对应 transport，顺序与名称精确')
    assert.equal(probe.remoteListeners.size, 5)
    assert.equal(probe.ctxListeners.size, 1)
    assert.deepEqual([...probe.remoteListeners.keys()], RG_CATALOG_EVENT_NAMES
      .filter((item) => item.transport === 'remote').map((item) => item.event))
    assert.deepEqual([...probe.ctxListeners.keys()], ['connection/reset'])
    assert.equal(probe.warnings.length, 0, '全部注册成功不得因实机投递未验证而 warn/降级')
    assert.deepEqual(controller.catalogEventFailures, [])
    assert.equal(controller.projection().catalog.autoRefreshAvailable, true)

    for (const item of RG_CATALOG_EVENT_NAMES) {
      const map = item.transport === 'remote' ? probe.remoteListeners : probe.ctxListeners
      map.get(item.event)()
    }
    assert.equal(controller.catalogInvalidation, RG_CATALOG_EVENT_NAMES.length,
      '每个事件回调都必须经 controller.invalidateCatalog 推进失效')
    cleanup()
    assert.equal(probe.remoteListeners.size, 0, 'cleanup 后 remote listener=0')
    assert.equal(probe.ctxListeners.size, 0, 'cleanup 后 ctx listener=0')
    assert.equal(probe.offCalls.length, 6)
    cleanup()
    assert.equal(probe.offCalls.length, 6, '重复 cleanup 必须幂等、不得重复退订')
    assert.equal(catalogCalls(), 0, '事件桥挂载本身不得触发目录查询')
    await controller.retryCatalog()
    assert.equal(catalogCalls(), 1, '失败/成功桥都不影响常驻手动刷新')
  } finally {
    controller.dispose()
  }
})

await contractCase('client-index 3.2b：逐一模拟六项事件缺席或抛错——其余五项工作、只 warn、自动刷新降级且 cleanup listener=0', async () => {
  const indexModule = await import(new URL('../src/client/index.js', import.meta.url))
  for (const item of RG_CATALOG_EVENT_NAMES) {
    for (const mode of ['no-disposer', 'throw']) {
      const probe = makeCatalogEventBridgeProbe({ mode, targetEvent: item.event })
      const { controller, catalogCalls } = makeBridgeProbeController()
      try {
        const cleanup = indexModule.installCatalogEvents(probe.ctx, controller)
        assert.equal(typeof cleanup, 'function', `${item.event}/${mode}: 不得抛`)
        assert.equal(probe.warnings.length, 1, `${item.event}/${mode}: 只 warn 一次`)
        assert.ok(probe.warnings[0].includes(item.event), `${item.event}/${mode}: warn 点名事件`)
        assert.ok(probe.warnings[0].includes('automatic catalog refresh unavailable'), `${item.event}/${mode}: warn 明说自动刷新不可用`)
        assert.deepEqual(controller.catalogEventFailures, [item.event])
        assert.equal(controller.projection().catalog.autoRefreshAvailable, false,
          `${item.event}/${mode}: 向 controller/UI 暴露自动刷新不可用`)
        assert.equal(probe.remoteListeners.size + probe.ctxListeners.size, 5,
          `${item.event}/${mode}: 其余五个监听必须仍在册`)

        const handlers = []
        for (const expected of RG_CATALOG_EVENT_NAMES) {
          if (expected.event === item.event) {
            const failedMap = expected.transport === 'remote' ? probe.remoteListeners : probe.ctxListeners
            assert.equal(failedMap.has(expected.event), false)
            continue
          }
          const map = expected.transport === 'remote' ? probe.remoteListeners : probe.ctxListeners
          assert.equal(map.has(expected.event), true, `${item.event}/${mode}: 缺失 ${expected.event}`)
          handlers.push(map.get(expected.event))
        }
        for (const handler of handlers) handler()
        assert.equal(controller.catalogInvalidation, 5, `${item.event}/${mode}: 其余五个事件仍触发失效`)
        assert.equal(catalogCalls(), 0, '事件桥注册不自动请求目录')
        await controller.retryCatalog()
        assert.equal(catalogCalls(), 1, `${item.event}/${mode}: 手动刷新仍可用`)

        cleanup()
        assert.equal(probe.remoteListeners.size + probe.ctxListeners.size, 0)
        assert.equal(probe.offCalls.length, 5)
        cleanup()
        assert.equal(probe.offCalls.length, 5, `${item.event}/${mode}: cleanup 幂等`)
        assert.equal(probe.warnings.length, 1)
      } finally {
        controller.dispose()
      }
    }
  }
})

await contractCase('client-index 3.2c：旧 ctx 缺 remote.$on/ctx.on 不抛不回收其它能力；清理抛错仍处理其余退订', async () => {
  const indexModule = await import(new URL('../src/client/index.js', import.meta.url))
  const legacyProbe = makeCatalogEventBridgeProbe({ omitRemoteOn: true, omitCtxOn: true })
  const old = makeBridgeProbeController()
  try {
    let cleanup
    assert.doesNotThrow(() => { cleanup = indexModule.installCatalogEvents(legacyProbe.ctx, old.controller) })
    assert.equal(legacyProbe.warnings.length, 6, '缺 on/$on 时六项逐项 warn，不抛')
    assert.deepEqual(old.controller.catalogEventFailures, RG_CATALOG_EVENT_NAMES.map((item) => item.event))
    assert.equal(old.controller.projection().catalog.autoRefreshAvailable, false)
    assert.equal(legacyProbe.offCalls.length, 0)
    assert.doesNotThrow(() => cleanup())
    assert.doesNotThrow(() => cleanup())
    await old.controller.retryCatalog()
    assert.equal(old.catalogCalls(), 1, '旧宿主无事件也能手动刷新目录')
  } finally {
    old.controller.dispose()
  }

  const probe = makeCatalogEventBridgeProbe({ cleanupThrow: 'llm/models-updated' })
  const noisy = makeBridgeProbeController()
  try {
    const cleanup = indexModule.installCatalogEvents(probe.ctx, noisy.controller)
    cleanup()
    assert.equal(probe.remoteListeners.size + probe.ctxListeners.size, 0,
      '一个退订器抛错不得阻断其余五个清理')
    assert.equal(probe.offCalls.length, 6)
    assert.equal(probe.warnings.length, 1)
    assert.ok(probe.warnings[0].includes('cleanup') && probe.warnings[0].includes('llm/models-updated'))
    cleanup()
    assert.equal(probe.offCalls.length, 6, '清理报错后再次 cleanup 仍幂等')
    assert.equal(probe.warnings.length, 1)
  } finally {
    noisy.controller.dispose()
  }
})

await okAsync('client-index: 卡片注册必须带 label（否则 Plugins 页列表行无标题）', async () => {
  // 2026-10-15 实测缺陷：Plugins 页「官方」组里本插件那一行只有图标+描述、没有标题。
  // 根因：注册项漏了 `label`，而列表行渲染 CardHead({ title: item.label }) → 标题为空。
  // 官方同款：{ id:"subagent", label: () => t("subagentTitle"), ... }。
  // 注意：**不能**在此触发 slots.inject 回调（回调内 await import('./card.jsx') 会撞 JSX 解析），
  // 故用源码级断言锁形状。
  const src = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.ok(/label:\s*\(\)\s*=>/.test(src), 'slots.register 必须传 label（函数形式）')
  assert.ok(/label:\s*\(\)\s*=>\s*t\(/.test(src), 'label 必须走词典 t(...)，不得写死文案')
  assert.ok(/ctx\.locale\.bind\(/.test(src), 'label 的 t 须来自 ctx.locale.bind(...)（官方同款）')
  assert.ok(/t\('title'\)/.test(src), 'label 应取词典的 title 键（与卡片标题一致）')
  // ② 槽位纪律（2026-10-15 用户拍板）：注册进 `settings.section`，**不得**再回到 `plugins.item`。
  // 原因：Plugins 页会把所有 plugins.item 卡片无条件追加进「官方」组，而本插件不是官方插件
  //（host 侧 installed 看 profile dependencies、optional 看硬编码 OPTIONAL_BUNDLES，两者我们都不满足），
  // 于是那一行会被错误地标成"官方"。撤掉卡片后我们不再出现在该组，与装法无关。
  assert.ok(/name:\s*'settings\.section'/.test(src), "必须注册进 settings.section")
  assert.ok(!/'plugins\.item'/.test(src), "不得再注册进 plugins.item（会被误归入「官方」组）")
  assert.ok(/order:\s*\d+/.test(src), 'settings.section 应给 order（决定导航位置）')
})

// --- v0.7/AC-11：engines.dsh 必须覆盖当前部署版本 ---
// 教训（真实事故）：engines.dsh 曾写 `>=0.2.1`，而部署的是 `0.2.1-rc.2`——semver 的 prerelease
// 被排除，插件市场/插件管理器按 engines.dsh 判兼容 → 卡片直接显示「异常」且跳过 meta（连图标都不读）。
// 这里把「区间必须覆盖部署版本」变成可执行断言，防止再写回裸 `>=x.y.z`。
function parseSemver(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(text).trim())
  if (m === null) return undefined
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] === undefined ? [] : m[4].split('.') }
}
function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.nums[i] !== b.nums[i]) return a.nums[i] < b.nums[i] ? -1 : 1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1 // 正式版 > 同号 prerelease
  if (b.pre.length === 0) return -1
  const len = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < len; i += 1) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn && Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1
    if (xn !== yn) return xn ? -1 : 1 // 数字标识符 < 字母标识符
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
/** 只支持单条下界 `>=x.y.z[-pre]`（本仓库 engines.dsh 的既定形态）；其它写法返回 undefined 交人判断。 */
function satisfiesLowerBound(range, version) {
  const m = /^\s*>=\s*(\S+)\s*$/.exec(String(range ?? ''))
  if (m === null) return undefined
  const min = parseSemver(m[1])
  const target = parseSemver(version)
  if (min === undefined || target === undefined) return undefined
  return compareSemver(target, min) >= 0
}

await okAsync('engines.dsh 必须覆盖当前部署树版本（含 prerelease 语义；v0.7/AC-11）', async () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))
  assert.equal(pkg.engines?.dsh, '>=0.4.0-rc.1', '0.20.0 起最低 dsh 必须精确锁定为 >=0.4.0-rc.1')
  const boundaryVersions = ['0.3.0-rc.1', '0.3.0-rc.4', '0.3.0', '0.4.0-alpha.3', '0.4.0-rc.1']
  const boundaryResults = Object.fromEntries(boundaryVersions.map((version) => [
    version, satisfiesLowerBound(pkg.engines.dsh, version),
  ]))
  console.log(`    engines.dsh=${pkg.engines.dsh} 边界: ${JSON.stringify(boundaryResults)}`)
  for (const version of ['0.3.0-rc.1', '0.3.0-rc.4', '0.3.0', '0.4.0-alpha.3']) {
    assert.equal(boundaryResults[version], false, `${version} 不得满足 ${pkg.engines.dsh}`)
  }
  assert.equal(boundaryResults['0.4.0-rc.1'], true, `0.4.0-rc.1 必须满足 ${pkg.engines.dsh}`)
  let deployed
  try {
    deployed = execFileSync('dsh', ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    return // 没有 dsh 可执行文件的环境（tarball/CI）跳过，不误报
  }
  assert.ok(parseSemver(deployed), `无法解析 \`dsh --version\` 输出：${deployed}`)
  const satisfied = satisfiesLowerBound(pkg.engines?.dsh, deployed)
  assert.notEqual(
    satisfied, undefined,
    `engines.dsh 只支持单条下界形式 ">=x.y.z[-pre]"，实为 ${JSON.stringify(pkg.engines?.dsh)}`,
  )
  assert.equal(
    satisfied, true,
    `engines.dsh=${pkg.engines?.dsh} 不覆盖当前部署版本 ${deployed}——`
    + '插件市场/管理器按它判兼容，写错会让插件卡片显示「异常」并跳过 meta',
  )
  // prerelease 部署时，下界必须显式含 prerelease 标识：`>=0.4.0` 满足不了 `0.4.0-rc.1`
  if (deployed.includes('-')) {
    assert.ok(
      /-/.test(String(pkg.engines.dsh).replace(/^>=/, '')),
      `部署版本是 prerelease（${deployed}），engines.dsh 下界也必须写成 prerelease（如 >=0.4.0-rc.1），`
      + '否则 semver 规则下永远不满足',
    )
  }
})

// --- role usage stats 0.16.0 / T1a：纯数据、reducer、路由账本与持久化 ---
const {
  addTrackedRoleNames,
  classifyToolResult,
  createEmptyStats,
  createRouteBook,
  normalizeStats,
  reduceToolResult,
  renderStatsText,
} = await import('../lib/stats.js')
const { createStatsStore, readStatsFile, statsPath } = await import('../lib/stats-store.js')

const STATS_EPOCH = '2026-12-08T08:00:00.000Z'
const STATS_T1 = '2026-12-08T08:10:00.000Z'
const STATS_T2 = '2026-12-08T08:20:00.000Z'
const STATS_T3 = '2026-12-08T08:30:00.000Z'
const STATS_PRIMARY_ROUTE = { kind: 'primary', provider: 'kimi-coding', model: 'k3.1-pro' }

function statsExec(toolName = 'coder', { runtimeDepth, headerDepth } = {}) {
  return Object.freeze({
    name: toolName,
    agent: Object.freeze({
      options: Object.freeze({ subagentDepth: runtimeDepth }),
      session: Object.freeze({ header: Object.freeze({ delegationDepth: headerDepth }) }),
    }),
  })
}

function statsSuccess() {
  return Object.freeze({ isError: false })
}

function statsFailure(code) {
  return Object.freeze({
    isError: true,
    error: Object.freeze(code === undefined ? {} : { info: Object.freeze({ code }) }),
  })
}

function statsReduce(stats, exec, result, now = STATS_T1, routeFor = () => STATS_PRIMARY_ROUTE) {
  return reduceToolResult(stats, exec, result, {
    trackedNames: new Set(['coder', 'analyst', 'scout']),
    routeFor,
    now: new Date(now),
  })
}

function statsRole(stats, toolName = 'coder') {
  return stats.roles.find((role) => role.toolName === toolName)
}

function makeStatsMemoryFs() {
  const files = new Map()
  const renames = []
  const writes = []
  let writeHook
  const fsOverrides = {
    readFile: async (path) => {
      if (files.has(path)) return files.get(path)
      const error = new Error('missing')
      error.code = 'ENOENT'
      throw error
    },
    mkdir: async () => {},
    writeFile: async (path, data) => {
      writes.push({ path, data })
      if (writeHook) await writeHook({ path, data })
      files.set(path, data)
    },
    rename: async (from, to) => {
      renames.push({ from, to })
      if (!files.has(from)) throw new Error('temp missing')
      files.set(to, files.get(from))
      files.delete(from)
    },
    unlink: async (path) => { files.delete(path) },
  }
  return {
    files,
    renames,
    writes,
    fsOverrides,
    setWriteHook: (fn) => { writeHook = fn },
  }
}

await okAsync('stats T1a/AC-1：空态精确形状、合法 epoch 与非法输入归一化', async () => {
  const empty = createEmptyStats(STATS_EPOCH)
  assert.deepEqual(empty, { version: 1, statsEpoch: STATS_EPOCH, updatedAt: null, roles: [] })
  assert.deepEqual(normalizeStats(empty), empty)
  for (const bad of [undefined, null, [], 'bad', 42]) {
    assert.doesNotThrow(() => normalizeStats(bad))
    assert.deepEqual(normalizeStats(bad).roles, [])
  }

  const dirty = normalizeStats({
    version: 1,
    statsEpoch: 'not-a-date',
    updatedAt: 'also-bad',
    roles: [{
      toolName: 'coder', total: -1, succeeded: 1.5, trueFailures: '2', uncodedFailures: Infinity,
      cancelled: NaN, cancelByCode: { ABORTED: -2, ABORTED_BEFORE_DISPATCH: 2.5 },
      nestedAttempts: -3, unknownTools: null, degraded: -4, failureCodes: [], routes: [],
      firstCountedAt: 'bad', lastUsedAt: 42,
    }],
  })
  const role = statsRole(dirty)
  for (const key of ['total', 'succeeded', 'trueFailures', 'uncodedFailures', 'cancelled', 'nestedAttempts', 'unknownTools', 'degraded']) {
    assert.equal(role[key], 0, `${key} 非法计数必须归零`)
  }
  assert.deepEqual(role.cancelByCode, { ABORTED: 0, ABORTED_BEFORE_DISPATCH: 0 })
  assert.equal(dirty.statsEpoch, null)
  assert.equal(dirty.updatedAt, null)
  assert.equal(role.firstCountedAt, null)
  assert.equal(role.lastUsedAt, null)
})

await okAsync('stats T1a/AC-2：成功、coded/uncoded 真失败互斥计数', async () => {
  let stats = createEmptyStats(STATS_EPOCH)
  stats = statsReduce(stats, statsExec(), statsSuccess())
  stats = statsReduce(stats, statsExec(), statsFailure('TIMEOUT'), STATS_T2)
  stats = statsReduce(stats, statsExec(), statsFailure('TIMEOUT'), STATS_T2)
  stats = statsReduce(stats, statsExec(), statsFailure(), STATS_T3)
  const role = statsRole(stats)
  assert.equal(role.total, 4)
  assert.equal(role.succeeded, 1)
  assert.equal(role.trueFailures, 3)
  assert.equal(role.uncodedFailures, 1, '无 code 真失败仍属 trueFailures')
  assert.deepEqual(role.failureCodes, [{ code: 'TIMEOUT', count: 2 }])
  assert.equal(role.cancelled + role.nestedAttempts + role.unknownTools, 0)
  assert.equal(role.routes.reduce((sum, route) => sum + route.count, 0), 4)
})

await okAsync('stats T1a/AC-3：两种取消码分列且不进入真失败', async () => {
  let stats = createEmptyStats(STATS_EPOCH)
  stats = statsReduce(stats, statsExec(), statsFailure('ABORTED'))
  stats = statsReduce(stats, statsExec(), statsFailure('ABORTED_BEFORE_DISPATCH'), STATS_T2)
  const role = statsRole(stats)
  assert.equal(role.total, 2)
  assert.equal(role.cancelled, 2)
  assert.deepEqual(role.cancelByCode, { ABORTED: 1, ABORTED_BEFORE_DISPATCH: 1 })
  assert.equal(role.trueFailures, 0)
  assert.equal(role.uncodedFailures, 0)
  assert.equal(role.unknownTools, 0)
})

await okAsync('stats T1a/AC-4：runtime/header 深度取最大且嵌套优先于裸深度错误', async () => {
  const bareDepthError = new Error('maximum subagent depth')
  bareDepthError.name = 'SubagentDepthError'
  const result = Object.freeze({ isError: true, error: Object.freeze(bareDepthError) })
  const fixtures = [
    { runtimeDepth: 1, headerDepth: 0, expected: 1 },
    { runtimeDepth: 0, headerDepth: 1, expected: 1 },
    { runtimeDepth: 2, headerDepth: 5, expected: 5 },
  ]
  let stats = createEmptyStats(STATS_EPOCH)
  for (const fixture of fixtures) {
    const exec = statsExec('coder', fixture)
    assert.equal(classifyToolResult(exec, result).callerDepth, fixture.expected)
    stats = statsReduce(stats, exec, result)
  }
  const role = statsRole(stats)
  assert.equal(role.total, 3)
  assert.equal(role.nestedAttempts, 3)
  assert.equal(role.trueFailures, 0)
  assert.equal(role.uncodedFailures, 0)
  assert.deepEqual(role.failureCodes, [])
})

await okAsync('stats T1a/AC-5：已知 UNKNOWN_TOOL 单独成桶，集外工具完全忽略', async () => {
  let stats = createEmptyStats(STATS_EPOCH)
  stats = statsReduce(stats, statsExec(), statsFailure('UNKNOWN_TOOL'))
  const role = statsRole(stats)
  assert.equal(role.total, 1)
  assert.equal(role.unknownTools, 1)
  assert.equal(role.trueFailures, 0)
  assert.equal(role.uncodedFailures, 0)
  const unchanged = statsReduce(stats, statsExec('random_unknown'), statsFailure('UNKNOWN_TOOL'), STATS_T2)
  assert.equal(unchanged, stats, '过滤集外调用不得产生新快照或角色行')
  assert.equal(unchanged.roles.length, 1)
  assert.equal(unchanged.updatedAt, STATS_T1)
})

await okAsync('stats T1a/AC-6：过滤集保留配置名与历史在册名，compose 空集不清空', async () => {
  const trackedNames = new Set()
  addTrackedRoleNames(trackedNames, [{ toolName: 'coder' }]) // 配置表
  addTrackedRoleNames(trackedNames, [{ toolName: 'analyst' }]) // 历史在册
  addTrackedRoleNames(trackedNames, []) // compose/fibers 清空也不能移除旧名
  assert.deepEqual([...trackedNames].sort(), ['analyst', 'coder'])
  addTrackedRoleNames(trackedNames, [{ toolName: 'scout' }])
  assert.deepEqual([...trackedNames].sort(), ['analyst', 'coder', 'scout'])
  const stats = reduceToolResult(createEmptyStats(STATS_EPOCH), statsExec('coder'), statsFailure('UNKNOWN_TOOL'), {
    trackedNames,
    routeFor: () => ({ kind: 'unknown', reason: 'unmapped' }),
    now: new Date(STATS_T1),
  })
  assert.equal(statsRole(stats).unknownTools, 1, '失活旧角色的 UNKNOWN_TOOL 仍须归档')
})

await okAsync('stats T1a/AC-7：路由账本 provisional、fallback 与 reconfiguring 栅栏', async () => {
  const routes = createRouteBook()
  routes.initializePrimaries([
    { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro' },
    { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen4-max' },
  ])
  assert.deepEqual(routes.routeFor('coder'), STATS_PRIMARY_ROUTE)
  assert.equal(routes.snapshot().length, 2)

  routes.beginReconfigure()
  assert.equal(routes.snapshot().length, 2, 'beginReconfigure 不得清 Map')
  assert.deepEqual(routes.routeFor('coder'), { kind: 'unknown', reason: 'reconfiguring' })

  routes.finalizeValid([
    { toolName: 'coder', provider: 'deepseek-account', model: 'deepseek-flash' },
    { toolName: 'scout', provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
  ], [{ toolName: 'coder', primary: 'kimi-coding/k3.1-pro' }])
  assert.deepEqual(routes.routeFor('coder'), {
    kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'kimi-coding/k3.1-pro',
  })
  assert.deepEqual(routes.routeFor('analyst'), { kind: 'unknown', reason: 'unmapped' })
  assert.deepEqual(routes.snapshot().map((route) => route.toolName), ['coder', 'scout'], '无效/移除角色不得留在当前 routes')

  routes.beginReconfigure()
  assert.deepEqual(routes.routeFor('coder'), { kind: 'unknown', reason: 'reconfiguring' }, '栅栏优先于旧 fallback')
})

await okAsync('stats T1a/AC-8：首次/最近时间、epoch 与计数路由不变量', async () => {
  let stats = createEmptyStats(STATS_EPOCH)
  stats = statsReduce(stats, statsExec(), statsSuccess(), STATS_T1)
  stats = statsReduce(stats, statsExec(), statsFailure('TIMEOUT'), STATS_T2, () => ({
    kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'kimi-coding/k3.1-pro',
  }))
  stats = statsReduce(stats, statsExec(), statsFailure('ABORTED'), STATS_T3, () => ({ kind: 'unknown', reason: 'unmapped' }))
  const role = statsRole(stats)
  assert.equal(role.firstCountedAt, STATS_T1)
  assert.equal(role.lastUsedAt, STATS_T3)
  assert.equal(stats.updatedAt, STATS_T3)
  assert.equal(stats.statsEpoch, STATS_EPOCH)
  assert.equal(role.degraded, 1, 'degraded 与真失败独立')
  assert.equal(role.trueFailures, 1)
  assert.equal(role.total, role.succeeded + role.trueFailures + role.cancelled + role.nestedAttempts + role.unknownTools)
  assert.equal(role.routes.reduce((sum, route) => sum + route.count, 0), role.total)
  assert.deepEqual(role.routes.map((route) => [route.kind, route.count]), [['primary', 1], ['fallback', 1], ['unknown', 1]])
  const text = renderStatsText({ ...stats, effectiveRoutes: [], persistence: { load: 'missing', path: '/example/stats.json', lastWriteError: null } }, { now: new Date(STATS_T3) })
  assert.ok(text.includes(STATS_EPOCH) && text.includes('coder') && text.includes('尚无角色调用') === false)
})

await okAsync('stats T1a/AC-9：statsPath 与 missing/unparsable/ok 三态读取', async () => {
  const tail = join('plugins', 'dsh-rolegroup', 'stats.json')
  assert.equal(statsPath({ DSH_HOME: '/tmp/x' }, '/h'), join('/tmp/x', tail))
  assert.equal(statsPath({ DSH_HOME: '   ' }, '/h'), join('/h', '.dsh', tail))
  assert.equal(statsPath({}, '/h'), join('/h', '.dsh', tail))
  assert.equal(statsPath({ DSH_HOME: '~/foo' }, '/h'), join('/h', 'foo', tail))

  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-read-'))
  const env = { DSH_HOME: tmp }
  const path = statsPath(env, '/h')
  const missing = await readStatsFile({ env, homedir: '/h', now: new Date(STATS_T1) })
  assert.equal(missing.kind, 'missing')
  assert.equal(missing.path, path)
  assert.deepEqual(missing.stats, createEmptyStats(STATS_T1))

  await mkdir(join(tmp, 'plugins', 'dsh-rolegroup'), { recursive: true })
  for (const contents of ['{bad json', '[]', JSON.stringify({ version: 2, statsEpoch: STATS_EPOCH, roles: [] })]) {
    await writeFile(path, contents)
    const state = await readStatsFile({ env, homedir: '/h', now: new Date(STATS_T2) })
    assert.equal(state.kind, 'unparsable')
    assert.equal(state.path, path)
    assert.ok(typeof state.reason === 'string' && state.reason.length > 0)
    assert.deepEqual(state.stats, createEmptyStats(STATS_T2), '损坏快照必须从新 epoch 空态开始')
  }

  const legal = createEmptyStats(STATS_EPOCH)
  await writeFile(path, JSON.stringify(legal))
  const okState = await readStatsFile({ env, homedir: '/h', now: new Date(STATS_T3) })
  assert.equal(okState.kind, 'ok')
  assert.deepEqual(okState.stats, legal, '合法 v1 的 epoch 与数据原样保留')
})

await okAsync('stats T1a/AC-10：真实临时目录 round-trip 与 SECRET_SENTINEL 隐私扫描', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-roundtrip-'))
  const routes = createRouteBook()
  routes.initializePrimaries([{ toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro' }])
  const store = createStatsStore({
    env: { DSH_HOME: tmp },
    homedir: '/h',
    now: () => new Date(STATS_T1),
    trackedNames: new Set(['coder']),
    routeBook: routes,
  })
  await store.load()
  const exec = Object.freeze({
    ...statsExec('coder'),
    arguments: Object.freeze({ task: 'SECRET_SENTINEL' }),
  })
  const result = statsSuccess()
  store.record(exec, result)
  await store.flush()
  const payload = store.getPayload()
  const path = statsPath({ DSH_HOME: tmp }, '/h')
  const diskText = readFileSync(path, 'utf8')
  const diskRaw = JSON.parse(diskText)
  assert.deepEqual(diskRaw, {
    version: payload.version,
    statsEpoch: payload.statsEpoch,
    updatedAt: payload.updatedAt,
    roles: payload.roles,
  })
  for (const text of [diskText, JSON.stringify(payload)]) {
    assert.ok(!text.includes('SECRET_SENTINEL'))
    assert.ok(!text.includes('arguments'))
    assert.ok(!text.includes('"task"'))
  }
  await store.close()
  const reread = await readStatsFile({ env: { DSH_HOME: tmp }, homedir: '/h', now: new Date(STATS_T3) })
  assert.equal(reread.kind, 'ok')
  assert.deepEqual(reread.stats, diskRaw)
})

await okAsync('stats T1a/AC-11：防抖 unref、单链串行、revision 补写与同目录原子 rename', async () => {
  const memory = makeStatsMemoryFs()
  const timers = new Set()
  const setTimeoutFn = (fn, delay) => {
    const handle = { fn, delay, unrefCalls: 0, unref() { this.unrefCalls += 1 } }
    timers.add(handle)
    return handle
  }
  const clearTimeoutFn = (handle) => { timers.delete(handle) }
  const path = statsPath({ DSH_HOME: '/virtual-home' }, '/h')
  const store = createStatsStore({
    env: { DSH_HOME: '/virtual-home' }, homedir: '/h', now: () => new Date(STATS_T1),
    debounceMs: 1000, fsOverrides: memory.fsOverrides, setTimeoutFn, clearTimeoutFn,
    trackedNames: new Set(['coder']),
  })
  await store.load()
  store.record(statsExec(), statsSuccess())
  store.record(statsExec(), statsSuccess(), STATS_T2)
  store.record(statsExec(), statsSuccess(), STATS_T3)
  assert.equal(memory.writes.length, 0)
  assert.equal(timers.size, 1, '多次 record 只能留下一个防抖 timer')
  assert.equal([...timers][0].delay, 1000)
  assert.equal([...timers][0].unrefCalls, 1)

  const timer = [...timers][0]
  timers.delete(timer)
  timer.fn()
  await store.flush()
  assert.equal(memory.writes.length, 1, '同一防抖窗口只写一次')
  assert.equal(memory.renames.length, 1)
  assert.equal(memory.renames[0].to, path)
  assert.equal(memory.renames[0].from.startsWith(join('/virtual-home', 'plugins', 'dsh-rolegroup') + '/'), true)
  assert.notEqual(memory.renames[0].from, path)
  assert.deepEqual([...memory.files.keys()], [path], 'rename 后不得残留临时文件')

  let releaseFirst
  let firstStartedResolve
  const firstStarted = new Promise((resolve) => { firstStartedResolve = resolve })
  let activeWrites = 0
  let maxActiveWrites = 0
  memory.setWriteHook(async () => {
    activeWrites += 1
    maxActiveWrites = Math.max(maxActiveWrites, activeWrites)
    if (memory.writes.length === 2) {
      firstStartedResolve()
      await new Promise((resolve) => { releaseFirst = resolve })
    }
    activeWrites -= 1
  })
  // 已写 revision=3；先 record 到 4 并手动 flush，写期间再 record 到 5。
  store.record(statsExec(), statsSuccess())
  const firstFlush = store.flush()
  await firstStarted
  store.record(statsExec(), statsSuccess())
  const concurrentFlush = store.flush()
  releaseFirst()
  await Promise.all([firstFlush, concurrentFlush])
  assert.equal(memory.writes.length, 3, '首个防抖写 + 被阻塞 revision + 写期间新 revision，共三次')
  assert.equal(maxActiveWrites, 1, '所有写必须串行')
  assert.equal(JSON.parse(memory.files.get(path)).roles[0].total, 5, '最终文件必须是最新 revision')
  await store.close()
})

await okAsync('stats T1a/AC-12：write/rename 失败不 reject、内存不丢且冻结输入不改', async () => {
  for (const failureKind of ['write', 'rename']) {
    const memory = makeStatsMemoryFs()
    const warnings = []
    const fsOverrides = { ...memory.fsOverrides }
    if (failureKind === 'write') fsOverrides.writeFile = async () => { throw new Error('write exploded') }
    else fsOverrides.rename = async () => { throw new Error('rename exploded') }
    const store = createStatsStore({
      env: { DSH_HOME: '/virtual-home' }, homedir: '/h', now: () => new Date(STATS_T1),
      fsOverrides, logger: { warn: (message) => warnings.push(message) }, trackedNames: new Set(['coder']),
    })
    await store.load()
    const exec = statsExec()
    const result = statsFailure()
    store.record(exec, result)
    await assert.doesNotReject(() => store.flush(), `${failureKind} 失败不得 reject`)
    let payload = store.getPayload()
    assert.equal(payload.roles[0].total, 1)
    assert.equal(payload.roles[0].trueFailures, 1)
    assert.equal(payload.roles[0].uncodedFailures, 1)
    assert.ok(payload.persistence.lastWriteError.includes(failureKind), payload.persistence.lastWriteError)
    assert.ok(warnings.some((message) => message.includes(failureKind)))
    assert.ok(Object.isFrozen(exec) && Object.isFrozen(result))
    assert.equal(exec.name, 'coder')
    assert.equal(result.isError, true)
    await assert.doesNotReject(() => store.close(), 'close 仍不抛')
    payload = store.getPayload()
    assert.equal(payload.roles[0].total, 1, 'final flush 失败也不得丢内存计数')
    assert.deepEqual([...memory.files.keys()], [], `${failureKind} 失败后临时文件必须清理`)
  }
})

// --- role usage stats 0.16.0 / T1b：apply 接线、路由刷新与 /rolegroup stats ---
function makeStatsCommandCtx(getStatsPayload) {
  const defs = []
  const commands = {
    list: () => [],
    register: (definition) => { defs.push(definition); return () => {} },
  }
  const ctx = {
    get: (name) => (name === 'commands' ? commands : undefined),
    effect: (fn) => fn(),
    logger: { warn: () => {} },
  }
  installRolegroupCommands(ctx, { getStatsPayload })
  return {
    rg: defs.find((definition) => definition.name === 'rg'),
    rolegroup: defs.find((definition) => definition.name === 'rolegroup'),
    defs,
  }
}

function statsCommandsService(defs) {
  return { list: () => [], register: (definition) => { defs.push(definition); return () => {} } }
}

await okAsync('stats T1b/AC-13：重复 compose 仍一个 listener/两个 host effect，订阅失败降级', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-listener-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const timers = makeFakeTimers()
  __setTestOverrides({
    debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn, watchDebounceMs: 300, statsDebounceMs: 1000,
  })
  try {
    const entry = makeEntryConfig([], false)
    const fake = makeFakeCtx()
    await apply(fake.ctx, entry.config)
    timers.advance(3000)
    await waitForReport(reportPathOf(tmp))
    assert.equal(fake.calls.on.filter((call) => call.event === 'tools/result').length, 1)
    assert.equal(fake.calls.effectCleanups.length, 2, '统计监听必须并入第二个 host effect')

    for (const [index, model] of ['k3.1-a', 'k3.1-b'].entries()) {
      entry.setEnabled(true)
      entry.setRoles([{ toolName: 'coder', provider: 'kimi-coding', model }])
      for (const call of fake.calls.on.filter((item) => item.event === 'loader/volatile-update')) call.cb()
      timers.advance(300)
      await waitForCond(() => fake.calls.plugin.length === BUILTIN_COUNT * (index + 2), `第 ${index + 1} 次 compose 完成`)
      assert.equal(fake.calls.on.filter((call) => call.event === 'tools/result').length, 1, '重复 compose 不得重复挂 listener')
      assert.equal(fake.calls.effectCleanups.length, 2)
    }
    console.log(`    stats listener/effect: listener=${fake.calls.on.filter((call) => call.event === 'tools/result').length}, hostEffect=${fake.calls.effectCleanups.length}, compose=2`)
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))

    const defs = []
    const thrown = makeFakeCtx({
      services: { commands: statsCommandsService(defs) },
      on: () => { throw new Error('事件系统不可用') },
    })
    await assert.doesNotReject(apply(thrown.ctx, { debounceMs: 1, maxWaitMs: 5, statsDebounceMs: 1 }))
    assert.ok(defs.some((definition) => definition.name === 'rolegroup'), 'ctx.on 抛错不得拖垮命令注册')
    assert.equal(thrown.calls.plugin.length, BUILTIN_COUNT, 'ctx.on 抛错不得拖垮角色注册')
    assert.ok(thrown.logs.warn.some((message) => message.includes('tools/result') && message.includes('不可订阅')))
    await Promise.all(thrown.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
  } finally {
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('stats T1b/AC-14/16/21：provisional→备用路由、共享 listener/命令与独立 stats.json', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-host-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const defs = []
    const fake = makeFakeCtx({
      services: {
        commands: statsCommandsService(defs),
        llm: {
          listProviders: () => [{ id: 'deepseek-account' }],
          listModels: async () => [{ id: 'deepseek-flash' }],
        },
      },
    })
    await apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5, statsDebounceMs: 1 })
    const listener = fake.calls.on.find((call) => call.event === 'tools/result')?.cb
    assert.equal(typeof listener, 'function')
    const statsCommand = defs.find((definition) => definition.name === 'rolegroup')

    listener(statsExec('coder'), statsSuccess())
    const provisional = await statsCommand.handler({ rawInput: 'stats' })
    assert.equal(provisional.kind, 'success', provisional.text)
    assert.ok(provisional.text.includes('主 kimi-coding/k3.2-flash'), provisional.text)
    const provisionalRoute = provisional.text.split('\n').find((line) => line.includes('路由分布'))

    const report = await waitForReport(reportPathOf(tmp))
    assert.deepEqual(Object.keys(report).sort(), ['configError', 'configMtimeMs', 'configSource', 'failed', 'invalid', 'problems', 'registered', 'time'])
    assert.equal(Object.hasOwn(report, 'stats'), false, 'last-startup.json 不得增加 stats 键')
    const reportCoder = report.registered.find((role) => role.toolName === 'coder')
    assert.equal(reportCoder.provider, 'deepseek-account')
    assert.equal(reportCoder.model, 'deepseek-flash')
    assert.equal(reportCoder.primary, 'kimi-coding/k3.2-flash')
    assert.equal(reportCoder.degraded, true)

    listener(statsExec('coder'), statsSuccess())
    const finalized = await statsCommand.handler({ rawInput: 'stats' })
    assert.equal(finalized.kind, 'success', finalized.text)
    assert.ok(finalized.text.includes('coder：2 次'), finalized.text)
    assert.ok(finalized.text.includes('备用 deepseek-account/deepseek-flash（主 kimi-coding/k3.2-flash）'), finalized.text)
    const finalizedRoute = finalized.text.split('\n').find((line) => line.includes('路由分布'))
    console.log(`    路由集成 provisional: ${provisionalRoute}`)
    console.log(`    路由集成 finalized: ${finalizedRoute}`)

    const diskPath = join(tmp, 'plugins', 'dsh-rolegroup', 'stats.json')
    await waitForCond(() => {
      try { return JSON.parse(readFileSync(diskPath, 'utf8')).roles[0]?.total === 2 } catch { return false }
    }, 'stats.json 独立写入两次调用')
    const disk = JSON.parse(readFileSync(diskPath, 'utf8'))
    assert.equal(disk.roles[0].total, 2, 'listener、命令与磁盘必须看到同一累计')
    assert.deepEqual(disk.roles[0].routes.map((route) => [route.kind, route.count]), [['primary', 1], ['fallback', 1]])
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('stats T1b/AC-15：compose finalize 未完成时归 unknown/reconfiguring，成功后恢复', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-compose-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  const timers = makeFakeTimers()
  let release
  __setTestOverrides({
    debounceMs: 3000, maxWaitMs: 10000, setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn, watchDebounceMs: 300, statsDebounceMs: 1000,
  })
  try {
    const defs = []
    const presets = makeFakeAgentPresets()
    const entry = makeEntryConfig([], false)
    const fake = makeFakeCtx({
      services: {
        commands: statsCommandsService(defs),
        agentPresets: presets.service,
        loader: makeContractLoader(),
      },
    })
    await apply(fake.ctx, entry.config)
    timers.advance(3000)
    await waitForReport(reportPathOf(tmp))
    const listener = fake.calls.on.find((call) => call.event === 'tools/result')?.cb
    const statsCommand = defs.find((definition) => definition.name === 'rolegroup')
    listener(statsExec('coder'), statsSuccess())

    release = presets.holdList()
    entry.setEnabled(true)
    entry.setRoles([{ toolName: 'coder', provider: 'kimi-coding', model: 'k3.2-flash' }])
    for (const call of fake.calls.on.filter((item) => item.event === 'loader/volatile-update')) call.cb()
    timers.advance(300)
    await waitForCond(() => presets.calls.filter((call) => call[0] === 'list').length >= 2, 'compose 已进入被保持的 finalize')
    listener(statsExec('coder'), statsSuccess())
    const during = await statsCommand.handler({ rawInput: 'stats' })
    const duringRoute = during.text.split('\n').find((line) => line.includes('路由分布'))
    assert.ok(duringRoute.includes('unknown/reconfiguring ×1'), during.text)
    console.log(`    路由集成 compose: ${duringRoute}`)

    release()
    release = undefined
    await readReportWhen(tmp, (report) => report.configSource !== null)
    listener(statsExec('coder'), statsSuccess())
    const after = await statsCommand.handler({ rawInput: 'stats' })
    assert.ok(after.text.includes('主 kimi-coding/k3.2-flash ×2'), after.text)
    assert.equal(fake.calls.on.filter((call) => call.event === 'tools/result').length, 1)
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
  } finally {
    release?.()
    __setTestOverrides(undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('stats T1b/AC-17/18：精确 parser、USAGE 删除 init、description/hint 更新（v0.18）', async () => {
  assert.deepEqual(parseRolegroupCommand('  stats  '), { kind: 'stats' })
  assert.deepEqual(parseRolegroupCommand('stats extra'), { kind: 'unknown', sub: 'stats extra' })
  const { rolegroup } = makeStatsCommandCtx(() => createEmptyStats(STATS_EPOCH))
  assert.equal(rolegroup.description, '角色表体检、调用统计与按角色委派：doctor / stats / work')
  assert.equal(rolegroup.input.hint, '[doctor|stats|work]')
  const usage = await rolegroup.handler({ rawInput: '' })
  assert.equal(usage.kind, 'success')
  const lines = usage.text.split('\n')
  assert.deepEqual(lines, [
    '用法：/rolegroup <子命令>',
    '  doctor            角色表体检（读上次启动快照，比对当前 provider/模型可用性并给修复建议；不接收附件）',
    '  stats             角色调用统计（本机累计；不接收附件）',
    '  work <任务>       按角色委派（同 /rg；可附图片/文件，纯附件可省略任务文本）',
    '  --help            显示本帮助',
  ])
})

await okAsync('stats T1b/AC-19：命令全文含总览/角色/路由，排序与空态精确', async () => {
  let stats = createEmptyStats(STATS_EPOCH)
  stats = statsReduce(stats, statsExec('coder'), statsSuccess(), STATS_T1, () => ({
    kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'kimi-coding/k3.1-pro',
  }))
  stats = statsReduce(stats, statsExec('coder'), statsFailure('TIMEOUT'), STATS_T2, () => ({ kind: 'unknown', reason: 'unmapped' }))
  stats = statsReduce(stats, statsExec('coder', { runtimeDepth: 1 }), statsFailure(), STATS_T3)
  stats = statsReduce(stats, statsExec('analyst'), statsSuccess(), STATS_T1)
  stats = statsReduce(stats, statsExec('analyst'), statsSuccess(), STATS_T2)
  stats = statsReduce(stats, statsExec('scout'), statsFailure('ABORTED'), STATS_T1)
  stats = statsReduce(stats, statsExec('scout'), statsFailure('ABORTED'), STATS_T2)
  let payload = { ...stats, effectiveRoutes: [], persistence: { load: 'missing', path: '/example/stats.json', lastWriteError: null } }
  const { rolegroup } = makeStatsCommandCtx(() => payload)
  const result = await rolegroup.handler({ rawInput: 'stats' })
  assert.equal(result.kind, 'success', result.text)
  for (const needle of [
    `statsEpoch：${STATS_EPOCH}`,
    '总累计：7；真失败：1；取消：2；嵌套：1；未知工具：0',
    `coder：3 次；真失败 1；取消 0；嵌套 1；降级 1；最近使用 ${STATS_T3}`,
    '备用 deepseek-account/deepseek-flash（主 kimi-coding/k3.1-pro）×1',
    'unknown/unmapped ×1',
    '主 kimi-coding/k3.1-pro ×1',
  ]) {
    assert.ok(result.text.includes(needle), `命令文本缺少 ${needle}：\n${result.text}`)
  }
  const coderIndex = result.text.indexOf('coder：')
  const analystIndex = result.text.indexOf('analyst：')
  const scoutIndex = result.text.indexOf('scout：')
  assert.ok(coderIndex >= 0 && coderIndex < analystIndex && analystIndex < scoutIndex, 'total 降序，同分按 toolName')
  console.log(`    /rolegroup stats 全文:\n${result.text}`)

  payload = { ...createEmptyStats(STATS_EPOCH), effectiveRoutes: [], persistence: payload.persistence }
  const empty = await rolegroup.handler({ rawInput: 'stats' })
  assert.equal(empty.kind, 'success')
  assert.ok(empty.text.includes('尚无角色调用'))
})

await okAsync('stats T1b/AC-20：signal、getter 缺席/抛错与附件自拒均不抛', async () => {
  const missing = makeStatsCommandCtx().rolegroup
  const unavailable = await missing.handler({ rawInput: 'stats' })
  assert.equal(unavailable.kind, 'error')
  assert.ok(unavailable.text.startsWith('dsh-rolegroup stats：统计不可用'), unavailable.text)

  const thrown = makeStatsCommandCtx(() => { throw new Error('payload exploded') }).rolegroup
  const failure = await thrown.handler({ rawInput: 'stats' })
  assert.equal(failure.kind, 'error')
  assert.ok(failure.text.startsWith('dsh-rolegroup stats：统计不可用'), failure.text)
  assert.ok(failure.text.includes('payload exploded'))

  let reads = 0
  const { rolegroup } = makeStatsCommandCtx(() => { reads += 1; return createEmptyStats(STATS_EPOCH) })
  const aborted = new AbortController()
  aborted.abort()
  const cancelled = await rolegroup.handler({ rawInput: 'stats', signal: aborted.signal })
  assert.equal(cancelled.kind, 'error')
  assert.equal(cancelled.text, 'dsh-rolegroup stats：已取消（signal 已中止）')
  assert.equal(reads, 0)

  const withAttachment = await rolegroup.handler({ rawInput: 'stats', attachments: [statsExec('coder')] })
  assert.equal(withAttachment.kind, 'error')
  assert.ok(withAttachment.text.startsWith('/rolegroup：该子命令不接受附件；只有 work 可携带图片或文件。'))
  assert.equal(reads, 0, '附件自拒不得读取 stats payload')
})

// --- role usage stats 0.16.0 / T2：src-json contract、host/client Remote 离线验收 ---
const statsContract = await import('../lib/stats-contract.js')
const statsRemote = await import('../lib/stats-remote.js')
const {
  STATS_REMOTE_ENDPOINT,
  STATS_REMOTE_ENDPOINT_ID,
  STATS_REMOTE_METHOD,
  STATS_REMOTE_NAMESPACE,
  STATS_REMOTE_PACKAGE,
  STATS_SERVICE_KEY,
  createStatsDescriptor,
  createStatsHostContribution,
  createStatsRemoteContribution,
} = statsContract
const statsReadBase = makeStatsViewFixture().statsPayload
const STATS_READ_PAYLOAD = {
  ...statsReadBase,
  roles: statsReadBase.roles.map((role, index) => (index === 0
    ? { ...role, failureCodes: [{ code: 'TIMEOUT', count: 1 }, { code: 'IO_ERROR', count: 1 }] }
    : role)),
}

await okAsync('stats T2/AC-23/24：共享 src-json descriptor 深值恒等、冻结且 fixture 全形状', async () => {
  assert.equal(STATS_REMOTE_PACKAGE, 'dsh-rolegroup')
  assert.equal(STATS_SERVICE_KEY, 'rolegroupStats')
  assert.equal(STATS_REMOTE_NAMESPACE, 'rolegroupStats')
  assert.equal(STATS_REMOTE_METHOD, 'read')
  assert.equal(STATS_REMOTE_ENDPOINT, 'rolegroupStats/read')
  assert.equal(STATS_REMOTE_ENDPOINT_ID, 'dsh-rolegroup#rolegroupStats/read')
  const descriptor = createStatsDescriptor()
  assert.deepEqual(descriptor, {
    id: STATS_REMOTE_ENDPOINT_ID,
    service: STATS_SERVICE_KEY,
    namespace: STATS_REMOTE_NAMESPACE,
    method: 'read',
    invocation: { kind: 'direct' },
    parameters: [],
    result: { mode: 'src-json' },
  })
  const host = createStatsHostContribution()
  const remote = createStatsRemoteContribution()
  assert.deepEqual(remote, { package: STATS_REMOTE_PACKAGE, descriptors: [descriptor] })
  assert.equal(host.face, 'host')
  assert.deepEqual(host.schemas, [])
  assert.deepEqual(host.model, { services: [], events: [], objects: [] })
  assert.deepEqual(host.invocations, remote.descriptors)
  assert.equal(host.invocations[0], remote.descriptors[0], 'host/client 必须共享同一个冻结 descriptor')
  for (const value of [descriptor, descriptor.invocation, descriptor.parameters, descriptor.result, host, host.invocations, remote, remote.descriptors]) {
    assert.ok(Object.isFrozen(value), 'descriptor/contribution 及其集合必须冻结')
  }
  assert.ok(STATS_READ_PAYLOAD.roles.length >= 1)
  assert.ok(STATS_READ_PAYLOAD.roles[0].failureCodes.length >= 2)
  assert.deepEqual(new Set(STATS_READ_PAYLOAD.roles[0].routes.map((route) => route.kind)), new Set(['primary', 'fallback', 'unknown']))
  for (const key of ['version', 'statsEpoch', 'updatedAt', 'roles', 'effectiveRoutes', 'persistence']) assert.ok(Object.hasOwn(STATS_READ_PAYLOAD, key))

  const contractSrc = readFileSync(fileURLToPath(new URL('../lib/stats-contract.js', import.meta.url)), 'utf8')
  const remoteSrc = readFileSync(fileURLToPath(new URL('../lib/stats-remote.js', import.meta.url)), 'utf8')
  const clientSrc = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  for (const [name, text] of Object.entries({ contractSrc, remoteSrc, clientSrc, bundle })) {
    assert.ok(!text.includes('createTypertRemoteInfo'), `${name} 禁用 createTypertRemoteInfo`)
    assert.ok(!/from\s+['"]zod['"]|require\(['"]zod['"]\)/.test(text), `${name} 禁用 zod`)
  }
  for (const [name, text] of Object.entries({ contractSrc, remoteSrc })) {
    assert.ok(!/mode:\s*['"]strict['"]/.test(text), `${name} 禁用 strict result`)
  }
  // 6.2 实机发现：Client 要求 usage 的 metadata 输入必须是 strict codec；这与“result 禁用 strict”
  // 不冲突。clientSrc/bundle 继续禁止 strict result，但允许 metadata 参数的严格解析器。
  for (const [name, text] of Object.entries({ clientSrc, bundle })) {
    assert.ok(!/result:\s*\{[^}]*mode:\s*['"]strict['"]/.test(text), `${name} 禁用 strict result；仅输入参数可 strict`)
  }
  assert.equal(contractSrc.match(/'rolegroupStats\/read'/g)?.length, 1, '正式 endpoint 字面量只能出现一次')
  assert.ok(remoteSrc.includes("resolveDeploymentModule(ctx, '@deepseek-ai/dsh-typert-protocol')"))
})

await okAsync('stats T2/AC-25：TypertRemoteService 真子类与零参完整 payload read', async () => {
  class FakeTypertRemoteService {
    constructor(ctx, serviceKey) {
      this.ctx = ctx
      this.name = serviceKey
      this.typertRemote = Object.freeze({ service: this, serviceKey, namespace: serviceKey })
    }
  }
  const ctx = {
    get: (name) => (name === 'loader' ? {
      import: async (specifier) => (specifier === '@deepseek-ai/dsh-typert-protocol'
        ? { TypertRemoteService: FakeTypertRemoteService }
        : undefined),
      entries: () => [],
    } : undefined),
  }
  const ServiceClass = await statsRemote.createStatsRemoteServiceClass(ctx)
  const service = new ServiceClass(ctx, () => STATS_READ_PAYLOAD)
  assert.ok(service instanceof FakeTypertRemoteService)
  assert.equal(service.typertRemote.serviceKey, STATS_SERVICE_KEY)
  assert.equal(service.typertRemote.namespace, STATS_REMOTE_NAMESPACE)
  assert.deepEqual(service.read(), STATS_READ_PAYLOAD)
})

await okAsync('stats T2/AC-26：typert/protocol/register 失败降级与重复装卸', async () => {
  class FakeBase {
    constructor(ctx, serviceKey) {
      this.name = serviceKey
      this.typertRemote = { serviceKey, namespace: serviceKey }
      ctx.provide?.(serviceKey, this)
    }
  }
  const makeCtx = ({ typert = true, protocol = true, registerThrow = false } = {}) => {
    const warnings = []
    const active = new Map()
    const contributions = []
    const cleanups = []
    const provided = new Map()
    const registry = {
      register: (contribution) => {
        contributions.push(contribution)
        if (registerThrow) throw new Error('register exploded')
        for (const invocation of contribution.invocations) active.set(invocation.id, invocation)
        let disposed = false
        return () => {
          if (disposed) return
          disposed = true
          for (const invocation of contribution.invocations) active.delete(invocation.id)
        }
      },
    }
    const ctx = {
      logger: { warn: (message) => warnings.push(message) },
      get: (name) => {
        if (provided.has(name)) return provided.get(name)
        if (name === 'typert') return typert ? registry : undefined
        if (name === 'loader') return {
          import: async (specifier) => (protocol && specifier === '@deepseek-ai/dsh-typert-protocol'
            ? { TypertRemoteService: FakeBase }
            : undefined),
          entries: () => [],
        }
        return undefined
      },
      effect: (fn) => { const cleanup = fn(); cleanups.push(cleanup); return cleanup },
      provide: (name, value) => {
        provided.set(name, value)
        return () => { if (provided.get(name) === value) provided.delete(name) }
      },
    }
    ctx.plugin = (plugin) => {
      const fiberCleanups = []
      let cleanupTask
      const dispose = () => {
        cleanupTask ??= (async () => {
          for (const cleanup of fiberCleanups.splice(0).reverse()) await cleanup?.()
        })()
        return cleanupTask
      }
      const childCtx = Object.create(ctx)
      childCtx.provide = (name, value) => {
        const cleanup = ctx.provide(name, value)
        fiberCleanups.push(cleanup)
        return cleanup
      }
      const started = Promise.resolve().then(() => plugin.apply(childCtx)).then((cleanup) => {
        fiberCleanups.push(cleanup)
      }).catch(async (error) => {
        await dispose()
        throw error
      })
      const fiber = {
        dispose,
        then: (onFulfilled, onRejected) => started.then(() => undefined).then(onFulfilled, onRejected),
      }
      return fiber
    }
    return { ctx, warnings, active, contributions, cleanups }
  }

  const absent = makeCtx({ typert: false })
  assert.equal(await statsRemote.installStatsRemote(absent.ctx, () => STATS_READ_PAYLOAD), undefined)
  assert.ok(absent.warnings.some((message) => message.includes('typert') && message.includes('不可用')))
  const noProtocol = makeCtx({ protocol: false })
  assert.equal(await statsRemote.installStatsRemote(noProtocol.ctx, () => STATS_READ_PAYLOAD), undefined)
  assert.ok(noProtocol.warnings.some((message) => message.includes('TypertRemoteService')))
  const thrown = makeCtx({ registerThrow: true })
  assert.equal(await statsRemote.installStatsRemote(thrown.ctx, () => STATS_READ_PAYLOAD), undefined)
  assert.ok(thrown.warnings.some((message) => message.includes('register exploded')))
  assert.equal(thrown.active.size, 0)
  assert.equal(thrown.ctx.get(STATS_SERVICE_KEY), undefined, 'register 失败必须回收已 provide 的 service')

  const normal = makeCtx()
  const first = await statsRemote.installStatsRemote(normal.ctx, () => STATS_READ_PAYLOAD)
  assert.equal(typeof first, 'function')
  assert.deepEqual([...normal.active.keys()], ['dsh-rolegroup#rolegroupStats/read'])
  const cleanupTask = first()
  assert.equal(first(), cleanupTask, '并发 cleanup 必须共享同一任务')
  await cleanupTask
  assert.equal(normal.active.size, 0)
  assert.equal(normal.ctx.get(STATS_SERVICE_KEY), undefined)
  const second = await statsRemote.installStatsRemote(normal.ctx, () => STATS_READ_PAYLOAD)
  assert.equal(typeof second, 'function')
  assert.equal(normal.active.size, 1, '卸载后重装不得冲突')
  await second()
  assert.equal(normal.active.size, 0)

  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-stats-remote-failure-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const defs = []
    const baseLoader = makeContractLoader()
    const loader = {
      ...baseLoader,
      import: async (specifier) => (specifier === '@deepseek-ai/dsh-typert-protocol'
        ? { TypertRemoteService: FakeBase }
        : baseLoader.import(specifier)),
    }
    const fake = makeFakeCtx({
      services: {
        commands: statsCommandsService(defs),
        loader,
        typert: { register: () => { throw new Error('register exploded') } },
      },
    })
    await assert.doesNotReject(apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5, statsDebounceMs: 1 }))
    const listener = fake.calls.on.find((call) => call.event === 'tools/result')?.cb
    listener(statsExec('coder'), statsSuccess())
    const command = defs.find((definition) => definition.name === 'rolegroup')
    const result = await command.handler({ rawInput: 'stats' })
    assert.equal(result.kind, 'success', result.text)
    assert.ok(result.text.includes('coder：1 次'))
    assert.ok(fake.logs.warn.some((message) => message.includes('register exploded')))
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

await okAsync('stats T2/真实 Cordis：构造失败、父卸载与外部 endpoint 所有权（0.18 审计）', async () => {
  const { findDeploymentNodeModules } = await import('../scripts/link-deployment-deps.mjs')
  const deploy = findDeploymentNodeModules()
  if (deploy === undefined) return // 无部署树时由上一项所有权 fake 覆盖基础路径
  const importDeployment = (specifier) => import(pathToFileURL(join(deploy, specifier, 'lib', 'index.js')).href)
  const { Context } = await importDeployment('cordis')
  const { TypertRegistry } = await importDeployment('dsh-typert-registry')
  const { TypertRemoteService } = await importDeployment('dsh-typert-protocol')
  const contexts = []
  const makeRealContext = async (Base = TypertRemoteService) => {
    const ctx = new Context()
    contexts.push(ctx)
    const warnings = []
    ctx.logger.warn = (message) => warnings.push(String(message))
    ctx.logger.error = () => {}
    const registry = new TypertRegistry(ctx)
    ctx.provide('loader', {
      import: async (specifier) => specifier === '@deepseek-ai/dsh-typert-protocol'
        ? { TypertRemoteService: Base } : undefined,
      entries: () => [],
    })
    return { ctx, registry, warnings }
  }
  try {
    class ConstructorFailure extends TypertRemoteService {
      constructor(ctx, serviceKey) {
        super(ctx, serviceKey)
        throw new Error('constructor exploded')
      }
    }
    const failed = await makeRealContext(ConstructorFailure)
    assert.equal(await statsRemote.installStatsRemote(failed.ctx, () => STATS_READ_PAYLOAD), undefined)
    assert.equal(failed.ctx.get(STATS_SERVICE_KEY), undefined, '构造抛错后自有 service 必须 absent')
    assert.equal(failed.registry.local.get(STATS_REMOTE_ENDPOINT), undefined)
    assert.ok(failed.warnings.some((message) => message.includes('constructor exploded')))

    const normal = await makeRealContext()
    const first = await statsRemote.installStatsRemote(normal.ctx, () => STATS_READ_PAYLOAD)
    assert.equal(typeof first, 'function')
    assert.deepEqual(normal.ctx.get(STATS_SERVICE_KEY).read(), STATS_READ_PAYLOAD)
    assert.equal(normal.registry.local.get(STATS_REMOTE_ENDPOINT)?.id, STATS_REMOTE_ENDPOINT_ID)
    const cleanupTask = first()
    assert.equal(first(), cleanupTask)
    await Promise.all([cleanupTask, first()])
    assert.equal(normal.ctx.get(STATS_SERVICE_KEY), undefined)
    assert.equal(normal.registry.local.get(STATS_REMOTE_ENDPOINT), undefined)

    const second = await statsRemote.installStatsRemote(normal.ctx, () => STATS_READ_PAYLOAD)
    assert.equal(typeof second, 'function', '同 ctx 清理后必须可重装')
    assert.ok(normal.registry.local.get(STATS_REMOTE_ENDPOINT))
    await second()
    assert.equal(normal.ctx.get(STATS_SERVICE_KEY), undefined)
    assert.equal(normal.registry.local.get(STATS_REMOTE_ENDPOINT), undefined)

    let parentCleanup
    const parent = normal.ctx.plugin({
      name: 'dsh-rolegroup: stats lifecycle probe',
      apply: async (parentCtx) => { parentCleanup = await statsRemote.installStatsRemote(parentCtx, () => STATS_READ_PAYLOAD) },
    })
    await parent
    assert.equal(typeof parentCleanup, 'function')
    assert.ok(normal.ctx.get(STATS_SERVICE_KEY))
    assert.ok(normal.registry.local.get(STATS_REMOTE_ENDPOINT))
    await parent.dispose()
    assert.equal(normal.ctx.get(STATS_SERVICE_KEY), undefined, '父 fiber 卸载必须回收子 service')
    assert.equal(normal.registry.local.get(STATS_REMOTE_ENDPOINT), undefined, '父 fiber 卸载必须回收 endpoint')
    await parentCleanup()

    const external = await makeRealContext()
    const externalFiber = external.ctx.plugin({
      name: 'external stats endpoint owner',
      apply: (externalCtx) => externalCtx.get('typert').register(createStatsHostContribution()),
    })
    await externalFiber
    const externalDescriptor = external.registry.local.get(STATS_REMOTE_ENDPOINT)
    assert.ok(externalDescriptor)
    assert.equal(await statsRemote.installStatsRemote(external.ctx, () => STATS_READ_PAYLOAD), undefined)
    assert.equal(external.ctx.get(STATS_SERVICE_KEY), undefined, '重复 endpoint 注册失败后不得残留自有 service')
    assert.equal(external.registry.local.get(STATS_REMOTE_ENDPOINT), externalDescriptor, '不得误删外部 endpoint')
    await externalFiber.dispose()
    assert.equal(external.registry.local.get(STATS_REMOTE_ENDPOINT), undefined)
  } finally {
    for (const ctx of contexts.reverse()) await ctx.fiber.dispose()
  }
})

await okAsync('stats T2/AC-27：正式 client mount，失败不拖垮 section/配置动作', async () => {
  const clientModule = await import(new URL('../src/client/index.js', import.meta.url))
  assert.equal(typeof clientModule.installStatsClient, 'function')
  const makeScope = () => ({
    getSnapshot: () => ({ status: 'ready', value: { enabled: true, roles: [] }, revision: 0, writable: true, base: { roles: [] } }),
    subscribe: () => () => {},
    mutate: async () => {},
  })
  const realPayload = {
    ...createEmptyStats('2026-12-08T11:00:00.000Z'),
    effectiveRoutes: [],
    persistence: { load: 'missing', path: '/example/stats.json', lastWriteError: null },
  }

  let reads = 0
  let mounted
  let mountDisposed = false
  // 永久访问模式：ctx.get('remote:rolegroupStats')；不得退回 ctx.remote[ns]。
  const namespace = { read: async () => { reads += 1; return { ok: true, value: realPayload } } }
  const controller = new RolegroupCardController(makeScope(), {})
  const cleanup = clientModule.installStatsClient({
    remote: {
      $mount: async (contribution) => { mounted = contribution; return () => { mountDisposed = true } },
    },
    get: (name) => (name === 'remote:rolegroupStats' ? namespace : undefined),
  }, controller)
  await flushMicrotasks()
  assert.equal(reads, 0, 'mount 后不自动读；进入统计 tab 才读')
  assert.equal(mounted.descriptors.length, 1)
  controller.setStatsActive(true)
  await flushMicrotasks()
  assert.equal(reads, 1)
  assert.equal(controller.statsEpoch, realPayload.statsEpoch)
  cleanup()
  assert.equal(mountDisposed, true)

  const missingController = new RolegroupCardController(makeScope(), {})
  clientModule.installStatsClient({ remote: {} }, missingController)
  assert.equal(missingController.projection().stats.status, 'unavailable')
  assert.equal(missingController.projection().stats.error.code, 'mount-unavailable')

  const rejectingController = new RolegroupCardController(makeScope(), {})
  const mountError = new Error('mount rejected')
  mountError.code = 'mount-rejected'
  clientModule.installStatsClient({ remote: { $mount: async () => { throw mountError } } }, rejectingController)
  await flushMicrotasks()
  assert.equal(rejectingController.projection().stats.status, 'unavailable')
  assert.equal(rejectingController.projection().stats.error.code, 'mount-rejected')
  rejectingController.addRole()
  assert.equal(rejectingController.projection().hasDrafts, true, 'mount reject 后配置动作仍可用')

  const sectionDisposer = () => {}
  let whileServedCalls = 0
  let sectionEffectFailed = false
  const fakeCtx = {
    remote: { $mount: async () => { throw mountError } },
    locale: { bind: () => () => '', register: () => {} },
    effect: (fn) => {
      try {
        const result = fn()
        if (result && typeof result.then === 'function') result.catch(() => { sectionEffectFailed = true })
        return result
      } catch { sectionEffectFailed = true; return undefined }
    },
    configForms: {
      get: () => makeScope(),
      whileServed: () => { whileServedCalls += 1; return sectionDisposer },
    },
    slots: { inject: () => sectionDisposer, register: () => sectionDisposer },
  }
  const previousStub = globalThis.__dshRgStubImport
  globalThis.__dshRgStubImport = () => Promise.reject(new Error('node: no react'))
  clientModule.apply(fakeCtx)
  await flushMicrotasks()
  globalThis.__dshRgStubImport = previousStub
  assert.equal(whileServedCalls, 1)
  assert.equal(sectionEffectFailed, false, 'mount reject 不得让 settings.section 所在 effect 进入 rejected/回收态')
  assert.equal(typeof sectionDisposer, 'function', 'settings.section 注册清理仍保留')
  assert.ok(fakeCtx.remote.$mount)

  const clientSrc = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.ok(clientSrc.includes("ctx.effect(() => installStatsClient(ctx, controller)"))
  assert.ok(clientSrc.includes("catch"), '独立 mount effect 必须有 catch 兜底')
  controller.dispose()
  missingController.dispose()
  rejectingController.dispose()
})

// --- role usage stats 0.16.0 / T3a：client 状态机、统计 tab 与构建产物 ---
const { formatStatsDate, formatStatsTimestamp, projectStatsView } = await import('../src/client/stats-view.js')

function statsViewRole(partial) {
  return {
    toolName: partial.toolName,
    total: 0,
    succeeded: 0,
    trueFailures: 0,
    uncodedFailures: 0,
    cancelled: 0,
    cancelByCode: { ABORTED: 0, ABORTED_BEFORE_DISPATCH: 0 },
    nestedAttempts: 0,
    unknownTools: 0,
    degraded: 0,
    failureCodes: [],
    routes: [],
    firstCountedAt: null,
    lastUsedAt: null,
    ...partial,
  }
}

function makeStatsViewFixture() {
  const effectiveRows = [
    { toolName: 'coder', provider: 'kimi-coding', model: 'k3.1-pro' },
    { toolName: 'analyst', provider: 'qwen-token-plan-cn', model: 'qwen4-max' },
    { toolName: 'fallback', provider: 'deepseek-official', model: 'deepseek-flash' },
  ]
  const statsPayload = {
    version: 1,
    statsEpoch: STATS_EPOCH,
    updatedAt: STATS_T3,
    roles: [
      statsViewRole({
        toolName: 'coder', total: 5, trueFailures: 2, cancelled: 1, nestedAttempts: 1, unknownTools: 1,
        degraded: 1, failureCodes: [{ code: 'TIMEOUT', count: 2 }],
        routes: [
          { kind: 'primary', provider: 'kimi-coding', model: 'k3.1-pro', count: 2 },
          { kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'kimi-coding/k3.1-pro', count: 1 },
          { kind: 'unknown', reason: 'unmapped', count: 2 },
        ],
        firstCountedAt: STATS_T1, lastUsedAt: STATS_T2,
      }),
      statsViewRole({
        toolName: 'analyst', total: 2, succeeded: 2, degraded: 2,
        routes: [{ kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'qwen-token-plan-cn/qwen4-max', count: 2 }],
        firstCountedAt: STATS_T2, lastUsedAt: STATS_T3,
      }),
      statsViewRole({
        toolName: 'removed_role', total: 1, trueFailures: 1, uncodedFailures: 1,
        routes: [{ kind: 'unknown', reason: 'unmapped', count: 1 }],
        firstCountedAt: STATS_T1, lastUsedAt: STATS_T1,
      }),
    ],
    effectiveRoutes: [
      { toolName: 'coder', kind: 'primary', provider: 'kimi-coding', model: 'k3.1-pro' },
      { toolName: 'analyst', kind: 'fallback', provider: 'deepseek-account', model: 'deepseek-flash', primary: 'qwen-token-plan-cn/qwen4-max' },
    ],
    persistence: { load: 'ok', path: '/example/stats.json', lastWriteError: null },
  }
  return { effectiveRows, statsPayload }
}

function statsProjectionForRender(status = 'ready', error = null) {
  const fixture = makeStatsViewFixture()
  return {
    ...makeRenderProjection(),
    stats: {
      status,
      error,
      active: true,
      epoch: STATS_EPOCH,
      view: projectStatsView(fixture),
    },
  }
}

await okAsync('stats T3a/AC-31/39：双 button tab、panel 关系、左右键与刷新 aria', async () => {
  const projection = statsProjectionForRender()
  let rendered = renderRoleCard(projection)
  let tabs = rendered.nodes.filter((node) => node.props?.role === 'tab')
  // 5.3 依据：tab 固定为 config/stats/usage 三项（同一数组生成按钮），保留原 stats 双 tab 行为并新增第三项。
  assert.equal(tabs.length, 3)
  assert.deepEqual(tabs.map((node) => node.props.id), ['dsh-rg-tab-config', 'dsh-rg-tab-stats', 'dsh-rg-tab-usage'])
  const tablist = rendered.nodes.find((node) => node.props?.role === 'tablist')
  assert.equal(tablist.props['aria-label'], renderZh.statsTablistAria)
  let configTab = tabs.find((node) => node.props.id === 'dsh-rg-tab-config')
  let statsTab = tabs.find((node) => node.props.id === 'dsh-rg-tab-stats')
  const usageTab = tabs.find((node) => node.props.id === 'dsh-rg-tab-usage')
  assert.equal(configTab.type, 'button')
  assert.equal(statsTab.type, 'button')
  assert.equal(usageTab.type, 'button')
  assert.equal(configTab.props['aria-selected'], 'true')
  assert.equal(statsTab.props['aria-selected'], 'false')
  assert.equal(usageTab.props['aria-selected'], 'false')
  assert.equal(configTab.props.tabIndex, 0)
  assert.equal(statsTab.props.tabIndex, -1)
  assert.equal(usageTab.props.tabIndex, -1)
  assert.ok(rendered.nodes.some((node) => node.props?.role === 'tabpanel'
    && node.props.id === configTab.props['aria-controls'] && node.props['aria-labelledby'] === configTab.props.id))

  statsTab.props.onClick()
  // 5.3 依据：切 tab 同时设置两个 active 位——stats=true，usage=false。
  assert.deepEqual(rendered.calls, [['setStatsActive', true], ['setUsageActive', false]])
  rendered = renderRoleCard(projection)
  statsTab = rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats')
  assert.equal(statsTab.props['aria-selected'], 'true')
  assert.equal(statsTab.props.tabIndex, 0)
  const panel = rendered.nodes.find((node) => node.props?.role === 'tabpanel')
  assert.equal(panel.props.id, 'dsh-rg-panel-stats')
  assert.equal(statsTab.props['aria-controls'], panel.props.id, 'tab aria-controls 必须指向实际 panel')
  assert.equal(panel.props['aria-labelledby'], 'dsh-rg-tab-stats')
  const statsPanel = rendered.nodes.find((node) => node.props?.className === 'dsh-rg-statsPanel')
  assert.ok(statsPanel, '统计 panel 组件必须实际展开')
  assert.ok(renderedTextOf(statsPanel).includes(renderZh.statsTotal), renderedTextOf(statsPanel))

  statsTab.props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} })
  rendered = renderRoleCard(projection)
  configTab = rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-config')
  assert.equal(configTab.props['aria-selected'], 'true')
  configTab.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  rendered = renderRoleCard(projection)
  statsTab = rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats')
  assert.equal(statsTab.props['aria-selected'], 'true')

  const refresh = rendered.nodes.find((node) => node.props?.['aria-label'] === renderZh.statsRefreshAria)
  assert.ok(refresh)
  refresh.props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'refreshStats'))
  projection.stats = { ...projection.stats, status: 'loading' }
  rendered = renderRoleCard(projection)
  const loading = rendered.nodes.find((node) => node.props?.['aria-label'] === renderZh.statsRefreshAria)
  assert.equal(loading.props['aria-busy'], 'true')
  assert.equal(loading.props.disabled, true)
  assert.ok(collectRenderedText(loading).join('').includes(renderZh.statsRefreshing))
})

await okAsync('stats T3a/AC-32/33：配置草稿/保存条不受切 tab 影响，详情无 tab 且返回 config', async () => {
  const projection = statsProjectionForRender()
  Object.assign(projection, { dirty: true, hasDrafts: true, dirtyRoleCount: 2, saveFeedback: 'dirty' })
  projection.rows[0].summary = 'draft survives tabs'
  let rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-savebar']))
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-card']))
  assert.ok(renderedTextOf(rendered.tree).includes(renderZh.aboutHeading))

  rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats').props.onClick()
  rendered = renderRoleCard(projection)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-savebar']), false, '统计 tab 不显示保存条')
  assert.equal(projection.dirtyRoleCount, 2)
  assert.equal(projection.rows[0].summary, 'draft survives tabs')
  rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-config').props.onClick()
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-savebar']))
  assert.equal(projection.rows[0].summary, 'draft survives tabs')

  rendered.nodes.find((node) => node.props?.['data-role-card'] === 'analyst').props.onClick()
  rendered = renderRoleCard(projection)
  assert.ok(rendered.nodes.some((node) => node.props?.['data-role-detail'] === 'analyst'))
  assert.equal(rendered.nodes.some((node) => node.props?.role === 'tablist'), false, '详情不得渲染 tab')
  assert.ok(renderedTextOf(rendered.tree).includes(renderZh.aboutHeading))
  rendered.nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
  rendered = renderRoleCard(projection)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-role-detail']), false)
  assert.equal(rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-config').props['aria-selected'], 'true')
})

await okAsync('stats T3a/AC-32：statsByName 不进入 draftRows 或保存 mutation', async () => {
  const scope = makeFakeScope({ value: { enabled: true, roles: [] }, base: { enabled: true, roles: [] }, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  controller.setStatsChannel(async () => ({
    ok: true,
    value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'STATS_SECRET_SENTINEL' },
  }))
  controller.setStatsActive(true)
  await flushMicrotasks()
  assert.ok(controller.statsByName.size > 0)
  controller.editRole('coder', 'summary', 'configuration-only draft')
  await controller.save()
  assert.equal(scope.calls.mutate.length, 1)
  const wire = JSON.stringify(scope.calls.mutate[0].ops)
  assert.ok(!wire.includes('STATS_SECRET_SENTINEL'))
  assert.ok(!wire.includes('statsByName') && !wire.includes('effectiveRoutes'))
  assert.ok(wire.includes('configuration-only draft'), '配置草稿本身仍须正常保存')
  controller.dispose()
})

await okAsync('stats T3a/AC-34：进入/revision/手动各拉一次，迟到与离开响应不得覆盖', async () => {
  const scope = makeFakeScope({ value: { enabled: true, roles: [] }, base: { enabled: true, roles: [] }, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const pending = []
  controller.setStatsChannel(() => new Promise((resolve) => { pending.push(resolve) }))
  controller.setStatsActive(true)
  assert.equal(pending.length, 1, '首次进入恰好 read 一次')
  pending[0]({ ok: true, value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'epoch-A' } })
  await flushMicrotasks()
  assert.equal(controller.statsEpoch, 'epoch-A')

  scope.advanceExternal(scope.getSnapshot().value)
  assert.equal(pending.length, 2, 'active 时 revision 变化必须重拉')
  controller.refreshStats()
  assert.equal(pending.length, 3, '手动刷新必须重拉')
  pending[2]({ ok: true, value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'epoch-new' } })
  await flushMicrotasks()
  assert.equal(controller.statsEpoch, 'epoch-new')
  pending[1]({ ok: true, value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'epoch-stale' } })
  await flushMicrotasks()
  assert.equal(controller.statsEpoch, 'epoch-new', '迟到 generation 不得覆盖新 snapshot')

  controller.setStatsActive(false)
  scope.advanceExternal(scope.getSnapshot().value)
  controller.refreshStats()
  assert.equal(pending.length, 3, '离开 tab 后 revision/手动动作不得再读')
  controller.setStatsActive(true)
  assert.equal(pending.length, 4)
  controller.setStatsActive(false)
  pending[3]({ ok: true, value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'epoch-after-leave' } })
  await flushMicrotasks()
  assert.equal(controller.statsEpoch, 'epoch-new', '离开后结算不得 publish')
  controller.dispose()
})

await okAsync('client-bundle: stats mount/重渲染/unmount/remount 完整生命周期（0.18 审计）', async () => {
  const value = { enabled: false, roles: [] }
  const scope = makeFakeScope({ value, base: value, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const pending = []
  const activeCalls = []
  const setStatsActive = controller.setStatsActive.bind(controller)
  controller.setStatsActive = (active) => { activeCalls.push(active); return setStatsActive(active) }
  controller.setStatsChannel(() => new Promise((resolve) => { pending.push(resolve) }))

  let rendered = renderWiredCard(controller)
  flushRenderEffects(controller)
  assert.deepEqual(activeCalls, [false], 'mount 必须复位 statsActive')
  assert.equal(pending.length, 0)
  rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats').props.onClick()
  assert.deepEqual(activeCalls, [false, true])
  assert.equal(pending.length, 1, '进入 stats 必须 read+1')

  rendered = renderWiredCard(controller)
  flushRenderEffects(controller)
  assert.deepEqual(activeCalls, [false, true], '普通重渲染不得重复 mount effect')
  assert.equal(pending.length, 1)
  unmountRenderHooks(controller)
  assert.deepEqual(activeCalls, [false, true, false], 'unmount cleanup 必须退出 stats')
  scope.advanceExternal(scope.getSnapshot().value)
  await controller.refreshStats()
  assert.equal(pending.length, 1, 'unmount 后 revision/手动刷新不得再读')
  pending[0]({ ok: true, value: { ...makeStatsViewFixture().statsPayload, statsEpoch: 'late-after-unmount' } })
  await flushMicrotasks()
  assert.equal(controller.statsEpoch, null, 'unmount 后迟到响应不得更新状态')

  rendered = renderWiredCard(controller)
  flushRenderEffects(controller)
  assert.deepEqual(activeCalls, [false, true, false, false], 'remount 要重新执行 mount 复位')
  rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats').props.onClick()
  assert.equal(pending.length, 2, 'remount 后再进 stats 必须 read+1')
  assert.deepEqual(activeCalls, [false, true, false, false, true])
  unmountRenderHooks(controller)
  controller.dispose()
})

await okAsync('stats T3a/AC-35：mount/denied/carrier 三态文案与手动恢复，配置仍可写', async () => {
  const scope = makeFakeScope({ value: { enabled: true, roles: [] }, base: { enabled: true, roles: [] }, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  let fail = true
  controller.setStatsChannel(async () => (fail
    ? { ok: false, error: { code: 'carrierFailure', message: 'offline' } }
    : { ok: true, value: makeStatsViewFixture().statsPayload }))
  controller.setStatsActive(true)
  await flushMicrotasks()
  assert.equal(controller.projection().stats.status, 'error')
  assert.equal(controller.projection().stats.error.code, 'carrierFailure')
  fail = false
  await controller.refreshStats()
  assert.equal(controller.projection().stats.status, 'ready')

  const cases = [
    {
      stats: { status: 'unavailable', error: { code: 'mount-unavailable', message: 'missing' } },
      needles: [renderZh.statsChannelUnavailable, renderZh.statsReloadHint],
    },
    {
      stats: { status: 'unavailable', error: { code: 'remote-access/denied', message: 'denied' } },
      needles: [renderZh.statsDenied, renderZh.statsOwnerOnly],
    },
    {
      stats: { status: 'error', error: { code: 'carrierFailure', message: 'offline' } },
      needles: [renderZh.statsReadError, 'offline'],
    },
  ]
  for (const item of cases) {
    const projection = statsProjectionForRender(item.stats.status, item.stats.error)
    let rendered = renderRoleCard(projection)
    rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats').props.onClick()
    rendered = renderRoleCard(projection)
    const text = renderedTextOf({ props: { children: rendered.nodes } })
    for (const needle of item.needles) assert.ok(text.includes(needle), `${item.stats.error.code} 缺文案：${needle}`)
    assert.ok(rendered.nodes.some((node) => node.props?.['aria-label'] === renderZh.statsRefreshAria), '错误态仍可手动刷新')
  }
  controller.editRole('coder', 'summary', 'configuration still writable')
  assert.equal(controller.projection().hasDrafts, true)
  controller.dispose()
})

await okAsync('stats T3a/AC-36：四总览精确计算，取消/嵌套/未知不混入真失败', async () => {
  const view = projectStatsView(makeStatsViewFixture())
  assert.deepEqual(view.summary, {
    total: 8,
    trueFailures: 3,
    active: 2,
    current: 3,
    lastUsedAt: STATS_T3,
  })
  assert.equal(view.summary.trueFailures, view.rows.reduce((sum, row) => sum + row.trueFailures, 0))
  assert.equal(view.summary.total, 8)
  assert.equal(view.summary.active, 2, 'removed 不计活跃，当前零调用角色不计活跃')
})

await okAsync('stats T3a/AC-37：角色 join/排序、闲置/移除、当前降级与占比条', async () => {
  const view = projectStatsView(makeStatsViewFixture())
  assert.deepEqual(view.rows.map((row) => row.toolName), ['coder', 'analyst', 'removed_role', 'fallback'])
  const coder = view.rows[0]
  const analyst = view.rows[1]
  const removed = view.rows[2]
  const idle = view.rows[3]
  assert.equal(coder.currentDegraded, false, '历史 degraded=1 不得冒充当前 primary')
  assert.equal(coder.degraded, 1, '历史降级仍独立展示')
  assert.equal(analyst.currentDegraded, true, '当前 effectiveRoutes fallback 才标降级')
  assert.equal(analyst.model, 'deepseek-flash', '模型 chip 优先当前 effective route')
  assert.equal(removed.removed, true)
  assert.equal(idle.idle, true)
  assert.equal(idle.total, 0)
  assert.deepEqual(view.rows.map((row) => row.ratio), [1, 0.4, 0.2, 0])
  const empty = projectStatsView({ effectiveRows: makeStatsViewFixture().effectiveRows, statsPayload: createEmptyStats(STATS_EPOCH) })
  assert.ok(empty.rows.every((row) => row.ratio === 0), 'max=0 不得写虚假 100%')
})

await okAsync('stats T3a/AC-38：失败/噪音明细与路由分布汇总完整', async () => {
  const view = projectStatsView(makeStatsViewFixture())
  assert.ok(view.failures.some((row) => row.kind === 'failure' && row.code === 'TIMEOUT' && row.toolName === 'coder' && row.count === 2))
  for (const [kind, count] of [['cancelled', 1], ['nested', 1], ['unknown', 1], ['uncoded', 1]]) {
    assert.ok(view.failures.some((row) => row.kind === kind && row.count === count), `缺少 ${kind}=${count}`)
  }
  assert.deepEqual(view.routes.map((route) => [route.kind, route.count, route.percent]), [
    ['primary', 2, 25], ['fallback', 3, 38], ['unknown', 3, 38],
  ])
  assert.ok(view.routeDetails.some((row) => row.toolName === 'analyst' && row.label.includes('deepseek-account/deepseek-flash')))
  assert.ok(view.routeDetails.some((row) => row.toolName === 'removed_role' && row.label.includes('unknown/unmapped')))
})

await okAsync('stats T3a/AC-40：560px 内容区、container 响应式、token/暗色与零临时件', async () => {
  const styleSrc = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  const statsStyle = styleSrc.slice(styleSrc.indexOf('// Role usage stats UI'))
  assert.ok(statsStyle.includes('max-width:560px'))
  assert.ok(statsStyle.includes('overflow-x:hidden'))
  assert.equal(statsStyle.includes('overflow-y:auto'), false, '纵向滚动留在宿主容器，统计 panel 不得新增内滚动')
  assert.match(statsStyle, /\.dsh-rg-statsTabs\{[^}]*height:36px/)
  assert.match(statsStyle, /\.dsh-rg-statsTab\{[^}]*height:28px/)
  assert.match(statsStyle, /@container \(max-width: 460px\)[^{]*\{[^}]*\.dsh-rg-statsOverview\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(statsStyle, /@container \(max-width: 430px\)[^}]*\.dsh-rg-statsRoleMeta\{[^}]*flex-wrap:wrap/)
  assert.ok(statsStyle.includes('--dsw-alias-'))
  assert.ok(statsStyle.includes('body[data-ds-dark-theme]'))
  assert.equal(/#(?:[0-9a-f]{3,8})\b/i.test(statsStyle), false, '新增统计样式不得抄 mockup hex')

  const controllerSrc = readFileSync(fileURLToPath(new URL('../src/client/controller.js', import.meta.url)), 'utf8')
  const clientSrc = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.equal(/setInterval/.test(controllerSrc + clientSrc), false, '统计不得轮询')
  for (const path of ['../lib/stats-contract.js', '../lib/stats-remote.js', '../src/client/index.js', '../src/client/controller.js', '../src/client/card.jsx', '../lib/client.js']) {
    const text = readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
    assert.equal(/rolegroupStatsFixture|STATS_PROBE_PAYLOAD|statsProbe|data-rg-stats-probe|includeT2Probe/.test(text), false, `${path} 仍含 T2 临时件`)
  }
})

await okAsync('stats polish：固定 now 的相对时间、跨年日期与完整 ISO title', async () => {
  const now = new Date(2026, 11, 8, 12, 0)
  const localISO = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).toISOString()
  const labels = {
    today: renderZh.statsToday,
    yesterday: renderZh.statsYesterday,
    days: renderZh.statsDays,
    never: renderZh.statsNoUse,
  }
  const cases = [
    { value: localISO(2026, 12, 8, 8, 5), expected: '今天 08:05' },
    { value: localISO(2026, 12, 7), expected: '昨天' },
    { value: localISO(2026, 12, 6), expected: '2 天前' },
    { value: localISO(2026, 12, 2), expected: '6 天前' },
    { value: localISO(2026, 12, 1), expected: '2026-12-01' },
    { value: null, expected: '尚未使用' },
    { value: 'invalid', expected: '尚未使用' },
  ]
  for (const item of cases) assert.equal(formatStatsTimestamp(item.value, now, labels), item.expected)
  const crossYearNow = new Date(2026, 0, 1, 8, 0)
  assert.equal(formatStatsTimestamp(localISO(2025, 12, 31, 18, 0), crossYearNow, labels), '2025-12-31')
  assert.equal(formatStatsTimestamp(cases[0].value, now, {
    today: renderEn.statsToday, yesterday: renderEn.statsYesterday, days: renderEn.statsDays, never: renderEn.statsNoUse,
  }), 'Today 08:05')
  assert.equal(formatStatsTimestamp(cases[3].value, now, {
    today: renderEn.statsToday, yesterday: renderEn.statsYesterday, days: renderEn.statsDays, never: renderEn.statsNoUse,
  }), '6 days ago')
  assert.equal(formatStatsDate(STATS_EPOCH), '2026-12-08')
  assert.equal(formatStatsDate('invalid'), null)
  assert.equal(formatStatsDate(null), null)

  const fixture = makeStatsViewFixture()
  fixture.statsPayload.roles = fixture.statsPayload.roles.map((role) => ({ ...role, lastUsedAt: cases[0].value }))
  const projection = statsProjectionForRender()
  projection.stats = {
    ...projection.stats,
    view: projectStatsView({ ...fixture, now }),
  }
  let rendered = renderRoleCard(projection)
  rendered.nodes.find((node) => node.props.id === 'dsh-rg-tab-stats').props.onClick()
  rendered = renderRoleCard(projection)
  const recent = rendered.nodes.find((node) => node.props?.className?.includes('dsh-rg-statsRecent'))
  assert.equal(renderedTextOf(recent), '今天 08:05')
  assert.equal(recent.props.title, cases[0].value)
  const roleTime = rendered.nodes.find((node) => node.props?.className?.includes('dsh-rg-statsRoleTime'))
  assert.equal(renderedTextOf(roleTime), '今天 08:05')
  assert.equal(roleTime.props.title, cases[0].value)
  const epoch = rendered.nodes.find((node) => node.props?.title === STATS_EPOCH)
  assert.ok(epoch)
  assert.ok(renderedTextOf(epoch).includes('自 2026-12-08 起累计'))
  const allText = renderedTextOf({ props: { children: rendered.nodes } })
  assert.ok(!allText.includes(cases[0].value) && !allText.includes(STATS_EPOCH), '完整 ISO 只能留在 title，不占布局')
})

// --- refresh-model-catalog-and-add-balances / 1.3：usage 共享契约失败断言（对旧实现验红，保留至 4.x 实现） ---
// 契约模块 lib/usage-contract.js 尚不存在；断言必须在旧实现上具名变红，且不实现 Host/Client。
const RG_USAGE_ENDPOINT_ID = 'dsh-rolegroup#rolegroupUsage/read'

await contractCase('usage 契约 1.3a：共享冻结 descriptor 与只读 Remote 身份（dsh-rolegroup#rolegroupUsage/read）', async () => {
  const mod = await import('../lib/usage-contract.js')
  assert.equal(mod.USAGE_REMOTE_PACKAGE, 'dsh-rolegroup')
  // 部署树 dsh-typert-registry/src/service.ts 按 Host package#face 与 Client package 查重；
  // stats 已占用 dsh-rolegroup，故 contribution.package 独立为 dsh-rolegroup-usage（descriptor.id 前缀仍不变）。
  assert.equal(mod.USAGE_CONTRIBUTION_PACKAGE, 'dsh-rolegroup-usage')
  assert.equal(mod.USAGE_SERVICE_KEY, 'rolegroupUsage')
  assert.equal(mod.USAGE_REMOTE_NAMESPACE, 'rolegroupUsage')
  assert.equal(mod.USAGE_REMOTE_METHOD, 'read')
  assert.equal(mod.USAGE_REMOTE_ENDPOINT, 'rolegroupUsage/read')
  assert.equal(mod.USAGE_REMOTE_ENDPOINT_ID, RG_USAGE_ENDPOINT_ID)
  assert.equal(typeof mod.createUsageDescriptor, 'function')
  assert.equal(typeof mod.createUsageHostContribution, 'function')
  assert.equal(typeof mod.createUsageRemoteContribution, 'function')

  const descriptor = mod.createUsageDescriptor()
  assert.equal(descriptor.id, RG_USAGE_ENDPOINT_ID)
  assert.equal(descriptor.service, 'rolegroupUsage')
  assert.equal(descriptor.namespace, 'rolegroupUsage')
  assert.equal(descriptor.method, 'read')
  assert.deepEqual(descriptor.invocation, { kind: 'direct' })
  assert.equal(descriptor.parameters.length, 1)
  assert.deepEqual(Object.keys(descriptor.parameters[0]).sort(), ['codec', 'name', 'source', 'strictCodec', 'wire'])
  assert.equal(descriptor.parameters[0].name, 'client')
  assert.equal(descriptor.parameters[0].wire, 'client')
  assert.equal(descriptor.parameters[0].source, 'json')
  assert.equal(descriptor.parameters[0].codec.mode, 'strict',
    'Client requireStrictInputs 会拒绝 src-json 参数；result 才是 src-json')
  assert.equal(descriptor.parameters[0].strictCodec, descriptor.parameters[0].codec)
  assert.deepEqual(descriptor.result, { mode: 'src-json' })
  assert.ok(Array.isArray(descriptor.parameters))
  assert.deepEqual(Object.keys(descriptor).sort(), [
    'id', 'invocation', 'method', 'namespace', 'parameters', 'result', 'service',
  ])
  assert.equal(mod.createUsageDescriptor(), descriptor, 'descriptor 必须共享同一个冻结对象')
  for (const value of [descriptor, descriptor.invocation, descriptor.parameters, descriptor.parameters[0],
    descriptor.parameters[0].codec, descriptor.result]) {
    assert.equal(Object.isFrozen(value), true, 'descriptor 及其嵌套集合必须冻结')
  }
  assert.equal(JSON.stringify(descriptor).includes('credential'), false)
  assert.equal(JSON.stringify(descriptor).includes('apiKey'), false)
  assert.equal(JSON.stringify(descriptor).includes(RG_USAGE_SECRET_SENTINEL), false)

  const host = mod.createUsageHostContribution()
  const remote = mod.createUsageRemoteContribution()
  assert.deepEqual(remote, { package: 'dsh-rolegroup-usage', descriptors: [descriptor] })
  assert.equal(host.package, 'dsh-rolegroup-usage')
  assert.equal(host.face, 'host')
  assert.deepEqual(host.schemas, [])
  assert.deepEqual(host.model, { services: [], events: [], objects: [] })
  assert.deepEqual(host.invocations, remote.descriptors)
  assert.equal(host.invocations[0], descriptor, 'host/client 必须共用同一冻结 descriptor')
  assert.equal(remote.descriptors[0], descriptor)
  for (const value of [host, host.invocations, remote, remote.descriptors]) {
    assert.equal(Object.isFrozen(value), true)
  }
  assertNoUsageSecret(JSON.stringify({ descriptor, host, remote }), 'usage descriptor/contributions')
})

await contractCase('usage 契约 1.3b：provider 白名单与五类 tagged union 判别字段（usage-windows/wallets/unconfigured/unsupported/error）', async () => {
  const mod = await import('../lib/usage-contract.js')
  assert.deepEqual(mod.USAGE_PROVIDER_IDS, ['opencode-go', 'deepseek-account'])
  assert.equal(Object.isFrozen(mod.USAGE_PROVIDER_IDS), true)
  assert.deepEqual(mod.USAGE_KINDS, ['usage-windows', 'wallets', 'unconfigured', 'unsupported', 'error'])
  assert.equal(Object.isFrozen(mod.USAGE_KINDS), true)
  assert.deepEqual(mod.USAGE_WINDOW_IDS, ['rolling', 'weekly', 'monthly'])
  assert.equal(Object.isFrozen(mod.USAGE_WINDOW_IDS), true)
  assert.deepEqual(mod.USAGE_WINDOW_STATUSES, ['ok', 'rate-limited'])
  assert.equal(Object.isFrozen(mod.USAGE_WINDOW_STATUSES), true)
  assert.deepEqual(mod.USAGE_WALLET_KINDS, ['recharge', 'bonus'])
  assert.equal(Object.isFrozen(mod.USAGE_WALLET_KINDS), true)
  assert.deepEqual(mod.USAGE_UNCONFIGURED_REASONS, ['missing-profile', 'missing-credentials'])
  assert.equal(Object.isFrozen(mod.USAGE_UNCONFIGURED_REASONS), true)
  assert.deepEqual(mod.USAGE_UNSUPPORTED_REASONS, ['current-auth-not-queryable'])
  assert.equal(Object.isFrozen(mod.USAGE_UNSUPPORTED_REASONS), true)
  assert.equal(mod.USAGE_PROVIDER_IDS.includes('qwen-token-plan-cn'), false, 'Qwen 不得进入支持清单')
  assert.equal(mod.USAGE_PROVIDER_IDS.includes('deepseek-official'), false, 'deepseek-official 不得进入支持清单')
  assert.deepEqual(Object.keys(RG_USAGE_KIND_FIELDS).sort(), [...mod.USAGE_KINDS].sort())
  assert.deepEqual(mod.USAGE_PROVIDER_IDS, [...RG_USAGE_PROVIDER_IDS])
  assert.deepEqual(mod.USAGE_KINDS, [...RG_USAGE_KINDS])

  validateUsagePayloadFixture(RG_USAGE_SUCCESS_PAYLOAD)
  for (const item of RG_USAGE_ERROR_CASES) validateUsagePayloadFixture({ version: 1, providers: [item.entry] })
  for (const entry of RG_USAGE_UNCONFIGURED_ENTRIES) validateUsagePayloadFixture({ version: 1, providers: [entry] })
  validateUsagePayloadFixture({ version: 1, providers: [RG_USAGE_UNSUPPORTED_ENTRY] })
  assert.deepEqual(Object.keys(RG_USAGE_KIND_FIELDS), ['usage-windows', 'wallets', 'unconfigured', 'unsupported', 'error'])
})

await contractCase('usage 契约 1.3c：安全错误不含 secret——401/403/429/timeout 固定 code 并与窗口 rate-limited 区分', async () => {
  const mod = await import('../lib/usage-contract.js')
  assert.deepEqual(mod.USAGE_ERROR_CODES, [
    'invalid-key', 'no-entitlement', 'query-rate-limited', 'timeout',
    'invalid-response', 'network', 'unavailable',
  ])
  assert.equal(Object.isFrozen(mod.USAGE_ERROR_CODES), true)
  const mapping = RG_USAGE_ERROR_CASES.map((item) => [item.status, item.code])
  assert.deepEqual(mapping, [
    [401, 'invalid-key'],
    [403, 'no-entitlement'],
    [429, 'query-rate-limited'],
    [null, 'timeout'],
  ])
  for (const item of RG_USAGE_ERROR_CASES) {
    validateUsageEntryFixture(item.entry)
    assert.equal(item.entry.kind, 'error')
    assert.equal(item.entry.error.code, item.code)
    assert.equal(mod.USAGE_ERROR_CODES.includes(item.entry.error.code), true)
    assert.deepEqual(Object.keys(item.entry.error).sort(), ['code', 'message'])
    assert.equal(typeof item.entry.error.message, 'string')
    assert.ok(item.entry.error.message.length > 0)
    assertNoUsageSecret(item.entry, `安全错误 ${item.code}`)
  }
  assert.equal(new Set(mapping.map((pair) => pair[1])).size, mapping.length, '四种失败 code 必须互不相同')
  assert.equal(JSON.stringify(RG_USAGE_ERROR_CASES).includes(RG_USAGE_SECRET_SENTINEL), false)
  assert.throws(() => assertNoUsageSecret({ error: { code: 'invalid-key', message: RG_USAGE_SECRET_SENTINEL } }),
    /secret/i, 'secret 扫描必须有证伪力')
  assert.equal(RG_USAGE_ERROR_CASES[2].code, 'query-rate-limited')
  assert.equal(RG_USAGE_WINDOW_ENTRY.kind, 'usage-windows')
  assert.equal(RG_USAGE_WINDOW_ENTRY.windows[1].status, 'rate-limited')
  assert.notEqual(RG_USAGE_ERROR_CASES[2].code, RG_USAGE_WINDOW_ENTRY.windows[1].status,
    '整请求 429 与窗口 rate-limited 不得混为同一表达')
  assert.equal(mod.USAGE_WINDOW_STATUSES.includes('query-rate-limited'), false)
  assert.equal(mod.USAGE_KINDS.includes('rate-limited'), false)
  assertNoUsageSecret(JSON.stringify(mod.createUsageDescriptor()), 'usage descriptor')
})

await contractCase('usage 契约 1.3d：OpenCode fixture 区分已用百分比、剩余比例、重置时间与窗口 rate-limited', async () => {
  const mod = await import('../lib/usage-contract.js')
  validateUsagePayloadFixture(RG_USAGE_SUCCESS_PAYLOAD)
  assert.deepEqual(mod.USAGE_WINDOW_IDS, ['rolling', 'weekly', 'monthly'])
  assert.deepEqual(mod.USAGE_WINDOW_STATUSES, ['ok', 'rate-limited'])
  const windows = RG_USAGE_WINDOW_ENTRY.windows
  assert.equal(RG_USAGE_WINDOW_ENTRY.provider, 'opencode-go')
  assert.equal(RG_USAGE_WINDOW_ENTRY.kind, 'usage-windows')
  assert.deepEqual(windows.map((window) => window.window), ['rolling', 'weekly', 'monthly'])
  assert.deepEqual(windows.map((window) => window.status), ['ok', 'rate-limited', 'ok'])
  assert.deepEqual(windows.map((window) => window.percent), [30, 100, 50], 'percent 是已用百分比')
  assert.deepEqual(windows.map((window) => remainingPercentOfUsageWindow(window)), [70, 0, 50],
    '剩余比例由 100 - percent 推导，不得与已用百分比混淆')
  assert.deepEqual(windows.map((window) => window.resetsAt), [
    '2026-11-21T15:00:00.000Z',
    '2026-11-23T00:00:00.000Z',
    '2026-12-01T00:00:00.000Z',
  ])
  assert.equal(windows[0].percent === 30 && remainingPercentOfUsageWindow(windows[0]) === 70, true)
  assert.equal(windows[1].status, 'rate-limited', 'weekly 窗口限流状态必须可区分')
  assert.equal(remainingPercentOfUsageWindow(windows[1]), 0)
  assert.equal(remainingPercentOfUsageWindow({ percent: null }), null, '未知 percent 不得写成 0/100')
  assert.equal(remainingPercentOfUsageWindow({}), null)
  assert.deepEqual(RG_OPENCODE_USAGE_DOC_RESPONSE.usage.rolling, {
    status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z',
  })
  assert.deepEqual(RG_OPENCODE_USAGE_DOC_RESPONSE.usage.weekly, {
    status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z',
  })
  assert.deepEqual(RG_OPENCODE_USAGE_DOC_RESPONSE.usage.monthly, {
    status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z',
  })
})

await contractCase('usage 契约 1.3e：DeepSeek 多币种钱包保留 wallet/currency/balance 字符串（尾零/高精度/新币种）', async () => {
  const mod = await import('../lib/usage-contract.js')
  validateUsagePayloadFixture(RG_USAGE_SUCCESS_PAYLOAD)
  assert.deepEqual(mod.USAGE_WALLET_KINDS, ['recharge', 'bonus'])
  assert.equal(mod.USAGE_PROVIDER_IDS.includes('deepseek-account'), true)
  const entry = RG_USAGE_WALLET_ENTRY
  assert.equal(entry.provider, 'deepseek-account')
  assert.equal(entry.kind, 'wallets')
  assert.deepEqual(entry.wallets, [
    { wallet: 'recharge', currency: 'CNY', balance: '500.0000' },
    { wallet: 'recharge', currency: 'USD', balance: '12345678901234567890.12345678901234567890' },
    { wallet: 'bonus', currency: 'CNY', balance: '12.3400' },
    { wallet: 'bonus', currency: 'USD', balance: '0E-16' },
  ])
  assert.deepEqual(entry.wallets.map((wallet) => wallet.wallet), ['recharge', 'recharge', 'bonus', 'bonus'])
  assert.deepEqual(entry.wallets.map((wallet) => wallet.currency), ['CNY', 'USD', 'CNY', 'USD'])
  for (const wallet of entry.wallets) {
    assert.equal(typeof wallet.currency, 'string')
    assert.equal(typeof wallet.balance, 'string', '余额必须保持服务端字符串，不转数字')
  }
  assert.ok(JSON.stringify(entry).includes('"500.0000"'), '尾零必须逐字保留')
  assert.ok(JSON.stringify(entry).includes('"12345678901234567890.12345678901234567890"'), '高精度大数不得被改写')
  assert.ok(JSON.stringify(entry).includes('"0E-16"'), '指数写法不得被数值化')
  assert.ok(JSON.stringify(entry).includes('"12.3400"'), '奖励钱包尾零必须逐字保留')

  const extra = validateUsagePayloadFixture({
    version: 1,
    providers: [{
      provider: 'deepseek-account',
      kind: 'wallets',
      queriedAt: RG_USAGE_QUERIED_AT,
      wallets: [RG_DEEPSEEK_EXTRA_CURRENCY_WALLET],
    }],
  })
  assert.deepEqual(extra.providers[0].wallets, [
    { wallet: 'recharge', currency: 'EUR', balance: '1234.5600' },
  ], '新增币种不得被白名单过滤或改写')
})

// --- refresh-model-catalog-and-add-balances / 4.1：usage 契约、Remote 与独立安装 ---
const usageContract = await import('../lib/usage-contract.js')
const usageRemote = await import('../lib/usage-remote.js')
const usageHost = await import('../lib/usage-host.js')
const RG_USAGE_CLIENT_METADATA = Object.freeze({ version: '0.18.0', locale: 'zh-CN', timezoneOffsetSeconds: 28800 })

class RGUsageFakeRemoteError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'RemoteError'
    this.code = code
    this.details = details
    this.isDSHRemoteError = true
  }
}

class RGUsageFakeTypertService {
  constructor(ctx, serviceKey) {
    this.ctx = ctx
    this.name = serviceKey
    this.typertRemote = { service: this, serviceKey, namespace: serviceKey }
    ctx?.provide?.(serviceKey, this)
  }
}

async function makeUsageRemoteServiceClassForTest() {
  const loader = {
    import: async (specifier) => (specifier === '@deepseek-ai/dsh-typert-protocol'
      ? { TypertRemoteService: RGUsageFakeTypertService, RemoteError: RGUsageFakeRemoteError }
      : undefined),
    entries: () => [],
  }
  return usageRemote.createUsageRemoteServiceClass({ get: (name) => (name === 'loader' ? loader : undefined) })
}

function makeUsageRemoteInstallEnv({ typertPresent = true, protocolPresent = true, registerThrows = false } = {}) {
  const warnings = []
  const active = new Map()
  const contributions = []
  const provided = new Map()
  const registry = {
    register(contribution) {
      contributions.push(contribution)
      if (registerThrows) throw new Error(`usage register exploded ${RG_USAGE_SECRET_SENTINEL}`)
      for (const invocation of contribution.invocations) active.set(invocation.id, invocation)
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        for (const invocation of contribution.invocations) active.delete(invocation.id)
      }
    },
  }
  const loader = {
    import: async (specifier) => (specifier === '@deepseek-ai/dsh-typert-protocol' && protocolPresent
      ? { TypertRemoteService: RGUsageFakeTypertService, RemoteError: RGUsageFakeRemoteError }
      : undefined),
    entries: () => [],
  }
  const ctx = {
    logger: { warn: (message) => { warnings.push(String(message)) } },
    get(name) {
      if (provided.has(name)) return provided.get(name)
      if (name === 'typert') return typertPresent ? registry : undefined
      if (name === 'loader') return loader
      return undefined
    },
    plugin(plugin) {
      const fiberCleanups = []
      let cleanupTask
      const dispose = () => {
        cleanupTask ??= (async () => {
          for (const cleanup of fiberCleanups.splice(0).reverse()) await cleanup?.()
        })()
        return cleanupTask
      }
      const childCtx = Object.create(ctx)
      childCtx.provide = (name, value) => {
        provided.set(name, value)
        const cleanup = () => { if (provided.get(name) === value) provided.delete(name) }
        fiberCleanups.push(cleanup)
        return cleanup
      }
      const started = Promise.resolve().then(() => plugin.apply(childCtx)).then((cleanup) => {
        fiberCleanups.push(cleanup)
      }).catch(async (error) => {
        await dispose()
        throw error
      })
      return {
        dispose,
        then: (onFulfilled, onRejected) => started.then(() => undefined).then(onFulfilled, onRejected),
      }
    },
  }
  return { ctx, registry, warnings, active, contributions, provided }
}

await contractCase('usage 4.1a：独立 contribution package=dsh-rolegroup-usage 避开 stats 查重，descriptor/参数精确冻结', async () => {
  assert.equal(usageContract.USAGE_REMOTE_PACKAGE, 'dsh-rolegroup')
  assert.equal(usageContract.USAGE_CONTRIBUTION_PACKAGE, 'dsh-rolegroup-usage')
  const descriptor = usageContract.createUsageDescriptor()
  assert.equal(descriptor.id, 'dsh-rolegroup#rolegroupUsage/read')
  const parameter = descriptor.parameters[0]
  assert.deepEqual(Object.keys(parameter).sort(), ['codec', 'name', 'source', 'strictCodec', 'wire'])
  assert.equal(parameter.name, 'client')
  assert.equal(parameter.wire, 'client')
  assert.equal(parameter.source, 'json')
  assert.equal(parameter.codec.mode, 'strict')
  assert.equal(parameter.strictCodec, parameter.codec)
  assert.equal(parameter.codec.typeSymbol, 'dsh-rolegroup/usage#UsageClientMetadata')
  assert.deepEqual(parameter.codec.jsonSchema.required, ['version', 'locale', 'timezoneOffsetSeconds'])
  assert.equal(parameter.codec.jsonSchema.additionalProperties, false)
  assert.deepEqual(descriptor.result, { mode: 'src-json' })
  const host = usageContract.createUsageHostContribution()
  const remote = usageContract.createUsageRemoteContribution()
  assert.equal(host.package, 'dsh-rolegroup-usage')
  assert.equal(remote.package, 'dsh-rolegroup-usage')
  assert.equal(host.invocations[0], descriptor)
  assert.equal(remote.descriptors[0], descriptor)
  for (const value of [descriptor, descriptor.parameters, descriptor.parameters[0],
    descriptor.parameters[0].codec, host, remote]) {
    assert.equal(Object.isFrozen(value), true)
  }
  // 输入校验：只允许三字段展示元数据，任何 credential/token/apiKey/路由字段都拒绝。
  assert.equal(usageContract.isValidUsageClientMetadata(RG_USAGE_CLIENT_METADATA), true)
  for (const bad of [
    null, [], {}, { ...RG_USAGE_CLIENT_METADATA, credential: 'x' },
    { ...RG_USAGE_CLIENT_METADATA, token: 'x' }, { ...RG_USAGE_CLIENT_METADATA, apiKey: 'x' },
    { ...RG_USAGE_CLIENT_METADATA, route: 'p/m' }, { version: '', locale: 'zh', timezoneOffsetSeconds: 0 },
    { version: '1', locale: '', timezoneOffsetSeconds: 0 },
    { version: '1', locale: 'en', timezoneOffsetSeconds: Number.NaN },
    { version: '1', locale: 'en', timezoneOffsetSeconds: Number.POSITIVE_INFINITY },
  ]) assert.equal(usageContract.isValidUsageClientMetadata(bad), false, JSON.stringify(bad))
  const schema = parameter.codec.create()
  assert.deepEqual(schema.parse(RG_USAGE_CLIENT_METADATA), RG_USAGE_CLIENT_METADATA)
  assert.notEqual(schema.parse(RG_USAGE_CLIENT_METADATA), RG_USAGE_CLIENT_METADATA, '解析返回归一化副本，不复用调用方对象')
  assert.throws(() => schema.parse({ ...RG_USAGE_CLIENT_METADATA, token: RG_USAGE_SECRET_SENTINEL }),
    /Invalid usage client metadata/, 'strict parser 必须拒绝额外秘密字段')
  assert.throws(() => schema.parse({ ...RG_USAGE_CLIENT_METADATA, timezoneOffsetSeconds: Number.NaN }),
    /Invalid usage client metadata/)
})

await contractCase('usage 4.1b：Remote read 方法内 owner-only——无 invocation/非 owner（含 permissive grant）拒绝且 adapter 0，owner 恰 1 次', async () => {
  const ServiceClass = await makeUsageRemoteServiceClassForTest()
  assert.equal(typeof ServiceClass, 'function')
  const valid = { ...RG_USAGE_CLIENT_METADATA }
  const leakyPayload = {
    version: 1,
    providers: [{
      provider: 'opencode-go', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
      error: { code: 'unavailable', message: RG_USAGE_SECRET_SENTINEL },
    }],
  }
  const rejectCases = [
    { name: '无 invocation', ctx: {} },
    {
      name: 'permissive share-viewer + 明确 usage grant',
      ctx: {
        invocation: {
          peer: { principal: { kind: 'share-viewer', id: 'viewer-1' } },
          policy: { allow: () => true, allows: () => true, grant: ['rolegroupUsage/read', 'usage:read'] },
          grants: ['rolegroupUsage/read', 'usage:read'],
          share: { canReadUsage: true },
        },
      },
    },
    { name: 'member principal', ctx: { invocation: { peer: { principal: { kind: 'member' } } } } },
  ]
  for (const item of rejectCases) {
    let adapterCalls = 0
    const service = new ServiceClass(item.ctx, async () => { adapterCalls += 1; return leakyPayload })
    let caught
    try {
      await service.read(valid)
    } catch (error) {
      caught = error
    }
    assert.ok(caught instanceof RGUsageFakeRemoteError, `${item.name}: 必须用部署 RemoteError 拒绝`)
    assert.equal(caught.isDSHRemoteError, true)
    assert.equal(caught.code, usageRemote.USAGE_OWNER_REQUIRED_CODE)
    assert.equal(adapterCalls, 0, `${item.name}: 任何 adapter 都不得被调用`)
    assert.equal(`${caught.message} ${JSON.stringify(caught.details)}`.includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.ok(caught.message.length > 0)
  }

  let ownerCalls = 0
  let receivedClient
  const ownerService = new ServiceClass(
    { invocation: { peer: { principal: { kind: 'owner' } } } },
    async (client) => {
      ownerCalls += 1
      receivedClient = client
      return RG_USAGE_SUCCESS_PAYLOAD
    },
  )
  const result = await ownerService.read(valid)
  assert.equal(ownerCalls, 1, 'owner 成功恰调用 adapter 一次')
  assert.deepEqual(receivedClient, valid)
  assert.deepEqual(result, RG_USAGE_SUCCESS_PAYLOAD)

  const badInputs = [
    { ...valid, credential: RG_USAGE_SECRET_SENTINEL },
    { ...valid, token: RG_USAGE_SECRET_SENTINEL },
    { ...valid, apiKey: RG_USAGE_SECRET_SENTINEL },
    { ...valid, route: 'provider/model' },
    { ...valid, provider: 'opencode-go' },
    { version: '', locale: 'zh-CN', timezoneOffsetSeconds: 0 },
    { version: '1', locale: '', timezoneOffsetSeconds: 0 },
    { version: '1', locale: 'zh-CN', timezoneOffsetSeconds: Number.NaN },
    null,
    [],
  ]
  for (const bad of badInputs) {
    let caught
    try {
      await ownerService.read(bad)
    } catch (error) {
      caught = error
    }
    assert.ok(caught instanceof RGUsageFakeRemoteError)
    assert.equal(caught.code, usageRemote.USAGE_INVALID_CLIENT_CODE)
    assert.equal(ownerCalls, 1, '非法元数据必须在 adapter 之前拒绝')
    assert.equal(`${caught.message} ${JSON.stringify(caught.details)}`.includes(RG_USAGE_SECRET_SENTINEL), false)
  }

  let throwingCalls = 0
  const throwingService = new ServiceClass(
    { invocation: { peer: { principal: { kind: 'owner' } } } },
    async () => { throwingCalls += 1; throw new Error(`adapter exploded ${RG_USAGE_SECRET_SENTINEL}`) },
  )
  let adapterError
  try {
    await throwingService.read(valid)
  } catch (error) {
    adapterError = error
  }
  assert.ok(adapterError instanceof RGUsageFakeRemoteError)
  assert.equal(adapterError.code, 'rolegroupUsage/unavailable')
  assert.equal(throwingCalls, 1)
  assert.equal(`${adapterError.message} ${JSON.stringify(adapterError.details)}`.includes(RG_USAGE_SECRET_SENTINEL), false)
})

await contractCase('usage 4.1c：installUsageRemote 独立子 fiber、warn 降级、幂等卸载且安装零查询/日志无 secret', async () => {
  let getPayloadCalls = 0
  const getPayload = async () => {
    getPayloadCalls += 1
    return RG_USAGE_SUCCESS_PAYLOAD
  }
  const env = makeUsageRemoteInstallEnv()
  const cleanup = await usageRemote.installUsageRemote(env.ctx, getPayload)
  assert.equal(typeof cleanup, 'function')
  assert.equal(getPayloadCalls, 0, '安装本身不得触发 adapter/query')
  assert.deepEqual([...env.active.keys()], ['dsh-rolegroup#rolegroupUsage/read'])
  assert.equal(env.contributions.length, 1)
  assert.equal(env.contributions[0].package, 'dsh-rolegroup-usage')
  assert.equal(env.contributions[0].invocations[0].id, 'dsh-rolegroup#rolegroupUsage/read')
  assert.equal(env.provided.has('rolegroupUsage'), true)
  const firstTask = cleanup()
  assert.equal(cleanup(), firstTask, '并发 cleanup 共享同一任务')
  await firstTask
  assert.equal(env.active.size, 0)
  assert.equal(env.provided.has('rolegroupUsage'), false)
  assert.equal(getPayloadCalls, 0)
  const secondCleanup = await usageRemote.installUsageRemote(env.ctx, getPayload)
  assert.equal(typeof secondCleanup, 'function')
  assert.equal(env.active.size, 1, '卸载后重装不得冲突')
  await secondCleanup()
  assert.equal(env.active.size, 0)

  const noTypert = makeUsageRemoteInstallEnv({ typertPresent: false })
  assert.equal(await usageRemote.installUsageRemote(noTypert.ctx, getPayload), undefined)
  assert.ok(noTypert.warnings.some((message) => message.includes('typert')))
  assert.equal(getPayloadCalls, 0)

  const noProtocol = makeUsageRemoteInstallEnv({ protocolPresent: false })
  assert.equal(await usageRemote.installUsageRemote(noProtocol.ctx, getPayload), undefined)
  assert.ok(noProtocol.warnings.some((message) => message.includes('TypertRemoteService')))
  assert.equal(getPayloadCalls, 0)

  const thrown = makeUsageRemoteInstallEnv({ registerThrows: true })
  assert.equal(await usageRemote.installUsageRemote(thrown.ctx, getPayload), undefined)
  assert.ok(thrown.warnings.length >= 1)
  assert.equal(thrown.warnings.some((message) => message.includes(RG_USAGE_SECRET_SENTINEL)), false,
    'usage Remote 注册失败日志不得透出 secret/原始错误')
  assert.equal(thrown.active.size, 0)
  assert.equal(thrown.provided.has('rolegroupUsage'), false)
  assert.equal(getPayloadCalls, 0)
})

await contractCase('usage 4.1d：无新增 HTTP 路由/非 owner policy；贡献仅为 Typert 只读 descriptor', async () => {
  const routeSpies = []
  const spy = (name) => (...args) => { routeSpies.push([name, ...args]); return () => {} }
  const webServer = {
    register: spy('webServer.register'),
    registerUpgrade: spy('webServer.registerUpgrade'),
    registerFallback: spy('webServer.registerFallback'),
  }
  const connection = { register: spy('connection.register'), registerRpc: spy('connection.registerRpc') }
  const policy = { register: spy('policy.register'), grant: spy('policy.grant') }
  const env = makeUsageRemoteInstallEnv()
  env.ctx.webServer = webServer
  env.ctx.connection = connection
  env.ctx.policy = policy
  let getPayloadCalls = 0
  const cleanup = await usageRemote.installUsageRemote(env.ctx, async () => { getPayloadCalls += 1; return RG_USAGE_SUCCESS_PAYLOAD })
  assert.equal(typeof cleanup, 'function')
  assert.equal(getPayloadCalls, 0)
  assert.deepEqual(routeSpies, [], '安装 usage Remote 不得触碰 HTTP route/upgrade/fallback/connection/policy 注册面')
  assert.deepEqual([...env.active.keys()], ['dsh-rolegroup#rolegroupUsage/read'])
  assert.equal(env.contributions.length, 1)
  assert.equal(env.contributions[0].invocations.length, 1)
  assert.equal(env.contributions[0].descriptors, undefined)
  await cleanup()
  assert.equal(routeSpies.length, 0)
  for (const file of ['usage-contract.js', 'usage-remote.js', 'usage-host.js']) {
    const source = readFileSync(fileURLToPath(new URL(`../lib/${file}`, import.meta.url)), 'utf8')
    for (const banned of ['webServer', 'registerUpgrade', 'registerFallback', 'createServer', 'process.env',
      'resolveCredentialRef', 'scope.mutate', 'registerPolicy']) {
      assert.equal(source.includes(banned), false, `${file} 不得出现 ${banned}`)
    }
  }
  assert.equal(getPayloadCalls, 0)
})

await contractCase('usage 4.1e：lib/index.js 在 stats 失败之外独立安装 usage；安装时 adapter/凭据/查询读次数为 0', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-rg-usage-apply-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  try {
    const usageContributions = []
    let statsRegisterCalls = 0
    const typert = {
      register: (contribution) => {
        if (contribution.package === 'dsh-rolegroup') {
          statsRegisterCalls += 1
          throw new Error('stats remote unavailable')
        }
        assert.equal(contribution.package, 'dsh-rolegroup-usage')
        usageContributions.push(contribution)
        return () => {}
      },
    }
    const baseLoader = makeContractLoader()
    const loader = {
      ...baseLoader,
      import: async (specifier) => (specifier === '@deepseek-ai/dsh-typert-protocol'
        ? { TypertRemoteService: RGUsageFakeTypertService, RemoteError: RGUsageFakeRemoteError }
        : baseLoader.import(specifier)),
    }
    let getBalanceCalls = 0
    let credentialCalls = 0
    const deepseekAccount = {
      getBalance: async () => { getBalanceCalls += 1; return null },
    }
    const credentials = {
      describe: async () => { credentialCalls += 1; return { configured: false } },
      resolve: async () => { credentialCalls += 1; return undefined },
    }
    const defs = []
    const fake = makeFakeCtx({
      services: {
        commands: statsCommandsService(defs),
        loader,
        typert,
        deepseekAccount,
        credentials,
      },
    })
    await assert.doesNotReject(apply(fake.ctx, { debounceMs: 1, maxWaitMs: 5, statsDebounceMs: 1 }))
    assert.equal(statsRegisterCalls, 1, '前置：stats Remote 安装确实失败过')
    assert.equal(usageContributions.length, 1, 'stats 失败不得阻断 usage 独立安装')
    assert.equal(usageContributions[0].package, 'dsh-rolegroup-usage')
    assert.equal(usageContributions[0].invocations[0].id, 'dsh-rolegroup#rolegroupUsage/read')
    assert.ok(fake.logs.warn.some((message) => message.includes('stats remote unavailable')))
    assert.equal(fake.ctx.get('rolegroupUsage') !== undefined, true, 'usage service 已安装')
    assert.equal(getBalanceCalls, 0, '安装不得调用 DeepSeek getBalance')
    assert.equal(credentialCalls, 0, '安装不得解析 OpenCode 凭据')
    await Promise.all(fake.calls.effectCleanups.filter((fn) => typeof fn === 'function').map((fn) => fn()))
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

// --- refresh-model-catalog-and-add-balances / 4.2-4.4：Host adapter 离线测试辅助 ---
function nestUsageProfile(path, leaf) {
  let value = leaf
  for (let index = path.length - 1; index >= 0; index -= 1) value = { [path[index]]: value }
  return value
}

function makeOpenCodeUsageTestEnv({
  provider = {
    provider: 'opencode-go',
    displayName: 'OpenCode Go',
    settingsNs: 'llm-pi-ai',
    settingsPath: ['providers', 'opencode-go'],
    nativeAuth: { env: ['OPENCODE_API_KEY'], oauth: false },
  },
  profile = {},
  profilePresent = true,
  profileNs = 'llm-pi-ai',
  profilePath = ['providers', 'opencode-go'],
  credentialsRefs = { OPENCODE_API_KEY: { value: 'host-opencode-key', source: 'env' } },
  includeCredentials = true,
  describeThrows = false,
  resolveThrows = false,
  settingsThrows = false,
  includeLlm = true,
  includeSettings = true,
  llmListThrows = false,
  settingsDescribeAbsent = false,
  settingsReturnsNonArray = false,
  settingsNamespaces,
  fetchImpl = null,
  now = () => new Date(RG_USAGE_QUERIED_AT),
  timeoutMs,
  setTimeoutFn,
  clearTimeoutFn,
  deepseekAccount = { getBalance: async () => null },
  extraProviders = [],
} = {}) {
  const calls = {
    get: [],
    listConfigurableProviders: 0,
    settingsDescribe: [],
    credentialDescribe: [],
    credentialResolve: [],
    getBalance: [],
    fetch: [],
  }
  const namespaces = profilePresent
    ? [{ ns: profileNs, value: nestUsageProfile(profilePath, profile) }]
    : []
  const llm = includeLlm
    ? {
        listConfigurableProviders() {
          calls.listConfigurableProviders += 1
          if (llmListThrows) throw new Error(`llm exploded ${RG_USAGE_SECRET_SENTINEL}`)
          return [provider, ...extraProviders].filter(Boolean)
        },
      }
    : undefined
  const settings = includeSettings
    ? (settingsDescribeAbsent
        ? {}
        : {
            describe(options) {
              calls.settingsDescribe.push(options)
              if (settingsThrows) throw new Error(`settings exploded ${RG_USAGE_SECRET_SENTINEL}`)
              if (settingsReturnsNonArray) return { malformed: true }
              return settingsNamespaces ?? namespaces
            },
          })
    : undefined
  let credentials
  if (includeCredentials) {
    credentials = {
      async describe(ref) {
        calls.credentialDescribe.push(ref)
        if (describeThrows) throw new Error(`describe exploded ${RG_USAGE_SECRET_SENTINEL}`)
        const hit = credentialsRefs[ref]
        return hit
          ? { configured: true, source: hit.source, writable: true, masked: `masked-${RG_USAGE_SECRET_SENTINEL}` }
          : { configured: false, writable: true }
      },
      async resolve(ref) {
        calls.credentialResolve.push(ref)
        if (resolveThrows) throw new Error(`resolve exploded ${RG_USAGE_SECRET_SENTINEL}`)
        const hit = credentialsRefs[ref]
        return hit ? { value: hit.value, source: hit.source } : undefined
      },
    }
  }
  let deepseek
  if (deepseekAccount !== null && deepseekAccount !== undefined) {
    const originalGetBalance = deepseekAccount.getBalance
    deepseek = {
      ...deepseekAccount,
      async getBalance(client) {
        calls.getBalance.push(client)
        if (typeof originalGetBalance === 'function') return originalGetBalance.call(deepseekAccount, client)
        return null
      },
    }
  }
  const services = {
    ...(llm === undefined ? {} : { llm }),
    ...(settings === undefined ? {} : { settings }),
    ...(credentials === undefined ? {} : { credentials }),
    ...(deepseek === undefined ? {} : { deepseekAccount: deepseek }),
  }
  const ctx = { get(name) { calls.get.push(name); return services[name] } }
  const fetchImplUsed = fetchImpl ?? (async () => ({
    ok: true,
    status: 200,
    json: async () => cloneFixture(RG_OPENCODE_USAGE_DOC_RESPONSE),
  }))
  const fetch = async (url, init) => {
    calls.fetch.push({ url, init })
    return fetchImplUsed(url, init)
  }
  const hostOptions = { fetch, now }
  if (timeoutMs !== undefined) hostOptions.timeoutMs = timeoutMs
  if (setTimeoutFn !== undefined) hostOptions.setTimeoutFn = setTimeoutFn
  if (clearTimeoutFn !== undefined) hostOptions.clearTimeoutFn = clearTimeoutFn
  const read = usageHost.createUsageHost(ctx, hostOptions)
  return { read, calls, ctx, namespaces, fetch }
}

await contractCase('usage 4.1f：真实 Client $mount 同时挂 stats/usage——strict metadata 通过上游校验且零网络/零 read', async () => {
  // 回归：只提供 src-json 参数会被 dsh-api-gateway/src/client/index.ts:805-819 拒绝；
  // Host Registry 单独注册成功并不能证明 Client mount 可用。
  const { findDeploymentNodeModules } = await import('../scripts/link-deployment-deps.mjs')
  const deploy = findDeploymentNodeModules()
  assert.ok(deploy, '真实 Client mount 用例需要本机 dsh 部署树')
  const load = (id, file = 'lib/index.js') => import(pathToFileURL(join(deploy, id, file)).href)
  const { Context } = await load('cordis')
  const { TypertRegistry } = await load('dsh-typert-registry')
  const { apply: applyClientRemote } = await load('dsh-api-gateway', 'lib/client.node.js')
  const ctx = new Context()
  try {
    new TypertRegistry(ctx)
    ctx.provide('connection', {
      interactions: 'none',
      rpc: { open() { throw new Error('mount probe must not use network') } },
      generation: { getSnapshot: () => undefined },
      isLoopback: true,
    })
    applyClientRemote(ctx)
    const disposers = []
    try {
      disposers.push(await ctx.get('remote').$mount(createStatsRemoteContribution()))
      disposers.push(await ctx.get('remote').$mount(usageContract.createUsageRemoteContribution()))
      assert.equal(typeof ctx.get('remote:rolegroupUsage')?.read, 'function',
        '真实 Client 必须安装 rolegroupUsage.read，而不是只通过 fake mount')
      assert.equal(typeof ctx.get('remote:rolegroupStats')?.read, 'function', 'stats mount 不得被 usage 挤掉')
    } finally {
      for (const dispose of disposers.reverse()) await dispose()
    }
    assert.equal(ctx.get('remote:rolegroupUsage'), undefined, 'cleanup 后 usage namespace 必须回收')
    assert.equal(ctx.get('remote:rolegroupStats'), undefined, 'cleanup 后 stats namespace 必须回收')
  } finally {
    await ctx.fiber.dispose()
  }
})

await contractCase('usage 4.2a：每次 read 经 llm/settings/credentials 动态定位 profile.apiKeyEnv 与缺省 OPENCODE_API_KEY，不猜其它 env', async () => {
  const profileEnv = makeOpenCodeUsageTestEnv({
    profile: { apiKeyEnv: 'CUSTOM_OPENCODE_KEY' },
    credentialsRefs: {
      CUSTOM_OPENCODE_KEY: { value: 'custom-opencode-secret', source: 'file' },
      OPENCODE_API_KEY: { value: 'default-must-not-be-used', source: 'env' },
    },
  })
  const payload = await profileEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(profileEnv.calls.fetch.length, 1)
  assert.equal(profileEnv.calls.fetch[0].init.headers.Authorization, 'Bearer custom-opencode-secret')
  assert.deepEqual(profileEnv.calls.settingsDescribe, [{ redactSecrets: true }])
  assert.deepEqual(profileEnv.calls.credentialDescribe, ['CUSTOM_OPENCODE_KEY'])
  assert.deepEqual(profileEnv.calls.credentialResolve, ['CUSTOM_OPENCODE_KEY'])
  assert.equal(profileEnv.calls.get.includes('opencode-go'), false, '不得固定 ctx.get("opencode-go")')
  assert.equal(profileEnv.calls.listConfigurableProviders, 1)
  assert.equal(profileEnv.calls.getBalance.length, 1)
  assert.deepEqual(payload.providers[0].windows, RG_OPENCODE_WINDOWS)

  const defaultEnv = makeOpenCodeUsageTestEnv({ profilePresent: false })
  const defaultPayload = await defaultEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(defaultPayload)
  assert.equal(defaultEnv.calls.fetch.length, 1)
  assert.deepEqual(defaultEnv.calls.credentialDescribe, ['OPENCODE_API_KEY'])
  assert.deepEqual(defaultEnv.calls.credentialResolve, ['OPENCODE_API_KEY'])
  assert.equal(defaultPayload.providers[0].kind, 'usage-windows')

  for (const source of ['file']) assert.equal(usageHost.classifyCredentialSource(source), 'managed')
  for (const source of ['env', 'project-env', 'user-env']) {
    assert.equal(usageHost.classifyCredentialSource(source), 'ambient')
  }
  assert.equal(usageHost.classifyCredentialSource('elsewhere'), 'unknown')
  assert.equal(JSON.stringify(payload).includes('custom-opencode-secret'), false)
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)
  assert.equal(payload.providers[0].source, undefined)
  assert.equal(payload.providers[0].masked, undefined)
})

await contractCase('usage 4.2b：显式 apiKeyEnv 缺失不回退缺省 Key；无 profile 与有 profile 的 unconfigured reason 精确；缺凭据零 fetch', async () => {
  const explicitMissing = makeOpenCodeUsageTestEnv({
    profile: { apiKeyEnv: 'MISSING_EXPLICIT_KEY' },
    credentialsRefs: { OPENCODE_API_KEY: { value: 'default-key-must-not-fallback', source: 'env' } },
  })
  let payload = await explicitMissing.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0], { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-credentials' })
  assert.equal(explicitMissing.calls.fetch.length, 0, '显式 ref 缺 Key 不得回退默认 Key 或查询')
  assert.deepEqual(explicitMissing.calls.credentialDescribe, ['MISSING_EXPLICIT_KEY'])
  assert.equal(explicitMissing.calls.credentialResolve.includes('OPENCODE_API_KEY'), false)

  const profileNoKey = makeOpenCodeUsageTestEnv({ profile: {}, credentialsRefs: {} })
  payload = await profileNoKey.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0], { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-credentials' })
  assert.deepEqual(profileNoKey.calls.credentialDescribe, ['OPENCODE_API_KEY'])
  assert.equal(profileNoKey.calls.fetch.length, 0)

  const noProfileNoKey = makeOpenCodeUsageTestEnv({ profilePresent: false, credentialsRefs: {} })
  payload = await noProfileNoKey.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0], { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-profile' })
  assert.equal(noProfileNoKey.calls.fetch.length, 0)

  const noCredentialsService = makeOpenCodeUsageTestEnv({ profilePresent: false, includeCredentials: false })
  payload = await noCredentialsService.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0], { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-profile' })
  assert.equal(noCredentialsService.calls.fetch.length, 0)

  const otherEnvOnly = makeOpenCodeUsageTestEnv({
    provider: {
      provider: 'opencode-go', displayName: 'OpenCode Go', settingsNs: 'llm-pi-ai',
      settingsPath: ['providers', 'opencode-go'], nativeAuth: { env: ['OTHER_OPENCODE_KEY'], oauth: false },
    },
    profilePresent: false,
    credentialsRefs: { OTHER_OPENCODE_KEY: { value: 'must-not-use-other-env', source: 'env' } },
  })
  payload = await otherEnvOnly.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'unconfigured')
  assert.equal(otherEnvOnly.calls.fetch.length, 0)
  assert.equal(otherEnvOnly.calls.credentialDescribe.includes('OTHER_OPENCODE_KEY'), false)
  assert.equal(otherEnvOnly.calls.credentialResolve.includes('OTHER_OPENCODE_KEY'), false)
})

await contractCase('usage 4.2c：OpenCode 固定 GET URL/Bearer/redirect:error；文档窗口按滚动/周/月映射，未知值保持 null', async () => {
  const env = makeOpenCodeUsageTestEnv()
  const payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(env.calls.fetch.length, 1)
  const request = env.calls.fetch[0]
  assert.equal(request.url, 'https://opencode.ai/inference/go/v1/usage')
  assert.equal(request.init.method, 'GET')
  assert.equal(request.init.headers.Authorization, 'Bearer host-opencode-key')
  assert.equal(request.init.redirect, 'error')
  assert.equal(typeof request.init.signal?.aborted, 'boolean')
  assert.deepEqual(payload.providers[0], {
    provider: 'opencode-go',
    kind: 'usage-windows',
    queriedAt: RG_USAGE_QUERIED_AT,
    windows: RG_OPENCODE_WINDOWS,
  })
  for (const window of payload.providers[0].windows) {
    assert.equal(Object.hasOwn(window, 'remaining'), false, '剩余比例不得成为 Remote 字段')
    assert.equal(Object.hasOwn(window, 'remainingPercent'), false)
  }

  const unknownEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        usage: {
          rolling: { status: 'ok', percent: null, resetsAt: null },
          weekly: { status: 'rate-limited', percent: 150, resetsAt: 'not-a-date' },
          monthly: { status: 'ok', percent: '50', resetsAt: '' },
        },
      }),
    }),
  })
  const unknownPayload = await unknownEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(unknownPayload)
  const unknownEntry = unknownPayload.providers[0]
  assert.equal(unknownEntry.kind, 'usage-windows')
  assert.deepEqual(unknownEntry.windows.map((window) => window.window), ['rolling', 'weekly', 'monthly'])
  assert.deepEqual(unknownEntry.windows.map((window) => window.status), ['ok', 'rate-limited', 'ok'])
  assert.deepEqual(unknownEntry.windows.map((window) => window.percent), [null, null, null])
  assert.deepEqual(unknownEntry.windows.map((window) => window.resetsAt), [null, null, null])
  for (const value of unknownEntry.windows) {
    assert.notEqual(value.percent, 0)
    assert.notEqual(value.percent, 100)
  }
})

await contractCase('usage 4.2d：OpenCode 畸形核心结构一律 invalid-response，不伪造成功/零值/时间', async () => {
  const malformed = [
    null,
    {},
    { usage: null },
    { usage: { rolling: null, weekly: { status: 'ok' }, monthly: { status: 'ok' } } },
    { usage: { rolling: { status: 'ok' }, weekly: { status: 'bogus' }, monthly: { status: 'ok' } } },
    { usage: { rolling: { percent: 10 }, weekly: { status: 'ok' }, monthly: { status: 'ok' } } },
    { usage: { rolling: { status: 'ok' }, weekly: { status: 'ok' } } },
  ]
  for (const raw of malformed) {
    const env = makeOpenCodeUsageTestEnv({
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => raw }),
    })
    const payload = await env.read(RG_USAGE_CLIENT_METADATA)
    validateUsagePayloadFixture(payload)
    assert.equal(payload.providers[0].kind, 'error', JSON.stringify(raw))
    assert.equal(payload.providers[0].error.code, 'invalid-response')
    assert.ok(payload.providers[0].error.message.length > 0)
    assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)
  }
})

await contractCase('usage 4.2e：401/403/整请求429、redirect/network/非2xx/畸形 JSON/超时固定安全错误；不影响窗口 rate-limited 成功', async () => {
  const responseCases = [
    { status: 401, code: 'invalid-key', message: 'OpenCode API key is invalid' },
    { status: 403, code: 'no-entitlement', message: 'OpenCode Go is not available for this key' },
    { status: 429, code: 'query-rate-limited', message: 'usage query is rate-limited; retry later' },
    { status: 500, code: 'invalid-response', message: 'usage response was invalid' },
  ]
  for (const item of responseCases) {
    const env = makeOpenCodeUsageTestEnv({
      fetchImpl: async () => ({
        ok: false,
        status: item.status,
        json: async () => ({ error: { message: `upstream body ${RG_USAGE_SECRET_SENTINEL}` } }),
      }),
    })
    const payload = await env.read(RG_USAGE_CLIENT_METADATA)
    validateUsagePayloadFixture(payload)
    assert.equal(payload.providers[0].kind, 'error')
    assert.equal(payload.providers[0].error.code, item.code)
    assert.equal(payload.providers[0].error.message, item.message)
    assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.equal(JSON.stringify(payload).includes('upstream body'), false)
  }
  const goodEnv = makeOpenCodeUsageTestEnv()
  const goodPayload = await goodEnv.read(RG_USAGE_CLIENT_METADATA)
  assert.equal(goodPayload.providers[0].kind, 'usage-windows')
  assert.equal(goodPayload.providers[0].windows[1].status, 'rate-limited')
  assert.notEqual(goodPayload.providers[0].error?.code, 'query-rate-limited')

  const redirectEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async (_url, init) => {
      assert.equal(init.redirect, 'error')
      throw new TypeError(`redirect blocked ${RG_USAGE_SECRET_SENTINEL}`)
    },
  })
  let payload = await redirectEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].error.code, 'network')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  const networkEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => { throw new TypeError(`socket failed ${RG_USAGE_SECRET_SENTINEL}`) },
  })
  payload = await networkEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].error.code, 'network')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  const badJsonEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error(`json ${RG_USAGE_SECRET_SENTINEL}`) } }),
  })
  payload = await badJsonEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].error.code, 'invalid-response')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  let timerFn
  let timerDelay
  let clearedTimer
  let timerHandle
  const timeoutEnv = makeOpenCodeUsageTestEnv({
    timeoutMs: 1234,
    setTimeoutFn: (fn, delay) => {
      timerFn = fn
      timerDelay = delay
      timerHandle = { id: 'usage-timeout', unref() {} }
      return timerHandle
    },
    clearTimeoutFn: (timer) => { clearedTimer = timer },
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(
        new Error(`aborted ${RG_USAGE_SECRET_SENTINEL}`), { name: 'AbortError' },
      )))
      queueMicrotask(() => timerFn())
    }),
    deepseekAccount: { getBalance: async () => cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
  })
  payload = await timeoutEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(timerDelay, 1234, '超时必须走 AbortController 定时器')
  assert.equal(clearedTimer, timerHandle, '超时定时器必须在 finally 清理')
  assert.equal(payload.providers[0].error.code, 'timeout')
  assert.equal(payload.providers[0].error.message, 'usage query timed out')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)
  assert.equal(payload.providers[1].kind, 'wallets', 'OpenCode 超时不得拖垮 DeepSeek 成功')
})

await contractCase('usage 4.2f：无 Key 零 fetch；每次主动 read 重新解析凭据与重新查询，不缓存旧 Key/旧结果', async () => {
  let mode = 'ok'
  let fetchCount = 0
  const refs = { OPENCODE_API_KEY: { value: 'token-A', source: 'env' } }
  let customFetch
  const env = makeOpenCodeUsageTestEnv({
    credentialsRefs: refs,
    fetchImpl: async (url, init) => {
      fetchCount += 1
      return customFetch(url, init)
    },
  })
  customFetch = async () => ({ ok: true, status: 200, json: async () => cloneFixture(RG_OPENCODE_USAGE_DOC_RESPONSE) })
  let payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(env.calls.fetch[0].init.headers.Authorization, 'Bearer token-A')
  assert.equal(env.calls.credentialResolve.length, 1)

  refs.OPENCODE_API_KEY = { value: 'token-B', source: 'file' }
  payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(env.calls.fetch[1].init.headers.Authorization, 'Bearer token-B')
  assert.equal(env.calls.credentialResolve.length, 2, '下一轮必须重新 resolve 凭据')
  assert.equal(fetchCount, 2)

  mode = 'fail'
  customFetch = async () => { throw new TypeError('offline') }
  payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].error.code, 'network')
  customFetch = async () => ({ ok: true, status: 200, json: async () => cloneFixture(RG_OPENCODE_USAGE_DOC_RESPONSE) })
  payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'usage-windows', '失败后下一轮主动 read 重新查询成功')
  assert.equal(fetchCount, 4)
  assert.equal(env.calls.credentialResolve.length, 4)

  const noKeyEnv = makeOpenCodeUsageTestEnv({ profilePresent: false, credentialsRefs: {} })
  payload = await noKeyEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'unconfigured')
  assert.equal(noKeyEnv.calls.fetch.length, 0, '无 Key 不得发 fetch')
})

await contractCase('usage 4.2g：仅成功读取 settings 且确认 profile 缺失才用默认 Key；llm/settings 不可读安全失败且零凭据/零 fetch', async () => {
  const failureCases = [
    { name: 'settings 服务缺席', options: { includeSettings: false }, code: 'unavailable' },
    { name: 'settings.describe 缺席', options: { settingsDescribeAbsent: true }, code: 'unavailable' },
    { name: 'settings.describe 抛错', options: { settingsThrows: true }, code: 'unavailable' },
    { name: 'settings.describe 返回非数组', options: { settingsReturnsNonArray: true }, code: 'unavailable' },
    {
      name: 'namespace value 非对象',
      options: { settingsNamespaces: [{ ns: 'llm-pi-ai', value: 'broken-profile-root' }] },
      code: 'unavailable',
    },
    {
      name: 'settingsPath 中间结构畸形',
      options: { settingsNamespaces: [{ ns: 'llm-pi-ai', value: { providers: 'broken-intermediate' } }] },
      code: 'unavailable',
    },
    {
      name: 'profile 值 null',
      options: { settingsNamespaces: [{ ns: 'llm-pi-ai', value: { providers: { 'opencode-go': null } } }] },
      code: 'unavailable',
    },
    {
      name: 'providerInfo.settingsNs 缺失',
      options: { provider: { provider: 'opencode-go', nativeAuth: { env: ['OPENCODE_API_KEY'] }, settingsNs: '', settingsPath: ['providers', 'opencode-go'] } },
      code: 'unavailable',
    },
    {
      name: 'providerInfo.settingsPath 非数组',
      options: { provider: { provider: 'opencode-go', nativeAuth: { env: ['OPENCODE_API_KEY'] }, settingsNs: 'llm-pi-ai', settingsPath: 'providers/opencode-go' } },
      code: 'unavailable',
    },
  ]
  for (const item of failureCases) {
    const env = makeOpenCodeUsageTestEnv({
      credentialsRefs: { OPENCODE_API_KEY: { value: 'default-key-must-not-query', source: 'env' } },
      ...item.options,
    })
    const payload = await env.read(RG_USAGE_CLIENT_METADATA)
    validateUsagePayloadFixture(payload)
    const entry = payload.providers[0]
    assert.equal(entry.kind, 'error', item.name)
    assert.equal(entry.error.code, item.code, item.name)
    assert.ok(entry.error.message.length > 0)
    assert.equal(env.calls.fetch.length, 0, `${item.name}: 不得回退默认 Key 发网络请求`)
    assert.equal(env.calls.credentialDescribe.length, 0, `${item.name}: 未确认 profile 前不得 describe 默认 Key`)
    assert.equal(env.calls.credentialResolve.length, 0, `${item.name}: 未确认 profile 前不得 resolve 默认 Key`)
    assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)
  }

  const providerMissingCases = [
    { name: 'llm 服务缺席', options: { includeLlm: false } },
    { name: 'llm.listConfigurableProviders 抛错', options: { llmListThrows: true } },
    { name: 'opencode-go providerInfo 缺席', options: { provider: null } },
  ]
  for (const item of providerMissingCases) {
    const env = makeOpenCodeUsageTestEnv({
      credentialsRefs: { OPENCODE_API_KEY: { value: 'default-key-must-not-query', source: 'env' } },
      ...item.options,
    })
    const payload = await env.read(RG_USAGE_CLIENT_METADATA)
    validateUsagePayloadFixture(payload)
    const entry = payload.providers[0]
    assert.deepEqual(entry, { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-profile' }, item.name)
    assert.equal(env.calls.fetch.length, 0, `${item.name}: providerInfo 缺席不得用默认 Key`)
    assert.equal(env.calls.credentialDescribe.length, 0, item.name)
    assert.equal(env.calls.credentialResolve.length, 0, item.name)
    assert.equal(env.calls.settingsDescribe.length, 0, `${item.name}: providerInfo 缺失应在读 settings 前结束`)
  }

  // 正向保留：providerInfo 存在 + settings.describe 成功返回 namespace 列表 + 明确无 profile + 默认 Key 存在 → 可查询。
  const positive = makeOpenCodeUsageTestEnv({
    profilePresent: false,
    settingsNamespaces: [],
    credentialsRefs: { OPENCODE_API_KEY: { value: 'normal-default-key', source: 'env' } },
  })
  const payload = await positive.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'usage-windows')
  assert.equal(positive.calls.fetch.length, 1)
  assert.equal(positive.calls.fetch[0].init.headers.Authorization, 'Bearer normal-default-key')
  assert.deepEqual(positive.calls.credentialDescribe, ['OPENCODE_API_KEY'])
  assert.deepEqual(positive.calls.credentialResolve, ['OPENCODE_API_KEY'])
})

await contractCase('usage 4.2h：resetsAt 采用 ISO 8601 带时区形状+可解析校验，拒绝松散 Date.parse 输入', async () => {
  const mixedEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        usage: {
          rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
          weekly: { status: 'ok', percent: 40, resetsAt: '2026-11-21T15:00:00+08:00' },
          monthly: { status: 'ok', percent: 50, resetsAt: '12/21/2026' },
        },
      }),
    }),
  })
  let payload = await mixedEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0].windows.map((window) => window.resetsAt), [
    '2026-11-21T15:00:00.000Z',
    '2026-11-21T15:00:00+08:00',
    null,
  ], '合法 Z 与 offset 原样保留；地区格式保持未知')

  const badEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        usage: {
          rolling: { status: 'ok', percent: 10, resetsAt: '2026' },
          weekly: { status: 'ok', percent: 20, resetsAt: 'not-a-date' },
          monthly: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00' },
        },
      }),
    }),
  })
  payload = await badEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0].windows.map((window) => window.resetsAt), [null, null, null],
    '2026、not-a-date 与无时区时间均必须为 null')

  const invalidCalendarEnv = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        usage: {
          rolling: { status: 'ok', percent: 10, resetsAt: '2026-13-99T25:00:00Z' },
          weekly: { status: 'ok', percent: 20, resetsAt: '2026-11-21T15:00:00-05:30' },
          monthly: { status: 'ok', percent: 30, resetsAt: null },
        },
      }),
    }),
  })
  payload = await invalidCalendarEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers[0].windows.map((window) => window.resetsAt), [
    null, '2026-11-21T15:00:00-05:30', null,
  ])
})

await contractCase('usage 4.3a：provider registry 固定顺序/集合仅 opencode-go、deepseek-account；Qwen/未知/deepseek-official 无 entry', async () => {
  const env = makeOpenCodeUsageTestEnv({
    extraProviders: [
      { provider: 'qwen-token-plan-cn', displayName: 'Qwen' },
      { provider: 'deepseek-official', displayName: 'DeepSeek API Key' },
      { provider: 'deepseek-account', displayName: 'DeepSeek Account' },
      { provider: 'some-unknown-provider', displayName: 'Unknown' },
    ],
    deepseekAccount: { getBalance: async () => cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
  })
  const payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(payload.providers.map((entry) => entry.provider), ['opencode-go', 'deepseek-account'])
  assert.deepEqual(payload.providers.map((entry) => entry.kind), ['usage-windows', 'wallets'])
  assert.deepEqual(new Set(payload.providers.map((entry) => entry.provider)),
    new Set(['opencode-go', 'deepseek-account']))
  const serialized = JSON.stringify(payload)
  for (const absent of ['qwen-token-plan-cn', 'deepseek-official', 'some-unknown-provider']) {
    assert.equal(serialized.includes(absent), false, `${absent} 不得获得 entry`)
  }
})

await contractCase('usage 4.3b：DeepSeek getBalance 接收完整 metadata；ready 钱包按 recharge/bonus 原序逐字保留字符串与新增 EUR fake', async () => {
  let loginCalls = 0
  let signOutCalls = 0
  let topUpCalls = 0
  const env = makeOpenCodeUsageTestEnv({
    profilePresent: false,
    credentialsRefs: {},
    deepseekAccount: {
      async getBalance() { return cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
      async startSignIn() { loginCalls += 1; throw new Error('must not login') },
      async signOut() { signOutCalls += 1; throw new Error('must not sign out') },
      async topUp() { topUpCalls += 1; throw new Error('must not top up') },
    },
  })
  let payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.deepEqual(env.calls.getBalance, [RG_USAGE_CLIENT_METADATA], 'getBalance 必须收到完整三字段 metadata')
  const deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.deepEqual(deepseek, {
    provider: 'deepseek-account',
    kind: 'wallets',
    queriedAt: RG_USAGE_QUERIED_AT,
    wallets: RG_DEEPSEEK_WALLETS,
  })
  assert.deepEqual(deepseek.wallets.map((wallet) => wallet.wallet), ['recharge', 'recharge', 'bonus', 'bonus'])
  assert.deepEqual(deepseek.wallets.map((wallet) => wallet.currency), ['CNY', 'USD', 'CNY', 'USD'])
  assert.deepEqual(deepseek.wallets.map((wallet) => wallet.balance), [
    '500.0000',
    '12345678901234567890.12345678901234567890',
    '12.3400',
    '0E-16',
  ])
  for (const wallet of deepseek.wallets) {
    assert.equal(typeof wallet.currency, 'string')
    assert.equal(typeof wallet.balance, 'string')
  }
  const serialized = JSON.stringify(deepseek)
  assert.ok(serialized.includes('"500.0000"'))
  assert.ok(serialized.includes('"12345678901234567890.12345678901234567890"'))
  assert.ok(serialized.includes('"0E-16"'))
  assert.equal(loginCalls + signOutCalls + topUpCalls, 0, '只读 getBalance，不得登录/登出/充值')

  // EUR 为 fake service 契约测试（rc.4 真实服务只接受 CNY/USD；实网 EUR UNVERIFIED）。
  const futureEnv = makeOpenCodeUsageTestEnv({
    profilePresent: false,
    credentialsRefs: {},
    deepseekAccount: {
      getBalance: async () => ({
        status: 'ready',
        value: [{ currency: 'EUR', balance: '1234.5600' }],
        bonusWallets: [],
      }),
    },
  })
  payload = await futureEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  const futureDeepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.deepEqual(futureDeepseek.wallets, [RG_DEEPSEEK_EXTRA_CURRENCY_WALLET],
    '非 CNY/USD 币种不得被过滤或改写')
})

await contractCase('usage 4.3c：DeepSeek 服务缺席/null/failed/reject/非法钱包安全降级，不写零也不伪造成功', async () => {
  const absentEnv = makeOpenCodeUsageTestEnv({
    profilePresent: false, credentialsRefs: {}, deepseekAccount: null,
  })
  let payload = await absentEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  let deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.equal(deepseek.kind, 'error')
  assert.equal(deepseek.error.code, 'unavailable')
  assert.ok(deepseek.error.message.length > 0)

  const unconfiguredEnv = makeOpenCodeUsageTestEnv({
    profilePresent: false, credentialsRefs: {}, deepseekAccount: { getBalance: async () => null },
  })
  payload = await unconfiguredEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.deepEqual(deepseek, { provider: 'deepseek-account', kind: 'unconfigured', reason: 'missing-credentials' })

  const failedEnv = makeOpenCodeUsageTestEnv({
    profilePresent: false, credentialsRefs: {}, deepseekAccount: { getBalance: async () => ({ status: 'failed' }) },
  })
  payload = await failedEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.equal(deepseek.kind, 'error')
  assert.equal(deepseek.error.code, 'unavailable')

  const rejectedEnv = makeOpenCodeUsageTestEnv({
    profilePresent: false,
    credentialsRefs: {},
    deepseekAccount: { getBalance: async () => { throw new Error(`account boom ${RG_USAGE_SECRET_SENTINEL}`) } },
  })
  payload = await rejectedEnv.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
  assert.equal(deepseek.kind, 'error')
  assert.equal(deepseek.error.code, 'unavailable')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  const invalidResults = [
    { status: 'ready', value: [{ currency: 'CNY', balance: '' }], bonusWallets: [] },
    { status: 'ready', value: [{ currency: 'CNY', balance: 0 }], bonusWallets: [] },
    { status: 'ready', value: [{ currency: '', balance: '1.0000' }], bonusWallets: [] },
    { status: 'ready', value: [{ currency: 'CNY' }], bonusWallets: [] },
    { status: 'ready', value: 'not-an-array', bonusWallets: [] },
    { status: 'ready', value: [], bonusWallets: 'not-an-array' },
    { status: 'ready', value: null, bonusWallets: [] },
    { status: 'mystery', value: [], bonusWallets: [] },
  ]
  for (const result of invalidResults) {
    const env = makeOpenCodeUsageTestEnv({
      profilePresent: false,
      credentialsRefs: {},
      deepseekAccount: { getBalance: async () => result },
    })
    payload = await env.read(RG_USAGE_CLIENT_METADATA)
    validateUsagePayloadFixture(payload)
    deepseek = payload.providers.find((entry) => entry.provider === 'deepseek-account')
    assert.equal(deepseek.kind, 'error', JSON.stringify(result))
    assert.equal(deepseek.error.code, 'invalid-response')
    assert.equal(Object.hasOwn(deepseek, 'wallets'), false, '非法钱包不得产生钱包数组或 0 填充')
  }
})

await contractCase('usage 4.4a：per-provider 单飞与跨 provider 并行——同 provider 并发仅 1 次底层查询，下一轮重新解析/查询', async () => {
  let releaseFetch
  let releaseBalance
  const fetchGate = new Promise((resolve) => { releaseFetch = resolve })
  const balanceGate = new Promise((resolve) => { releaseBalance = resolve })
  const env = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => {
      await fetchGate
      return { ok: true, status: 200, json: async () => cloneFixture(RG_OPENCODE_USAGE_DOC_RESPONSE) }
    },
    deepseekAccount: {
      getBalance: async () => {
        await balanceGate
        return cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE)
      },
    },
  })
  let p1Settled = false
  let p2Settled = false
  const p1 = env.read(RG_USAGE_CLIENT_METADATA).then((result) => { p1Settled = true; return result })
  const p2 = env.read(RG_USAGE_CLIENT_METADATA).then((result) => { p2Settled = true; return result })
  await flushMicrotasks()
  assert.equal(env.calls.fetch.length, 1, '同 provider 并发 read 只允许一次 OpenCode 底层查询')
  assert.equal(env.calls.getBalance.length, 1, '同 provider 并发 read 只允许一次 DeepSeek getBalance')
  assert.equal(env.calls.credentialDescribe.length, 1)
  assert.equal(env.calls.credentialResolve.length, 1)
  assert.equal(env.calls.listConfigurableProviders, 1)
  assert.equal(p1Settled || p2Settled, false, '两个 provider 都未返回时必须都仍在飞')
  assert.equal(env.calls.fetch.length === 1 && env.calls.getBalance.length === 1, true,
    '不同 provider 必须并行启动（不等待另一方）')

  releaseFetch()
  await flushMicrotasks()
  assert.equal(p1Settled || p2Settled, false, 'OpenCode 先返回仍需等待 DeepSeek')
  releaseBalance()
  const [r1, r2] = await Promise.all([p1, p2])
  validateUsagePayloadFixture(r1)
  validateUsagePayloadFixture(r2)
  assert.deepEqual(r1, r2)
  assert.equal(env.calls.fetch.length, 1)
  assert.equal(env.calls.getBalance.length, 1)

  const r3 = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(r3)
  assert.equal(env.calls.fetch.length, 2, '下一轮主动 read 必须重新查询 OpenCode')
  assert.equal(env.calls.getBalance.length, 2, '下一轮主动 read 必须重新查询 DeepSeek')
  assert.equal(env.calls.credentialDescribe.length, 2, '下一轮必须重新解析凭据')
  assert.equal(env.calls.credentialResolve.length, 2)
})

await contractCase('usage 4.4b：Promise.allSettled provider 隔离——失败/拒绝/超时一方不覆盖另一方成功，安全错误无 secret', async () => {
  let env = makeOpenCodeUsageTestEnv({
    fetchImpl: async () => { throw new TypeError(`network failed ${RG_USAGE_SECRET_SENTINEL}`) },
    deepseekAccount: { getBalance: async () => cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
  })
  let payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'error')
  assert.equal(payload.providers[0].error.code, 'network')
  assert.deepEqual(payload.providers[1], {
    provider: 'deepseek-account', kind: 'wallets', queriedAt: RG_USAGE_QUERIED_AT, wallets: RG_DEEPSEEK_WALLETS,
  }, 'OpenCode 失败不得覆盖 DeepSeek 成功')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  env = makeOpenCodeUsageTestEnv({
    deepseekAccount: { getBalance: async () => { throw new Error(`balance failed ${RG_USAGE_SECRET_SENTINEL}`) } },
  })
  payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'usage-windows')
  assert.deepEqual(payload.providers[0].windows, RG_OPENCODE_WINDOWS,
    'DeepSeek 失败不得覆盖 OpenCode 成功窗口')
  assert.equal(payload.providers[1].kind, 'error')
  assert.equal(payload.providers[1].error.code, 'unavailable')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  env = makeOpenCodeUsageTestEnv({
    describeThrows: true,
    deepseekAccount: { getBalance: async () => cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
  })
  payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(payload.providers[0].kind, 'error')
  assert.equal(payload.providers[0].error.code, 'unavailable')
  assert.equal(payload.providers[1].kind, 'wallets')
  assert.equal(JSON.stringify(payload).includes(RG_USAGE_SECRET_SENTINEL), false)

  const hostSource = readFileSync(fileURLToPath(new URL('../lib/usage-host.js', import.meta.url)), 'utf8')
  assert.ok(hostSource.includes('Promise.allSettled'), 'provider 隔离必须走 Promise.allSettled')
})

await contractCase('usage 4.4c：secret 不进 payload/error/日志/客户端文本；无自动路由写入、scope mutation、HTTP 或私有 grant', async () => {
  const env = makeOpenCodeUsageTestEnv({
    credentialsRefs: { OPENCODE_API_KEY: { value: RG_USAGE_SECRET_SENTINEL, source: 'project-env' } },
    deepseekAccount: { getBalance: async () => cloneFixture(RG_DEEPSEEK_BALANCE_FIXTURE) },
  })
  const payload = await env.read(RG_USAGE_CLIENT_METADATA)
  validateUsagePayloadFixture(payload)
  assert.equal(env.calls.fetch[0].init.headers.Authorization, `Bearer ${RG_USAGE_SECRET_SENTINEL}`,
    'Key 只允许出现在 Host 发往固定 origin 的请求头')
  const text = JSON.stringify(payload)
  for (const forbidden of [RG_USAGE_SECRET_SENTINEL, 'Bearer', 'Authorization', 'masked-', 'source', 'project-env']) {
    assert.equal(text.includes(forbidden), false, `payload 不得包含 ${forbidden}`)
  }
  assertNoUsageSecret(payload, 'usage host payload')

  for (const file of ['usage-contract.js', 'usage-remote.js', 'usage-host.js']) {
    const source = readFileSync(fileURLToPath(new URL(`../lib/${file}`, import.meta.url)), 'utf8')
    for (const banned of ['process.env', 'resolveCredentialRef', 'readRecord', 'describeRecord',
      'startSignIn', 'signOut', 'webServer', 'registerUpgrade', 'registerFallback', 'createServer',
      'scope.mutate', 'localStorage', 'registerPolicy']) {
      assert.equal(source.includes(banned), false, `${file} 不得出现 ${banned}`)
    }
    assert.equal(source.includes(RG_USAGE_SECRET_SENTINEL), false, `${file} 源码不得硬编码测试 sentinel`)
  }
  const remoteSource = readFileSync(fileURLToPath(new URL('../lib/usage-remote.js', import.meta.url)), 'utf8')
  assert.equal(remoteSource.includes('fetch('), false, 'Remote 模块不得自行发 HTTP/fetch')
  const contractSource = readFileSync(fileURLToPath(new URL('../lib/usage-contract.js', import.meta.url)), 'utf8')
  assert.equal(/from\s+['"]zod['"]|from\s+['"]@deepseek-ai\/cordis['"]/.test(contractSource), false)
})

// --- refresh-model-catalog-and-add-balances / 5.1：controller usage 生命周期 ---
function makeDeferredUsageReader() {
  const pending = []
  let calls = 0
  return {
    pending,
    calls: () => calls,
    reader: () => {
      calls += 1
      return new Promise((resolve, reject) => { pending.push({ resolve, reject }) })
    },
  }
}

function makeUsagePayloadVariant({ openPercent = 30, cnyBalance = '500.0000' } = {}) {
  const payload = cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)
  payload.providers[0].windows[0].percent = openPercent
  payload.providers[1].wallets[0].balance = cnyBalance
  return payload
}

function makeUsageOkResponse(providersOrPayload) {
  const providers = Array.isArray(providersOrPayload)
    ? providersOrPayload
    : providersOrPayload?.providers
  return { ok: true, value: { version: 1, providers: Array.isArray(providers) ? providers : [] } }
}

async function enableUsageForTest(controller, reader) {
  controller.setUsageChannel(reader.reader)
  controller.setUsageActive(true)
  controller.setUsageEnabled(true)
}

await contractCase('controller 5.1a：默认关/未激活零 RPC；开启且 active 才 read；SWR 旧值与可能过期；手动刷新门槛', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const reader = makeDeferredUsageReader()
  try {
    let usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.deepEqual(usage, {
      enabled: false, active: false, status: 'idle', error: null, channelAvailable: false,
      modelSettingsAvailable: false, providers: [],
    })
    controller.setUsageChannel(reader.reader)
    assert.equal(reader.calls(), 0, 'setUsageChannel/mount 本身不得 read')
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.channelAvailable, true)
    assert.equal(usage.providers.length, 0)

    controller.setUsageActive(true)
    assert.equal(reader.calls(), 0, '未开启总开关时 active 也不得 read')
    await controller.refreshUsage()
    assert.equal(reader.calls(), 0, '关闭状态手动刷新也零 RPC')
    assert.equal(controller.usageEnabled, false)
    assert.equal(controller.projection().usage.providers.length, 0)

    controller.setUsageEnabled(true)
    assert.equal(reader.calls(), 1, '开启且 active 且有 reader 时立即 read 一次')
    assert.equal(reader.pending.length, 1)
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'loading')
    assert.deepEqual(usage.providers, [], '首次加载无旧值时不得伪造数据')
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await flushMicrotasks()
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'ready')
    assert.equal(usage.error, null)
    assert.deepEqual(usage.providers.map((item) => item.provider), ['opencode-go', 'deepseek-account'])
    assert.deepEqual(usage.providers.map((item) => item.kind), ['usage-windows', 'wallets'])
    assert.equal(usage.providers.every((item) => item.possiblyExpired === false), true)
    assert.deepEqual(usage.providers[0].windows, RG_OPENCODE_WINDOWS)
    assert.deepEqual(usage.providers[1].wallets, RG_DEEPSEEK_WALLETS)

    const manual = controller.refreshUsage()
    assert.equal(reader.calls(), 2, 'enabled&&active 手动刷新恰好 +1')
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'loading')
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [true, true],
      '新查询期间展示已接受私有 last-good 并标可能过期')
    assert.deepEqual(usage.providers[0].windows, RG_OPENCODE_WINDOWS)
    reader.pending[1].resolve(makeUsageOkResponse(makeUsagePayloadVariant({ openPercent: 44, cnyBalance: '999.0000' })))
    await manual
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'ready')
    assert.equal(usage.providers[0].windows[0].percent, 44)
    assert.equal(usage.providers[1].wallets[0].balance, '999.0000')
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [false, false])

    controller.setUsageActive(false)
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.deepEqual(usage.providers, [], '离开 usage tab 公开投影立即隐藏全部数值')
    assert.equal(controller.usageEnabled, true, '离开 tab 不重置总开关')
    await controller.refreshUsage()
    assert.equal(reader.calls(), 2, '未 active 时手动刷新不得发 RPC')
    controller.setUsageActive(true)
    assert.equal(reader.calls(), 3, '返回 active 且仍开启时发起新查询')
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'loading')
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [true, true])
    reader.pending[2].resolve({ ok: false, error: { code: 'unavailable', message: RG_USAGE_SECRET_SENTINEL } })
    await flushMicrotasks()
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'error')
    assert.equal(usage.error.code, 'unavailable')
    assert.equal(JSON.stringify(usage).includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.deepEqual(usage.providers.map((item) => item.provider), ['opencode-go', 'deepseek-account'])
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [true, true],
      '整轮失败保留双方 last-good 并标可能过期')
  } finally {
    controller.dispose()
  }
})

await contractCase('controller 5.1b：setUsageChannel 在 enabled&&active 已恢复时仍零 read；unavailable fail closed 与手动刷新', async () => {
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const reader = makeDeferredUsageReader()
  try {
    controller.setUsageActive(true)
    controller.setUsageEnabled(true)
    assert.equal(reader.calls(), 0)
    assert.equal(controller.projection().usage.status, 'idle')
    controller.setUsageChannel(reader.reader)
    assert.equal(reader.calls(), 0, '即使 enabled&&active 已为真，setUsageChannel/mount 也不得自动 read')
    assert.equal(controller.projection().usage.channelAvailable, true)
    assert.deepEqual(controller.projection().usage.providers, [])
    const first = controller.refreshUsage()
    assert.equal(reader.calls(), 1, '用户手动刷新才发起首读')
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await first
    assert.equal(controller.projection().usage.status, 'ready')
    const before = cloneFixture(controller.usageByProvider.get('opencode-go'))

    controller.setUsageChannelUnavailable('channel-unavailable')
    let usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.channelAvailable, false)
    assert.equal(usage.status, 'unavailable')
    assert.equal(usage.error.code, 'channel-unavailable')
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [true, true],
      'channel 不可用时保留 last-good 并标过期')
    await controller.refreshUsage()
    assert.equal(reader.calls(), 1, '无 reader 时手动刷新不得 RPC')
    assert.equal(controller.projection().usage.status, 'unavailable')
    assert.deepEqual(controller.usageByProvider.get('opencode-go'), before)
    assert.deepEqual(controller.usageByProvider.get('deepseek-account'), RG_USAGE_WALLET_ENTRY)

    const secondReader = makeDeferredUsageReader()
    controller.setUsageChannel(secondReader.reader)
    assert.equal(secondReader.calls(), 0, 'enabled&&active 已为真时重新 setUsageChannel 仍不得 read')
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.channelAvailable, true)
    const secondManual = controller.refreshUsage()
    assert.equal(secondReader.calls(), 1)
    secondReader.pending[0].resolve(makeUsageOkResponse(makeUsagePayloadVariant({ openPercent: 55, cnyBalance: '123.0000' })))
    await secondManual
    await flushMicrotasks()
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'ready')
    assert.equal(usage.providers[0].windows[0].percent, 55)
    assert.equal(usage.providers[1].wallets[0].balance, '123.0000')
  } finally {
    controller.dispose()
  }
})

await contractCase('controller 5.1c：同 controller 重开保留 usageEnabled；new controller 读取已存偏好；关闭/离开作废迟到成功/失败/partial', async () => {
  for (const variant of ['success', 'failure', 'partial']) {
    const scope = makeScopeWithUsageRoles()
    const controller = new RolegroupCardController(scope, IDLE_CTX())
    const face = controller.inject()
    const reader = makeDeferredUsageReader()
    try {
      await enableUsageForTest(controller, reader)
      reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
      await flushMicrotasks()
      const acceptedBefore = cloneFixture([...controller.usageByProvider.entries()])
      const notices = []
      const unsubscribe = face.hooks.rolegroupCard.subscribe(() => { notices.push(1) })
      await flushMicrotasks()
      notices.length = 0 // 忽略首次订阅触发的目录懒加载发布，仅计数 usage 发布
      const lateInFlight = controller.refreshUsage()
      assert.equal(reader.calls(), 2)
      controller.setUsageActive(false)
      const afterLeave = cloneFixture(face.hooks.rolegroupCard.getSnapshot())
      const noticeCount = notices.length
      const acceptedAfterLeave = cloneFixture([...controller.usageByProvider.entries()])
      if (variant === 'success') {
        reader.pending[1].resolve(makeUsageOkResponse(makeUsagePayloadVariant({ openPercent: 88, cnyBalance: '888.0000' })))
      } else if (variant === 'failure') {
        reader.pending[1].reject(new Error(`late failure ${RG_USAGE_SECRET_SENTINEL}`))
      } else {
        reader.pending[1].resolve(makeUsageOkResponse([
          { ...cloneFixture(RG_USAGE_WINDOW_ENTRY), windows: cloneFixture(RG_OPENCODE_WINDOWS).map((window) => ({ ...window, percent: 77 })) },
          {
            provider: 'deepseek-account', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
            error: { code: 'no-entitlement', message: 'late partial error' },
          },
        ]))
      }
      await lateInFlight
      await flushMicrotasks()
      assert.equal(notices.length, noticeCount, `${variant}: 离开后迟到结算零发布`)
      assert.deepEqual(face.hooks.rolegroupCard.getSnapshot(), afterLeave, `${variant}: 公开投影不变`)
      assert.deepEqual([...controller.usageByProvider.entries()], acceptedAfterLeave,
        `${variant}: 迟到结果不得写私有 last-good`)
      assert.deepEqual([...controller.usageByProvider.entries()], acceptedBefore)
      assert.deepEqual(controller.projection().usage.providers, [])
      assert.equal(controller.usageEnabled, true, '同 controller 离开 tab 保留总开关')

      controller.setUsageActive(true)
      assert.equal(reader.calls(), 3, '同一 controller 重开 tab 仍可查询')
      assert.deepEqual(controller.projection().usage.providers.map((item) => item.possiblyExpired), [true, true],
        '重开不会看到迟到代，只展示此前已接受 last-good 并标过期')
      reader.pending[2].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
      await flushMicrotasks()
      assert.equal(controller.projection().usage.status, 'ready')

      const closeInFlight = controller.refreshUsage()
      assert.equal(reader.calls(), 4)
      controller.setUsageEnabled(false)
      const afterClose = cloneFixture(face.hooks.rolegroupCard.getSnapshot())
      const closeNotices = notices.length
      const acceptedAtClose = cloneFixture([...controller.usageByProvider.entries()])
      reader.pending[3].resolve(makeUsageOkResponse(makeUsagePayloadVariant({ openPercent: 99, cnyBalance: '9999.0000' })))
      await closeInFlight
      await flushMicrotasks()
      assert.equal(notices.length, closeNotices, `${variant}: 关闭总开关后迟到结算零发布`)
      assert.deepEqual(face.hooks.rolegroupCard.getSnapshot(), afterClose)
      assert.deepEqual([...controller.usageByProvider.entries()], acceptedAtClose)
      assert.deepEqual(controller.projection().usage.providers, [])
      assert.equal(controller.usageEnabled, false)
      controller.setUsageEnabled(true)
      assert.equal(reader.calls(), 5, '重新开启且 active 时发起新查询')
      assert.deepEqual(controller.projection().usage.providers.map((item) => item.possiblyExpired), [true, true])
      reader.pending[4].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
      await flushMicrotasks()
      assert.equal(controller.projection().usage.status, 'ready')

      const freshController = new RolegroupCardController(scope, IDLE_CTX())
      try {
        assert.equal(freshController.usageEnabled, true, 'new controller 必须读取 settings 中已保存的开启偏好')
        assert.equal(freshController.usageActive, false)
        assert.deepEqual(freshController.projection().usage.providers, [])
      } finally {
        freshController.dispose()
      }
      unsubscribe()
    } finally {
      controller.dispose()
    }
  }
})

await contractCase('controller 5.1d：按 provider 合并——成功 kind 替换 last-good；error 留旧值标过期不伤另一 provider；整轮失败双方过期；忽略非白名单', async () => {
  const scope = makeScopeWithUsageRoles()
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const reader = makeDeferredUsageReader()
  try {
    await enableUsageForTest(controller, reader)
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await flushMicrotasks()
    assert.equal(controller.projection().usage.providers[0].kind, 'usage-windows')
    assert.equal(controller.projection().usage.providers[1].kind, 'wallets')

    const merge = controller.refreshUsage()
    reader.pending[1].resolve(makeUsageOkResponse([
      {
        provider: 'opencode-go', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
        error: { code: 'invalid-key', message: 'OpenCode API key is invalid' },
      },
      {
        provider: 'deepseek-account', kind: 'wallets', queriedAt: RG_USAGE_QUERIED_AT,
        wallets: [{ wallet: 'recharge', currency: 'CNY', balance: '777.0000' }],
      },
    ]))
    await merge
    let usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'ready')
    assert.equal(usage.providers[0].kind, 'usage-windows', 'OpenCode error 保留旧 last-good')
    assert.deepEqual(usage.providers[0].windows, RG_OPENCODE_WINDOWS)
    assert.equal(usage.providers[0].possiblyExpired, true)
    assert.equal(usage.providers[0].stale, true)
    assert.equal(usage.providers[1].wallets[0].balance, '777.0000', 'DeepSeek 成功不被另一 provider 失败覆盖')
    assert.equal(usage.providers[1].possiblyExpired, false)

    const replaceWithStates = controller.refreshUsage()
    reader.pending[2].resolve(makeUsageOkResponse([
      { provider: 'opencode-go', kind: 'unconfigured', reason: 'missing-credentials' },
      {
        provider: 'deepseek-account', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
        error: { code: 'no-entitlement', message: 'OpenCode Go is not available for this key' },
      },
    ]))
    await replaceWithStates
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.providers[0].kind, 'unconfigured', 'unconfigured 替换对应 last-good')
    assert.equal(usage.providers[0].configured, false)
    assert.equal(usage.providers[1].kind, 'wallets', 'DeepSeek error 保留旧值')
    assert.equal(usage.providers[1].wallets[0].balance, '777.0000')
    assert.equal(usage.providers[1].possiblyExpired, true)
    assert.equal(usage.providers[1].stale, true)

    const replaceWithUnsupported = controller.refreshUsage()
    reader.pending[3].resolve(makeUsageOkResponse([
      { provider: 'opencode-go', kind: 'unsupported', reason: 'current-auth-not-queryable' },
      { provider: 'deepseek-account', kind: 'unconfigured', reason: 'missing-credentials' },
    ]))
    await replaceWithUnsupported
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.providers[0].kind, 'unsupported')
    assert.equal(usage.providers[0].possiblyExpired, false)
    assert.equal(usage.providers[1].kind, 'unconfigured')
    assert.equal(usage.providers[1].configured, false)

    const ignoreUnknown = controller.refreshUsage()
    reader.pending[4].resolve(makeUsageOkResponse([
      { provider: 'qwen-token-plan-cn', kind: 'usage-windows', queriedAt: RG_USAGE_QUERIED_AT, windows: RG_OPENCODE_WINDOWS },
      { provider: 'deepseek-official', kind: 'wallets', queriedAt: RG_USAGE_QUERIED_AT, wallets: RG_DEEPSEEK_WALLETS },
      { provider: 'unknown-provider', kind: 'unconfigured', reason: 'missing-profile' },
      cloneFixture(RG_USAGE_WINDOW_ENTRY),
      cloneFixture(RG_USAGE_WALLET_ENTRY),
    ]))
    await ignoreUnknown
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.deepEqual(usage.providers.map((item) => item.provider), ['opencode-go', 'deepseek-account'])
    assert.deepEqual(usage.providers.map((item) => item.kind), ['usage-windows', 'wallets'])
    assert.equal(JSON.stringify(usage).includes('qwen-token-plan-cn'), false)
    assert.equal(JSON.stringify(usage).includes('deepseek-official'), false)
    assert.equal(JSON.stringify(usage).includes('unknown-provider'), false)

    const wholeFail = controller.refreshUsage()
    reader.pending[5].resolve({ ok: false, error: { code: 'unavailable', message: RG_USAGE_SECRET_SENTINEL } })
    await wholeFail
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'error')
    assert.equal(usage.error.code, 'unavailable')
    assert.equal(JSON.stringify(usage).includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [true, true],
      '整个 reader 失败保留双方 last-good 并标过期')
    assert.deepEqual(usage.providers[0].windows, RG_OPENCODE_WINDOWS)
    assert.deepEqual(usage.providers[1].wallets, RG_DEEPSEEK_WALLETS)

    const recover = controller.refreshUsage()
    reader.pending[6].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await recover
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.status, 'ready')
    assert.equal(usage.error, null)
    assert.deepEqual(usage.providers.map((item) => item.possiblyExpired), [false, false])
  } finally {
    controller.dispose()
  }

  const firstErrorController = new RolegroupCardController(makeScopeWithUsageRoles(), IDLE_CTX())
  const firstReader = makeDeferredUsageReader()
  try {
    await enableUsageForTest(firstErrorController, firstReader)
    firstReader.pending[0].resolve(makeUsageOkResponse([
      {
        provider: 'opencode-go', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
        error: { code: 'invalid-key', message: 'OpenCode API key is invalid' },
      },
      cloneFixture(RG_USAGE_WALLET_ENTRY),
    ]))
    await flushMicrotasks()
    const usage = firstErrorController.projection().usage
    assert.equal(usage.providers[0].kind, 'error')
    assert.equal(usage.providers[0].error.code, 'invalid-key')
    assert.equal(usage.providers[0].possiblyExpired, false)
    assert.equal(usage.providers[1].kind, 'wallets')
  } finally {
    firstErrorController.dispose()
  }
})

function makeScopeWithUsageRoles() {
  const base = SECTION_ALL()
  const roles = base.roles.map((row) => ({
    ...row,
    provider: 'kimi-coding',
    model: 'k3.1-pro',
    fallbackModels: row.toolName === 'analyst'
      ? ['opencode-go/qwen3.8-flash', 'qwen-token-plan-cn/qwen4-max']
      : ['qwen-token-plan-cn/qwen4-max'],
  }))
  return makeFakeScope({ value: { enabled: true, roles }, base: SECTION_ALL(), user: undefined })
}

await contractCase('controller 5.1e：provider 角色关联来自 effectiveRows 主路由+每条 fallbackModels，不看草稿；仅无关且未配置可折叠', async () => {
  const scope = makeScopeWithUsageRoles()
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const reader = makeDeferredUsageReader()
  try {
    await enableUsageForTest(controller, reader)
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_UNCONFIGURED_ENTRIES)))
    await flushMicrotasks()
    let usage = face.hooks.rolegroupCard.getSnapshot().usage
    let opencode = usage.providers.find((item) => item.provider === 'opencode-go')
    let deepseek = usage.providers.find((item) => item.provider === 'deepseek-account')
    assert.equal(opencode.roleRelated, true, 'fallbackModels 中 opencode-go 也算角色相关')
    assert.equal(opencode.collapsible, false)
    assert.equal(deepseek.roleRelated, false)
    assert.equal(deepseek.configured, false)
    assert.equal(deepseek.collapsible, true)

    face.editRole('analyst', 'provider', 'deepseek-account')
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    deepseek = usage.providers.find((item) => item.provider === 'deepseek-account')
    assert.equal(deepseek.roleRelated, false, '未保存草稿改 provider 不得改变关联集合')
    assert.equal(deepseek.collapsible, true)
    assert.equal(controller.draftRows().find((row) => row.toolName === 'analyst').provider, 'deepseek-account')

    const configured = controller.refreshUsage()
    reader.pending[1].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await configured
    usage = face.hooks.rolegroupCard.getSnapshot().usage
    assert.equal(usage.providers.every((item) => item.configured === true), true)
    assert.equal(usage.providers.every((item) => item.collapsible === false), true,
      '已配置 provider 即使无角色使用也不可折叠')
  } finally {
    controller.dispose()
  }
})

await contractCase('controller 5.1f：全部 usage 开关/刷新/关闭/离开不改角色草稿、已存 rows、选择、fallback 或 scope', async () => {
  const scope = makeCatalogIsolationScope()
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const face = controller.inject()
  const reader = makeDeferredUsageReader()
  try {
    face.selectRole('coder')
    face.editRole('coder', 'summary', 'usage isolation draft')
    face.editRole('analyst', 'model', 'p-old-edited')
    const expected = {
      draftSerialized: JSON.stringify(controller.draftRows()),
      draftRows: cloneFixture(controller.draftRows()),
      selectedToolName: controller.selectedToolName,
      effectiveRows: cloneFixture(controller.effectiveRows()),
      savedValue: cloneFixture(scope.getSnapshot().value),
      fallbacks: new Map(controller.draftRows().map((row) => [row.toolName, cloneFixture(row.fallbackModels)])),
    }
    let repairCalls = 0
    const originalRepair = controller.repairSelection.bind(controller)
    controller.repairSelection = (...args) => { repairCalls += 1; return originalRepair(...args) }
    const assertIsolation = (stage) => {
      assert.equal(repairCalls, 0, `${stage}: usage 不得调用 repairSelection`)
      assert.equal(controller.projection().conflicted, false, `${stage}: 偏好保存不得制造角色草稿冲突`)
      assert.equal(scope.calls.mutate.every((call) => call.ops.every((op) => op.path.join('/') === 'usageEnabled')), true,
        `${stage}: usage 只允许写独立 usageEnabled 偏好，不得改 enabled/roles`)
      assert.equal(scope.calls.unset.length, 0)
      assert.equal(JSON.stringify(controller.draftRows()), expected.draftSerialized)
      assert.deepEqual(controller.draftRows(), expected.draftRows)
      assert.equal(controller.selectedToolName, expected.selectedToolName)
      assert.deepEqual(controller.effectiveRows(), expected.effectiveRows)
      const savedWithoutPreference = cloneFixture(scope.getSnapshot().value)
      delete savedWithoutPreference.usageEnabled
      assert.deepEqual(savedWithoutPreference, expected.savedValue, `${stage}: 角色配置字段不得变化`)
      for (const row of controller.draftRows()) {
        assert.deepEqual(row.fallbackModels, expected.fallbacks.get(row.toolName))
      }
    }
    controller.setUsageChannel(reader.reader)
    assertIsolation('set channel')
    controller.setUsageActive(true)
    assertIsolation('active on (closed switch)')
    controller.setUsageEnabled(true)
    assert.equal(reader.calls(), 1)
    assertIsolation('enabled on/read start')
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await flushMicrotasks()
    assertIsolation('success')
    const failureRead = controller.refreshUsage()
    reader.pending[1].resolve({ ok: false, error: { code: 'unavailable', message: 'fail' } })
    await failureRead
    await flushMicrotasks()
    assertIsolation('whole error')
    controller.setUsageActive(false)
    assertIsolation('leave tab')
    controller.setUsageActive(true)
    assert.equal(reader.calls(), 3)
    reader.pending[2].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_UNCONFIGURED_ENTRIES)))
    await flushMicrotasks()
    assertIsolation('unconfigured')
    controller.setUsageEnabled(false)
    assertIsolation('disable')
    controller.setUsageEnabled(true)
    reader.pending[3].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await flushMicrotasks()
    assertIsolation('reenable')
    assert.equal(scope.calls.mutate.length, 3, '开关 true→false→true 只产生三次独立偏好保存')
    assert.deepEqual(scope.calls.mutate.map((call) => call.ops), [
      [{ op: 'set', path: ['usageEnabled'], value: true }],
      [{ op: 'set', path: ['usageEnabled'], value: false }],
      [{ op: 'set', path: ['usageEnabled'], value: true }],
    ])
  } finally {
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 5.2：client usage Remote mount 与 metadata ---
function makeUsageClientCtx({
  accountUi = undefined,
  modules = undefined,
  ctxModules = undefined,
  localeActive = 'zh-CN',
  mountImpl = null,
  remoteUsage = undefined,
  includeMount = true,
} = {}) {
  const calls = { mount: [], read: [], accountUiLocale: [], get: [] }
  const remoteUsageService = remoteUsage ?? {
    read: async (metadata) => {
      calls.read.push(metadata)
      return { ok: true, value: { version: 1, providers: cloneFixture(RG_USAGE_SUCCESS_PAYLOAD).providers } }
    },
  }
  const ctx = {
    locale: { getSnapshot: () => ({ active: localeActive }) },
    get(name) {
      calls.get.push(name)
      if (name === 'remote:rolegroupUsage') return remoteUsageService
      if (name === 'accountUi') return accountUi
      if (name === 'modules') return ctxModules
      return undefined
    },
    ...(modules === undefined ? {} : { modules }),
  }
  if (includeMount) {
    ctx.remote = {
      $mount: async (contribution) => {
        calls.mount.push(contribution)
        if (mountImpl !== null) return mountImpl(contribution)
        return async () => { calls.mountDisposed = true }
      },
    }
  } else {
    ctx.remote = {}
  }
  return { ctx, calls, remoteUsageService }
}

await contractCase('client-index 5.2a：usage mount 零 read（即使 enabled&&active 已真）；accountUi 元数据优先且仅三字段；手动刷新读一次', async () => {
  const indexModule = await import('../src/client/index.js')
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  const accountUi = {
    clientMetadata(locale) {
      clientCalls.push(locale)
      return {
        version: '0.3.0-rc.4',
        locale,
        timezoneOffsetSeconds: 28800,
        apiKey: RG_USAGE_SECRET_SENTINEL,
        token: RG_USAGE_SECRET_SENTINEL,
      }
    },
  }
  const clientCalls = []
  const { ctx, calls } = makeUsageClientCtx({
    accountUi,
    modules: { manifest: { release: { version: '9.9.9-wrong-modules-version' } } },
  })
  try {
    controller.setUsageActive(true)
    controller.setUsageEnabled(true)
    assert.equal(controller.usageReader, undefined)
    const cleanup = indexModule.installUsageClient(ctx, controller)
    assert.equal(typeof cleanup, 'function')
    await flushMicrotasks()
    assert.equal(calls.mount.length, 1)
    assert.equal(calls.mount[0].package, 'dsh-rolegroup-usage')
    assert.equal(calls.mount[0].descriptors[0].id, 'dsh-rolegroup#rolegroupUsage/read')
    assert.equal(calls.read.length, 0, 'mount 成功本身绝不得 read（即使 enabled&&active 已恢复）')
    assert.equal(controller.projection().usage.channelAvailable, true)
    assert.equal(controller.projection().usage.status, 'idle')
    assert.equal(controller.projection().usage.providers.length, 0)
    const manual = controller.refreshUsage()
    await flushMicrotasks()
    assert.equal(calls.read.length, 1, '用户手动刷新才发一次 read')
    assert.deepEqual(clientCalls, ['zh-CN'])
    const metadata = calls.read[0]
    assert.deepEqual(metadata, { version: '0.3.0-rc.4', locale: 'zh-CN', timezoneOffsetSeconds: 28800 })
    assert.deepEqual(Object.keys(metadata).sort(), ['locale', 'timezoneOffsetSeconds', 'version'])
    assert.equal(JSON.stringify(metadata).includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.equal(calls.read[0].version, '0.3.0-rc.4', '优先 accountUi，不得被 modules 版本覆盖')
    await manual
    assert.equal(controller.projection().usage.status, 'ready')
    assert.equal(controller.projection().usage.providers.length, 2)
    cleanup()
    cleanup()
    assert.equal(controller.usageReader, undefined, 'cleanup 清理 reader 引用')
    assert.equal(controller.projection().usage.channelAvailable, false)
    assert.equal(calls.mountDisposed, true)
  } finally {
    controller.dispose()
  }
})

await contractCase('client-index 5.2b：metadata 回退 modules/ctx.get("modules")+本地时区（UTC+8=28800），不用 PLUGIN_VERSION；版本缺失安全失败零 read', async () => {
  const indexModule = await import('../src/client/index.js')
  const fakeNow = { getTimezoneOffset: () => -480 }
  const fromModules = indexModule.resolveUsageClientMetadata({
    locale: { getSnapshot: () => ({ active: 'en-US' }) },
    get: () => undefined,
    modules: { manifest: { release: { version: '0.3.0-rc.4' } } },
  }, fakeNow)
  assert.deepEqual(fromModules, { version: '0.3.0-rc.4', locale: 'en-US', timezoneOffsetSeconds: 28800 })
  assert.deepEqual(Object.keys(fromModules).sort(), ['locale', 'timezoneOffsetSeconds', 'version'])
  assert.equal(fromModules.timezoneOffsetSeconds, 28800, '上海 UTC+8 必须为 28800')

  const fromCtxModules = indexModule.resolveUsageClientMetadata({
    locale: { getSnapshot: () => ({ active: 'zh-CN' }) },
    get: (name) => (name === 'modules' ? { manifest: { release: { version: '0.3.0-rc.5' } } } : undefined),
  }, { getTimezoneOffset: () => 300 })
  assert.deepEqual(fromCtxModules, { version: '0.3.0-rc.5', locale: 'zh-CN', timezoneOffsetSeconds: -18000 })

  const accountUiInvalid = {
    locale: { getSnapshot: () => ({ active: 'zh-CN' }) },
    get: (name) => (name === 'accountUi'
      ? { clientMetadata: () => ({ version: '', locale: 'zh-CN', timezoneOffsetSeconds: 0 }) }
      : undefined),
    modules: { manifest: { release: { version: '0.3.0-rc.4' } } },
  }
  assert.deepEqual(indexModule.resolveUsageClientMetadata(accountUiInvalid, fakeNow),
    { version: '0.3.0-rc.4', locale: 'zh-CN', timezoneOffsetSeconds: 28800 },
    'accountUi 无效时回退 modules 元数据')
  assert.equal(indexModule.resolveUsageClientMetadata({
    locale: { getSnapshot: () => ({ active: 'zh-CN' }) }, get: () => undefined,
  }, fakeNow), undefined, 'version 不可得必须安全失败而非用 PLUGIN_VERSION')
  assert.equal(indexModule.resolveUsageClientMetadata({
    locale: { getSnapshot: () => ({}) },
    get: () => undefined,
    modules: { manifest: { release: { version: '0.3.0-rc.4' } } },
  }, fakeNow), undefined, 'active locale 不可得也必须失败')
  const indexSource = readFileSync(fileURLToPath(new URL('../src/client/index.js', import.meta.url)), 'utf8')
  assert.equal(indexSource.includes('PLUGIN_VERSION'), false, '不得用插件版本冒充 DSH 版本')

  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  try {
    controller.setUsageActive(true)
    controller.setUsageEnabled(true)
    const { ctx, calls } = makeUsageClientCtx({
      localeActive: 'zh-CN',
      accountUi: undefined,
      modules: { manifest: { release: {} } },
    })
    const cleanup = indexModule.installUsageClient(ctx, controller)
    await flushMicrotasks()
    assert.equal(calls.read.length, 0)
    await controller.refreshUsage()
    assert.equal(calls.read.length, 0, 'metadata 不可得时不得调用 remote.read')
    const usage = controller.projection().usage
    assert.equal(usage.status, 'error')
    assert.equal(usage.error.code, 'metadata-unavailable')
    cleanup()
  } finally {
    controller.dispose()
  }
})

await contractCase('client-index 5.2c：mount 缺失/失败 fail closed；迟到 mount 在 cleanup 后回收且不设 reader', async () => {
  const indexModule = await import('../src/client/index.js')
  const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })

  const failed = new RolegroupCardController(scope, IDLE_CTX())
  try {
    const { ctx, calls } = makeUsageClientCtx({
      mountImpl: async () => { throw new Error(`mount failed ${RG_USAGE_SECRET_SENTINEL}`) },
    })
    const cleanup = indexModule.installUsageClient(ctx, failed)
    await flushMicrotasks()
    const usage = failed.projection().usage
    assert.equal(usage.channelAvailable, false)
    assert.equal(usage.status, 'unavailable')
    assert.equal(usage.error.code, 'mount-failed')
    assert.equal(JSON.stringify(usage).includes(RG_USAGE_SECRET_SENTINEL), false)
    assert.equal(calls.read.length, 0)
    cleanup()
    cleanup()
  } finally {
    failed.dispose()
  }

  const missing = new RolegroupCardController(scope, IDLE_CTX())
  try {
    const { ctx, calls } = makeUsageClientCtx({ includeMount: false })
    const cleanup = indexModule.installUsageClient(ctx, missing)
    await flushMicrotasks()
    assert.equal(missing.projection().usage.status, 'unavailable')
    assert.equal(missing.projection().usage.error.code, 'mount-unavailable')
    assert.equal(calls.read.length, 0)
    assert.equal(typeof cleanup, 'function')
    cleanup()
  } finally {
    missing.dispose()
  }

  const late = new RolegroupCardController(scope, IDLE_CTX())
  try {
    late.setUsageActive(true)
    late.setUsageEnabled(true)
    let resolveMount
    const mountPromise = new Promise((resolve) => { resolveMount = resolve })
    let disposeCalls = 0
    const { ctx, calls } = makeUsageClientCtx({
      mountImpl: () => mountPromise,
    })
    const cleanup = indexModule.installUsageClient(ctx, late)
    cleanup()
    cleanup()
    resolveMount(async () => { disposeCalls += 1 })
    await flushMicrotasks()
    assert.equal(disposeCalls, 1, 'cleanup 后迟到 mount 必须立即回收')
    assert.equal(late.usageReader, undefined, '迟到 mount 不得设置 reader')
    assert.equal(late.projection().usage.channelAvailable, false)
    assert.equal(calls.read.length, 0)
    await late.refreshUsage()
    assert.equal(calls.read.length, 0)
  } finally {
    late.dispose()
  }
})

await contractCase('client-index 5.2d：apply/cleanup 两轮 reader 不泄漏；usage 偏好跨重载保留、主动关闭清除；inject 严格 5 项', async () => {
  const indexModule = await import('../src/client/index.js')
  assert.deepEqual(indexModule.inject, ['slots', 'locale', 'remote', 'remote:models', 'configForms'])
  const scope = makeFakeScope({ value: { enabled: false, roles: [] }, base: { enabled: false, roles: [] }, user: undefined })
  const originalSetUsageChannel = RolegroupCardController.prototype.setUsageChannel
  const previousStub = globalThis.__dshRgStubImport
  const controllers = []
  let captured
  RolegroupCardController.prototype.setUsageChannel = function setUsageChannel(reader) {
    captured = this
    return originalSetUsageChannel.call(this, reader)
  }
  globalThis.__dshRgStubImport = () => Promise.reject(new Error('node: no react'))
  try {
    for (let round = 0; round < 2; round += 1) {
      captured = undefined
      const labels = []
      const cleanups = []
      const calls = { read: 0, mount: 0, mountPackages: [] }
      const ctx = {
        logger: { warn: () => {} },
        locale: { bind: () => () => '', register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }) },
        configForms: { get: () => scope, whileServed: () => () => {} },
        slots: { inject: () => () => {}, register: () => () => {} },
        on: () => () => {},
        effect: (fn, label) => { labels.push(label); const cleanup = fn(); cleanups.push(cleanup); return cleanup },
        get(name) {
          if (name === 'remote:rolegroupUsage') return { read: async () => { calls.read += 1; return { ok: true, value: { version: 1, providers: [] } } } }
          if (name === 'accountUi') return { clientMetadata: (locale) => ({ version: '0.3.0-rc.4', locale, timezoneOffsetSeconds: 28800 }) }
          return undefined
        },
        remote: {
          $mount: async (contribution) => {
            calls.mount += 1
            calls.mountPackages.push(contribution?.package)
            return () => {}
          },
          $on: () => () => {},
          models: { catalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) },
        },
      }
      indexModule.apply(ctx)
      await flushMicrotasks()
      assert.equal(labels.length, 7)
      assert.ok(labels.includes('dsh-rolegroup: usage remote'))
      assert.ok(captured, `round ${round + 1}: 必须创建 controller`)
      controllers.push(captured)
      assert.equal(typeof captured.usageReader, 'function', `round ${round + 1}: reader 已注入`)
      assert.equal(calls.mountPackages.filter((pkg) => pkg === 'dsh-rolegroup-usage').length, 1,
        '每轮只 mount 一次 usage contribution（stats 使用自己的 package）')
      assert.equal(calls.mountPackages.filter((pkg) => pkg === 'dsh-rolegroup').length, 1,
        'stats contribution 仍独立 mount')
      assert.equal(calls.mount, 2)
      assert.equal(calls.read, 0, 'mount 零 read')
      if (round === 0) {
        captured.setUsageEnabled(true)
        assert.equal(captured.usageEnabled, true)
      }
      for (const cleanup of cleanups.reverse()) await cleanup?.()
      assert.equal(captured.usageReader, undefined, `round ${round + 1}: cleanup 必须清理 reader 引用`)
    }
    assert.notEqual(controllers[0], controllers[1], '插件重载后必须是 new controller')
    assert.equal(controllers[0].usageEnabled, true, '旧 controller 的 enabled 保留在旧实例')
    assert.equal(controllers[1].usageEnabled, true, '新 controller 必须读取用户已保存的启用偏好')
    assert.equal(controllers[1].usageActive, false)
    assert.equal(scope.getSnapshot().value.usageEnabled, true, 'settings 中只保存布尔偏好，不保存数据')
    const beforeDisable = new RolegroupCardController(scope, IDLE_CTX())
    beforeDisable.setUsageEnabled(false)
    await flushMicrotasks()
    assert.equal(scope.getSnapshot().value.usageEnabled, false, '主动关闭必须写回持久偏好')
    beforeDisable.dispose()
    const afterDisable = new RolegroupCardController(scope, IDLE_CTX())
    assert.equal(afterDisable.usageEnabled, false, '主动关闭后的新 controller 必须保持关闭')
    afterDisable.dispose()
  } finally {
    RolegroupCardController.prototype.setUsageChannel = originalSetUsageChannel
    globalThis.__dshRgStubImport = previousStub
  }
})

await contractCase('client-index: settings.notice 导航桥真实注册；OpenCode→models、DeepSeek→account；cleanup 降级', async () => {
  const indexModule = await import('../src/client/index.js')
  const scope = makeFakeScope({ value: { enabled: false, roles: [] }, base: { enabled: false, roles: [] }, user: undefined })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  let registration
  let injectedName
  let disposeCount = 0
  const ctx = {
    slots: {
      inject: async (name, factory) => {
        injectedName = name
        registration = await factory()
        return () => { disposeCount += 1 }
      },
      register: (options, component) => ({ options, component }),
    },
  }
  try {
    const cleanup = indexModule.installUsageSettingsNavigation(ctx, controller, async () => ({
      UsageSettingsNavigationBridge: () => null,
    }))
    await flushMicrotasks()
    assert.equal(injectedName, 'settings.notice')
    assert.equal(registration.options.name, 'settings.notice')
    assert.equal(registration.options.id, 'rolegroup-usage-navigation')
    assert.equal(typeof registration.component, 'function')
    assert.equal(registration.options.inject().controller, controller)

    const opened = []
    controller.setModelSettingsNavigator((sectionId) => opened.push(sectionId))
    const face = controller.inject()
    assert.equal(controller.projection().usage.modelSettingsAvailable, true)
    face.onOpenModelSettings('opencode-go')
    face.onOpenModelSettings('deepseek-account')
    face.onOpenModelSettings('unknown-provider')
    assert.deepEqual(opened, ['models', 'account'], '只映射已核实的宿主 section id')
    cleanup()
    assert.equal(disposeCount, 1)
    assert.equal(controller.projection().usage.modelSettingsAvailable, false)
    face.onOpenModelSettings('opencode-go')
    assert.deepEqual(opened, ['models', 'account'], 'cleanup 后不得再导航')
  } finally {
    controller.dispose()
  }
})

await contractCase('controller: usage 偏好写失败时回退本地切换，不伪称已保存', async () => {
  const scope = makeFakeScope({ value: { enabled: false, roles: [] }, base: { enabled: false, roles: [] }, user: undefined })
  scope.setMutateImplementation(() => { throw new Error('offline write failure') })
  const controller = new RolegroupCardController(scope, IDLE_CTX())
  try {
    controller.setUsageEnabled(true)
    await flushMicrotasks()
    assert.equal(controller.usageEnabled, false)
    assert.equal(controller.projection().usage.enabled, false)
    assert.equal(scope.getSnapshot().value.usageEnabled, undefined)
    assert.equal(scope.calls.mutate.length, 1, '实际尝试过且仅尝试过一次偏好写入')
  } finally {
    controller.dispose()
  }
})

// --- refresh-model-catalog-and-add-balances / 5.3-5.4：usage 第三 tab、纯展示视图、窄栏与词典 ---
function withUsageCardFlags(entry, flags = {}) {
  return {
    ...cloneFixture(entry),
    roleRelated: true,
    configured: true,
    collapsible: false,
    stale: false,
    possiblyExpired: false,
    ...flags,
  }
}

function makeUsageRenderProjection(usageOverrides = {}) {
  const projection = makeRenderProjection()
  projection.usage = {
    enabled: true,
    active: true,
    status: 'ready',
    error: null,
    channelAvailable: true,
    providers: [
      withUsageCardFlags(RG_USAGE_WINDOW_ENTRY),
      withUsageCardFlags(RG_USAGE_WALLET_ENTRY),
    ],
    ...usageOverrides,
  }
  return projection
}

function renderUsageTab(projection, dict = renderZh, options = {}) {
  let rendered = renderRoleCard(projection, dict, options)
  const tab = rendered.nodes.find((node) => node.props?.id === 'dsh-rg-tab-usage')
  assert.ok(tab, '必须存在 usage 第三 tab')
  tab.props.onClick()
  rendered = renderRoleCard(projection, dict, options)
  return rendered
}

function ancestorOf(rendered, node) {
  const chain = []
  let parent = rendered.parents.get(node)
  while (parent) {
    chain.push(parent)
    parent = rendered.parents.get(parent)
  }
  return chain
}

const flushTimerZero = () => new Promise((resolve) => setTimeout(resolve, 0))

await contractCase('client-card 5.3a：三 tab 同一数组、点击/方向键/Home/End 循环与焦点、aria/panel、详情与挂载复位', async () => {
  const projection = statsProjectionForRender()
  projection.usage = makeUsageRenderProjection().usage
  const previousDocument = globalThis.document
  const focusCalls = []
  const elements = new Map()
  globalThis.document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { id, focus() { focusCalls.push(id) } })
      return elements.get(id)
    },
    // 本用例只锁 tab 焦点；详情打开/返回涉及的卡片查询不在这里断言。
    querySelector() { return null },
  }
  try {
    let rendered = renderRoleCard(projection)
    let tabs = rendered.nodes.filter((node) => node.props?.role === 'tab')
    assert.equal(tabs.length, 3, 'tab 固定为三项：config/stats/usage')
    assert.deepEqual(tabs.map((node) => node.props.id), [
      'dsh-rg-tab-config', 'dsh-rg-tab-stats', 'dsh-rg-tab-usage',
    ])
    assert.deepEqual(tabs.map((node) => renderedTextOf(node)), [
      renderZh.statsConfigTab, renderZh.statsUsageTab, renderZh.usageBalanceTab,
    ])
    assert.equal(rendered.nodes.find((node) => node.props?.role === 'tablist').props['aria-label'],
      renderZh.statsTablistAria)
    const assertTabState = (selectedId) => {
      const current = rendered.nodes.filter((node) => node.props?.role === 'tab')
      for (const tab of current) {
        const selected = tab.props.id === `dsh-rg-tab-${selectedId}`
        assert.equal(tab.props['aria-selected'], selected ? 'true' : 'false')
        assert.equal(tab.props.tabIndex, selected ? 0 : -1)
        assert.equal(tab.props['aria-controls'], `dsh-rg-panel-${tab.props.id.slice('dsh-rg-tab-'.length)}`)
      }
      const panel = rendered.nodes.find((node) => node.props?.role === 'tabpanel')
      assert.equal(panel.props.id, `dsh-rg-panel-${selectedId}`)
      assert.equal(panel.props['aria-labelledby'], `dsh-rg-tab-${selectedId}`)
    }
    assertTabState('config')

    let usageTab = tabs.find((node) => node.props.id === 'dsh-rg-tab-usage')
    rendered.calls.length = 0
    focusCalls.length = 0
    usageTab.props.onClick()
    await flushTimerZero()
    assert.deepEqual(rendered.calls, [['setStatsActive', false], ['setUsageActive', true]],
      '切到 usage 同时设 stats=false、usage=true')
    assert.deepEqual(focusCalls, ['dsh-rg-tab-usage'], '点击 tab 必须移动实际焦点')
    rendered = renderRoleCard(projection)
    assertTabState('usage')
    assert.ok(rendered.nodes.some((node) => node.props?.['data-usage-panel']),
      'usage panel 必须是独立纯展示视图')
    assert.ok(rendered.nodes.some((node) => node.props?.['data-usage-toggle']))

    const pressKey = async (key, expectedNext) => {
      const current = rendered.nodes.find((node) => node.props?.role === 'tab' && node.props['aria-selected'] === 'true')
      const before = rendered
      before.calls.length = 0
      focusCalls.length = 0
      let prevented = false
      current.props.onKeyDown({ key, preventDefault() { prevented = true } })
      await flushTimerZero()
      assert.equal(prevented, true, `${key} 必须 preventDefault`)
      const expectedId = `dsh-rg-tab-${expectedNext}`
      assert.deepEqual(before.calls, [
        ['setStatsActive', expectedNext === 'stats'],
        ['setUsageActive', expectedNext === 'usage'],
      ], `${key} 必须同步两个 active 位`)
      assert.deepEqual(focusCalls, [expectedId], `${key} 必须把实际焦点移到目标 tab`)
      rendered = renderRoleCard(projection)
      assertTabState(expectedNext)
    }
    await pressKey('ArrowRight', 'config') // usage → config 循环
    await pressKey('ArrowLeft', 'usage') // config → usage 循环
    await pressKey('ArrowLeft', 'stats') // usage → stats
    await pressKey('ArrowRight', 'usage') // stats → usage
    await pressKey('ArrowRight', 'config') // usage → config
    await pressKey('ArrowRight', 'stats')
    await pressKey('Home', 'config')
    await pressKey('End', 'usage')
    await pressKey('Home', 'config')

    // 未知键不处理
    const configTab = rendered.nodes.find((node) => node.props?.id === 'dsh-rg-tab-config')
    let prevented = false
    rendered.calls.length = 0
    configTab.props.onKeyDown({ key: 'Enter', preventDefault() { prevented = true } })
    assert.equal(prevented, false)
    assert.deepEqual(rendered.calls, [])

    // 详情无 tab；openRole/backToList 复位两个 active
    rendered.calls.length = 0
    rendered.nodes.find((node) => node.props?.['data-role-card'] === 'analyst').props.onClick()
    assert.deepEqual(rendered.calls.slice(0, 3), [
      ['selectRole', 'analyst'], ['setStatsActive', false], ['setUsageActive', false],
    ], 'open detail 必须同时复位 stats/usage active')
    rendered = renderRoleCard(projection)
    assert.equal(rendered.nodes.some((node) => node.props?.role === 'tablist'), false, '详情无 tab')
    rendered.calls.length = 0
    rendered.nodes.find((node) => node.props?.['data-back-to-list']).props.onClick()
    // openRole/backToList 都会延迟聚焦；必须在恢复真实 document 前让两个回调结算。
    await flushTimerZero()
    assert.ok(rendered.calls.some((call) => call[0] === 'setStatsActive' && call[1] === false))
    assert.ok(rendered.calls.some((call) => call[0] === 'setUsageActive' && call[1] === false))
    rendered = renderRoleCard(projection)
    assertTabState('config')

    // mount/unmount 复位 stats/usage active
    const scope = makeFakeScope({ value: SECTION_ALL(), base: SECTION_ALL(), user: undefined })
    const controller = new RolegroupCardController(scope, IDLE_CTX())
    const lifecycle = []
    const originalStats = controller.setStatsActive.bind(controller)
    const originalUsage = controller.setUsageActive.bind(controller)
    controller.setStatsActive = (active) => { lifecycle.push(['stats', active]); return originalStats(active) }
    controller.setUsageActive = (active) => { lifecycle.push(['usage', active]); return originalUsage(active) }
    try {
      renderWiredCard(controller)
      flushRenderEffects(controller)
      assert.deepEqual(lifecycle, [['stats', false], ['usage', false]], 'mount 复位两个 active')
      unmountRenderHooks(controller)
      assert.deepEqual(lifecycle.slice(-2), [['stats', false], ['usage', false]], 'unmount 复位两个 active')
    } finally {
      controller.dispose()
    }
  } finally {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
})

await contractCase('client-card 5.3b：窗口严格 rolling→weekly→monthly 纵向，额度/剩余/重置/限流、钱包字符串、未知不写 0/100', async () => {
  const reversed = cloneFixture(RG_OPENCODE_WINDOWS).reverse()
  const projection = makeUsageRenderProjection({
    providers: [
      withUsageCardFlags(RG_USAGE_WINDOW_ENTRY, { windows: reversed }),
      withUsageCardFlags(RG_USAGE_WALLET_ENTRY, { stale: true, possiblyExpired: true }),
      { provider: 'qwen-token-plan-cn', kind: 'wallets', queriedAt: RG_USAGE_QUERIED_AT, wallets: RG_DEEPSEEK_WALLETS },
      { provider: 'deepseek-official', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT, error: { code: 'unavailable', message: 'x' } },
    ],
  })
  const rendered = renderUsageTab(projection)
  const cards = rendered.nodes.filter((node) => node.props?.['data-usage-provider'])
  assert.deepEqual(cards.map((node) => node.props['data-usage-provider']), ['opencode-go', 'deepseek-account'],
    '只渲染两类 provider 卡')
  const allText = renderedTextOf({ props: { children: rendered.nodes } })
  for (const absent of ['qwen-token-plan-cn', 'deepseek-official']) {
    assert.equal(allText.includes(absent), false, `${absent} 不得出现卡片/占位`)
  }
  const windows = rendered.nodes.filter((node) => node.props?.['data-usage-window'])
  assert.deepEqual(windows.map((node) => node.props['data-usage-window']), ['rolling', 'weekly', 'monthly'],
    '窗口必须严格按 rolling→weekly→monthly 纵向排列')
  const rollingText = renderedTextOf(windows[0])
  assert.ok(rollingText.includes('30%') && rollingText.includes('70%'))
  assert.ok(rollingText.includes('2026年11月21日 23:00:00'), '重置时间以 yyyy年MM月dd日 HH:mm:ss + UTC+8 显示')
  assert.ok(rollingText.includes(renderZh.usageWindowOk))
  assert.equal(rollingText.includes(renderZh.usageWindowRateLimited), false)
  const weeklyText = renderedTextOf(windows[1])
  assert.ok(weeklyText.includes('100%') && weeklyText.includes('0%'))
  assert.ok(weeklyText.includes('2026年11月23日 08:00:00'))
  assert.ok(weeklyText.includes(renderZh.usageWindowRateLimited), '窗口限流必须在对应窗口内可见')
  assert.equal(weeklyText.includes(renderZh.usageQueryRateLimited), false)
  const monthlyText = renderedTextOf(windows[2])
  assert.ok(monthlyText.includes('50%') && monthlyText.includes('2026年12月01日 08:00:00'))
  const resetNodes = rendered.nodes.filter((node) => node.props?.['data-usage-resets'])
  assert.deepEqual(resetNodes.map((node) => node.props.title), [
    '2026-11-21T15:00:00.000Z', '2026-11-23T00:00:00.000Z', '2026-12-01T00:00:00.000Z',
  ], '悬浮提示保留原始 ISO，展示格式化不改数据')
  for (const node of resetNodes) assert.equal(node.props['data-time-zone'], 'Asia/Shanghai')

  const deepseekCard = cards.find((node) => node.props['data-usage-provider'] === 'deepseek-account')
  const deepseekText = renderedTextOf(deepseekCard)
  assert.ok(deepseekText.includes(renderZh.usageAccountWalletNotToken), '必须明确账号钱包而非 Token 额度')
  assert.ok(deepseekText.includes(renderZh.usagePossiblyExpired), '旧值与可能过期必须同屏')
  const walletRows = rendered.nodes.filter((node) => node.props?.['data-wallet-kind'])
  assert.deepEqual(walletRows.map((node) => node.props['data-wallet-kind']), ['recharge', 'recharge', 'bonus', 'bonus'])
  assert.deepEqual(walletRows.map((node) => node.props['data-wallet-currency']), ['CNY', 'USD', 'CNY', 'USD'])
  const balanceNodes = rendered.nodes.filter((node) => node.props?.['data-usage-balance'])
  assert.deepEqual(balanceNodes.map((node) => renderedTextOf(node)), [
    '500.00', '12345678901234567890.12', '12.34', '0.00',
  ], '页面按两位小数显示，不转浮点、不合计')
  assert.deepEqual(balanceNodes.map((node) => node.props.title), [
    '500.0000', '12345678901234567890.12345678901234567890', '12.3400', '0E-16',
  ], 'title 必须保留原始金额字符串，展示舍入不改 Host/Remote 数据')
  for (const row of walletRows) {
    assert.ok(renderedTextOf(row).includes('recharge') || renderedTextOf(row).includes('bonus'))
  }

  const unknownProjection = makeUsageRenderProjection({
    providers: [
      withUsageCardFlags(RG_USAGE_WINDOW_ENTRY, {
        windows: [
          { window: 'weekly', status: 'ok', percent: undefined, resetsAt: 'not-a-date' },
          { window: 'rolling', status: 'ok', percent: null, resetsAt: null },
        ],
      }),
      withUsageCardFlags(RG_USAGE_WALLET_ENTRY, {
        wallets: [
          { wallet: 'recharge', currency: 'CNY', balance: null },
          { wallet: 'bonus', currency: '', balance: undefined },
        ],
      }),
    ],
  })
  const unknownRendered = renderUsageTab(unknownProjection)
  const unknownWindows = unknownRendered.nodes.filter((node) => node.props?.['data-usage-window'])
  assert.deepEqual(unknownWindows.map((node) => node.props['data-usage-window']), ['rolling', 'weekly', 'monthly'])
  for (const marker of ['data-usage-used', 'data-usage-remaining', 'data-usage-resets']) {
    const values = unknownRendered.nodes.filter((node) => node.props?.[marker])
    assert.equal(values.length, 3)
    assert.deepEqual(values.map((node) => renderedTextOf(node)), [
      renderZh.usageUnknown, renderZh.usageUnknown, renderZh.usageUnknown,
    ], `${marker}: 缺失/畸形必须为未知，不得写 0/100`)
  }
  const unknownText = renderedTextOf({ props: { children: unknownRendered.nodes } })
  assert.equal(/(?:^|\D)0%|\D100%/.test(unknownText), false, '未知不得被伪造成 0% 或 100%')
  const unknownBalances = unknownRendered.nodes.filter((node) => node.props?.['data-usage-balance'])
  assert.deepEqual(unknownBalances.map((node) => renderedTextOf(node)), [renderZh.usageUnknown, renderZh.usageUnknown])
  const unknownResets = unknownRendered.nodes.filter((node) => node.props?.['data-usage-resets'])
  assert.equal(unknownResets.length, 3)
  for (const node of unknownResets) assert.equal(node.props.title, undefined, '未知时间不得伪造原始 ISO')
})

await contractCase('client-card: 钱包展示两位小数使用 BigInt 字符串舍入，高精度/指数/符号/无效值不伪造', async () => {
  const rawValues = [
    '126.1926255200000000', '12.345', '12.344', '1.999', '-1.999', '0E-16',
    '12345678901234567890.12345678901234567890', '1E2', 'not-a-number', null,
  ]
  const projection = makeUsageRenderProjection({
    providers: [withUsageCardFlags(RG_USAGE_WALLET_ENTRY, {
      wallets: rawValues.map((balance) => ({ wallet: 'recharge', currency: 'CNY', balance })),
    })],
  })
  const rendered = renderUsageTab(projection)
  const balances = rendered.nodes.filter((node) => node.props?.['data-usage-balance'])
  assert.deepEqual(balances.map((node) => renderedTextOf(node)), [
    '126.19', '12.35', '12.34', '2.00', '-2.00', '0.00',
    '12345678901234567890.12', '100.00', renderZh.usageUnknown, renderZh.usageUnknown,
  ])
  assert.equal(balances[0].props.title, '126.1926255200000000', '完整原始值保留在悬浮提示')
  assert.equal(balances[8].props.title, 'not-a-number')
  assert.equal(balances[9].props.title, undefined, '缺失金额不得伪造原值或 0.00')
})

await contractCase('client-card 5.3c：401/403 区分；整请求 429 与窗口限流位置/文案不混用；开关与刷新门槛', async () => {
  const errorProjection = (code) => makeUsageRenderProjection({
    providers: [
      withUsageCardFlags(RG_USAGE_WINDOW_ENTRY, {
        kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
        error: { code, message: RG_USAGE_SECRET_SENTINEL }, windows: undefined,
      }),
      withUsageCardFlags(RG_USAGE_WALLET_ENTRY),
    ],
  })
  let rendered = renderUsageTab(errorProjection('invalid-key'))
  let errorNode = rendered.nodes.find((node) => node.props?.['data-usage-error'] === 'invalid-key')
  assert.ok(errorNode)
  assert.ok(renderedTextOf(errorNode).includes(renderZh.usageInvalidKey))
  assert.equal(renderedTextOf(errorNode).includes(renderZh.usageNoEntitlement), false)
  // 只检查实际可见文本与宿主属性。函数组件的 usage 输入 props 合法地携带原始 Remote entry；
  // 把这些中间 props 也序列化会把“输入含 error.message”误报成“DOM 泄露”。
  const visibleErrorText = renderedTextOf({ props: { children: rendered.nodes } })
  assert.equal(visibleErrorText.includes(RG_USAGE_SECRET_SENTINEL), false,
    '视图按固定 code 映射文案，不渲染原始 error.message')
  for (const node of rendered.nodes) {
    const { children: _children, ...hostAttributes } = node.props ?? {}
    assert.equal(JSON.stringify(hostAttributes).includes(RG_USAGE_SECRET_SENTINEL), false,
      `${String(node.type)} 的宿主属性不得包含原始 error.message`)
  }

  rendered = renderUsageTab(errorProjection('no-entitlement'))
  errorNode = rendered.nodes.find((node) => node.props?.['data-usage-error'] === 'no-entitlement')
  assert.ok(errorNode)
  assert.ok(renderedTextOf(errorNode).includes(renderZh.usageNoEntitlement))
  assert.equal(renderedTextOf(errorNode).includes(renderZh.usageInvalidKey), false)
  assert.notEqual(renderZh.usageInvalidKey, renderZh.usageNoEntitlement)

  assert.notEqual(renderZh.usageQueryRateLimited, renderZh.usageWindowRateLimited)
  rendered = renderUsageTab(errorProjection('query-rate-limited'))
  const queryError = rendered.nodes.find((node) => node.props?.['data-usage-error'] === 'query-rate-limited')
  assert.ok(queryError, '整请求 429 必须在 provider 错误区')
  assert.ok(renderedTextOf(queryError).includes(renderZh.usageQueryRateLimited))
  assert.equal(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.usageWindowRateLimited), false,
    '整请求 429 不得使用窗口限流文案')

  rendered = renderUsageTab(makeUsageRenderProjection())
  const windowNodes = rendered.nodes.filter((node) => node.props?.['data-usage-window'])
  assert.ok(renderedTextOf(windowNodes[1]).includes(renderZh.usageWindowRateLimited))
  assert.equal(renderedTextOf({ props: { children: rendered.nodes } }).includes(renderZh.usageQueryRateLimited), false,
    '窗口限流不得使用整请求 429 文案')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-error']), false)

  // 开关与刷新
  const enabledProjection = makeUsageRenderProjection()
  rendered = renderUsageTab(enabledProjection)
  const toggle = rendered.nodes.find((node) => node.props?.['data-usage-toggle'])
  assert.equal(toggle.type, 'input')
  assert.equal(toggle.props.type, 'checkbox')
  assert.equal(toggle.props.role, 'switch')
  assert.equal(toggle.props.checked, true)
  assert.equal(toggle.props['aria-checked'], 'true')
  let refresh = rendered.nodes.find((node) => node.props?.['data-usage-refresh'])
  assert.equal(refresh.props.disabled, false)
  refresh.props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'refreshUsage'))
  toggle.props.onChange({ target: { checked: false } })
  assert.ok(rendered.calls.some((call) => call[0] === 'setUsageEnabled' && call[1] === false))

  const closedProjection = makeUsageRenderProjection({ enabled: false, active: true, status: 'idle', providers: [] })
  rendered = renderUsageTab(closedProjection)
  const closedToggle = rendered.nodes.find((node) => node.props?.['data-usage-toggle'])
  assert.equal(closedToggle.props.checked, false)
  refresh = rendered.nodes.find((node) => node.props?.['data-usage-refresh'])
  assert.equal(refresh.props.disabled, true, '关闭总开关时手动刷新禁用')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-provider']), false)
  const closedText = renderedTextOf({ props: { children: rendered.nodes } })
  assert.equal(closedText.includes('500.0000') || closedText.includes('30%'), false, '关闭时不显示任何数值')
  closedToggle.props.onChange({ target: { checked: true } })
  assert.ok(rendered.calls.some((call) => call[0] === 'setUsageEnabled' && call[1] === true))

  const inactiveProjection = makeUsageRenderProjection({ enabled: true, active: false, providers: [] })
  rendered = renderUsageTab(inactiveProjection)
  assert.equal(rendered.nodes.find((node) => node.props?.['data-usage-refresh']).props.disabled, true,
    'tab 未激活时手动刷新也禁用')

  const legacy = makeRenderProjection()
  let legacyRendered
  assert.doesNotThrow(() => { legacyRendered = renderUsageTab(legacy) })
  assert.ok(legacyRendered.nodes.some((node) => node.props?.['data-usage-panel']), '旧 fixture 缺 usage 字段不崩')
  assert.equal(legacyRendered.nodes.some((node) => node.props?.['data-usage-provider']), false)
})

await contractCase('client-card: 已有旧值时 401/403/429 与旧窗口同屏，下一次成功清除错误', async () => {
  const controller = new RolegroupCardController(makeScopeWithUsageRoles(), IDLE_CTX())
  const reader = makeDeferredUsageReader()
  try {
    await enableUsageForTest(controller, reader)
    reader.pending[0].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await flushMicrotasks()
    for (const [index, code, copy] of [
      [1, 'invalid-key', renderZh.usageInvalidKey],
      [2, 'no-entitlement', renderZh.usageNoEntitlement],
      [3, 'query-rate-limited', renderZh.usageQueryRateLimited],
    ]) {
      const reading = controller.refreshUsage()
      reader.pending[index].resolve(makeUsageOkResponse([
        {
          provider: 'opencode-go', kind: 'error', queriedAt: RG_USAGE_QUERIED_AT,
          error: { code, message: `unsafe ${RG_USAGE_SECRET_SENTINEL}` },
        },
        cloneFixture(RG_USAGE_WALLET_ENTRY),
      ]))
      await reading
      const provider = controller.projection().usage.providers.find((item) => item.provider === 'opencode-go')
      assert.equal(provider.kind, 'usage-windows', `${code}: 旧窗口仍保留`)
      assert.equal(provider.error.code, code, `${code}: 本轮错误必须独立投影`)
      assert.equal(provider.possiblyExpired, true)
      const rendered = renderUsageTab(controller.projection())
      const card = rendered.nodes.find((node) => node.props?.['data-usage-provider'] === 'opencode-go')
      const alert = rendered.nodes.find((node) => node.props?.role === 'alert'
        && node.props?.['data-usage-error'] === code)
      assert.ok(alert, `${code}: 旧卡片上方必须显示本轮错误`)
      assert.ok(renderedTextOf(card).includes(copy))
      assert.ok(renderedTextOf(card).includes('30%'), `${code}: 旧百分比不得消失`)
      assert.equal(renderedTextOf(card).includes(RG_USAGE_SECRET_SENTINEL), false)
    }
    const recovered = controller.refreshUsage()
    reader.pending[4].resolve(makeUsageOkResponse(cloneFixture(RG_USAGE_SUCCESS_PAYLOAD)))
    await recovered
    const provider = controller.projection().usage.providers.find((item) => item.provider === 'opencode-go')
    assert.equal(provider.error, undefined, '后续成功必须清除本轮错误')
    assert.equal(provider.possiblyExpired, false)
    const rendered = renderUsageTab(controller.projection())
    assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-provider'] === 'opencode-go'), true)
    assert.equal(rendered.nodes.filter((node) => node.props?.role === 'alert').length, 0)
  } finally {
    controller.dispose()
  }
})

await contractCase('client-card 5.3d：未配置入口与可接入折叠区；角色相关/已配置不可折叠；无导航面显示手动说明', async () => {
  const opencode = withUsageCardFlags(RG_USAGE_WINDOW_ENTRY, {
    kind: 'unconfigured', reason: 'missing-credentials', unknown: undefined,
    windows: undefined, configured: false, roleRelated: true, collapsible: false,
  })
  const deepseek = withUsageCardFlags(RG_USAGE_WALLET_ENTRY, {
    kind: 'unconfigured', reason: 'missing-profile', wallets: undefined,
    configured: false, roleRelated: false, collapsible: true,
  })
  const projection = makeUsageRenderProjection({ providers: [opencode, deepseek] })

  let rendered = renderUsageTab(projection, renderZh, { onOpenModelSettings: () => {} })
  const details = rendered.nodes.find((node) => node.props?.['data-usage-collapsible'])
  assert.ok(details && details.type === 'details')
  assert.equal(details.props.open ?? false, false, '可接入区默认折叠')
  const summary = rendered.nodes.find((node) => node.type === 'summary'
    && (rendered.parents.get(node) === details || ancestorOf(rendered, node).includes(details)))
  const summaryText = renderedTextOf(summary)
  assert.ok(summaryText.includes(renderZh.usageConnectableTitle))
  assert.ok(summaryText.includes('deepseek-account'))
  assert.ok(summaryText.includes(renderZh.usageUnconfigured), '折叠摘要仍必须显示未配置')
  const opencodeCard = rendered.nodes.find((node) => node.props?.['data-usage-provider'] === 'opencode-go')
  const deepseekCard = rendered.nodes.find((node) => node.props?.['data-usage-provider'] === 'deepseek-account')
  assert.ok(opencodeCard && renderedTextOf(opencodeCard).includes(renderZh.usageUnconfigured))
  assert.equal(ancestorOf(rendered, opencodeCard).includes(details), false, '角色相关未配置必须在主列表')
  assert.equal(ancestorOf(rendered, deepseekCard).includes(details), true, '无关且未配置放在折叠区')
  assert.ok(renderedTextOf(opencodeCard).includes(renderZh.usageMissingCredentialsHint))
  assert.ok(renderedTextOf(deepseekCard).includes(renderZh.usageMissingProfileHint))
  const settingsButtons = rendered.nodes.filter((node) => node.props?.['data-usage-open-settings'])
  assert.deepEqual(settingsButtons.map((node) => node.props['data-usage-open-settings']), ['opencode-go', 'deepseek-account'])
  settingsButtons[1].props.onClick()
  assert.ok(rendered.calls.some((call) => call[0] === 'onOpenModelSettings' && call[1] === 'deepseek-account'),
    '展开区内的配置入口可到达对应 provider')
  assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-manual-settings']), false)

  rendered = renderUsageTab(projection)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-open-settings']), false,
    '无导航面时不得伪造按钮')
  const manual = rendered.nodes.filter((node) => node.props?.['data-usage-manual-settings'])
  assert.deepEqual(manual.map((node) => node.props['data-usage-manual-settings']), ['opencode-go', 'deepseek-account'])
  assert.ok(renderedTextOf(manual[0]).includes('opencode-go'))
  assert.ok(renderedTextOf(manual[1]).includes('deepseek-account'))
  assert.ok(renderedTextOf(manual[0]).includes(renderZh.usageManualModelSettings))
  assert.ok(renderedTextOf(rendered.nodes.find((node) => node.props?.['data-usage-collapsible'])).includes(renderZh.usageUnconfigured))

  const notCollapsible = makeUsageRenderProjection({
    providers: [
      withUsageCardFlags(opencode, { collapsible: false, configured: false, roleRelated: true }),
      withUsageCardFlags(RG_USAGE_WALLET_ENTRY, { configured: true, roleRelated: false, collapsible: false }),
    ],
  })
  rendered = renderUsageTab(notCollapsible)
  assert.equal(rendered.nodes.some((node) => node.props?.['data-usage-collapsible']), false,
    '已配置或被角色使用（含 fallback）的 provider 不得被折叠隐藏')
  assert.equal(rendered.nodes.filter((node) => node.props?.['data-usage-provider']).length, 2)

  // 两个“无角色使用且未配置”的 provider 各有独立 details；展开一项不得展开另一项。
  const twoCollapsible = makeUsageRenderProjection({
    providers: [
      withUsageCardFlags(opencode, { roleRelated: false, collapsible: true }),
      withUsageCardFlags(deepseek, { roleRelated: false, collapsible: true }),
    ],
  })
  rendered = renderUsageTab(twoCollapsible)
  const independentDetails = rendered.nodes.filter((node) => node.props?.['data-usage-collapsible'])
  assert.deepEqual(independentDetails.map((node) => node.props['data-usage-collapsible']),
    ['opencode-go', 'deepseek-account'], '每个可接入 provider 必须有独立折叠控制')
  assert.equal(independentDetails[0].props.open ?? false, false)
  assert.equal(independentDetails[1].props.open ?? false, false)
  independentDetails[0].props.open = true
  assert.equal(independentDetails[0].props.open, true)
  assert.equal(independentDetails[1].props.open ?? false, false, '展开 opencode 不得展开 deepseek')
  for (const detailsNode of independentDetails) {
    assert.ok(renderedTextOf(detailsNode).includes(detailsNode.props['data-usage-collapsible']))
    assert.ok(renderedTextOf(detailsNode).includes(renderZh.usageUnconfigured))
  }
})

await contractCase('client-usage 5.4：720px 局部根节点、三窗口纵向、三列 tab，新样式仅 DSH token 且无内滚动', async () => {
  const styles = readFileSync(fileURLToPath(new URL('../src/client/styles.js', import.meta.url)), 'utf8')
  const start = styles.indexOf('// Role usage & balances UI:')
  assert.notEqual(start, -1)
  const usageCss = styles.slice(start)
  assert.ok(usageCss.includes('.dsh-rg-usagePanel{width:100%;max-width:720px;min-width:0;box-sizing:border-box;'),
    'usage 根节点必须精确 width:100%; max-width:720px; min-width:0; box-sizing:border-box')
  assert.ok(/\.dsh-rg-usageWindows\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(usageCss),
    '三窗口必须是单列纵向布局')
  assert.ok(/\.dsh-rg-statsTabs\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(styles),
    'tabs 必须为三项三列')
  assert.equal(/#(?:[0-9a-f]{3,8})\b/i.test(usageCss), false, 'usage 新样式不得复制原型 hex')
  assert.ok(usageCss.includes('var(--dsw-alias-'), '新颜色必须使用 DSH token')
  assert.equal(/overflow-y\s*:\s*auto/.test(usageCss), false, 'usage 不得新增内部纵向滚动')
  const cardRuleBody = (styles.match(/\.dsh-rg-card\{([^}]*)\}/)?.[1] ?? '')
  assert.equal(/(?:^|[;{])\s*(?:max-width|width)\s*:/.test(cardRuleBody), false,
    '不得修改 .dsh-rg-card 宽度或把 720px 写到宿主壳')
  assert.equal(/@container[^{]*\{[^}]*\.dsh-rg-usagePanel\{[^}]*max-width:720px/.test(usageCss), false,
    '720px 是本地内容上限，不依赖/篡改宿主壳宽度')
  assert.ok(usageCss.includes('.dsh-rg-usageCard'), 'usage 样式具有独立卡片层级')
  const usageViewSource = readFileSync(fileURLToPath(new URL('../src/client/views/usage-balance.jsx', import.meta.url)), 'utf8')
  assert.equal(usageViewSource.includes("t('usageIntro')"), false, '额度页不得再渲染功能解释长文案')
  assert.equal(Object.hasOwn(renderZh, 'usageIntro'), false)
  assert.equal(Object.hasOwn(renderEn, 'usageIntro'), false)
  assert.equal(usageCss.includes('.dsh-rg-usageIntro'), false, '删除文案后不得遗留无用样式')
})

await contractCase('delivery 5.5：客户端产物包含第三 tab/usage mount，且 secret sentinel 不进入 bundle', async () => {
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  assert.equal(bundle.includes(RG_USAGE_SECRET_SENTINEL), false, 'USAGE secret sentinel 不得进入客户端产物')
  assert.ok(bundle.includes('dsh-rolegroup: usage remote'), '产物必须包含独立 usage Remote effect')
  assert.ok(bundle.includes('data-usage-panel'), '产物必须包含 usage 纯展示视图')
  // tab id 由共享数组经模板生成，产物没有字面量 dsh-rg-tab-usage；词典 key 是该第三项的构建证据。
  assert.ok(bundle.includes('usageBalanceTab'), '产物必须包含第三 tab 的词典项')
})

// --- v0.3 GUI 面板 T5c：源码卫生——client 源与 lib 产物均不含字面 NUL 字节（plans/v0.3-gui-panel.md §4 T5，v0.3/AC-28c）---
// 背景：controller.js 的 keyOf 曾写入一个字面 NUL 字节（offset 10998），使 file/grep 把源码当二进制，
// 让基于 grep 的断言（如 AC-27 零浏览器依赖检查）失去可见性。运行时语义不受影响（JS 字符串可含 NUL），
// 故修复为用转义序列 \u0000 表达同一分隔符；此断言防回归。

await okAsync('源码卫生：src/client/*.{js,jsx} 与 lib/*.js 均不含 NUL 字节（v0.3/AC-28c）', async () => {
  const { readdirSync } = await import('node:fs')
  const dirs = [
    { dir: new URL('../src/client/', import.meta.url), exts: ['.js', '.jsx'] },
    { dir: new URL('../lib/', import.meta.url), exts: ['.js'] },
  ]
  for (const { dir, exts } of dirs) {
    for (const name of readdirSync(fileURLToPath(dir))) {
      if (!exts.some((ext) => name.endsWith(ext))) continue
      const filePath = fileURLToPath(new URL(name, dir))
      const buf = readFileSync(filePath)
      const offset = buf.indexOf(0)
      assert.equal(offset, -1, `${filePath} 含字面 NUL 字节，偏移 ${offset}——须用转义序列（如 \\u0000）表达`)
    }
  }
  // 产物单独点名：重建后的 lib/client.js 也不得有 NUL（esbuild 会把 \u0000 输出为 \0 转义）
  const bundle = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)))
  assert.equal(bundle.indexOf(0), -1, 'lib/client.js 含字面 NUL 字节')
})

globalThis.fetch = realFetch
console.log(`\n${passed} passed`)
if (contractFailures.length > 0) {
  console.error(`\n${contractFailures.length} contract case(s) not satisfied (red until implementation):`)
  for (const failure of contractFailures) {
    const message = String(failure.error?.message ?? failure.error).split('\n')[0]
    console.error(`  - ${failure.label}：${message}`)
  }
  process.exitCode = 1
}
