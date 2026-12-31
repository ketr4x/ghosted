import { useEffect, useState, type ReactNode } from "react";
import { sfx } from "@src/lib/sfx";

interface TurnTimerProps {
  title: string;
  tone: string;
  children?: ReactNode;
  deadline: number | null;
  duration: number;
  getSyncedNow: () => number;
}

export function TurnTimer({ title, tone, deadline, duration, getSyncedNow, children }: TurnTimerProps) {
  const [remaining, setRemaining] = useState(() =>
    deadline ? Math.max(0, deadline - getSyncedNow()) : duration,
  );
  useEffect(() => {
    if (!deadline) return;
    let frame = 0;
    let lastBeat = 0;
    const tick = () => {
      const ms = Math.max(0, deadline - getSyncedNow());
      setRemaining(ms);
      const sec = Math.ceil(ms / 1000);
      if (sec > 0 && sec <= 3 && sec !== lastBeat) {
        lastBeat = sec;
        sfx.heartbeat(sec === 1 ? 1 : sec === 2 ? 0.65 : 0.35);
      }
      if (ms > 0) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [deadline, getSyncedNow]);

  const urgent = remaining <= 3000;
  const color = urgent ? "pink" : remaining <= 4000 ? "gold" : "mint";
  return (
    <>
      <div className="spread turn">
        <h2 className={tone} aria-live="polite">
          {title}
        </h2>
        {children}
        <strong className={color}>{(remaining / 1000).toFixed(1)}s</strong>
      </div>
      <div className={urgent ? "track urgent" : "track"}>
        <div
          className={color}
          style={{ transform: `scaleX(${Math.min(1, remaining / duration)})` }}
        />
      </div>
    </>
  );
}
