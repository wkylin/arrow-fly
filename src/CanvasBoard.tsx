import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  BOARD_SIZE,
  TILE_SIZE,
  canArrowExit,
  createLevel,
  findBlockers,
  getFlightTarget,
  rotationForDirection,
  type ArrowShape,
  type ArrowBlueprint,
} from './game';

export interface BoardSnapshot {
  boardLocked: boolean;
  cleared: boolean;
  isDeadlocked: boolean;
  logicalRemaining: number;
  readyCount: number;
  visibleCount: number;
}

interface CanvasBoardProps {
  level: number;
  resetToken: number;
  onSnapshotChange: (snapshot: BoardSnapshot) => void;
  onBlocked: () => void;
  onLaunch: () => void;
}

type ArrowState = 'intro' | 'idle' | 'blocked' | 'flying' | 'cleared';

interface StageArrow extends ArrowBlueprint {
  state: ArrowState;
  ready: boolean;
  introStart: number;
  blockedUntil: number;
  flightStart: number;
}

interface Runtime {
  arrows: StageArrow[];
  snapshot: BoardSnapshot;
  introUnlockAt: number;
  now: number;
  needsRefresh: boolean;
}

interface ArrowPose {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
}

const INTRO_STAGGER = 26;
const INTRO_DURATION = 340;
const BLOCKED_DURATION = 220;
const FLIGHT_DURATION = 520;

const EMPTY_SNAPSHOT: BoardSnapshot = {
  boardLocked: true,
  cleared: false,
  isDeadlocked: false,
  logicalRemaining: 0,
  readyCount: 0,
  visibleCount: 0,
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function lerp(from: number, to: number, t: number) {
  return from + (to - from) * t;
}

function easeOutBack(value: number) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(value - 1, 3) + c1 * Math.pow(value - 1, 2);
}

function easeInCubic(value: number) {
  return value * value * value;
}

function snapshotsEqual(left: BoardSnapshot, right: BoardSnapshot) {
  return (
    left.boardLocked === right.boardLocked &&
    left.cleared === right.cleared &&
    left.isDeadlocked === right.isDeadlocked &&
    left.logicalRemaining === right.logicalRemaining &&
    left.readyCount === right.readyCount &&
    left.visibleCount === right.visibleCount
  );
}

function materializeLevel(level: number, startedAt: number): Runtime {
  const definition = createLevel(level);

  return {
    arrows: definition.arrows.map((arrow) => ({
      ...arrow,
      state: 'intro',
      ready: false,
      introStart: startedAt + arrow.order * INTRO_STAGGER,
      blockedUntil: 0,
      flightStart: 0,
    })),
    snapshot: EMPTY_SNAPSHOT,
    introUnlockAt: startedAt + Math.max(0, definition.arrows.length - 1) * INTRO_STAGGER + INTRO_DURATION + 40,
    now: startedAt,
    needsRefresh: true,
  };
}

function activeArrows(arrows: readonly StageArrow[]) {
  return arrows.filter((arrow) => arrow.state !== 'cleared' && arrow.state !== 'flying');
}

function refreshSnapshot(runtime: Runtime, now: number, onSnapshotChange: (snapshot: BoardSnapshot) => void) {
  const flying = runtime.arrows.some((arrow) => arrow.state === 'flying');
  const boardLocked = now < runtime.introUnlockAt || flying;
  const visibleCount = runtime.arrows.filter((arrow) => arrow.state !== 'cleared').length;
  const remaining = runtime.arrows.filter((arrow) => arrow.state !== 'cleared');
  const active = activeArrows(runtime.arrows);

  let readyCount = 0;

  for (const arrow of runtime.arrows) {
    if (arrow.state !== 'idle') {
      arrow.ready = false;
      continue;
    }

    const others = active.filter((candidate) => candidate.id !== arrow.id);
    arrow.ready = !boardLocked && canArrowExit(arrow, others);

    if (arrow.ready) {
      readyCount += 1;
    }
  }

  const cleared = remaining.length === 0;
  const nextSnapshot: BoardSnapshot = {
    boardLocked,
    cleared,
    isDeadlocked: !boardLocked && !cleared && readyCount === 0,
    logicalRemaining: remaining.length,
    readyCount,
    visibleCount,
  };

  runtime.needsRefresh = false;

  if (!snapshotsEqual(runtime.snapshot, nextSnapshot)) {
    runtime.snapshot = nextSnapshot;
    onSnapshotChange(nextSnapshot);
  }
}

function updateArrows(runtime: Runtime, now: number) {
  let changed = false;

  for (const arrow of runtime.arrows) {
    if (arrow.state === 'intro' && now >= arrow.introStart + INTRO_DURATION) {
      arrow.state = 'idle';
      changed = true;
      continue;
    }

    if (arrow.state === 'blocked' && now >= arrow.blockedUntil) {
      arrow.state = 'idle';
      changed = true;
      continue;
    }

    if (arrow.state === 'flying') {
      const progress = clamp((now - arrow.flightStart) / FLIGHT_DURATION, 0, 1);

      if (progress >= 1) {
        arrow.state = 'cleared';
        runtime.needsRefresh = true;
        changed = true;
      }
    }
  }

  return changed;
}

function getArrowPose(arrow: StageArrow, now: number): ArrowPose {
  const baseRotate = rotationForDirection(arrow.direction) + arrow.tilt;
  let x = arrow.x;
  let y = arrow.y;
  let scale = arrow.scale;
  let opacity = 1;

  if (arrow.state === 'intro') {
    const progress = easeOutBack(clamp((now - arrow.introStart) / INTRO_DURATION, 0, 1));
    x += arrow.introOffset.x * (1 - progress);
    y += arrow.introOffset.y * (1 - progress);
    scale *= lerp(0.86, 1, progress);
    opacity = progress;
  }

  if (arrow.state === 'blocked') {
    const progress = clamp(1 - (arrow.blockedUntil - now) / BLOCKED_DURATION, 0, 1);
    x += Math.sin(progress * Math.PI * 14) * 8 * Math.sin(progress * Math.PI);
  }

  if (arrow.state === 'flying') {
    const progress = easeInCubic(clamp((now - arrow.flightStart) / FLIGHT_DURATION, 0, 1));
    const target = getFlightTarget(arrow);
    x = lerp(arrow.x, target.x, progress);
    y = lerp(arrow.y, target.y, progress);
    scale *= lerp(1, 0.62, progress);
    opacity = lerp(1, 0.12, progress);
  }

  return {
    x,
    y,
    scale,
    rotate: baseRotate,
    opacity,
  };
}

function arrowClassName(arrow: StageArrow) {
  const classes = ['arrow-card'];

  if (arrow.ready) {
    classes.push('arrow-card--ready');
  }

  if (arrow.state === 'blocked') {
    classes.push('arrow-card--blocked');
  }

  if (arrow.state === 'flying') {
    classes.push('arrow-card--flying');
  }

  return classes.join(' ');
}

interface ShapeDefinition {
  points: Array<{ x: number; y: number }>;
  size: number;
}

function getShapeDefinition(shape: ArrowShape): ShapeDefinition {
  void shape;
  return {
    size: 1.22,
    points: [
      { x: 12, y: 60 },
      { x: 102, y: 60 },
    ],
  };
}

function ArrowGlyph({ shape }: { shape: ArrowShape }) {
  const definition = getShapeDefinition(shape);
  const tail = definition.points[definition.points.length - 1];
  const preTail = definition.points[definition.points.length - 2] ?? tail;
  const angle = Math.atan2(tail.y - preTail.y, tail.x - preTail.x);
  const arrowBase = {
    x: tail.x - Math.cos(angle) * 18,
    y: tail.y - Math.sin(angle) * 18,
  };
  const arrowLeft = {
    x: arrowBase.x + Math.cos(angle + Math.PI / 2) * 11,
    y: arrowBase.y + Math.sin(angle + Math.PI / 2) * 11,
  };
  const arrowRight = {
    x: arrowBase.x + Math.cos(angle - Math.PI / 2) * 11,
    y: arrowBase.y + Math.sin(angle - Math.PI / 2) * 11,
  };
  const path = definition.points.map((point) => `${point.x},${point.y}`).join(' ');

  return (
    <svg
      className="arrow-card__glyph"
      viewBox="0 0 120 120"
      aria-hidden="true"
      style={{ '--glyph-size': definition.size } as CSSProperties}
    >
      <polyline
        points={path}
        fill="none"
        stroke="#121212"
        strokeWidth="7.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <polygon
        points={`${tail.x},${tail.y} ${arrowLeft.x},${arrowLeft.y} ${arrowRight.x},${arrowRight.y}`}
        fill="#121212"
      />
    </svg>
  );
}

export function CanvasBoard({
  level,
  resetToken,
  onSnapshotChange,
  onBlocked,
  onLaunch,
}: CanvasBoardProps) {
  const callbacksRef = useRef({
    onSnapshotChange,
    onBlocked,
    onLaunch,
  });
  const runtimeRef = useRef<Runtime | null>(null);
  const [, setFrame] = useState(0);

  useEffect(() => {
    callbacksRef.current = {
      onSnapshotChange,
      onBlocked,
      onLaunch,
    };
  }, [onBlocked, onLaunch, onSnapshotChange]);

  useEffect(() => {
    const startedAt = performance.now();
    runtimeRef.current = materializeLevel(level, startedAt);
    let frameId = 0;

    const render = (now: number) => {
      const runtime = runtimeRef.current;

      if (!runtime) {
        return;
      }

      runtime.now = now;
      const changed = updateArrows(runtime, now);
      const flying = runtime.arrows.some((arrow) => arrow.state === 'flying');
      const boardLocked = now < runtime.introUnlockAt || flying;

      if (changed || runtime.needsRefresh || boardLocked !== runtime.snapshot.boardLocked) {
        refreshSnapshot(runtime, now, callbacksRef.current.onSnapshotChange);
      }

      setFrame((current) => current + 1);
      frameId = window.requestAnimationFrame(render);
    };

    refreshSnapshot(runtimeRef.current, startedAt, callbacksRef.current.onSnapshotChange);
    frameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [level, resetToken]);

  const runtime = runtimeRef.current;

  if (!runtime) {
    return <div className="board__viewport board__viewport--stack" />;
  }

  const handleArrowClick = (id: string) => {
    const current = runtimeRef.current;

    if (!current) {
      return;
    }

    const now = performance.now();

    if (current.snapshot.boardLocked || current.snapshot.cleared) {
      return;
    }

    const arrow = current.arrows.find((candidate) => candidate.id === id);

    if (!arrow || arrow.state !== 'idle') {
      return;
    }

    if (!arrow.ready) {
      const blockers = findBlockers(arrow, activeArrows(current.arrows).filter((candidate) => candidate.id !== id));

      if (blockers.length > 0) {
        arrow.state = 'blocked';
        arrow.blockedUntil = now + BLOCKED_DURATION;
        current.needsRefresh = true;
        callbacksRef.current.onBlocked();
        refreshSnapshot(current, now, callbacksRef.current.onSnapshotChange);
      }

      return;
    }

    arrow.state = 'flying';
    arrow.flightStart = now;
    arrow.ready = false;
    current.needsRefresh = true;
    callbacksRef.current.onLaunch();
    refreshSnapshot(current, now, callbacksRef.current.onSnapshotChange);
  };

  const visibleArrows = runtime.arrows
    .filter((arrow) => arrow.state !== 'cleared')
    .sort((left, right) => {
      const leftPriority = left.state === 'flying' ? 1000 : left.order;
      const rightPriority = right.state === 'flying' ? 1000 : right.order;
      return leftPriority - rightPriority;
    });

  return (
    <div className="board__viewport board__viewport--stack">
      {visibleArrows.map((arrow) => {
        const pose = getArrowPose(arrow, runtime.now);

        return (
          <button
            key={arrow.id}
            type="button"
            className={arrowClassName(arrow)}
            style={
              {
                left: `${(pose.x / BOARD_SIZE) * 100}%`,
                top: `${(pose.y / BOARD_SIZE) * 100}%`,
                width: `${(TILE_SIZE / BOARD_SIZE) * 100}%`,
                height: `${(TILE_SIZE / BOARD_SIZE) * 100}%`,
                opacity: pose.opacity,
                transform: `translate(-50%, -50%) rotate(${pose.rotate}deg) scale(${pose.scale})`,
                zIndex: arrow.state === 'flying' ? 2000 : arrow.order + 1,
              } as CSSProperties
            }
            onClick={() => handleArrowClick(arrow.id)}
            aria-label={`Arrow ${arrow.direction}`}
          >
            <ArrowGlyph shape={arrow.shape} />
          </button>
        );
      })}
    </div>
  );
}
