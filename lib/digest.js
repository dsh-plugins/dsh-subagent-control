/**
 * 子代理工作摘要的纯折叠。
 *
 * 只收两类内容：助手正文与工具入参。思考块与工具返回一律不进摘要——
 * 前者体积大且不稳定，后者会把子代理读到的大段文件内容重复放大到父代理的上下文里。
 * 折叠是增量的：状态记着自己消费到哪个事件序号，重复传入同一段事件不会重复计数。
 */
/** 空状态：尚未消费任何事件。 */
export const EMPTY_DIGEST = {
    nextSeq: 0,
    entries: [],
    running: false,
    turn: 0,
    step: 0,
    turnCount: 0,
    lastEventTime: 0,
    toolErrors: 0,
};
/** 把未知值收窄成可按键读取的对象。 */
function asRecord(value) {
    return typeof value === 'object' && value !== null ? value : undefined;
}
/** 读取一个字符串字段。 */
function stringField(source, key) {
    const value = source[key];
    return typeof value === 'string' ? value : undefined;
}
/** 读取一个数字字段。 */
function numberField(source, key) {
    const value = source[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
/**
 * 把任意文本压平成单行并截断。
 * @param raw - 原始文本。
 * @param limit - 字符上限；不足两个字符时不做省略标记。
 * @returns 压平后的文本。
 */
export function condense(raw, limit) {
    const flat = raw.replace(/\s+/gu, ' ').trim();
    if (flat.length <= limit)
        return flat;
    if (limit <= 1)
        return flat.slice(0, Math.max(0, limit));
    return `${flat.slice(0, limit - 1)}…`;
}
/** 截断摘要条目列表，保留最新的若干条。 */
function trim(entries, limit) {
    return entries.length <= limit ? entries : entries.slice(entries.length - limit);
}
/** 追加一条条目并按上限裁剪。 */
function push(entries, entry, limit) {
    return trim([...entries, entry], limit);
}
/** 从一条助手消息的正文块里取出摘要条目。 */
function entriesOfAssistant(content, turn, step, options) {
    const collected = [];
    for (const raw of content) {
        const block = asRecord(raw);
        if (block === undefined)
            continue;
        const type = stringField(block, 'type');
        if (type === 'text') {
            const text = stringField(block, 'text');
            if (text === undefined)
                continue;
            const condensed = condense(text, options.entryChars);
            if (condensed.length === 0)
                continue;
            collected.push({ kind: 'output', turn, step, text: condensed });
            continue;
        }
        if (type !== 'tool-call')
            continue;
        const tool = stringField(block, 'name');
        if (tool === undefined)
            continue;
        const rawArguments = stringField(block, 'arguments') ?? '';
        collected.push({
            kind: 'tool',
            turn,
            step,
            tool,
            text: condense(rawArguments, options.entryChars),
        });
    }
    return collected;
}
/**
 * 折叠一个事件。
 * @param state - 折叠前的状态。
 * @param event - 待折叠事件。
 * @param options - 条目数与字符上限。
 * @param visible - 当前表面保留的事件序号；省略表示不筛选内容。
 * @returns 折叠后的状态。
 */
function foldOne(state, event, options, visible) {
    const data = asRecord(event.data);
    const base = {
        ...state,
        nextSeq: event.seq + 1,
        lastEventTime: Math.max(state.lastEventTime, event.time),
    };
    switch (event.type) {
        case 'turn/start': {
            const turn = data === undefined ? undefined : numberField(data, 'turn');
            return {
                ...base,
                running: true,
                turnCount: state.turnCount + 1,
                ...turn === undefined ? {} : { turn },
            };
        }
        case 'turn/end': {
            return { ...base, running: false };
        }
        case 'step/start': {
            if (data === undefined)
                return base;
            const turn = numberField(data, 'turn');
            const step = numberField(data, 'step');
            return {
                ...base,
                ...turn === undefined ? {} : { turn },
                ...step === undefined ? {} : { step },
            };
        }
        case 'assistant/message': {
            const message = data === undefined ? undefined : asRecord(data.message);
            if (data === undefined || message === undefined)
                return base;
            const turn = numberField(data, 'turn') ?? state.turn;
            const step = numberField(data, 'step') ?? state.step;
            const source = asRecord(message.source);
            const provider = source === undefined ? undefined : stringField(source, 'provider');
            const model = source === undefined ? undefined : stringField(source, 'model');
            const content = message.content;
            let entries = state.entries;
            const inSurface = visible === undefined || visible.has(event.seq);
            if (inSurface && Array.isArray(content)) {
                for (const entry of entriesOfAssistant(content, turn, step, options)) {
                    entries = push(entries, entry, options.entries);
                }
            }
            return {
                ...base,
                turn,
                step,
                entries,
                ...provider === undefined ? {} : { provider },
                ...model === undefined ? {} : { model },
            };
        }
        case 'tool/result': {
            const message = data === undefined ? undefined : asRecord(data.message);
            if (message === undefined || message.isError !== true)
                return base;
            return { ...base, toolErrors: state.toolErrors + 1 };
        }
        default:
            return base;
    }
}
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
export function foldDigest(state, events, options, visible) {
    let current = state;
    for (const event of events) {
        if (event.seq < current.nextSeq)
            continue;
        current = foldOne(current, event, options, visible);
    }
    return current;
}
