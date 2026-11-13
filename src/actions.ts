/**
 * 主动动作：压缩目标上下文、切换目标模型、中断目标回合、向其投递消息。
 *
 * 四个动作都先在目录里验证目标是调用者的下级，再交给对应服务执行；
 * 目标不在内存时只有中断与投递可用，压缩与切换模型需要常驻 Agent。
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-compaction'
import { requireChild } from './tree.js'

/** 一个可施加于子代理的动作。 */
export type ControlAction = 'compact' | 'model' | 'interrupt' | 'wake'

/** 一次控制请求；字段按动作取用。 */
export interface ControlRequest {
  /** `list_agents` 给出的名字，或子树内的会话 id。 */
  readonly agent: string
  /** 要执行的动作。 */
  readonly action: ControlAction
  /** 切换模型时的 provider。 */
  readonly provider?: string
  /** 切换模型时的模型 id。 */
  readonly model?: string
  /** 切换模型时的推理档位；省略表示用适配器默认值。 */
  readonly reasoningEffort?: string
  /** 唤醒或投递时发送的文本。 */
  readonly message?: string
}

/** 压缩失败的稳定解释。 */
const COMPACTION_FAILURES: Readonly<Record<string, string>> = {
  busy: '目标正忙或有另一笔压缩在进行，稍后重试。',
  cancelled: '压缩被取消。',
  changed: '选定的历史在替换前发生了变化，本次尝试已记入会话日志。',
  summary: '压缩未能产出可用摘要，本次尝试已记入会话日志。',
  commit: '压缩未干净结束，部分历史可能已改变，重试前先查看目标状态。',
  persistence: '压缩已完成，但会话保存失败。',
}

/** 从错误对象上读一个字符串字段。 */
function stringProperty(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const field = (value as Record<string, unknown>)[key]
  return typeof field === 'string' ? field : undefined
}

/** 把压缩失败翻译成模型可读的解释。 */
function compactionFailure(error: unknown): string | undefined {
  if (stringProperty(error, 'name') !== 'ManualCompactionError') return undefined
  const code = stringProperty(error, 'code')
  if (code === undefined) return undefined
  const text = COMPACTION_FAILURES[code] ?? stringProperty(error, 'message') ?? '原因未知。'
  return `压缩失败（${code}）：${text}`
}

/** 取目标当前常驻 Agent，缺失时给出可执行的解释。 */
function requireLiveAgent(ctx: Context, targetId: SessionId): Agent {
  const agent = ctx.agents.get(targetId)
  if (agent === undefined) {
    throw new Error('目标子代理当前没有常驻 Agent（已结束或被回收）；只有 interrupt 和 wake 能在该状态下使用。')
  }
  return agent
}

/** 压缩目标的上下文。 */
async function compact(ctx: Context, targetId: SessionId, signal: AbortSignal): Promise<string> {
  const agent = requireLiveAgent(ctx, targetId)
  const compaction = ctx.get('compaction')
  if (compaction === undefined) {
    throw new Error('当前组合未装载压缩后端，ctx.compaction 不可用，无法主动压缩。')
  }
  let result
  try {
    result = await compaction.compactNow(agent, signal)
  } catch (error) {
    if (signal.aborted) throw error
    const translated = compactionFailure(error)
    if (translated === undefined) throw error
    throw new Error(translated)
  }
  if (result === null) return '目标没有可安全压缩的历史，未做改动。'
  return `已压缩 ${result.shadowedSeqs.length} 条历史，释放约 ${result.shadowedTokenCount} tokens。`
}

/** 切换目标后续请求的模型与推理档位。 */
async function switchModel(
  ctx: Context,
  targetId: SessionId,
  request: ControlRequest,
  signal: AbortSignal,
): Promise<string> {
  const { provider, model } = request
  if (provider === undefined || model === undefined) {
    throw new Error('action=model 需要同时提供 provider 与 model。')
  }
  const agent = requireLiveAgent(ctx, targetId)
  const llm = ctx.get('llm')
  if (llm === undefined) {
    throw new Error('当前组合未装载 LLM 服务，无法校验模型路由。')
  }
  const info = await llm.resolveModelInfo(provider, model, signal)
  const efforts = info.reasoning?.efforts ?? []
  const requested = request.reasoningEffort
  if (requested !== undefined && !efforts.some(candidate => String(candidate.id) === requested)) {
    const available = efforts.length === 0
      ? '该模型不声明推理档位。'
      : `可选档位：${efforts.map(candidate => String(candidate.id)).join(', ')}。`
    throw new Error(`模型 ${provider}/${model} 不支持推理档位 "${requested}"；${available}`)
  }
  const previous = agent.model.current()
  agent.model.select({
    provider,
    model,
    ...requested === undefined ? {} : { reasoningEffort: requested as ReasoningEffortId },
  })
  const from = previous === undefined ? '未记录' : `${previous.provider}/${previous.model}`
  const to = requested === undefined ? `${provider}/${model}` : `${provider}/${model}（${requested}）`
  return `已把 ${from} 切换为 ${to}，对目标的下一个步骤生效。`
}

/**
 * 中断目标当前回合。
 *
 * 措辞必须与实际发生的事一致。只有"本地 Agent 存在且正在跑回合"时才能说会
 * 停止回合：常驻但空闲的目标收到中断什么也不会发生，外部任务没有本地 Agent
 * 却有真实执行在跑，把后者说成空操作会让模型误以为目标还在干活。
 * @param ctx - 携带 subagents 与 agents 的上下文。
 * @param caller - 发起中断的调用者 Agent。
 * @param targetId - 目标会话 id。
 * @param mode - 目标的目录模式。
 * @returns 模型可读的结果说明。
 */
function interrupt(ctx: Context, caller: Agent, targetId: SessionId, mode: string): string {
  const agent = ctx.agents.get(targetId)
  ctx.subagents.interrupt(targetId, { kind: 'ancestor', agent: caller })
  if (mode === 'external') {
    return '目标是外部任务，没有本地会话；中断请求已发出，其执行若仍在进行会被停止，之后不能再续跑。'
  }
  if (agent === undefined) {
    return '目标当前没有常驻 Agent，终止后不会有进行中的回合；中断请求已发出，无执行时为空操作。'
  }
  if (agent.status !== 'running') {
    return '目标当前空闲，没有进行中的回合；中断请求已发出并被接受为空操作。'
  }
  return '已发出中断信号；目标会停止当前回合，已排队但未被领取的消息保留。'
}

/** 向目标投递一条消息，空闲或已结束的目标会因此恢复运行。 */
async function wake(
  ctx: Context,
  caller: Agent,
  targetId: SessionId,
  message: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  if (message === undefined || message.trim().length === 0) {
    throw new Error('action=wake 需要提供非空的 message。')
  }
  const content: ContentBlock[] = [{ type: 'text', text: message }]
  const messageId = await ctx.subagents.sendMessage(caller, targetId, content, { signal })
  return `消息已投递（inbox ${String(messageId)}）；目标会在下一个步骤或新回合中收到它。`
}

/**
 * 执行一次控制请求。
 * @param ctx - 携带 subagents、agents、llm 与可选 compaction 的上下文。
 * @param caller - 调用者 Agent。
 * @param request - 目标名与动作参数。
 * @param signal - 取消信号。
 * @returns 模型可读的结果说明。
 */
export async function runControl(
  ctx: Context,
  caller: Agent,
  request: ControlRequest,
  signal: AbortSignal,
): Promise<string> {
  const entry = await requireChild(ctx, caller, request.agent, signal)
  const targetId = entry.id
  switch (request.action) {
    case 'compact':
      return compact(ctx, targetId, signal)
    case 'model':
      return switchModel(ctx, targetId, request, signal)
    case 'interrupt':
      return interrupt(ctx, caller, targetId, entry.mode)
    case 'wake':
      return wake(ctx, caller, targetId, request.message, signal)
  }
}
