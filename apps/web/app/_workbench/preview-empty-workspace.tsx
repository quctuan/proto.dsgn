'use client';

import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button as ArcButton } from './arc/button';
import styles from './preview-empty-workspace.module.css';

export type WorkspaceRoomId = 'preview' | 'screens' | 'flow' | 'code';

interface WorkspaceRoom {
  id: WorkspaceRoomId;
  name: string;
  line: string;
  transform: string;
  pillLeft: string;
  pillTop: string;
}

const WORKSPACE_ROOMS: readonly WorkspaceRoom[] = [
  {
    id: 'preview',
    name: 'Preview',
    line: 'Preview renders the live interactive prototype. Open the agent to generate your first screen.',
    transform: 'translate(140 46)',
    pillLeft: '50%',
    pillTop: '32.9%',
  },
  {
    id: 'screens',
    name: 'Screens',
    line: 'Screens lays out every frame on an infinite board to compare states and leave annotations.',
    transform: 'translate(82 75)',
    pillLeft: '29.3%',
    pillTop: '53.6%',
  },
  {
    id: 'flow',
    name: 'User Flow',
    line: 'User Flow maps routes and decision branches connecting screens across this page.',
    transform: 'translate(198 75)',
    pillLeft: '70.7%',
    pillTop: '53.6%',
  },
  {
    id: 'code',
    name: 'Code',
    line: 'Code holds the generated HTML, CSS, and React files ready to inspect or edit directly.',
    transform: 'translate(140 104)',
    pillLeft: '50%',
    pillTop: '74.3%',
  },
];

const DEFAULT_ROOM: WorkspaceRoomId = 'preview';

const PLATFORM_TOP = 'M140 17L256 75 140 133 24 75z';
const PLATFORM_LEFT = 'M24 75L140 133V138L24 80z';
const PLATFORM_RIGHT = 'M140 133L256 75V80L140 138z';
const ROOM_FLOOR = 'M0 -25L50 0 0 25-50 0z';
const ROOM_WALL_LEFT = 'M-50 0L0 -25V-34L-50 -9z';
const ROOM_WALL_RIGHT = 'M0 -25L50 0V-9L0 -34z';
const ROOM_DOOR = 'M15 -17.5V-23.5L30 -16V-10';

function IsometricRoomTile({
  room,
  active,
  onSelect,
}: {
  room: WorkspaceRoom;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <g transform={room.transform} onClick={onSelect} className={styles.roomHit}>
      <g className={styles.roomTile} data-active={active || undefined}>
        <path className={styles.roomWallLeft} d={ROOM_WALL_LEFT} />
        <path className={styles.roomWallRight} d={ROOM_WALL_RIGHT} />
        <path className={styles.roomFloor} d={ROOM_FLOOR} />
        <path
          className={styles.roomDoorDashed}
          data-hidden={active || undefined}
          d={ROOM_DOOR}
          strokeDasharray="3 3"
        />
        <path
          className={styles.roomDoorSolid}
          data-visible={active || undefined}
          d={ROOM_DOOR}
        />
      </g>
    </g>
  );
}

export function PreviewEmptyWorkspace({
  pageName,
  initialRoom = DEFAULT_ROOM,
  onOpenAgent,
}: {
  pageName?: string;
  initialRoom?: WorkspaceRoomId;
  onOpenAgent: () => void;
}) {
  const [activeRoom, setActiveRoom] = useState<WorkspaceRoomId>(initialRoom);
  const pillRefs = useRef<Partial<Record<WorkspaceRoomId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setActiveRoom(initialRoom);
  }, [initialRoom]);

  const currentRoom = WORKSPACE_ROOMS.find((room) => room.id === activeRoom) ?? WORKSPACE_ROOMS[0]!;
  const heading = pageName?.trim() || 'Empty page';

  const handleRadioKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % WORKSPACE_ROOMS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + WORKSPACE_ROOMS.length) % WORKSPACE_ROOMS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = WORKSPACE_ROOMS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = WORKSPACE_ROOMS[nextIndex]!;
    setActiveRoom(target.id);
    pillRefs.current[target.id]?.focus();
  }, []);

  return (
    <section className={styles.stage} aria-labelledby="preview-empty-heading" data-preview-empty-workspace="">
      <div className={styles.frame}>
        <span className={`${styles.corner} ${styles.cornerTl}`} aria-hidden="true" />
        <span className={`${styles.corner} ${styles.cornerTr}`} aria-hidden="true" />
        <span className={`${styles.corner} ${styles.cornerBl}`} aria-hidden="true" />
        <span className={`${styles.corner} ${styles.cornerBr}`} aria-hidden="true" />

        <div className={styles.inner}>
          <div className={styles.diagramWrap} dir="ltr">
            <svg
              aria-hidden="true"
              focusable="false"
              className={styles.diagram}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
              viewBox="0 0 280 140"
            >
              <path className={styles.platformTop} d={PLATFORM_TOP} stroke="none" />
              <path className={styles.platformBevel} d={PLATFORM_LEFT} />
              <path className={styles.platformBevel} d={PLATFORM_RIGHT} />
              {WORKSPACE_ROOMS.map((room) => (
                <IsometricRoomTile
                  key={room.id}
                  room={room}
                  active={room.id === activeRoom}
                  onSelect={() => setActiveRoom(room.id)}
                />
              ))}
            </svg>

            <div
              role="radiogroup"
              aria-label="Workspace views"
              className={styles.pillLayer}
              dir="ltr"
            >
              {WORKSPACE_ROOMS.map((room, index) => {
                const isActive = room.id === activeRoom;
                return (
                  <button
                    key={room.id}
                    ref={(node) => { pillRefs.current[room.id] = node; }}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className={styles.roomPill}
                    data-room={room.id}
                    style={{ left: room.pillLeft, top: room.pillTop }}
                    onClick={() => setActiveRoom(room.id)}
                    onKeyDown={(event) => handleRadioKeyDown(event, index)}
                  >
                    {room.name}
                  </button>
                );
              })}
            </div>
          </div>

          <h2 id="preview-empty-heading" className={styles.heading}>
            {heading}
          </h2>

          <div className={styles.footer}>
            <p
              key={currentRoom.id}
              className={styles.roomLine}
              role="status"
              aria-live="polite"
            >
              {currentRoom.line}
            </p>

            <ArcButton variant="primary" size="lg" onClick={onOpenAgent}>
              <SparkleIcon size={15} weight="fill" aria-hidden="true" />
              <span>Open Agent</span>
            </ArcButton>
          </div>
        </div>
      </div>
    </section>
  );
}
