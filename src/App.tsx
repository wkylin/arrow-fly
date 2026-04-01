import { startTransition, useCallback, useMemo, useRef, useState } from 'react';
import { CanvasBoard, type BoardSnapshot } from './CanvasBoard';

const EMPTY_SNAPSHOT: BoardSnapshot = {
  boardLocked: true,
  cleared: false,
  isDeadlocked: false,
  logicalRemaining: 0,
  readyCount: 0,
  visibleCount: 0,
};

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

export default function App() {
  const [level, setLevel] = useState(1);
  const [resetToken, setResetToken] = useState(0);
  const [snapshot, setSnapshot] = useState<BoardSnapshot>(EMPTY_SNAPSHOT);
  const audioRef = useRef<AudioContext | null>(null);

  const unlockAudio = useCallback(async () => {
    const AudioCtor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtor) {
      return null;
    }

    if (!audioRef.current) {
      audioRef.current = new AudioCtor();
    }

    if (audioRef.current.state === 'suspended') {
      await audioRef.current.resume();
    }

    return audioRef.current;
  }, []);

  const playTone = useCallback(
    (frequency: number, duration: number, type: OscillatorType, volume: number, sweep = 0) => {
      void unlockAudio()
        .then((context) => {
          if (!context) {
            return;
          }

          const now = context.currentTime;
          const oscillator = context.createOscillator();
          const gain = context.createGain();

          oscillator.type = type;
          oscillator.frequency.setValueAtTime(frequency, now);
          oscillator.frequency.linearRampToValueAtTime(frequency + sweep, now + duration);

          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(now);
          oscillator.stop(now + duration + 0.04);
        })
        .catch(() => undefined);
    },
    [unlockAudio],
  );

  const playBlockedTone = useCallback(() => {
    playTone(980, 0.08, 'square', 0.014, -90);
  }, [playTone]);

  const playLaunchTone = useCallback(() => {
    playTone(240, 0.16, 'triangle', 0.01, 120);
  }, [playTone]);

  const handleSnapshotChange = useCallback((next: BoardSnapshot) => {
    setSnapshot((current) => (snapshotsEqual(current, next) ? current : next));
  }, []);

  const reloadLevel = useCallback((nextLevel: number) => {
    startTransition(() => {
      setLevel(nextLevel);
      setResetToken((current) => current + 1);
      setSnapshot(EMPTY_SNAPSHOT);
    });
  }, []);

  const statusText = useMemo(() => {
    if (snapshot.boardLocked) {
      return '箭头入场中';
    }

    if (snapshot.cleared) {
      return '全清完成';
    }

    if (snapshot.isDeadlocked) {
      return '无可消除';
    }

    return snapshot.readyCount > 0 ? `可飞出 ${snapshot.readyCount}` : '寻找出口';
  }, [snapshot]);

  return (
    <main className="app-shell">
      <section className="playfield">
        <header className="playfield__top">
          <div className="topline">
            <span className="topline__brand">Arrow Fly</span>
            <span className="topline__status">{statusText}</span>
          </div>
          <p className="playfield__hint">点击正前方没有遮挡的箭头，它就会按方向飞出。</p>
        </header>

        <div className="board-card">
          <CanvasBoard
            level={level}
            resetToken={resetToken}
            onSnapshotChange={handleSnapshotChange}
            onBlocked={playBlockedTone}
            onLaunch={playLaunchTone}
          />

          {snapshot.cleared ? (
            <div className="clear-banner">
              <strong>场景已清空</strong>
              <button className="btn btn--primary" type="button" onClick={() => reloadLevel(level + 1)}>
                下一关
              </button>
            </div>
          ) : null}
        </div>

        <footer className="toolbar">
          <div className="toolbar__stats">
            <span>关卡 {level}</span>
            <span>剩余 {snapshot.logicalRemaining}</span>
          </div>

          <div className="toolbar__actions">
            <button className="btn btn--ghost" type="button" onClick={() => reloadLevel(level)}>
              重开
            </button>
            <button className="btn btn--ghost" type="button" onClick={() => reloadLevel(level + 1)}>
              下一关
            </button>
          </div>
        </footer>
      </section>
    </main>
  );
}
