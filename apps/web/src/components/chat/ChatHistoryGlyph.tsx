import { Icon } from '../Icon';
import type { ReactElement } from 'react';

/**
 * Filled discuss-line glyph (Demo #8113), sized like the other chat-head
 * icons. Lives in its own module because two surfaces draw it: ChatPane's
 * conversation-history trigger, and the optimistic creation frame's inert
 * footprint of that trigger (OPEND-3334), which must be the same pixels.
 */
export function ChatHistoryGlyph(): ReactElement {
  return (
    <Icon name="chat-history" size={16} weight="fill" />
  );
}
