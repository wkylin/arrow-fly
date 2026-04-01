export type Direction = 'up' | 'right' | 'down' | 'left';
export type ArrowShape = 'straight' | 'elbow' | 'hook' | 'bar' | 'spiral' | 'tunnel' | 'zig';

export interface ArrowBlueprint {
  id: string;
  slotId: string;
  x: number;
  y: number;
  row: number;
  col: number;
  direction: Direction;
  order: number;
  hue: number;
  tilt: number;
  scale: number;
  shape: ArrowShape;
  introOffset: {
    x: number;
    y: number;
  };
}

export interface LevelDefinition {
  arrows: ArrowBlueprint[];
  guaranteedOrder: string[];
  initialFreeCount: number;
}

interface Slot {
  id: string;
  x: number;
  y: number;
  row: number;
  col: number;
}

interface Candidate {
  arrow: ArrowBlueprint;
  score: number;
}

const GRID_COLS = 11;
const GRID_ROWS = 11;
const GRID_X_SPACING = 74;
const GRID_Y_SPACING = 74;
const GRID_PADDING_X = 60;
const GRID_PADDING_Y = 60;
const SLOT_JITTER = 3;
const OFFSCREEN_PADDING = 240;
const INTRO_DISTANCE_RANGE = [360, 520] as const;
const HUES = [18, 42, 176, 210, 344];
const DIRECTIONS: Direction[] = ['up', 'right', 'down', 'left'];
const COMPOSITION_DIRECTIONS: Direction[] = ['right', 'down', 'left', 'up'];
const COMPOSITION_MASK = [
  [2, 4],
  [2, 4],
  [2, 4],
  [2, 6],
  [2, 8],
  [0, 10],
  [2, 8],
  [2, 6],
  [2, 4],
  [2, 4],
  [2, 4],
] as const;

export const BOARD_SIZE = 860;
export const TILE_SIZE = 80;

const LANE_HALF_WIDTH = 46;
const MIN_FORWARD_DISTANCE = 56;

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number) {
  return Math.floor(rand(min, max + 1));
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function shuffle<T>(items: readonly T[]) {
  const next = [...items];

  for (let index = next.length - 1; index > 0; index -= 1) {
    const swapIndex = randInt(0, index);
    [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
  }

  return next;
}

function pick<T>(items: readonly T[]) {
  return items[randInt(0, items.length - 1)];
}

export function getDirectionVector(direction: Direction) {
  switch (direction) {
    case 'up':
      return { x: 0, y: -1 };
    case 'right':
      return { x: 1, y: 0 };
    case 'down':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
  }
}

export function rotationForDirection(direction: Direction) {
  switch (direction) {
    case 'up':
      return -90;
    case 'right':
      return 0;
    case 'down':
      return 90;
    case 'left':
      return 180;
  }
}

function projectDelta(
  origin: Pick<ArrowBlueprint, 'x' | 'y' | 'direction'>,
  target: Pick<ArrowBlueprint, 'x' | 'y'>,
) {
  const deltaX = target.x - origin.x;
  const deltaY = target.y - origin.y;

  switch (origin.direction) {
    case 'right':
      return { forward: deltaX, side: deltaY };
    case 'left':
      return { forward: -deltaX, side: deltaY };
    case 'down':
      return { forward: deltaY, side: deltaX };
    case 'up':
      return { forward: -deltaY, side: deltaX };
  }
}

export function blocksPath(
  origin: Pick<ArrowBlueprint, 'id' | 'x' | 'y' | 'direction'>,
  target: Pick<ArrowBlueprint, 'id' | 'x' | 'y'>,
) {
  if (origin.id === target.id) {
    return false;
  }

  const { forward, side } = projectDelta(origin, target);
  return forward > MIN_FORWARD_DISTANCE && Math.abs(side) < LANE_HALF_WIDTH;
}

export function findBlockers(
  origin: Pick<ArrowBlueprint, 'id' | 'x' | 'y' | 'direction'>,
  others: ReadonlyArray<Pick<ArrowBlueprint, 'id' | 'x' | 'y'>>,
) {
  return others.filter((candidate) => blocksPath(origin, candidate));
}

export function canArrowExit(
  origin: Pick<ArrowBlueprint, 'id' | 'x' | 'y' | 'direction'>,
  others: ReadonlyArray<Pick<ArrowBlueprint, 'id' | 'x' | 'y'>>,
) {
  return findBlockers(origin, others).length === 0;
}

export function getFlightTarget(arrow: Pick<ArrowBlueprint, 'x' | 'y' | 'direction'>) {
  switch (arrow.direction) {
    case 'up':
      return { x: arrow.x, y: -OFFSCREEN_PADDING };
    case 'right':
      return { x: BOARD_SIZE + OFFSCREEN_PADDING, y: arrow.y };
    case 'down':
      return { x: arrow.x, y: BOARD_SIZE + OFFSCREEN_PADDING };
    case 'left':
      return { x: -OFFSCREEN_PADDING, y: arrow.y };
  }
}

function buildSlotsBase() {
  const slots: Slot[] = [];

  for (let row = 0; row < COMPOSITION_MASK.length; row += 1) {
    const [startCol, endCol] = COMPOSITION_MASK[row];

    for (let col = startCol; col <= endCol; col += 1) {
      slots.push({
        id: `${row}-${col}`,
        x: GRID_PADDING_X + col * GRID_X_SPACING + rand(-SLOT_JITTER, SLOT_JITTER),
        y: GRID_PADDING_Y + row * GRID_Y_SPACING + rand(-SLOT_JITTER, SLOT_JITTER),
        row,
        col,
      });
    }
  }

  return slots;
}

function rotateSlot(row: number, col: number, turns: number) {
  if (turns === 1) {
    return {
      row: col,
      col: GRID_COLS - 1 - row,
    };
  }

  if (turns === 2) {
    return {
      row: GRID_ROWS - 1 - row,
      col: GRID_COLS - 1 - col,
    };
  }

  if (turns === 3) {
    return {
      row: GRID_ROWS - 1 - col,
      col: row,
    };
  }

  return { row, col };
}

function buildSlots(level: number) {
  const turns = (level - 1) % COMPOSITION_DIRECTIONS.length;
  const slots: Slot[] = [];

  for (const slot of buildSlotsBase()) {
    const rotated = rotateSlot(slot.row, slot.col, turns);
    slots.push({
      id: `${rotated.row}-${rotated.col}`,
      x: GRID_PADDING_X + rotated.col * GRID_X_SPACING + rand(-SLOT_JITTER, SLOT_JITTER),
      y: GRID_PADDING_Y + rotated.row * GRID_Y_SPACING + rand(-SLOT_JITTER, SLOT_JITTER),
      row: rotated.row,
      col: rotated.col,
    });
  }

  return shuffle(slots);
}

function pickShape(_slot: Slot): ArrowShape {
  return 'straight';
}

function createArrow(slot: Slot, direction: Direction, order: number): ArrowBlueprint {
  const introSide = pick(DIRECTIONS);
  const introVector = getDirectionVector(introSide);
  const introDistance = rand(INTRO_DISTANCE_RANGE[0], INTRO_DISTANCE_RANGE[1]);

  return {
    id: `arrow-${order}-${slot.id}`,
    slotId: slot.id,
    x: slot.x,
    y: slot.y,
    row: slot.row,
    col: slot.col,
    direction,
    order,
    hue: pick(HUES),
    tilt: rand(-2.2, 2.2),
    scale: rand(0.98, 1.04),
    shape: pickShape(slot),
    introOffset: {
      x: introVector.x * introDistance,
      y: introVector.y * introDistance,
    },
  };
}

function scoreCandidate(arrow: ArrowBlueprint, placed: ArrowBlueprint[], step: number, total: number) {
  const progress = total <= 1 ? 1 : step / (total - 1);
  const distanceToCenter =
    Math.hypot(arrow.x - BOARD_SIZE / 2, arrow.y - BOARD_SIZE / 2) / (BOARD_SIZE * 0.7);
  const blocksExisting = placed.filter((candidate) => blocksPath(candidate, arrow)).length;
  const edgeBias = distanceToCenter * progress * 1.6;
  const centerBias = (1 - distanceToCenter) * (1 - progress) * 2.2;

  return blocksExisting * 3.8 + 1.6 + centerBias + edgeBias + Math.random() * 0.85;
}

function pickWeighted(candidates: Candidate[]) {
  const ranked = [...candidates].sort((left, right) => right.score - left.score).slice(0, 12);
  const totalWeight = ranked.reduce((sum, candidate) => sum + Math.max(candidate.score, 0.25), 0);
  let cursor = Math.random() * totalWeight;

  for (const candidate of ranked) {
    cursor -= Math.max(candidate.score, 0.25);

    if (cursor <= 0) {
      return candidate.arrow;
    }
  }

  return ranked[0].arrow;
}

function evaluate(arrows: ArrowBlueprint[]) {
  const freeCount = arrows.filter((arrow) => canArrowExit(arrow, arrows)).length;
  const directionCount = new Set(arrows.map((arrow) => arrow.direction)).size;
  const blockedCount = arrows.length - freeCount;
  const score = blockedCount * 2.4 - freeCount * 1.7 + directionCount * 2;

  return {
    freeCount,
    score,
    acceptable:
      freeCount <= Math.max(4, Math.floor(arrows.length * 0.34)) &&
      freeCount >= 1 &&
      directionCount >= 3 &&
      blockedCount >= Math.floor(arrows.length * 0.48),
  };
}

function generateArrows(targetCount: number, level: number) {
  const slots = buildSlots(level);
  const placed: ArrowBlueprint[] = [];
  const remainingSlots = [...slots];

  for (let step = 0; step < targetCount && remainingSlots.length > 0; step += 1) {
    const candidates: Candidate[] = [];

    for (const slot of remainingSlots) {
      for (const direction of DIRECTIONS) {
        const arrow = createArrow(slot, direction, step);

        if (!canArrowExit(arrow, placed)) {
          continue;
        }

        candidates.push({
          arrow,
          score: scoreCandidate(arrow, placed, step, targetCount),
        });
      }
    }

    if (candidates.length === 0) {
      break;
    }

    const chosen = pickWeighted(candidates);
    placed.push(chosen);

    const nextIndex = remainingSlots.findIndex((slot) => slot.id === chosen.slotId);

    if (nextIndex >= 0) {
      remainingSlots.splice(nextIndex, 1);
    }
  }

  return placed;
}

function fallbackLevel(level: number): LevelDefinition {
  const slots = buildSlots(level).slice(0, 26 + Math.min(10, level * 2));
  const arrows = slots.map((slot, index) => createArrow(slot, DIRECTIONS[index % DIRECTIONS.length], index));

  return {
    arrows,
    guaranteedOrder: arrows.map((arrow) => arrow.id),
    initialFreeCount: arrows.filter((arrow) => canArrowExit(arrow, arrows)).length,
  };
}

export function createLevel(level: number): LevelDefinition {
  const targetCount = clamp(28 + (level - 1) * 2, 28, 42);
  let best: { arrows: ArrowBlueprint[]; score: number; freeCount: number } | null = null;

  for (let attempt = 0; attempt < 140; attempt += 1) {
    const total = clamp(targetCount + randInt(-2, 2), 22, 42);
    const arrows = generateArrows(total, level);

    if (arrows.length < Math.max(22, targetCount - 3)) {
      continue;
    }

    const evaluation = evaluate(arrows);

    if (!best || evaluation.score > best.score) {
      best = {
        arrows,
        score: evaluation.score,
        freeCount: evaluation.freeCount,
      };
    }

    if (evaluation.acceptable) {
      return {
        arrows,
        guaranteedOrder: [...arrows].reverse().map((arrow) => arrow.id),
        initialFreeCount: evaluation.freeCount,
      };
    }
  }

  if (!best) {
    return fallbackLevel(level);
  }

  return {
    arrows: best.arrows,
    guaranteedOrder: [...best.arrows].reverse().map((arrow) => arrow.id),
    initialFreeCount: best.freeCount,
  };
}
