import type { ReactNode } from 'react';
import { CircleNotchIcon } from '@phosphor-icons/react/dist/ssr/CircleNotch';
import { AgentIcon } from '../../src/components/AgentIcon';
import { workbenchAgents, type WorkbenchAgentId } from './agent-options';
import { ThinkingLoader } from './agent-activity';
import styles from './agent-reply.module.css';

export function AgentActivity({ children, saving = false }: { children: string; saving?: boolean }) {
  return <span className={styles.activity} aria-hidden="true">
    {saving
      ? <CircleNotchIcon size={15} className={styles.spinner} />
      : <ThinkingLoader />}
    <span key={children} className={styles.activityText}>{children}</span>
  </span>;
}

export function AgentReply({ agent, children, activity, saving }: {
  agent: WorkbenchAgentId;
  children?: ReactNode;
  activity?: string;
  saving?: boolean;
}) {
  return <div className={styles.reply}>
    <div className={styles.author}>
      <span className={styles.avatar} aria-hidden="true"><AgentIcon id={agent} size={15} /></span>
      <strong>{workbenchAgents[agent]}</strong>
    </div>
    {children && <div className={styles.body}>{children}</div>}
    {activity && <AgentActivity saving={saving}>{activity}</AgentActivity>}
  </div>;
}
