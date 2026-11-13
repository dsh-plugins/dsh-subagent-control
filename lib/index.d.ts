/**
 * 子代理控制插件：给主代理一份可读的子代理工作摘要，以及压缩、切换模型、
 * 中断、投递消息四类主动动作。
 *
 * @module @dsh-plugin/dsh-subagent-control
 */
import type { Context } from '@deepseek-ai/cordis';
import { Config } from './config.js';
export { Config } from './config.js';
/** 插件名，与 package.json 的 name 一致。 */
export declare const name = "@dsh-plugin/dsh-subagent-control";
export declare const inject: string[];
/**
 * 注册两个工具。
 * @param ctx - 携带 tools、subagents、agents 与 sessionQuery 的上下文。
 * @param config - 插件配置。
 */
export declare function apply(ctx: Context, config?: Config): void;
