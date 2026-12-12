'use client';

import { useEffect, useRef, useState } from 'react';
import type { DeviceInfo } from '../lib/connect';
import { DevicesIcon } from './icons';

type Props = {
  devices: DeviceInfo[];
  activeId: string | null;
  myId: string;
  onPick: (id: string) => void;
};

/** A button that lists your other signed-in devices. Pick one to play there. */
export function DevicePicker({ devices, activeId, myId, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const elsewhere = activeId !== null && activeId !== myId;
  return (
    <div className="devices" ref={box}>
      <button
        className="icon"
        aria-label="Devices"
        aria-expanded={open}
        aria-pressed={elsewhere}
        title="Connect to a device"
        style={{ position: 'relative' }}
        onClick={() => setOpen(!open)}
      >
        <DevicesIcon size={22} />
        {devices.length > 1 && <span className="badge">{devices.length}</span>}
      </button>
      {open && (
        <div className="device-menu" role="menu" aria-label="Play on a device">
          <h3>Play on</h3>
          <ul>
            {devices
              .slice()
              .sort((a, b) => Number(b.id === myId) - Number(a.id === myId))
              .map((d) => (
                <li key={d.id}>
                  <button
                    role="menuitem"
                    className={`device ${d.id === activeId ? 'on' : ''}`}
                    onClick={() => {
                      setOpen(false);
                      if (d.id !== activeId) onPick(d.id);
                    }}
                  >
                    <DevicesIcon size={20} />
                    <span className="meta">
                      <strong>{d.name}</strong>
                      <span>{d.id === myId ? 'This device' : 'Available'}{d.id === activeId ? ' · Playing' : ''}</span>
                    </span>
                    {d.id === activeId && (
                      <span className="eq" aria-hidden>
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
          {devices.length < 2 && <p className="notice">Open Tunebox on another device or tab to control it from here.</p>}
        </div>
      )}
    </div>
  );
}
