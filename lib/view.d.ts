/**
 * 观测结果的宿主侧视图类型：格式化与采集共用同一形状，避免两边各写一份字段名。
 */
import type { DigestState } from './digest.js';
/** 一个子代理当前的可观测状态。 */
export interface TargetView {
    /** 会话 id，用于后续动作定位。 */
    readonly id: string;
    /** 模型可引用的名字；无名子代理退回会话 id。 */
    readonly name: string;
    /** 创建时给出的任务描述。 */
    readonly label?: string;
    /** 生命周期模式：`continuable`、`one-shot`、`external` 或 `unknown`。 */
    readonly mode: string;
    /** 相对调用者的层级深度。 */
    readonly depth: number;
    /** 进程内是否存在常驻 Agent；为 false 时 `compact` 与 `model` 不可用。 */
    readonly live: boolean;
    /** 是否正在执行回合。 */
    readonly running: boolean;
    /** 当前模型选择对应的 provider。 */
    readonly provider?: string;
    /** 当前模型选择对应的模型 id。 */
    readonly model?: string;
    /** 当前推理档位。 */
    readonly reasoningEffort?: string;
    /** 下一次请求预计占用的上下文 token 数。 */
    readonly contextTokens?: number;
    /** 路由声明的上下文窗口容量。 */
    readonly contextWindow?: number;
    /** 整份日志累计的 provider 用量。 */
    readonly totalTokens?: number;
    /** 累计活跃时长（毫秒）。 */
    readonly activeMs?: number;
    /** 摘要折叠状态。 */
    readonly digest: DigestState;
}
/** 无法读取或无法观测的分支。 */
export interface DiagnosticView {
    /** 出问题的会话 id 或外部任务标识。 */
    readonly id: string;
    /** 可读的名字，与列表行同一口径；无从得知时省略。 */
    readonly name?: string;
    /** `corrupt`、`unsupported`、`unavailable`、`external` 或 `unreadable`。 */
    readonly reason: string;
    /** 相对调用者的层级深度。 */
    readonly depth: number;
}
/** 一次观测的完整结果。 */
export interface ObservationView {
    /** 可读的子代理。 */
    readonly targets: readonly TargetView[];
    /** 读不通的分支。 */
    readonly diagnostics: readonly DiagnosticView[];
}
