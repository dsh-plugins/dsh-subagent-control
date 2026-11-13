# @dsh-plugin/dsh-subagent-control

让主代理观测子代理正在做什么，并对它们执行主动控制。

DSH 自带的子代理工具只给出名字、状态和最终答案：父代理无法知道子代理当前在跑什么命令、读哪个文件、上下文还剩多少。这个插件补上这两个缺口。

## 提供的能力

### `subagent_status` — 观测

省略 `agent` 时，每个子代理一行：

```
子代理 2 个：
- review-model-prompt-2 · 未常驻 · 上下文 30%（158k/524k） · mclans-grok/grok-4.6 · 3m前 · 最后动作 输出 · id 45206ccd-b9f6-4f36-a584-cea9897d3c9a · 「复审模型提示词插件终版」
- dev-settings-ui · 运行中 · 上下文 32%（168k/524k） · mclans-claude/claude-opus-5-5 · 刚刚 · 最后动作 read · id 1edaa246-e217-4df7-b383-7631f41a8414 · 「实现子代理介绍设置界面」
另外 2 项读不到：
- acp-helper（id 0e34） · 外部任务，没有本地会话（深度 1）
- broken-one（id b8be） · 会话日志读取失败（深度 2）
```

每行都带会话 id：名字的解析口径随调用层级变化，id 在任何一层都能原样喂回去。

传入 `agent` 时展开摘要：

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

摘要只收两类内容：

| 收 | 不收 |
|---|---|
| 助手正文 | 思考块（体积大且不稳定） |
| 工具名与入参 | 工具返回（会把子代理读过的大段文件重复放大到父代理上下文） |

工具返回只累计错误次数，不留内容。

### `subagent_control` — 动作

| action | 效果 | 前提 |
|---|---|---|
| `compact` | 调 `ctx.compaction.compactNow()` 压缩目标的旧历史，回收上下文 | 目标有常驻 Agent |
| `model` | 通过 `agent.model.select()` 改写目标后续请求的 provider / model / 推理档位 | 目标有常驻 Agent |
| `interrupt` | 停止目标当前回合，已排队未领取的消息保留 | 无 |
| `wake` | 投递一条消息；空闲或已结束的目标会因此恢复运行 | 无 |

摘要只反映**当前表面**：压缩遮蔽掉的旧消息不再出现，回合与步骤计数照常。

`model` 会先用 `llm.resolveModelInfo()` 校验路由与推理档位，档位不合法时报错并列出该模型声明的档位。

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
pnpm typecheck
pnpm test
pnpm build
```

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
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

## 边界

- **只能作用于自己的下级子代理。** 查找先按调用者相对路径与会话 id 精确匹配，再退回 `subagents.resolveName()`；两条路径的结果都必须落在 `listDescendants()` 的 `kind: 'child'` 目录项里。少了这步验证，任何无法匹配的字符串都会被 `resolveName` 当成会话 id 原样返回，这个工具就变成了读取任意会话的入口。
- **只观测当前表面。** 压缩会把旧历史替换成一条摘要节点，被遮蔽的助手消息不再进摘要（回合、步骤、运行状态照常计数）。表面折叠按 `dsh-session` 的规则逐条重放 `surfaceOp`；换算是按表面位置切片，不是按序号比较——先前的替换可能把新节点放在旧区间的位置上。日志与它自己记录的表面操作不自洽时直接报错，那颗子代理记为读不到。
- **只观测已提交事件。** 正在流式生成的那条助手消息尚未落盘，所以看不到"正在想什么"；长任务执行中只能看到"发起了哪条命令"，看不到输出增长。
- **`compact` 与 `model` 需要常驻 Agent。** 已结束的子代理可以被 `wake` 重新唤醒，但唤醒前无法压缩或切换模型。
- **`compact` 需要装载压缩后端**（`ctx.compaction`）。未装载时该动作直接报错，不会静默降级。
- **外部任务没有本地会话。** 它们只出现在列表的"读不到"分组里，无法观测摘要与上下文；`interrupt` 对它们仍然有效（会真正停掉执行），`wake` 不适用。
- 上下文占用取自 `contextPressure` 投影：优先使用 `projectedTokens`（下一次请求的预估），缺失时回退 `pressureTokens`（最近一次 provider 报告值）。报告值为 0 时显示"上下文未知"并给出上限——有内容的请求其 prompt 必然大于 0，0 只可能来自上游异常响应，当作有效样本会让父代理误判目标仍有全部余量。

## 许可

MIT
