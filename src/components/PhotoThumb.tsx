import { useEffect, useState } from 'react';
import { getPhoto } from '../lib/photos';

/** Loads a small photo preview from IndexedDB for a task row. */
export function PhotoThumb({ id, size = 46 }: { id: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getPhoto(id).then((url) => {
      if (alive) setSrc(url);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  if (!src) {
    return (
      <span className="photo-thumb photo-thumb-placeholder" style={{ width: size, height: size }} aria-hidden="true">
        <span />
      </span>
    );
  }
  return <img className="photo-thumb" src={src} alt="" width={size} height={size} />;
}
