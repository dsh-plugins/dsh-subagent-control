/**
 * 子代理工作摘要的纯折叠。
 *
 * 只收两类内容：助手正文与工具入参。思考块与工具返回一律不进摘要——
 * 前者体积大且不稳定，后者会把子代理读到的大段文件内容重复放大到父代理的上下文里。
 * 折叠是增量的：状态记着自己消费到哪个事件序号，重复传入同一段事件不会重复计数。
 */
/** 一条摘要条目。 */
export interface DigestEntry {
    /** `output` 是助手正文，`tool` 是一次工具调用。 */
    readonly kind: 'output' | 'tool';
    /** 所属回合。 */
    readonly turn: number;
    /** 所属步骤。 */
    readonly step: number;
    /** 已压平并截断的文本；工具条目此处是入参。 */
    readonly text: string;
    /** 工具名，仅 `tool` 条目存在。 */
    readonly tool?: string;
}
/** 一个子代理会话折叠出的当前状态。 */
export interface DigestState {
    /** 下一条待消费事件的序号，用于增量折叠。 */
    readonly nextSeq: number;
    /** 摘要条目，按时间顺序，长度受条目上限约束。 */
    readonly entries: readonly DigestEntry[];
    /** 是否存在已开启未结束的回合。 */
    readonly running: boolean;
    /** 最近一个回合号。 */
    readonly turn: number;
    /** 最近一个步骤号。 */
    readonly step: number;
    /** 已开启过的回合数。 */
    readonly turnCount: number;
    /** 最近一个事件的时间戳；无事件时为 0。 */
    readonly lastEventTime: number;
    /** 已折叠事件中出现过的工具错误次数，只计数不含内容。 */
    readonly toolErrors: number;
    /** 最近一次助手消息的 provider。 */
    readonly provider?: string;
    /** 最近一次助手消息的模型 id。 */
    readonly model?: string;
}
/** 空状态：尚未消费任何事件。 */
export declare const EMPTY_DIGEST: DigestState;
/** 折叠读取的最小事件形状。 */
export interface DigestEventLike {
    readonly type: string;
    readonly seq: number;
    readonly time: number;
    readonly data: unknown;
}
/** 折叠选项。 */
export interface DigestOptions {
    /** 保留的摘要条目数上限。 */
    readonly entries: number;
    /** 单条摘要的字符上限。 */
    readonly entryChars: number;
}
/**
 * 把任意文本压平成单行并截断。
 * @param raw - 原始文本。
 * @param limit - 字符上限；不足两个字符时不做省略标记。
 * @returns 压平后的文本。
 */
export declare function condense(raw: string, limit: number): string;
/**
 * 增量折叠一段事件。
 *
 * 序号小于 {@link DigestState.nextSeq} 的事件视为已消费，直接跳过，因此对同一份
 * 完整日志重复调用是幂等的。
 *
 * `visible` 用来排除已被压缩遮蔽的历史：回合、步骤、运行状态这些结构性事实
 * 必须照常折叠（它们不产生模型可见内容），但助手正文与工具入参只在事件仍在
 * 当前表面上时才收进摘要。
 * @param state - 折叠前状态，首轮传 {@link EMPTY_DIGEST}。
 * @param events - 按序号升序的事件。
 * @param options - 条目数与字符上限。
 * @param visible - 当前表面保留的事件序号；省略表示不筛选。
 * @returns 折叠后状态。
 */
export declare function foldDigest(state: DigestState, events: readonly DigestEventLike[], options: DigestOptions, visible?: ReadonlySet<number>): DigestState;
