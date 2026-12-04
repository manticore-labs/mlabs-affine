/** What the paint tab says. The revision text comes from the API. */

export type PaintView = {
  needs_paint: boolean;
  versions_behind: number;
  map_revision: string;
  map_revision_at?: string;
  painted_revision?: string;
  painted_revision_at?: string;
  painted_at?: string | null;
};

export function paintBannerCopy(state: PaintView): { lead: string; compare: string; action: string } {
  const firstPaint = state.painted_at == null && state.painted_revision == null;
  const lead = !state.needs_paint && state.versions_behind === 0
    ? 'Mapa al día.'
    : firstPaint
      ? 'Este mapa aún no fue pintado.'
      : `${state.versions_behind} versión(es) atrás. Hay que repintar.`;
  const compare = `Pintado: ${state.painted_revision ?? '—'} · Actual: ${state.map_revision}`;
  const action = firstPaint ? 'Pintar por primera vez' : 'Pintar';
  return { lead, compare, action };
}

export function paintFailMessage(code: string): string {
  if (code === 'PAINT_STALE') {
    return 'La revisión ya no es la actual. Volvé a pintar esta.';
  }
  if (code === 'PAINT_NOT_READY') {
    return 'Todavía no se confirmó que el mapa esté listo para pintar.';
  }
  if (code === 'PAINT_UNAUTHORIZED') return 'No hay permiso para pintar.';
  if (code === 'MAP_REGISTRY_UNAVAILABLE') return 'El registro no respondió.';
  return 'No se pudo pintar.';
}
