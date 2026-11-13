/**
 * 子代理树的成员判定与命名。
 *
 * 名字解析交给 `subagents.resolveName`，但解析结果必须再回目录里验证一次：
 * 该服务会把无法匹配的文本原样当作会话 id 返回，只靠它无法把观测和动作限定在
 * 调用者自己的子树内。
 *
 * 命名有两套口径：`listDescendants(caller)` 的 `path` 相对调用者，而
 * `resolveName` 与官方 `list_agents` 的名字相对树根。主代理自己当调用者时两者
 * 重合，嵌套子代理当调用者时不重合。所以本地一律用调用者相对的路径做展示与
 * 查找，同时把会话 id 一并交给模型，保证任何一层都能 round-trip。
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SubagentDescendantListEntry } from '@deepseek-ai/dsh-subagent'

/** 目录里可读的一行子代理记录。 */
export type ChildEntry = Extract<SubagentDescendantListEntry, { kind: 'child' }>

/**
 * 展示名：优先调用者相对的斜杠路径，其次目录名，最后会话 id。
 * @param entry - 目录行。
 * @returns 可读的名字。
 */
export function describeName(entry: ChildEntry): string {
  // 一次性子代理的目录项没有 name 字段，只有可继续与外部任务才有。
  const name = entry.mode === 'one-shot' ? undefined : entry.name
  return entry.path ?? name ?? String(entry.id)
}

/**
 * 解析一个必须属于调用者子树的子代理。
 *
 * 先按调用者相对路径精确匹配，再退回 `resolveName`（它按树根口径解析名字，
 * 并把无法匹配的文本当成会话 id）。两条路径都要回目录验证成员关系。
 * @param ctx - 携带 subagents 的上下文。
 * @param caller - 调用者 Agent。
 * @param name - 展示名、树内路径或会话 id。
 * @param signal - 取消信号。
 * @returns 该子代理的目录行。
 * @throws 名字不在树内时抛出，说明本工具的作用域边界。
 */
export async function requireChild(
  ctx: Context,
  caller: Agent,
  name: string,
  signal: AbortSignal,
): Promise<ChildEntry> {
  const entries = await ctx.subagents.listDescendants(caller.id, signal)
  const children = entries.filter(
    (candidate): candidate is ChildEntry => candidate.kind === 'child',
  )
  const local = children.find(candidate => describeName(candidate) === name || String(candidate.id) === name)
  if (local !== undefined) return local
  const resolved = await ctx.subagents.resolveName(caller, name, signal)
  const matched = children.find(candidate => candidate.id === resolved)
  if (matched === undefined) {
    throw new Error(`子代理 "${name}" 不在当前 Agent 的子代理树内；本工具只能作用在自己的下级子代理上。`)
  }
  return matched
}
