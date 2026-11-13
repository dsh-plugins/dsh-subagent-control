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
  readonly kind: 'output' | 'tool'
  /** 所属回合。 */
  readonly turn: number
  /** 所属步骤。 */
  readonly step: number
  /** 已压平并截断的文本；工具条目此处是入参。 */
  readonly text: string
  /** 工具名，仅 `tool` 条目存在。 */
  readonly tool?: string
}

/** 一个子代理会话折叠出的当前状态。 */
export interface DigestState {
  /** 下一条待消费事件的序号，用于增量折叠。 */
  readonly nextSeq: number
  /** 摘要条目，按时间顺序，长度受条目上限约束。 */
  readonly entries: readonly DigestEntry[]
  /** 是否存在已开启未结束的回合。 */
  readonly running: boolean
  /** 最近一个回合号。 */
  readonly turn: number
  /** 最近一个步骤号。 */
  readonly step: number
  /** 已开启过的回合数。 */
  readonly turnCount: number
  /** 最近一个事件的时间戳；无事件时为 0。 */
  readonly lastEventTime: number
  /** 已折叠事件中出现过的工具错误次数，只计数不含内容。 */
  readonly toolErrors: number
  /** 最近一次助手消息的 provider。 */
  readonly provider?: string
  /** 最近一次助手消息的模型 id。 */
  readonly model?: string
}

/** 空状态：尚未消费任何事件。 */
export const EMPTY_DIGEST: DigestState = {
  nextSeq: 0,
  entries: [],
  running: false,
  turn: 0,
  step: 0,
  turnCount: 0,
  lastEventTime: 0,
  toolErrors: 0,
}

/** 折叠读取的最小事件形状。 */
export interface DigestEventLike {
  readonly type: string
  readonly seq: number
  readonly time: number
  readonly data: unknown
}

/** 折叠选项。 */
export interface DigestOptions {
  /** 保留的摘要条目数上限。 */
  readonly entries: number
  /** 单条摘要的字符上限。 */
  readonly entryChars: number
}

/** 把未知值收窄成可按键读取的对象。 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

/** 读取一个字符串字段。 */
function stringField(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === 'string' ? value : undefined
}

/** 读取一个数字字段。 */
function numberField(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * 把任意文本压平成单行并截断。
 * @param raw - 原始文本。
 * @param limit - 字符上限；不足两个字符时不做省略标记。
 * @returns 压平后的文本。
 */
export function condense(raw: string, limit: number): string {
  const flat = raw.replace(/\s+/gu, ' ').trim()
  if (flat.length <= limit) return flat
  if (limit <= 1) return flat.slice(0, Math.max(0, limit))
  return `${flat.slice(0, limit - 1)}…`
}

/** 截断摘要条目列表，保留最新的若干条。 */
function trim(entries: readonly DigestEntry[], limit: number): readonly DigestEntry[] {
  return entries.length <= limit ? entries : entries.slice(entries.length - limit)
}

/** 追加一条条目并按上限裁剪。 */
function push(
  entries: readonly DigestEntry[],
  entry: DigestEntry,
  limit: number,
): readonly DigestEntry[] {
  return trim([...entries, entry], limit)
}

/** 从一条助手消息的正文块里取出摘要条目。 */
function entriesOfAssistant(
  content: readonly unknown[],
  turn: number,
  step: number,
  options: DigestOptions,
): DigestEntry[] {
  const collected: DigestEntry[] = []
  for (const raw of content) {
    const block = asRecord(raw)
    if (block === undefined) continue
    const type = stringField(block, 'type')
    if (type === 'text') {
      const text = stringField(block, 'text')
      if (text === undefined) continue
      const condensed = condense(text, options.entryChars)
      if (condensed.length === 0) continue
      collected.push({ kind: 'output', turn, step, text: condensed })
      continue
    }
    if (type !== 'tool-call') continue
    const tool = stringField(block, 'name')
    if (tool === undefined) continue
    const rawArguments = stringField(block, 'arguments') ?? ''
    collected.push({
      kind: 'tool',
      turn,
      step,
      tool,
      text: condense(rawArguments, options.entryChars),
    })
  }
  return collected
}

/**
 * 折叠一个事件。
 * @param state - 折叠前的状态。
 * @param event - 待折叠事件。
 * @param options - 条目数与字符上限。
 * @param visible - 当前表面保留的事件序号；省略表示不筛选内容。
 * @returns 折叠后的状态。
 */
function foldOne(
  state: DigestState,
  event: DigestEventLike,
  options: DigestOptions,
  visible: ReadonlySet<number> | undefined,
): DigestState {
  const data = asRecord(event.data)
  const base: DigestState = {
    ...state,
    nextSeq: event.seq + 1,
    lastEventTime: Math.max(state.lastEventTime, event.time),
  }
  switch (event.type) {
    case 'turn/start': {
      const turn = data === undefined ? undefined : numberField(data, 'turn')
      return {
        ...base,
        running: true,
        turnCount: state.turnCount + 1,
        ...turn === undefined ? {} : { turn },
      }
    }
    case 'turn/end': {
      return { ...base, running: false }
    }
    case 'step/start': {
      if (data === undefined) return base
      const turn = numberField(data, 'turn')
      const step = numberField(data, 'step')
      return {
        ...base,
        ...turn === undefined ? {} : { turn },
        ...step === undefined ? {} : { step },
      }
    }
    case 'assistant/message': {
      const message = data === undefined ? undefined : asRecord(data.message)
      if (data === undefined || message === undefined) return base
      const turn = numberField(data, 'turn') ?? state.turn
      const step = numberField(data, 'step') ?? state.step
      const source = asRecord(message.source)
      const provider = source === undefined ? undefined : stringField(source, 'provider')
      const model = source === undefined ? undefined : stringField(source, 'model')
      const content = message.content
      let entries = state.entries
      const inSurface = visible === undefined || visible.has(event.seq)
      if (inSurface && Array.isArray(content)) {
        for (const entry of entriesOfAssistant(content, turn, step, options)) {
          entries = push(entries, entry, options.entries)
        }
      }
      return {
        ...base,
        turn,
        step,
        entries,
        ...provider === undefined ? {} : { provider },
        ...model === undefined ? {} : { model },
      }
    }
    case 'tool/result': {
      const message = data === undefined ? undefined : asRecord(data.message)
      if (message === undefined || message.isError !== true) return base
      return { ...base, toolErrors: state.toolErrors + 1 }
    }
    default:
      return base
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
export function foldDigest(
  state: DigestState,
  events: readonly DigestEventLike[],
  options: DigestOptions,
  visible?: ReadonlySet<number>,
): DigestState {
  let current = state
  for (const event of events) {
    if (event.seq < current.nextSeq) continue
    current = foldOne(current, event, options, visible)
  }
  return current
}
