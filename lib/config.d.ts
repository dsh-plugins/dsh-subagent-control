import z from '@deepseek-ai/schemastery';
/** 摘要条目数默认值。 */
export declare const DEFAULT_ENTRIES = 12;
/** 单条摘要字符上限默认值。 */
export declare const DEFAULT_ENTRY_CHARS = 160;
/** 摘要条目数上限，防止一次观测把整段对话搬进父代理上下文。 */
export declare const MAX_ENTRIES = 64;
/** 单条摘要字符上限的上下界。 */
export declare const MIN_ENTRY_CHARS = 40;
/** 单条摘要字符上限的上界。 */
export declare const MAX_ENTRY_CHARS = 2000;
/** 插件配置。 */
export interface Config {
    /** 摘要保留的条目数，1–64。 */
    entries?: number;
    /** 单条摘要的字符上限，40–2000。 */
    entryChars?: number;
    /** 是否注册 `subagent_status`。 */
    status?: boolean;
    /** 是否注册 `subagent_control`。 */
    control?: boolean;
}
/** 补齐默认值后的配置。 */
export interface ResolvedConfig {
    readonly entries: number;
    readonly entryChars: number;
    readonly status: boolean;
    readonly control: boolean;
}
/** 配置 schema。 */
export declare const Config: z<Config>;
/**
 * 把可缺省配置补齐为固定形状。
 * @param config - 插件配置。
 * @returns 补齐默认值后的配置。
 */
export declare function resolveConfig(config: Config): ResolvedConfig;
