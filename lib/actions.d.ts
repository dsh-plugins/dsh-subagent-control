/**
 * 主动动作：压缩目标上下文、切换目标模型、中断目标回合、向其投递消息。
 *
 * 四个动作都先在目录里验证目标是调用者的下级，再交给对应服务执行；
 * 目标不在内存时只有中断与投递可用，压缩与切换模型需要常驻 Agent。
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
/** 一个可施加于子代理的动作。 */
export type ControlAction = 'compact' | 'model' | 'interrupt' | 'wake';
/** 一次控制请求；字段按动作取用。 */
export interface ControlRequest {
    /** `list_agents` 给出的名字，或子树内的会话 id。 */
    readonly agent: string;
    /** 要执行的动作。 */
    readonly action: ControlAction;
    /** 切换模型时的 provider。 */
    readonly provider?: string;
    /** 切换模型时的模型 id。 */
    readonly model?: string;
    /** 切换模型时的推理档位；省略表示用适配器默认值。 */
    readonly reasoningEffort?: string;
    /** 唤醒或投递时发送的文本。 */
    readonly message?: string;
}
/**
 * 执行一次控制请求。
 * @param ctx - 携带 subagents、agents、llm 与可选 compaction 的上下文。
 * @param caller - 调用者 Agent。
 * @param request - 目标名与动作参数。
 * @param signal - 取消信号。
 * @returns 模型可读的结果说明。
 */
export declare function runControl(ctx: Context, caller: Agent, request: ControlRequest, signal: AbortSignal): Promise<string>;
