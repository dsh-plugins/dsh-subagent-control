/**
 * 子代理控制插件：给主代理一份可读的子代理工作摘要，以及压缩、切换模型、
 * 中断、投递消息四类主动动作。
 *
 * @module @dsh-plugin/dsh-subagent-control
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { runControl } from './actions.js';
import { Config, MAX_ENTRIES, resolveConfig } from './config.js';
import { formatDetail, formatList } from './format.js';
import { observeOne, observeTree } from './observe.js';
export { Config } from './config.js';
/** 插件名，与 package.json 的 name 一致。 */
export const name = '@dsh-plugin/dsh-subagent-control';
export const inject = ['tools', 'subagents', 'agents', 'sessionQuery'];
/** 摘要条目数的合法区间，与配置 schema 保持一致。 */
const ENTRY_RANGE = { min: 1, max: MAX_ENTRIES };
/** 控制动作的枚举值。 */
const ACTIONS = ['compact', 'model', 'interrupt', 'wake'];
/**
 * 注册两个工具。
 * @param ctx - 携带 tools、subagents、agents 与 sessionQuery 的上下文。
 * @param config - 插件配置。
 */
export function apply(ctx, config = {}) {
    const resolved = resolveConfig(config);
    if (resolved.status) {
        ctx.tools.register(defineTool({
            name: 'subagent_status',
            description: 'Inspect subagents below this agent: activity, model, context occupancy and a digest of their '
                + 'assistant output plus tool inputs. Omit `agent` to list every descendant on one line each. '
                + 'The digest excludes reasoning and tool output. Callers can only read their own descendants.',
            parameters: {
                agent: {
                    type: 'string',
                    description: 'Target subagent name from list_agents (for example `reviewer` or `reviewer/checker`), '
                        + 'or its session id. Omit to list all descendants.',
                },
                limit: {
                    oneOf: [{ type: 'integer' }, { type: 'string', const: '' }],
                    description: `Digest entries to keep (${ENTRY_RANGE.min}-${ENTRY_RANGE.max}). `
                        + 'Defaults to the plugin configuration.',
                },
            },
            output: {
                schema: { type: 'string' },
                render: (_args, value) => [{ type: 'text', text: String(value) }],
            },
            // 只读会话日志与投影，不触碰任何可变状态。
            isConcurrencySafe: () => true,
            async execute(args, exec) {
                const caller = exec.agent;
                if (caller === undefined) {
                    throw new Error('subagent_status requires a calling agent (exec.agent was undefined)');
                }
                const limit = args.limit === '' || args.limit === undefined ? resolved.entries : args.limit;
                if (limit < ENTRY_RANGE.min || limit > ENTRY_RANGE.max) {
                    throw new Error(`limit must be between ${ENTRY_RANGE.min} and ${ENTRY_RANGE.max}`);
                }
                const now = Date.now();
                const options = { entries: limit, entryChars: resolved.entryChars, now };
                if (args.agent === undefined || args.agent === '') {
                    const view = await observeTree(ctx, caller.id, options, exec.signal);
                    return formatList(view, now);
                }
                const target = await observeOne(ctx, caller, args.agent, options, exec.signal);
                return formatDetail(target, now, limit);
            },
        }));
    }
    if (!resolved.control)
        return;
    ctx.tools.register(defineTool({
        name: 'subagent_control',
        description: 'Act on a subagent below this agent. `compact` condenses its older history to free context; '
            + '`model` switches the provider, model and reasoning effort of its future requests; '
            + '`interrupt` stops its current turn; `wake` delivers a message and resumes an idle or finished child. '
            + '`compact` and `model` need a resident agent; `interrupt` and `wake` work regardless.',
        parameters: {
            agent: {
                type: 'string',
                required: true,
                description: 'Target subagent name from list_agents, or its session id.',
            },
            action: {
                type: 'string',
                required: true,
                enum: ACTIONS,
                description: 'Operation to perform.',
            },
            provider: {
                type: 'string',
                description: 'Required with `model`: the registered LLM provider id.',
            },
            model: {
                type: 'string',
                description: 'Required with `provider`: the exact model id.',
            },
            reasoning_effort: {
                type: 'string',
                description: 'Optional with `model`: a reasoning effort the target model advertises. '
                    + 'Omit to follow the adapter default.',
            },
            message: {
                type: 'string',
                description: 'Required with `wake`: the text to deliver to the subagent.',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: String(value) }],
        },
        // 会改写目标会话或路由，不允许与同批其它调用并发执行。
        isConcurrencySafe: () => false,
        async execute(args, exec) {
            const caller = exec.agent;
            if (caller === undefined) {
                throw new Error('subagent_control requires a calling agent (exec.agent was undefined)');
            }
            return runControl(ctx, caller, {
                agent: args.agent,
                action: args.action,
                ...args.action === 'model' && args.provider ? { provider: args.provider } : {},
                ...args.action === 'model' && args.model ? { model: args.model } : {},
                ...args.action === 'model' && args.reasoning_effort ? { reasoningEffort: args.reasoning_effort } : {},
                ...args.action === 'wake' && args.message ? { message: args.message } : {},
            }, exec.signal);
        },
    }));
}
