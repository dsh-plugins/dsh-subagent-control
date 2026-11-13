/**
 * 会话表面还原。
 *
 * 持久化日志是 append-only 的完整历史，压缩只是在其上追加一条 `replace` 表面
 * 操作。摘要要反映"当前上下文里还看得见的工作"，所以先按表面操作折出当前节点
 * 集合，再只折叠这些事件。
 *
 * 折叠规则与宿主 `dsh-session` 的表面折叠保持一致：替换的边界是表面位置而非
 * 数值区间，按节点下标切片。边界不合法意味着日志已经损坏——宿主自己重建会话时
 * 也会拒绝这种日志，这里同样抛出，由调用方记日志并跳过该目标。
 */
/** 折叠读取的最小事件形状；`surfaceOp` 只在表面事件上存在。 */
export interface SurfaceEventLike {
    readonly seq: number;
    readonly surfaceOp?: unknown;
}
/**
 * 按表面操作折出当前保留的事件序号，按模型可见顺序排列。
 *
 * 只接受 `'append'` 与合法的 `replace`。宿主在重建会话时就拒绝其它形状，这里
 * 同样拒绝：把畸形操作当成 append 会让被遮蔽的历史重新进入摘要。
 * @param events - 按序号升序的完整日志。
 * @returns 当前表面上保留的事件序号。
 * @throws 替换边界不在当前表面上，或 `surfaceOp` 不是已知形状时抛出。
 */
export declare function surfaceSeqs(events: readonly SurfaceEventLike[]): number[];
