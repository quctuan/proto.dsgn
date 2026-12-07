import { Icon } from '../Icon';
/**
 * 组件 22 · 重连(84 格状态矩阵第 82–84 格)。
 *
 * 一条**状态**,不是一张卡 —— 设计稿把这三态全部去了框(`.tool:has(.orb)` /
 * `:has(.wifi)` 覆盖掉 `.tool` 的边与底):「它随时会自己消失,而且刻意不该抢注意力。
 * 套上边框和底色,它就成了和输入框并列的第二个块,等于把『别管它』说成了『看这里』。」
 * 形状三态一致,只有失败那格把图标转红。
 *
 * 三态:
 *   82 · 重连中    球 + 会扫光的「正在恢复网络连接 2/5」+ ⌄
 *   83 · 最后一次  同上,只有计数走到 5/5 —— **不是独立形态**,不换任何样式
 *   84 · 重连失败  红 wifi-off + 「网络连接未能恢复」+「重新连接」按钮,自动重连到此为止
 *
 * S29 的授权正文补在同一行的标题下方：重连中报当前尝试/预算，失败提示确认网络后再试。
 *
 * 恢复后**整行消失,不留「已恢复」**(cmp-ops 原话)。所以 `attempt <= 0` 时返回 null,
 * 调用方可以直接把 `DaemonReconnectState` 铺进来,不必自己判要不要挂载。
 *
 * 扫光复用 `primitives/record.module.css` 的 `.shimmer`:设计稿把「思考中 / 进行中 /
 * 正在恢复网络连接」定义为同一条动画(「三处同款同号」),各自复制一份就等于把它分了叉。
 * 这里只**读**那个 Module,不往里加东西(见 components/chat/AGENTS.md §1b)。
 */
import type { ReactElement } from 'react';
import { Button } from '@open-design/components';
import { useT } from '../../i18n';
import type { ChatSelfHealReason } from '../../runtime/chat/reconnect-state';
import { ChevronIcon } from './primitives/icons';
import { Orb } from './primitives/Orb';
import record from './primitives/record.module.css';
import styles from './Reconnect.module.css';

export interface ReconnectProps {
  /**
   * 第几次。显示时夹进 `[1, max]` —— 传输层的重连预算会被 keepalive 空转续上
   * (见 `providers/daemon.ts` 的 `DaemonReconnectState`),读数可能大过预算,
   * 但屏幕上不该出现「7/5」。
   *
   * `<= 0` = 此刻没在掉线,整行不渲染。
   */
  attempt: number;
  /**
   * 共几次。取**当前这条读数自己的**预算:传输层是 `DaemonReconnectState.max`
   * (5),自动重试是那一轮的 `retry_max_attempts`(今天是 1)。两个预算不会混,
   * 因为一行只说一件事 —— 见 `reason`。
   */
  max: number;
  /**
   * 这一行在说哪一件「系统在自救」。默认是传输层重连(组件 22 的原义)。
   *
   * 为什么同一个组件说两件事:交付稿 4058 写死了「断线由 22 · 重连全程接管……
   * 再单立一个模块只会多出第三个说法」。用户体感里「线在重连」和「这一轮在重跑」
   * 是同一件事,形态也该一样。换掉的只有那句话 —— 重跑一轮时连接是通的,
   * 说「正在恢复网络连接」既不准确,又会把「线真的断了」这句话说漏。
   */
  reason?: ChatSelfHealReason;
  /**
   * 自动重跑的原因(只对 `agent-retry` 有意义)。`rate_limit` 时那一行说产品
   * 《报错文案》S09a 那一格:「模型服务请求繁忙」+ 正文(OPEND-2849)。不传 = 原因
   * 不是限流或不知道,照旧说「正在重试」。
   */
  retryCause?: 'rate_limit';
  /** 次数用尽:停止自动重连,交回给人(22-3)。 */
  exhausted?: boolean;
  /** 手动点击后的乐观反馈，尚不是传输层实际连接尝试。 */
  manualRetry?: boolean;
  /** 「重新连接」按下去做什么。不传就不出那颗按钮。 */
  onReconnect?: () => void;
  /**
   * 点 ⌄ 看断在哪(接口 / 超时 / 服务端)。
   *
   * **不传就不出这颗箭头,这是默认**:今天的传输层把 fetch 抛错、流提前关、
   * 只收到 keepalive 全走同一条路径,分不出断因(盘点 §2 第 82 格)。
   * 摆一颗点开什么都没有的箭头,比不摆更糟。等断因分类补上再从调用方接进来。
   */
  onShowDetail?: () => void;
}

export function Reconnect({
  attempt,
  max,
  exhausted = false,
  manualRetry = false,
  reason = 'transport',
  retryCause,
  onReconnect,
  onShowDetail,
}: ReconnectProps): ReactElement | null {
  const t = useT();

  if (exhausted) {
    return (
      <div className={styles.row} data-testid="chat-reconnect">
        <WifiOffIcon />
        <span className={styles.copy}>
          <span className={styles.name}>{t('chat.edge.reconnectFailed')}</span>
          {reason !== 'agent-retry'
            ? <span className={styles.description}>{t('chat.edge.reconnectFailedDescription')}</span>
            : null}
        </span>
        {onReconnect
          ? (
            <Button variant="secondary" size="sm" onClick={onReconnect}>
              {t('chat.edge.reconnectCta')}
            </Button>
          )
          : null}
      </div>
    );
  }

  if (attempt <= 0) return null;

  const shown = Math.min(Math.max(attempt, 1), max);
  /*
   * 预算只有一次时不写分数。
   *
   * 「1/1」读起来像倒计时,而且一个信息都没给:一共就一次,而这一次正在用掉。
   * 设计稿那句「正在重试 1/2」预设的是两次预算,可 daemon 今天给的是一次
   * (`apps/daemon/src/run-retry-policy.ts` 的
   * `DEFAULT_SAFE_RUN_RETRY_MAX_ATTEMPTS = 1`,自建仓以来没变过;放宽到 2 是
   * `specs/current/run-error-catalog.md` 的 Q-11,**还没裁**)。
   *
   * 写成条件而不是写死「自动重试不显示分数」:预算真的放宽到 2 之后,同一段代码
   * 自动开始显示「1/2」,不用等谁想起来再改一次。传输层的 5 不受影响。
   */
  const showCount = max > 1;
  const rateLimitedRetry = reason === 'agent-retry' && retryCause === 'rate_limit';

  return (
    <div className={styles.row} data-testid="chat-reconnect">
      {/* 不给标签:紧挨着的就是那句话,读屏念一遍就够 */}
      <Orb state="searching" box={24} className={styles.orb} />
      <span className={styles.copy}>
        <span className={styles.name}>
          <span className={record.shimmer}>
            {t(
              reason === 'agent-retry'
                ? rateLimitedRetry
                  ? 'chat.edge.retryingRateLimitedTitle'
                  : 'chat.edge.retrying'
                : 'chat.edge.reconnecting',
            )}
            {showCount ? <span className={styles.count}>{shown}/{max}</span> : null}
          </span>
        </span>
        {rateLimitedRetry
          ? (
            <span className={styles.description}>
              {t('chat.edge.retryingRateLimitedDescription')}
            </span>
          )
          : null}
        {/* S29 正文只报实际计数；手动乐观反馈、agent 重跑及 offline 哨兵不报尝试。 */}
        {!manualRetry && reason !== 'agent-retry' && showCount
          ? (
            <span className={styles.description}>
              {t('chat.edge.reconnectingDescription', { attempt: shown, max })}
            </span>
          )
          : null}
      </span>
      {onShowDetail
        ? (
          /* 稿子 `729fa43ce7` 的 `src/body-components.html:324`:
             `<button class="ch mod-tip-e" aria-label="查看详情" data-tip="查看详情">`
             —— 纯图标按钮在稿子里一律带可见提示,原因见 `src/components.css:2677-2686`。
             `mod-tip-e`(气泡右缘对齐)不照搬:产品的气泡是 body portal,不会被
             overflow 容器裁掉,方位交给 `TooltipLayer` 的视口 clamp。 */
          <button
            type="button"
            className={`${styles.detail} od-tooltip`}
            aria-label={t('chat.edge.reconnectDetail')}
            data-tooltip={t('chat.edge.reconnectDetail')}
            onClick={onShowDetail}
          >
            <ChevronIcon />
          </button>
        )
        : null}
    </div>
  );
}

/**
 * 断线那一枚是**实心**图标,不是三条弧的线稿 —— 路径逐字取自设计稿第 84 格
 * (`svg.wifi.mod-off`),不重描。斜杠几乎占满 `0 0 24 24`,所以给它自己一档
 * 正方形 14px:框就是墨,套上线稿那档 17×14 会被拉扁。
 */
function WifiOffIcon(): ReactElement {
  return (
    <Icon name="wifi-slash" size={16} className={styles.wifi} />
  );
}
