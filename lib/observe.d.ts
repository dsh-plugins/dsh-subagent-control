/**
 * 宿主侧观测：枚举子代理树、读取每个子代理的日志折叠与投影，产出视图。
 *
 * 日志优先走活跃会话，会话不在内存时退回持久化快照——两条路径都在
 * `sessionQuery.observeSession` 后面，本模块只描述要什么，不关心从哪读。
 *
 * 单个子代理读不通时记一条诊断继续往下走：外部任务没有本地会话，历史也可能
 * 被清理，一颗坏果不该打挂整棵树。
 */
import type { Context } from '@deepseek-ai/cordis';
import type { SessionId } from '@deepseek-ai/dsh-session';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { DigestOptions } from './digest.js';
import type { ObservationView, TargetView } from './view.js';
/** 观测所需的外围参数。 */
export interface ObserveOptions extends DigestOptions {
    /** 计算"多久以前"与活跃时长所用的当前时间。 */
    readonly now: number;
}
/**
 * 观测调用者的整棵子代理子树，不含调用者自己。
 * @param ctx - 携带 sessionQuery、subagents、agents 的上下文。
 * @param callerId - 调用者自己的会话 id。
 * @param options - 折叠与展示参数。
 * @param signal - 取消信号。
 * @returns 全部可读子代理与读不通的分支。
 */
export declare function observeTree(ctx: Context, callerId: SessionId, options: ObserveOptions, signal: AbortSignal): Promise<ObservationView>;
/**
 * 按名字定位并观测一个子代理。
 * @param ctx - 携带 sessionQuery、subagents、agents 的上下文。
 * @param caller - 调用者 Agent。
 * @param name - `list_agents` 给出的名字、树内的相对路径，或子树内的会话 id。
 * @param options - 折叠与展示参数。
 * @param signal - 取消信号。
 * @returns 目标子代理视图。
 */
export declare function observeOne(ctx: Context, caller: Agent, name: string, options: ObserveOptions, signal: AbortSignal): Promise<TargetView>;
