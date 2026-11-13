/**
 * 观测结果到模型可读文本的渲染。
 *
 * 列表模式每个子代理一行，只给"还能不能用、卡在哪、什么模型、占多少上下文"；
 * 详情模式再展开摘要条目。两者都不包含思考块与工具返回。
 *
 * 每行末尾带上会话 id：名字的口径可能随调用层级变化，而 id 在任何一层都能
 * 原样喂回 `subagent_control`。
 */
/** 诊断原因的中文解释。 */
const DIAGNOSTIC_TEXT = {
    corrupt: '会话目录损坏',
    unsupported: '模式不受支持',
    unavailable: '目录不可读',
    external: '外部任务，没有本地会话',
    unreadable: '会话日志读取失败',
};
/** 把 token 数压成便于扫读的短标记。 */
export function formatTokens(value) {
    const rounded = Math.max(0, Math.round(value));
    if (rounded < 1000)
        return String(rounded);
    if (rounded < 99950)
        return `${(rounded / 1000).toFixed(1)}k`;
    if (rounded < 999500)
        return `${Math.round(rounded / 1000)}k`;
    return `${(rounded / 1000000).toFixed(1)}M`;
}
/** 把毫秒压成"多久以前"。 */
export function formatAge(now, time) {
    if (time <= 0)
        return '无记录';
    const ms = Math.max(0, now - time);
    if (ms < 5000)
        return '刚刚';
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60)
        return `${seconds}s前`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `${minutes}m前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24)
        return `${hours}h${String(minutes % 60).padStart(2, '0')}m前`;
    return `${Math.floor(hours / 24)}d${String(hours % 24).padStart(2, '0')}h前`;
}
/** 把毫秒压成累计时长。 */
export function formatDuration(ms) {
    const total = Math.floor(Math.max(0, ms) / 1000);
    const seconds = total % 60;
    const minutes = Math.floor(total / 60) % 60;
    const hours = Math.floor(total / 3600);
    if (hours > 0)
        return `${hours}h${String(minutes).padStart(2, '0')}m`;
    if (minutes > 0)
        return `${minutes}m${String(seconds).padStart(2, '0')}s`;
    return `${seconds}s`;
}
/** 渲染"模型 + 档位"。 */
function modelText(target) {
    if (target.model === undefined)
        return '模型未知';
    const route = target.provider === undefined ? target.model : `${target.provider}/${target.model}`;
    return target.reasoningEffort === undefined ? route : `${route}（${target.reasoningEffort}）`;
}
/**
 * 渲染上下文占用。
 *
 * 有内容的请求其 prompt 必然大于 0，因此 0 只能来自上游异常响应（实测 Mclans
 * Gemini 上游故障时会报告 inputTokens: 0）。把它当成有效样本会让父代理误以为
 * 目标还有全部余量，所以这里判为未知。
 * @param target - 目标子代理。
 * @returns 上下文占用的短描述。
 */
function contextText(target) {
    const window = target.contextWindow;
    if (target.contextTokens === undefined || target.contextTokens <= 0) {
        return window === undefined ? '上下文未知' : `上下文未知（上限 ${formatTokens(window)}）`;
    }
    const used = formatTokens(target.contextTokens);
    if (window === undefined)
        return `上下文 ${used}`;
    const percent = Math.round((target.contextTokens / window) * 100);
    return `上下文 ${percent}%（${used}/${formatTokens(window)}）`;
}
/** 渲染活跃状态。 */
function activityText(target) {
    if (target.running)
        return '运行中';
    return target.live ? '空闲' : '未常驻';
}
/** 渲染一条摘要条目的前缀。 */
function entryText(entry) {
    const where = `[${entry.turn}-${entry.step}]`;
    if (entry.kind === 'tool') {
        return `${where} 工具 ${entry.tool ?? '?'}：${entry.text.length === 0 ? '（无参数）' : entry.text}`;
    }
    return `${where} 输出：${entry.text}`;
}
/** 渲染诊断行。 */
function diagnosticText(diagnostic) {
    const reason = DIAGNOSTIC_TEXT[diagnostic.reason] ?? diagnostic.reason;
    const who = diagnostic.name === undefined
        ? diagnostic.id
        : `${diagnostic.name}（id ${diagnostic.id}）`;
    return `- ${who} · ${reason}（深度 ${diagnostic.depth}）`;
}
/** 列表模式下的一行。 */
function listLine(target, now) {
    const parts = [
        `- ${target.name}`,
        activityText(target),
        contextText(target),
        modelText(target),
        formatAge(now, target.digest.lastEventTime),
    ];
    const lastEntry = target.digest.entries.at(-1);
    if (lastEntry !== undefined)
        parts.push(`最后动作 ${lastEntry.tool ?? '输出'}`);
    parts.push(`id ${target.id}`);
    const line = parts.join(' · ');
    return target.label === undefined ? line : `${line} · 「${target.label}」`;
}
/**
 * 渲染列表模式。
 * @param view - 一次观测结果。
 * @param now - 当前时间戳，用于计算"多久以前"。
 * @returns 模型可读文本。
 */
export function formatList(view, now) {
    if (view.targets.length === 0 && view.diagnostics.length === 0) {
        return '当前没有子代理。';
    }
    const lines = [];
    if (view.targets.length > 0) {
        lines.push(`子代理 ${view.targets.length} 个：`);
        for (const target of view.targets)
            lines.push(listLine(target, now));
    }
    if (view.diagnostics.length > 0) {
        lines.push(`另外 ${view.diagnostics.length} 项读不到：`);
        for (const diagnostic of view.diagnostics)
            lines.push(diagnosticText(diagnostic));
    }
    lines.push('');
    lines.push('把某个子代理的名字或 id 传给 subagent_status 可展开摘要，传给 subagent_control 可施加动作。');
    return lines.join('\n');
}
/**
 * 渲染单个子代理的详情。
 * @param target - 目标子代理。
 * @param now - 当前时间戳。
 * @param limit - 摘要条目数上限，与采集时一致。
 * @returns 模型可读文本。
 */
export function formatDetail(target, now, limit) {
    const lines = [];
    lines.push(target.label === undefined ? target.name : `${target.name} 「${target.label}」`);
    lines.push(` id ${target.id} · ${target.mode} · 深度 ${target.depth}`);
    const state = [
        activityText(target),
        `回合 ${target.digest.turn} 步骤 ${target.digest.step}`,
        `累计 ${target.digest.turnCount} 回合`,
    ];
    if (target.activeMs !== undefined)
        state.push(`活跃 ${formatDuration(target.activeMs)}`);
    lines.push(`状态：${state.join(' · ')}`);
    const usage = [modelText(target), contextText(target)];
    if (target.totalTokens !== undefined)
        usage.push(`累计用量 ${formatTokens(target.totalTokens)} tok`);
    if (target.digest.toolErrors > 0)
        usage.push(`工具错误 ${target.digest.toolErrors} 次`);
    lines.push(usage.join(' · '));
    lines.push(`最近事件：${formatAge(now, target.digest.lastEventTime)}`);
    if (target.digest.entries.length === 0) {
        lines.push('摘要：暂无内容，该子代理尚未产生助手输出。');
        return lines.join('\n');
    }
    lines.push(`摘要（${target.digest.entries.length} 条，上限 ${limit}；不含思考与工具返回）：`);
    for (const entry of target.digest.entries)
        lines.push(`  ${entryText(entry)}`);
    return lines.join('\n');
}
