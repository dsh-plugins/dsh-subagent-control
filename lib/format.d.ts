/**
 * 观测结果到模型可读文本的渲染。
 *
 * 列表模式每个子代理一行，只给"还能不能用、卡在哪、什么模型、占多少上下文"；
 * 详情模式再展开摘要条目。两者都不包含思考块与工具返回。
 *
 * 每行末尾带上会话 id：名字的口径可能随调用层级变化，而 id 在任何一层都能
 * 原样喂回 `subagent_control`。
 */
import type { ObservationView, TargetView } from './view.js';
/** 把 token 数压成便于扫读的短标记。 */
export declare function formatTokens(value: number): string;
/** 把毫秒压成"多久以前"。 */
export declare function formatAge(now: number, time: number): string;
/** 把毫秒压成累计时长。 */
export declare function formatDuration(ms: number): string;
/**
 * 渲染列表模式。
 * @param view - 一次观测结果。
 * @param now - 当前时间戳，用于计算"多久以前"。
 * @returns 模型可读文本。
 */
export declare function formatList(view: ObservationView, now: number): string;
/**
 * 渲染单个子代理的详情。
 * @param target - 目标子代理。
 * @param now - 当前时间戳。
 * @param limit - 摘要条目数上限，与采集时一致。
 * @returns 模型可读文本。
 */
export declare function formatDetail(target: TargetView, now: number, limit: number): string;
