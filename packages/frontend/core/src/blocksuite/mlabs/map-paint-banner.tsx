import { useCallback, useEffect, useState } from 'react';

import type { MapPaintClient } from './map-paint-api';
import { paintBannerCopy, paintFailMessage } from './map-paint-copy';
import type { MapPaintState } from './map-paint-types';

export type MapPaintBannerProps = {
  mapId: string;
  client: MapPaintClient;
  initial?: MapPaintState;
};

export function MapPaintBanner({
  mapId,
  client,
  initial,
}: MapPaintBannerProps) {
  const [state, setState] = useState<MapPaintState | null>(initial ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setState(await client.getPaintState(mapId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'error');
    } finally {
      setLoading(false);
    }
  }, [client, mapId]);

  useEffect(() => {
    void refresh().catch(() => {
      /* refresh already sets error */
    });
  }, [refresh]);

  const onPaint = useCallback(async () => {
    if (!state) return;
    setLoading(true);
    setError(null);
    const result = await client.paint(mapId, state.map_revision);
    if (!result.ok) {
      setError(paintFailMessage(result.code));
      if (result.code === 'PAINT_STALE') {
        try {
          setState(await client.getPaintState(mapId));
        } catch {
          /* keep previous */
        }
      }
      setLoading(false);
      return;
    }
    setState(result.state);
    setLoading(false);
  }, [client, mapId, state]);

  if (!state) {
    return (
      <div data-testid="map-paint-empty">
        <p>{error ?? 'Cargando la revisión del mapa.'}</p>
        <button type="button" disabled={loading} onClick={() => void refresh()}>
          Cargar estado de pintura
        </button>
      </div>
    );
  }

  const copy = paintBannerCopy(state);
  if (!state.needs_paint && state.versions_behind === 0) {
    return (
      <div data-testid="map-paint-uptodate" role="status">
        <p>{copy.lead}</p>
        <p data-testid="map-paint-compare">{copy.compare}</p>
      </div>
    );
  }

  return (
    <div data-testid="map-paint-banner" role="status">
      <p>{copy.lead}</p>
      <p data-testid="map-paint-compare">{copy.compare}</p>
      <button
        type="button"
        data-testid="map-paint-button"
        disabled={loading}
        onClick={() => void onPaint()}
      >
        {copy.action}
      </button>
      {error ? <p data-testid="map-paint-error">{error}</p> : null}
    </div>
  );
}
