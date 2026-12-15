import { beforeEach } from 'vitest';

import { resetCoalescedGet } from '../../src/lib/coalesced-get';
import { resetWorkspaceContextCache } from '../../src/collab/useWorkspaceContext';
import { resetThumbnailLoadGateForTests } from '../../src/lib/thumbnail-load-gate';
import { resetSharedCancellableGet } from '../../src/lib/shared-cancellable-get';

beforeEach(() => {
  resetCoalescedGet();
  resetWorkspaceContextCache();
  resetThumbnailLoadGateForTests();
  resetSharedCancellableGet();
});
