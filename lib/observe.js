/**
 * 宿主侧观测：枚举子代理树、读取每个子代理的日志折叠与投影，产出视图。
 *
 * 日志优先走活跃会话，会话不在内存时退回持久化快照——两条路径都在
 * `sessionQuery.observeSession` 后面，本模块只描述要什么，不关心从哪读。
 *
 * 单个子代理读不通时记一条诊断继续往下走：外部任务没有本地会话，历史也可能
 * 被清理，一颗坏果不该打挂整棵树。
 */
var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { EMPTY_DIGEST, foldDigest } from './digest.js';
import { surfaceSeqs } from './surface.js';
import { describeName, requireChild } from './tree.js';
/** 把一条可读的目录行采集为视图。 */
async function observeTarget(ctx, entry, options, signal) {
    const env_1 = { stack: [], error: void 0, hasError: false };
    try {
        const observation = __addDisposableResource(env_1, await ctx.sessionQuery.observeSession(entry.id, { signal })
        // 日志含 fork 继承的父级事件，摘要只该从本会话自己的第一段开始折；压缩遮蔽
        // 掉的历史仍参与回合与步骤计数，但不进摘要条目。
        , false);
        // 日志含 fork 继承的父级事件，摘要只该从本会话自己的第一段开始折；压缩遮蔽
        // 掉的历史仍参与回合与步骤计数，但不进摘要条目。
        const digest = foldDigest({ ...EMPTY_DIGEST, nextSeq: observation.inheritedEventCount }, observation.events, options, new Set(surfaceSeqs(observation.events)));
        const values = observation.projections?.values;
        const selection = values?.modelSelection?.next ?? values?.modelSelection?.lastUsed;
        const pressure = values?.contextPressure;
        const usage = values?.tokenUsage;
        const timing = values?.subagentTiming;
        const live = ctx.agents.get(entry.id);
        const contextTokens = pressure?.projectedTokens ?? pressure?.pressureTokens;
        const totalTokens = usage === undefined
            ? undefined
            : usage.uncachedInputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
        const activeMs = timing === undefined
            ? undefined
            : timing.settledMs + (timing.active === undefined ? 0 : Math.max(0, options.now - timing.active.since));
        const label = values?.subagent?.label ?? entry.label;
        return {
            id: String(entry.id),
            name: describeName(entry),
            mode: entry.mode,
            depth: entry.depth,
            live: live !== undefined,
            running: live?.status === 'running',
            digest,
            ...label === undefined ? {} : { label },
            ...selection?.provider === undefined ? {} : { provider: selection.provider },
            ...selection?.model === undefined ? {} : { model: selection.model },
            ...selection?.reasoningEffort === undefined ? {} : { reasoningEffort: String(selection.reasoningEffort) },
            ...contextTokens === undefined ? {} : { contextTokens },
            ...pressure?.contextWindow === undefined ? {} : { contextWindow: pressure.contextWindow },
            ...totalTokens === undefined ? {} : { totalTokens },
            ...activeMs === undefined ? {} : { activeMs },
        };
    }
    catch (e_1) {
        env_1.error = e_1;
        env_1.hasError = true;
    }
    finally {
        __disposeResources(env_1);
    }
}
/**
 * 观测调用者的整棵子代理子树，不含调用者自己。
 * @param ctx - 携带 sessionQuery、subagents、agents 的上下文。
 * @param callerId - 调用者自己的会话 id。
 * @param options - 折叠与展示参数。
 * @param signal - 取消信号。
 * @returns 全部可读子代理与读不通的分支。
 */
export async function observeTree(ctx, callerId, options, signal) {
    const entries = await ctx.subagents.listDescendants(callerId, signal);
    const targets = [];
    const diagnostics = [];
    for (const entry of entries) {
        if (entry.kind !== 'child') {
            diagnostics.push({ id: String(entry.id), reason: entry.reason, depth: entry.depth });
            continue;
        }
        const name = describeName(entry);
        if (entry.mode === 'external') {
            // 外部任务只登记在目录里，没有本地 Session 可读。
            diagnostics.push({ id: String(entry.id), name, reason: 'external', depth: entry.depth });
            continue;
        }
        try {
            targets.push(await observeTarget(ctx, entry, options, signal));
        }
        catch (error) {
            signal.throwIfAborted();
            ctx.logger.warn(`subagent-control: 读取子代理 ${String(entry.id)}（${name}）失败：${String(error)}`);
            diagnostics.push({ id: String(entry.id), name, reason: 'unreadable', depth: entry.depth });
        }
    }
    return { targets, diagnostics };
}
/**
 * 按名字定位并观测一个子代理。
 * @param ctx - 携带 sessionQuery、subagents、agents 的上下文。
 * @param caller - 调用者 Agent。
 * @param name - `list_agents` 给出的名字、树内的相对路径，或子树内的会话 id。
 * @param options - 折叠与展示参数。
 * @param signal - 取消信号。
 * @returns 目标子代理视图。
 */
export async function observeOne(ctx, caller, name, options, signal) {
    const entry = await requireChild(ctx, caller, name, signal);
    if (entry.mode === 'external') {
        throw new Error(`子代理 "${name}" 是外部任务，没有本地会话可读；本工具只能观测本地子代理。`);
    }
    return observeTarget(ctx, entry, options, signal);
}
