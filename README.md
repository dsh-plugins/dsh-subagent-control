# dsh-subagent-control

DSH 自带的子代理工具只回名字、状态和最终答案。子代理跑着的这段时间里，父代理看不到它在执行什么命令、读哪个文件、上下文还剩多少，也没法在它跑偏时插手。这个插件补上两部分：观测子代理当前在做什么，以及对它施加压缩、换模型、中断、唤醒四类动作。

## 功能

| 能力 | 说明 |
| --- | --- |
| 观测（`subagent_status`） | 活跃状态、当前动作、上下文占用与模型路由，外加助手输出与工具入参组成的摘要 |
| 控制（`subagent_control`） | 压缩目标上下文、切换模型与推理档位、中断当前回合、投递消息唤醒 |
| 只动自己的下级 | 名字与 id 都要回子代理目录验证成员关系，读不到树外会话 |
| 坏果不拖垮列表 | 单颗子代理读取失败只记一条诊断，其余照常列出 |

## 安装

从 GitHub 源安装（已提交构建产物，无需授权构建脚本）：

```bash
dsh plugin --profile web add github:dsh-plugins/dsh-subagent-control
```

也可以克隆后按本地目录安装：

```bash
git clone https://github.com/dsh-plugins/dsh-subagent-control
dsh plugin --profile web add ./dsh-subagent-control
```

或在 DSH Web 的「插件」管理页安装。

本地构建：

```bash
pnpm install
pnpm typecheck   # 源码与测试源码类型检查
pnpm test        # 纯函数测试
pnpm build       # 输出 lib/
```

## 配置

| 字段 | 默认 | 说明 |
| :--- | :--- | :--- |
| `entries` | `12` | 摘要保留的条目数，1–64 |
| `entryChars` | `160` | 单条摘要字符上限，40–2000 |
| `status` | `true` | 是否注册 `subagent_status` |
| `control` | `true` | 是否注册 `subagent_control` |

```yaml
- id: subagent-control
  name: '@dsh-plugin/dsh-subagent-control'
  config:
    entries: 20
    entryChars: 240
```

## 使用

### 观测

当省略 `agent` 参数时，列出所有子代理的简要状态：

```
子代理 2 个：
- review-model-prompt-2 · 未常驻 · 上下文 30%（158k/524k） · mclans-grok/grok-4.6 · 3m前 · 最后动作 输出 · id 45206ccd-b9f6-4f36-a584-cea9897d3c9a · 「复审模型提示词插件终版」
- dev-settings-ui · 运行中 · 上下文 32%（168k/524k） · mclans-claude/claude-opus-5-5 · 刚刚 · 最后动作 read · id 1edaa246-e217-4df7-b383-7631f41a8414 · 「实现子代理介绍设置界面」
另外 2 项读不到：
- acp-helper（id 0e34） · 外部任务，没有本地会话（深度 1）
- broken-one（id b8be） · 会话日志读取失败（深度 2）
```

传入 `agent` 参数时，展开详细摘要：

```
review-model-prompt-2 「复审模型提示词插件终版」
 id 45206ccd-b9f6-4f36-a584-cea9897d3c9a · continuable · 深度 1
状态：未常驻 · 回合 1 步骤 19 · 累计 1 回合 · 活跃 8m00s
mclans-grok/grok-4.6 · 上下文 30%（158k/524k） · 累计用量 1.5M tok · 工具错误 2 次
最近事件：2h41m前
摘要（12 条，上限 12；不含思考与工具返回）：
  [1-18] 工具 read：{"file_path":"/opt/dsh-desktop-linux-bin/resources/app/dsh/…
  [1-19] 输出：# dsh-model-prompt 终版复审 审查范围：`/home/hikari_nova/DSHWorkspac…
```

### 动作

| action | 效果 | 前提 |
| :--- | :--- | :--- |
| `compact` | 调 `ctx.compaction.compactNow()` 压缩目标的旧历史，回收上下文 | 目标有常驻 Agent |
| `model` | 通过 `agent.model.select()` 改写目标后续请求的 provider / model / 推理档位 | 目标有常驻 Agent |
| `interrupt` | 停止目标当前回合，已排队未领取的消息保留 | 无 |
| `wake` | 投递一条消息；空闲或已结束的目标会因此恢复运行 | 无 |

`model` 动作执行前会先经 `llm.resolveModelInfo()` 校验路由与推理档位。档位不合法时直接报错，并列出该模型声明的全部档位。

### 摘要口径

| 内容类型 | 处理方式 |
| :--- | :--- |
| 助手正文 | 收录 |
| 工具名与入参 | 收录 |
| 思考块 | 忽略。体积大，且对判断进度没有帮助 |
| 工具返回 | 忽略。子代理读过的大段文件内容会原样放大到父代理上下文里；只累计错误次数 |

摘要只反映当前表面：压缩遮蔽掉的旧消息不再出现，回合与步骤计数照常。

## 行为与边界

- **权限限制**：只能作用于自己的下级子代理。查找先按调用者相对路径与会话 id 精确匹配，再退回 `subagents.resolveName()`；无论走哪条路，结果都必须落在 `listDescendants()` 的 `kind: 'child'` 目录项里。少了这步校验，任何无法匹配的字符串都会被 `resolveName` 当成会话 id 原样返回，这个工具就成了读取任意会话的入口。
- **观测范围**：只观测已提交事件。正在流式生成的那条助手消息尚未落盘，因此看不到"它正在想什么"；长任务执行中只能看到它发起了哪条命令，看不到输出增长。
- **表面状态**：只观测当前表面。压缩会把旧历史替换成一条摘要节点，被遮蔽的消息不再进摘要。表面折叠按 `dsh-session` 的规则重放 `surfaceOp`，按表面位置切片而不是按序号比较——先前的替换可能把新节点放在旧区间的位置上。日志与它自己记录的表面操作不自洽时直接报错，那颗子代理记为读不到。
- **依赖条件**：`compact` 与 `model` 要求目标有常驻 Agent，已结束的子代理要先 `wake` 才能用这两项。`compact` 还需要装载 `ctx.compaction` 压缩后端，未装载时直接报错，不会静默降级。
- **外部任务**：没有本地会话的外部任务出现在"读不到"分组里，无法观测摘要与上下文。`interrupt` 对它们仍然有效，`wake` 不适用。
- **上下文计算**：优先取 `contextPressure` 投影里的 `projectedTokens`（下一次请求的预估），缺失时退回 `pressureTokens`（最近一次 provider 报告值）。报告值为 0 时显示"上下文未知"并给出上限——有内容的请求其 prompt 必然大于 0，0 只可能来自上游异常响应，当作有效样本会让父代理误判目标还有全部余量。

## 实现说明

- **观测数据来源**：`subagent_status` 走 `ctx.sessionQuery.observeSession()` 读日志，活跃会话与已结束会话由同一个入口覆盖。摘要由 `foldDigest()` 增量折叠，它只消费序号不小于 `nextSeq` 的事件，所以对同一份日志重复折叠是幂等的。
- **表面折叠**：`surfaceSeqs()` 按 `dsh-session` 的规则逐条重放 `surfaceOp`。替换用的是边界节点在当前表面里的下标，不是序号大小——先前的替换可能把新节点放在旧区间的位置上。边界不在表面、或 `surfaceOp` 不是已知形状时抛错，上层记日志并把那颗子代理标为读不到。
- **摘要口径的由来**：`foldDigest` 从 `inheritedEventCount` 起算，跳过 fork 继承来的父会话事件。助手正文与工具入参只在事件仍留在当前表面时才收；回合、步骤、运行状态这些结构事实照常折叠，因为它们不产生模型可见内容。
- **权限校验**：`requireChild()` 先按调用者相对路径与会话 id 精确匹配，再退回 `subagents.resolveName()`，两条路径的结果都要回 `listDescendants()` 的目录项里验证。`resolveName` 会把匹配不上的单 token 原样当会话 id 返回，这一步是唯一的闸门。
- **错误隔离**：`observeTree()` 对每颗子代理单独捕获异常，失败时 `ctx.logger.warn()` 并记入诊断，不让单颗坏果打挂整次列表。取消信号会先重新抛出，不会被当成诊断吞掉。
- **测试范围**：`test/digest.test.ts` 覆盖折叠规则（收什么、截断、幂等、继承切点、表面过滤），`test/surface.test.ts` 覆盖表面结构解析与损坏判定。工具注册与宿主服务装配不做单测，交给运行时暴露问题。

## 开发

```bash
pnpm install
pnpm typecheck   # 源码与测试源码类型检查
pnpm test        # 纯函数测试
pnpm build       # 输出 lib/
```
