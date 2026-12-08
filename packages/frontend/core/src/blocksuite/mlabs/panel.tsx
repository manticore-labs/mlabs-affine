import { Button, Input, Loading, Modal, notify, Tabs } from '@affine/component';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';

import { isDocSyncNoteId, syncFrameworkDocNote } from './doc-sync';
import { createBridgeMapPaintClient } from './map-paint-api';
import { MapPaintBanner } from './map-paint-banner';
import * as styles from './panel.css';
import {
  answerIngestMessage,
  buildFeedbackNodes,
  buildGateMarkdown,
  type CanvasNode,
  changeLabel,
  coverImpactLanes,
  DOC_SYNC_TITLE,
  documentErrorLabel,
  engagementExternalId,
  foreignMinX,
  type GateAction,
  type GateNode,
  gateNodesFromPoints,
  humanBridgeError,
  type ImpactClarification,
  impactQuestionSections,
  indexingNotice,
  ingestSyncBanner,
  isDocumentIndexing,
  isOwnNode,
  isPaintEngagementAllowed,
  listGateNodes,
  matchFeedbackExternalId,
  MAX_FEEDBACK_FILES,
  MEETING_CLARIFY_PROMPT,
  openRequestBody,
  type PageDoc,
  paintPlanFromTree,
  parseClarificationBlocks,
  questionsForImpact,
  readDatasetId,
  registryHasTeam,
  type RegistryTree,
  runOnStore,
  shouldAutoPaint,
  type SourceDocument,
  statusLabel,
  syncSummaryLabel,
  syncWaitLabel,
  transcriptPageMarkdown,
  type TranscriptPoint,
  treeImpactFingerprint,
  treeWithFilePoints,
  treeWithNamedTeam,
  uploadRejection,
  writeDatasetId,
} from './panel-model';

const FRAMEWORK = '/mlabs/framework';
const REGISTRY = '/mlabs/registry';

type FetchLike = typeof fetch;

type OpenResponse = {
  dataset_id: string;
  name: string;
  description: string;
  documents: SourceDocument[];
  engagement_external_id?: string;
};

type AskSource = {
  document_name: string;
  content_preview: string;
};

type SurfaceElement = {
  id: string;
  yMap?: {
    get: (key: string) => unknown;
    set: (key: string, value: unknown) => void;
  };
  text?: unknown;
};

type SurfaceModel = {
  elementModels?: SurfaceElement[];
  elements?: {
    getValue?: () => {
      forEach: (
        fn: (el: { get?: (key: string) => unknown }, id: string) => void
      ) => void;
      delete?: (id: string) => void;
      has?: (id: string) => boolean;
    };
  };
  hasElementById?: (id: string) => boolean;
  deleteElement?: (id: string) => void;
  addElement?: (props: { type: string } & Record<string, unknown>) => string;
  getElementById?: (id: string) => SurfaceElement | null;
  store?: { transact?: (fn: () => void) => void };
};

type PaintStore = {
  id?: string;
  root?: { id: string } | null;
  spaceDoc?: PageDoc;
  getModelsByFlavour?: (flavour: string) => unknown[];
  addBlock?: (
    flavour: string,
    props: Record<string, unknown>,
    parentId?: string
  ) => string;
  deleteBlock?: (model: unknown) => void;
};

export type DifySourcesPanelProps = {
  pageId: string;
  pageUrl?: string;
  doc?: PageDoc;
  store?: PaintStore;
  fetchImpl?: FetchLike;
  /** Legacy `why` is ignored — WHY comes from docs→LangGraph only (SG2-R0). */
  initialTab?: 'fuentes' | 'preguntar' | 'why' | 'pintar' | 'confirmar';
  focusFeedback?: boolean;
  /** Pre-select this registry external_id in the 💬 feedback form. */
  initialFeedbackId?: string;
  onClose: () => void;
};

export function openDifySourcesPanel(input: {
  pageId: string;
  pageUrl?: string;
  doc?: PageDoc;
  store?: PaintStore;
  fetchImpl?: FetchLike;
  initialTab?: 'fuentes' | 'preguntar' | 'why' | 'pintar' | 'confirmar';
  focusFeedback?: boolean;
  initialFeedbackId?: string;
}) {
  const host = globalThis.document?.createElement('div');
  if (!host || !globalThis.document?.body) return;
  host.id = 'mlabs-dify-panel-root';
  globalThis.document.getElementById(host.id)?.remove();
  globalThis.document.body.append(host);
  const root = createRoot(host);
  const close = () => {
    root.unmount();
    host.remove();
  };
  root.render(
    <DifySourcesPanel
      pageId={input.pageId}
      pageUrl={input.pageUrl}
      doc={input.doc}
      store={input.store}
      fetchImpl={input.fetchImpl}
      initialTab={input.initialTab}
      focusFeedback={input.focusFeedback}
      initialFeedbackId={input.initialFeedbackId}
      onClose={close}
    />
  );
}

function readText(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (
    raw &&
    typeof (raw as { toString?: () => string }).toString === 'function'
  ) {
    const text = (raw as { toString: () => string }).toString();
    if (text && text !== '[object Object]') return text;
  }
  return undefined;
}

function readAttrs(raw: unknown): { role?: string; externalId?: string } {
  if (!raw || typeof raw !== 'object') return {};
  const map = raw as {
    get?: (key: string) => unknown;
    role?: string;
    externalId?: string;
  };
  if (typeof map.get === 'function') {
    return {
      role:
        typeof map.get('role') === 'string'
          ? (map.get('role') as string)
          : undefined,
      externalId:
        typeof map.get('externalId') === 'string'
          ? (map.get('externalId') as string)
          : undefined,
    };
  }
  return {
    role: typeof map.role === 'string' ? map.role : undefined,
    externalId: typeof map.externalId === 'string' ? map.externalId : undefined,
  };
}

function collectNodes(surface: SurfaceModel): CanvasNode[] {
  const nodes: CanvasNode[] = [];
  const seen = new Set<string>();
  for (const model of surface.elementModels ?? []) {
    const attrs = readAttrs(model.yMap?.get('mlabsAttrs'));
    nodes.push({
      id: model.id,
      ...attrs,
      text: readText(model.yMap?.get('text') ?? model.text),
    });
    seen.add(model.id);
  }
  surface.elements?.getValue?.().forEach((element, id) => {
    if (seen.has(id)) return;
    nodes.push({
      id,
      ...readAttrs(element.get?.('mlabsAttrs')),
      text: readText(element.get?.('text')),
    });
  });
  return nodes;
}

export async function fetchRegistryTree(
  fetchImpl: FetchLike = globalThis.fetch.bind(globalThis),
  engagementExtId?: string
): Promise<RegistryTree | null> {
  const key = (engagementExtId || '').trim();
  // R0/R6: refuse silent demo seed — caller must pass page engagement.
  if (!isPaintEngagementAllowed(key)) {
    return null;
  }
  try {
    const response = await fetchImpl(
      `${REGISTRY}/tree?engagement_external_id=${encodeURIComponent(key)}`,
      {
        credentials: 'include',
        cache: 'no-store',
      }
    );
    if (!response.ok) return null;
    return (await response.json()) as RegistryTree;
  } catch {
    return null;
  }
}

export async function paintPeople(
  store: PaintStore | undefined,
  fetchImpl: FetchLike = globalThis.fetch.bind(globalThis),
  engagementExtId?: string,
  options?: {
    writeNote?: boolean;
    points?: TranscriptPoint[];
    teamName?: string;
  }
): Promise<number> {
  if (!isPaintEngagementAllowed(engagementExtId)) {
    throw new Error('Engagement no permitido para pintar (poc-s1 / vacío).');
  }
  const surfaces = (store?.getModelsByFlavour?.('affine:surface') ??
    []) as Array<SurfaceModel & { xywh?: string }>;
  if (surfaces.length !== 1 || !surfaces[0].addElement) {
    throw new Error('Esta página no tiene un lienzo.');
  }
  const surface = surfaces[0];
  const pageDoc = store?.spaceDoc;
  const notes = (store?.getModelsByFlavour?.('affine:note') ?? []) as Array<{
    id: string;
    xywh?: string;
    children?: Array<{
      id: string;
      flavour?: string;
      props?: { type?: string; text?: { toString?: () => string } };
    }>;
  }>;
  // Foreign = notes + surface elements that are not ours (images, embeds, hand shapes).
  // Skip the Pintar doc-sync note so it never shoves the canvas layout.
  const foreignXywhs: Array<string | undefined> = notes
    .filter(note => !isDocSyncNoteId(note.id, pageDoc, notes))
    .map(note => note.xywh);
  const pushForeignXywh = (raw: unknown) => {
    if (typeof raw === 'string') foreignXywhs.push(raw);
  };
  for (const model of surface.elementModels ?? []) {
    const attrs = readAttrs(model.yMap?.get('mlabsAttrs'));
    const node: CanvasNode = {
      id: model.id,
      ...attrs,
      text: readText(model.yMap?.get('text') ?? model.text),
    };
    if (isOwnNode(node) || node.role === 'connector') continue;
    pushForeignXywh(model.yMap?.get('xywh'));
    pushForeignXywh((model as { xywh?: unknown }).xywh);
  }
  surface.elements?.getValue?.().forEach((element, id) => {
    const attrs = readAttrs(element.get?.('mlabsAttrs'));
    const node: CanvasNode = {
      id,
      ...attrs,
      text: readText(element.get?.('text')),
    };
    if (isOwnNode(node) || node.role === 'connector') return;
    pushForeignXywh(element.get?.('xywh'));
  });
  const fetched = await fetchRegistryTree(fetchImpl, engagementExtId);
  const tree = treeWithNamedTeam(
    treeWithFilePoints(fetched, options?.points ?? []),
    options?.teamName ?? ''
  );
  const { shapes, connectors } = paintPlanFromTree(
    tree,
    foreignMinX(foreignXywhs)
  );
  const elements = surface.elements?.getValue?.();
  for (const node of collectNodes(surface)) {
    if (!isOwnNode(node) && node.role !== 'connector') continue;
    if (surface.hasElementById?.(node.id)) surface.deleteElement?.(node.id);
    if (elements?.has?.(node.id)) {
      runOnStore(surface.store, () => elements.delete?.(node.id));
    }
  }

  const idByExternal = new Map<string, string>();
  shapes.forEach((shape, index) => {
    const id = surface.addElement({
      type: 'shape',
      index: `a${index}`,
      xywh: shape.xywh,
      filled: true,
      fillColor: shape.fillColor,
      color: shape.color,
      padding: shape.padding,
      strokeColor: '#000000',
      strokeWidth: 4,
      strokeStyle: shape.strokeStyle,
      shapeStyle: 'General',
      shapeType: 'rect',
      text: shape.text || shape.name,
    });
    idByExternal.set(shape.externalId, id);
    const model = surface.getElementById?.(id);
    if (!model?.yMap) {
      throw new Error('El lienzo creó el shape sin mapa para marcarlo.');
    }
    const yMap = model.yMap;
    runOnStore(surface.store, () => {
      yMap.set('xywh', shape.xywh);
      yMap.set('index', `a${index}`);
      const attrs = new Y.Map<string>();
      yMap.set('mlabsAttrs', attrs);
      attrs.set('role', shape.role);
      attrs.set('externalId', shape.externalId);
      for (const [key, value] of Object.entries(shape.attrs)) {
        attrs.set(key, String(value));
      }
    });
  });

  let cIndex = shapes.length;
  for (const link of connectors) {
    const sourceId = idByExternal.get(link.fromExternalId);
    const targetId = idByExternal.get(link.toExternalId);
    if (!sourceId || !targetId) continue;
    const id = surface.addElement({
      type: 'connector',
      index: `a${cIndex++}`,
      mode: 0,
      stroke: '#888888',
      strokeWidth: 2,
      source: { id: sourceId },
      target: { id: targetId },
    });
    const model = surface.getElementById?.(id);
    const connectorMap = model?.yMap;
    if (connectorMap) {
      runOnStore(surface.store, () => {
        const attrs = new Y.Map<string>();
        connectorMap.set('mlabsAttrs', attrs);
        attrs.set('role', 'connector');
        attrs.set('externalId', `${link.fromExternalId}->${link.toExternalId}`);
      });
    }
  }

  // Page note is the file body. Pintar passes writeNote: false so it stays.
  if (options?.writeNote !== false) {
    try {
      syncFrameworkDocNote(store, tree, pageDoc);
    } catch (err) {
      console.error('mlabs doc-sync note', err);
    }
  }

  return shapes.length;
}

function pointsOnPage(
  store: { getModelsByFlavour?: (flavour: string) => unknown[] } | undefined,
  statePoints: TranscriptPoint[]
): TranscriptPoint[] {
  if (statePoints.length > 0) return statePoints;
  const notes = (store?.getModelsByFlavour?.('affine:note') ?? []) as Array<{
    children?: Array<{
      flavour?: string;
      props?: { type?: string; text?: { toString(): string } };
    }>;
  }>;
  for (const note of notes) {
    const kids = note.children ?? [];
    const title = kids[0]?.props?.text?.toString?.() ?? '';
    if (title !== DOC_SYNC_TITLE) continue;
    const points: TranscriptPoint[] = [];
    let inFile = false;
    for (const block of kids) {
      const text = block.props?.text?.toString?.() ?? '';
      if (block.props?.type === 'h2' && text === 'Del transcript') {
        inFile = true;
        continue;
      }
      if (inFile && String(block.props?.type || '').startsWith('h')) break;
      if (!inFile || block.flavour !== 'affine:list') continue;
      const match = /^\*\*(.+?)\*\*\s+(.+)$/.exec(text);
      if (match) points.push({ kind: match[1], text: match[2].trim() });
    }
    return points;
  }
  return [];
}

function confirmNodes(
  tree: RegistryTree | null,
  points: TranscriptPoint[]
): GateNode[] {
  const fromTree = listGateNodes(tree);
  return fromTree.length > 0 ? fromTree : gateNodesFromPoints(points);
}

export function DifySourcesPanel({
  pageId,
  pageUrl,
  doc,
  store,
  fetchImpl = globalThis.fetch.bind(globalThis),
  initialTab = 'fuentes',
  focusFeedback = false,
  initialFeedbackId,
  onClose,
}: DifySourcesPanelProps) {
  const [tab, setTab] = useState<
    'fuentes' | 'preguntar' | 'confirmar' | 'pintar'
  >(
    initialTab === 'why'
      ? 'fuentes'
      : initialTab === 'preguntar' ||
          initialTab === 'pintar' ||
          initialTab === 'confirmar'
        ? initialTab
        : 'fuentes'
  );
  const [busy, setBusy] = useState(true);
  const [engagementId, setEngagementId] = useState(() =>
    engagementExternalId(pageId, pageUrl)
  );
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [datasetId, setDatasetId] = useState<string | undefined>(
    readDatasetId(doc)
  );
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [documents, setDocuments] = useState<SourceDocument[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SourceDocument | null>(
    null
  );
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [askSources, setAskSources] = useState<AskSource[]>([]);
  const [feedbackNodes, setFeedbackNodes] = useState<
    Array<{
      externalId: string;
      kind: string;
      label: string;
      statement: string;
    }>
  >([]);
  const [feedbackPick, setFeedbackPick] = useState(initialFeedbackId ?? '');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackFiles, setFeedbackFiles] = useState<File[]>([]);
  const [gateNodes, setGateNodes] = useState<GateNode[]>([]);
  const [impactQuestions, setImpactQuestions] = useState<ImpactClarification[]>(
    []
  );
  const [meetingQuestionsLoaded, setMeetingQuestionsLoaded] = useState(false);
  const [impactPoints, setImpactPoints] = useState<
    Array<{ kind: string; text: string }>
  >([]);
  const [teamName, setTeamName] = useState('');
  const [teamMissing, setTeamMissing] = useState(false);
  const [impactSectionPick, setImpactSectionPick] = useState('');
  const [impactAnswerTyping, setImpactAnswerTyping] = useState('');
  const [impactAnswersSaved, setImpactAnswersSaved] = useState<
    Record<string, string>
  >({});
  const [impactQuestionsSkipped, setImpactQuestionsSkipped] = useState<
    Set<string>
  >(() => new Set());
  const [gatePick, setGatePick] = useState('');
  const [gateNote, setGateNote] = useState('');
  const [gateAction, setGateAction] = useState<GateAction>('confirm');
  const [gateConfirmRetract, setGateConfirmRetract] = useState(false);
  /** SG2-R6: last auto-painted tree fingerprint (re-paint only on change). */
  const lastPaintFpRef = useRef('');
  const autoPaintInFlightRef = useRef(false);
  const [ingestBanner, setIngestBanner] =
    useState<ReturnType<typeof ingestSyncBanner>>(null);

  const remember = useCallback(
    (id: string) => {
      setDatasetId(id);
      if (doc) writeDatasetId(doc, id);
    },
    [doc]
  );

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetchImpl(FRAMEWORK, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: openRequestBody({
          pageId,
          pageUrl,
          datasetId: readDatasetId(doc) ?? datasetId,
        }),
      });
      if (!response.ok) throw new Error(await readBridgeError(response));
      const body = (await response.json()) as OpenResponse;
      remember(body.dataset_id);
      if (body.engagement_external_id) {
        setEngagementId(body.engagement_external_id);
      } else {
        setEngagementId(engagementExternalId(pageId, pageUrl));
      }
      setName(body.name);
      setDescription(body.description ?? '');
      setDocuments(body.documents ?? []);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No pude abrir el dataset.';
      setError(message);
      notify.error({ title: 'Mlabs Framework', message });
    } finally {
      setBusy(false);
    }
  }, [datasetId, doc, fetchImpl, pageId, pageUrl, remember]);

  useEffect(() => {
    load().catch(() => {
      /* load already surfaces errors via notify */
    });
    // Open once when the panel mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * SG2-R6: auto-paint Impact via the same path as the Pintar button.
   * Fail-open: errors never break open/ingest; skip poc-s1; re-paint on fp change.
   */
  const tryAutoPaint = useCallback(async () => {
    if (!store || busy || autoPaintInFlightRef.current) return;
    if (!isPaintEngagementAllowed(engagementId)) return;
    autoPaintInFlightRef.current = true;
    try {
      const tree = await fetchRegistryTree(fetchImpl, engagementId);
      const decision = shouldAutoPaint(engagementId, tree);
      if (!decision.paint) return;
      const fp = treeImpactFingerprint(tree);
      if (fp === lastPaintFpRef.current) return;
      await paintPeople(store, fetchImpl, engagementId);
      lastPaintFpRef.current = fp;
    } catch (err) {
      console.error('mlabs R6 auto-paint', err);
    } finally {
      autoPaintInFlightRef.current = false;
    }
  }, [busy, engagementId, fetchImpl, store]);

  useEffect(() => {
    if (busy) return;
    tryAutoPaint().catch(() => {
      /* fail-open already logged inside tryAutoPaint */
    });
  }, [busy, tryAutoPaint, documents]);

  // Poll while panel is open so post-R1–R5 sync (ingest) refreshes shapes without click.
  useEffect(() => {
    if (busy) return;
    const id = window.setInterval(() => {
      tryAutoPaint().catch(() => {
        /* fail-open */
      });
    }, 12_000);
    return () => window.clearInterval(id);
  }, [busy, tryAutoPaint]);

  useEffect(() => {
    if (!focusFeedback) return;
    const loadFeedbackNodes = async () => {
      try {
        const tree = await fetchRegistryTree(fetchImpl, engagementId);
        const nodes = buildFeedbackNodes(tree);
        setFeedbackNodes(nodes);
        // Prefer the card selected on the canvas; never invent the first person.
        const preferred = matchFeedbackExternalId(nodes, initialFeedbackId);
        if (preferred) setFeedbackPick(preferred);
        else setFeedbackPick('');
      } catch {
        /* feedback list is best-effort; user can retry via select focus */
      }
    };
    loadFeedbackNodes().catch(() => {
      /* swallowed above */
    });
  }, [engagementId, fetchImpl, focusFeedback, initialFeedbackId]);

  const run = async (fallback: string, action: () => Promise<void>) => {
    setActionBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      const message = err instanceof Error ? err.message : fallback;
      setError(message);
      notify.error({ title: 'Mlabs Framework', message });
    } finally {
      setActionBusy(false);
    }
  };

  const refresh = useCallback(
    async (id: string) => {
      const response = await fetchImpl(
        `${FRAMEWORK}/documents?dataset_id=${encodeURIComponent(id)}`
      );
      if (!response.ok) throw new Error(await readBridgeError(response));
      const body = (await response.json()) as { documents: SourceDocument[] };
      setDocuments(body.documents ?? []);
    },
    [fetchImpl]
  );

  const ready = Boolean(datasetId) && !busy;
  const askIndexingHint = indexingNotice(documents);
  const syncWait = syncWaitLabel(documents);
  const impactSections = impactQuestionSections(impactQuestions);
  const resolvedImpactPick =
    impactSectionPick && impactSections.some(s => s.id === impactSectionPick)
      ? impactSectionPick
      : (impactSections[0]?.id ?? '');
  const activeImpactSection =
    impactSections.find(s => s.id === resolvedImpactPick) ?? null;
  const impactAnsweredCount = impactSections.filter(
    section =>
      (impactAnswersSaved[section.shortQuestion] ?? '').trim().length >= 3
  ).length;

  const advanceImpactQuestion = (afterQuestion: string) => {
    const sections = impactQuestionSections(impactQuestions);
    const start = sections.findIndex(s => s.shortQuestion === afterQuestion);
    const trySection = (section: (typeof sections)[number]) => {
      const saved = (impactAnswersSaved[section.shortQuestion] ?? '').trim();
      if (
        saved.length >= 3 ||
        impactQuestionsSkipped.has(section.shortQuestion)
      ) {
        return false;
      }
      setImpactSectionPick(section.id);
      setImpactAnswerTyping(
        impactAnswersSaved[section.shortQuestion] ?? section.proposal
      );
      return true;
    };
    for (let i = start + 1; i < sections.length; i++) {
      if (trySection(sections[i])) return;
    }
    for (let i = 0; i < start; i++) {
      if (trySection(sections[i])) return;
    }
  };

  useEffect(() => {
    if (!datasetId || !syncWait) return;
    const timer = globalThis.setInterval(() => {
      refresh(datasetId).catch(() => {
        /* the next tick retries while the file is still being read */
      });
    }, 4000);
    return () => globalThis.clearInterval(timer);
  }, [datasetId, syncWait, refresh]);

  useEffect(() => {
    if (tab !== 'preguntar' || !datasetId || meetingQuestionsLoaded) return;
    let cancel = false;
    setMeetingQuestionsLoaded(true);
    void (async () => {
      const response = await fetchImpl(`${FRAMEWORK}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          dataset_id: datasetId,
          question: MEETING_CLARIFY_PROMPT,
        }),
      });
      if (!response.ok || cancel) return;
      const body = (await response.json()) as { answer?: string };
      const parsed = parseClarificationBlocks(body.answer ?? '');
      const covered = coverImpactLanes(
        parsed,
        questionsForImpact(impactPoints)
      );
      if (cancel || covered.length === 0) return;
      setImpactQuestions(covered);
      setImpactSectionPick('');
      setImpactAnswerTyping(covered[0]?.proposal ?? '');
      setImpactAnswersSaved({});
      setImpactQuestionsSkipped(new Set());
    })().catch(() => {
      /* point questions stay if the model is down */
    });
    return () => {
      cancel = true;
    };
  }, [tab, datasetId, meetingQuestionsLoaded, fetchImpl, impactPoints]);

  return (
    <Modal
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
      title="Mlabs Framework"
      description="Fuentes de esta página y preguntas sobre el material. Las claves no salen del servidor."
      width={560}
      contentOptions={{
        // Modal sets maxHeight but no overflow — tall Fuentes/Preguntar clipped.
        style: { paddingBottom: 20, overflowY: 'auto' },
      }}
    >
      <div className={styles.body}>
        {busy ? (
          <div className={styles.loading}>
            <Loading />
            Abriendo dataset…
          </div>
        ) : null}
        {error ? <p className={styles.error}>{error}</p> : null}
        {ingestBanner ? (
          <p
            className={
              ingestBanner.tone === 'error' ? styles.error : styles.notice
            }
          >
            {ingestBanner.text}
          </p>
        ) : null}
        {!busy && !datasetId ? (
          <p className={styles.lead}>
            No hay dataset cargado. Cerrá y volvé a ejecutar /mlabs-framework.
          </p>
        ) : null}

        <Tabs.Root
          value={tab}
          onValueChange={value => {
            const next = value as typeof tab;
            setTab(next);
            if (next === 'preguntar' && datasetId) {
              void refresh(datasetId).catch(() => {
                /* keep last known list if refresh fails */
              });
            }
            if (next === 'pintar') {
              void fetchRegistryTree(fetchImpl, engagementId)
                .then(tree => setTeamMissing(!registryHasTeam(tree)))
                .catch(() => setTeamMissing(true));
            }
            if (next === 'confirmar') {
              void run('No pude cargar el árbol Impact.', async () => {
                const tree = await fetchRegistryTree(fetchImpl, engagementId);
                const nodes = confirmNodes(
                  tree,
                  pointsOnPage(store, impactPoints)
                );
                setGateNodes(nodes);
                if (gatePick && !nodes.some(n => n.externalId === gatePick)) {
                  setGatePick('');
                }
                setGateConfirmRetract(false);
              }).catch(() => {
                /* run notifies */
              });
            }
          }}
        >
          <Tabs.List className={styles.tabList}>
            <Tabs.Trigger value="fuentes" className={styles.tabTrigger}>
              Fuentes
            </Tabs.Trigger>
            <Tabs.Trigger
              value="preguntar"
              className={styles.tabTrigger}
              disabled={!ready}
            >
              Preguntar
            </Tabs.Trigger>
            <Tabs.Trigger
              value="confirmar"
              className={styles.tabTrigger}
              disabled={!ready}
            >
              Confirmar
            </Tabs.Trigger>
            <Tabs.Trigger value="pintar" className={styles.tabTrigger}>
              {focusFeedback ? '💬 Comentario' : 'Pintar'}
            </Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="fuentes">
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>Dataset</h3>
              <label className={styles.field}>
                <span>Id</span>
                <Input value={datasetId ?? ''} disabled />
              </label>
              <label className={styles.field}>
                <span>Nombre</span>
                <Input
                  value={name}
                  onChange={setName}
                  disabled={!ready || actionBusy}
                  maxLength={40}
                />
              </label>
              <label className={styles.field}>
                <span>Descripción</span>
                <Input
                  value={description}
                  onChange={setDescription}
                  disabled={!ready || actionBusy}
                />
              </label>
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  disabled={!ready || actionBusy || name.trim().length === 0}
                  loading={actionBusy}
                  onClick={() =>
                    void run('No pude guardar.', async () => {
                      const response = await fetchImpl(`${FRAMEWORK}/meta`, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                          dataset_id: datasetId,
                          name,
                          description,
                        }),
                      });
                      if (!response.ok) {
                        throw new Error(await readBridgeError(response));
                      }
                      notify.success({
                        title: 'Mlabs Framework',
                        message: 'Datos guardados.',
                      });
                    })
                  }
                >
                  Guardar
                </Button>
              </div>
            </section>

            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>Archivos</h3>
              {documents.length === 0 ? (
                <p className={styles.empty}>Todavía no hay archivos.</p>
              ) : (
                <ul className={styles.list}>
                  {documents.map(item => {
                    const errorText = documentErrorLabel(item.error);
                    return (
                      <li key={item.id} className={styles.item}>
                        <div className={styles.itemMeta}>
                          <span className={styles.itemName}>{item.name}</span>
                          <span className={styles.itemStatus}>
                            {isDocumentIndexing(item.indexing_status) ? (
                              <span
                                className={styles.statusSpinner}
                                aria-hidden="true"
                              />
                            ) : null}
                            {statusLabel(item.indexing_status)}
                            {changeLabel(item.change)
                              ? ` · ${changeLabel(item.change)}`
                              : ''}
                            {errorText ? ` · ${errorText}` : ''}
                          </span>
                        </div>
                        <div className={styles.itemActions}>
                          <Button
                            variant="secondary"
                            disabled={!ready || actionBusy}
                            onClick={() =>
                              void run(
                                'No pude bajar el archivo.',
                                async () => {
                                  const response = await fetchImpl(
                                    `${FRAMEWORK}/documents/file?dataset_id=${encodeURIComponent(datasetId ?? '')}&document_id=${encodeURIComponent(item.id)}`
                                  );
                                  if (!response.ok) {
                                    throw new Error(
                                      await readBridgeError(response)
                                    );
                                  }
                                  const blob = await response.blob();
                                  const link =
                                    globalThis.document.createElement('a');
                                  link.href = URL.createObjectURL(blob);
                                  link.download = item.name;
                                  link.click();
                                  URL.revokeObjectURL(link.href);
                                }
                              )
                            }
                          >
                            Bajar
                          </Button>
                          <Button
                            variant="error"
                            disabled={!ready || actionBusy}
                            onClick={() => setPendingDelete(item)}
                          >
                            Quitar
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {syncWait ? <p className={styles.notice}>{syncWait}</p> : null}
              <div className={styles.uploadRow}>
                <Button
                  variant="secondary"
                  disabled={!ready || actionBusy || Boolean(syncWait)}
                  onClick={() =>
                    void run('No pude sincronizar.', async () => {
                      if (!datasetId) return;
                      const response = await fetchImpl(`${FRAMEWORK}/sync`, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                          dataset_id: datasetId,
                          page_id: pageId,
                          page_url: pageUrl,
                        }),
                      });
                      if (!response.ok) {
                        throw new Error(await readBridgeError(response));
                      }
                      const body = (await response.json()) as {
                        documents: SourceDocument[];
                        summary: {
                          ready: number;
                          indexing: number;
                          error: number;
                          total: number;
                          new?: number;
                          modified?: number;
                          unchanged?: number;
                          removed?: number;
                        };
                        ingest?: {
                          status?: string;
                          detail?: string;
                          n_parts?: number;
                          parts_ok?: number;
                          parts_failed?: number;
                          stale_tree?: boolean;
                          points?: Array<{ kind?: string; text?: string }>;
                        };
                      };
                      const uploaded = body.documents ?? [];
                      setDocuments(uploaded);
                      const points = (body.ingest?.points ?? [])
                        .map(point => ({
                          kind: String(point.kind || ''),
                          text: String(point.text || '').trim(),
                        }))
                        .filter(point => point.text);
                      const questions = questionsForImpact(points);
                      setImpactPoints(points);
                      setImpactQuestions(questions);
                      setImpactAnswersSaved({});
                      setImpactQuestionsSkipped(new Set());
                      setImpactSectionPick('');
                      setImpactAnswerTyping(questions[0]?.proposal ?? '');
                      setMeetingQuestionsLoaded(false);
                      const banner = ingestSyncBanner(body.ingest);
                      setIngestBanner(banner);
                      if (banner?.tone === 'ok') {
                        syncFrameworkDocNote(
                          store,
                          null,
                          doc,
                          transcriptPageMarkdown(
                            points,
                            questions.map(item => item.question)
                          )
                        );
                      }
                      const ingestBit = banner
                        ? ` · ${banner.text}`
                        : body.ingest?.status
                          ? ` · ingest ${body.ingest.status}`
                          : '';
                      if (banner?.tone === 'error') {
                        notify.error({
                          title: 'Sincronizar — procesamiento falló',
                          message: `${syncSummaryLabel(body.summary)}${ingestBit}`,
                        });
                      } else {
                        notify.success({
                          title: 'Sincronizar',
                          message: `${syncSummaryLabel(body.summary)}${ingestBit}`,
                        });
                      }
                    })
                  }
                >
                  Sincronizar
                </Button>
                <Button
                  variant="secondary"
                  disabled={!ready || actionBusy}
                  onClick={() => {
                    const input = globalThis.document.createElement('input');
                    input.type = 'file';
                    input.accept =
                      '.pdf,.md,.markdown,.txt,.doc,.docx,.csv,.html,.htm,.pptx,.xls,.xlsx,.vtt,.mdx';
                    input.onchange = () => {
                      setFile(input.files?.[0] ?? null);
                    };
                    input.click();
                  }}
                >
                  Elegir archivo
                </Button>
                <span className={styles.fileName}>
                  {file ? file.name : 'Ningún archivo elegido'}
                </span>
                <Button
                  variant="primary"
                  disabled={!ready || actionBusy || !file}
                  loading={actionBusy}
                  onClick={() =>
                    void run('No pude subir el archivo.', async () => {
                      if (!file || !datasetId) {
                        throw new Error(
                          'Abrí de nuevo /mlabs-framework antes de subir.'
                        );
                      }
                      const rejection = uploadRejection(file.name, file.size);
                      if (rejection) throw new Error(rejection);
                      const response = await fetchImpl(
                        `${FRAMEWORK}/documents`,
                        {
                          method: 'POST',
                          headers: {
                            'content-type': 'application/octet-stream',
                            'x-mlabs-dataset-id': datasetId,
                            'x-mlabs-file-name': encodeURIComponent(file.name),
                          },
                          body: file,
                        }
                      );
                      if (!response.ok) {
                        throw new Error(await readBridgeError(response));
                      }
                      setFile(null);
                      await refresh(datasetId);
                      notify.success({
                        title: 'Mlabs Framework',
                        message: 'Archivo subido. Se está leyendo entero.',
                      });
                    })
                  }
                >
                  Subir
                </Button>
              </div>
              <p className={styles.lead}>
                pdf, md, txt, docx y similares. Hasta 15 MB. Mismo nombre =
                reemplazo.
              </p>
            </section>
          </Tabs.Content>

          <Tabs.Content value="confirmar">
            <section className={styles.section}>
              {ingestBanner?.tone === 'error' ? (
                <p className={styles.error}>{ingestBanner.text}</p>
              ) : null}
              <p className={styles.lead}>
                Confirmá o retirá un nodo Impact (WHY→WHO→HOW→WHAT). Se escribe
                la misma señal SoT que LangGraph ya entiende; el panel{' '}
                <strong>no</strong> marca verified solo.
              </p>
              <label className={styles.field}>
                <span>Nodo</span>
                <select
                  className={styles.textarea}
                  value={gatePick}
                  disabled={actionBusy || gateNodes.length === 0}
                  onChange={event => {
                    setGatePick(event.target.value);
                    setGateConfirmRetract(false);
                  }}
                >
                  <option value="">
                    {gateNodes.length === 0
                      ? 'Sin nodos why/who/how/what en el tree'
                      : '— elegí nodo —'}
                  </option>
                  {gateNodes.map(node => (
                    <option key={node.externalId} value={node.externalId}>
                      [{node.kind}/{node.verification}] {node.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>Acción</span>
                <select
                  className={styles.textarea}
                  value={gateAction}
                  disabled={actionBusy}
                  onChange={event => {
                    setGateAction(event.target.value as GateAction);
                    setGateConfirmRetract(false);
                  }}
                >
                  <option value="confirm">Confirmar</option>
                  <option value="retract">Retirar</option>
                </select>
              </label>
              <label className={styles.field}>
                <span>Nota (opcional)</span>
                <textarea
                  className={styles.textarea}
                  value={gateNote}
                  onChange={event => setGateNote(event.target.value)}
                  disabled={actionBusy}
                  rows={3}
                  placeholder="Contexto para auditoría / RAG…"
                />
              </label>
              {gateAction === 'retract' && !gateConfirmRetract ? (
                <p className={styles.lead}>
                  Retirar puede soft-delete hipótesis hijas. Confirmá el segundo
                  paso.
                </p>
              ) : null}
              <div className={styles.actions}>
                {gateAction === 'retract' && !gateConfirmRetract ? (
                  <Button
                    variant="primary"
                    disabled={!ready || actionBusy || !gatePick}
                    onClick={() => setGateConfirmRetract(true)}
                  >
                    Entiendo — continuar retract
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    disabled={
                      !ready ||
                      actionBusy ||
                      !gatePick ||
                      !datasetId ||
                      gateNodes.length === 0
                    }
                    loading={actionBusy}
                    onClick={() =>
                      void run(
                        'No pude enviar el gate CONFIRM/RETRACT.',
                        async () => {
                          if (!datasetId) return;
                          const node = gateNodes.find(
                            n => n.externalId === gatePick
                          );
                          if (!node) throw new Error('Elegí un nodo Impact.');
                          const note = buildGateMarkdown({
                            action: gateAction,
                            kind: node.kind,
                            externalId: node.externalId,
                            humanNote: gateNote,
                          });
                          const response = await fetchImpl(
                            `${FRAMEWORK}/feedback`,
                            {
                              method: 'POST',
                              headers: {
                                'content-type': 'application/json',
                              },
                              body: JSON.stringify({
                                dataset_id: datasetId,
                                page_id: pageId,
                                page_url: pageUrl,
                                external_id: node.externalId,
                                kind: node.kind,
                                label: node.label,
                                statement: node.statement,
                                note,
                                engagement_id: engagementId,
                                request_id: crypto.randomUUID(),
                              }),
                            }
                          );
                          if (!response.ok) {
                            throw new Error(await readBridgeError(response));
                          }
                          const body = (await response.json()) as {
                            document?: { name?: string };
                            ingest?: { status?: string };
                          };
                          notify.success({
                            title: 'Mlabs Framework',
                            message: `${gateAction === 'confirm' ? 'CONFIRM' : 'RETRACT'} enviado: ${body.document?.name ?? node.externalId}${body.ingest?.status ? ` · ingest ${body.ingest.status}` : ''}`,
                          });
                          setGateNote('');
                          setGateConfirmRetract(false);
                          const tree = await fetchRegistryTree(
                            fetchImpl,
                            engagementId
                          );
                          setGateNodes(
                            confirmNodes(
                              tree,
                              pointsOnPage(store, impactPoints)
                            )
                          );
                          await refresh(datasetId);
                        }
                      )
                    }
                  >
                    Aceptar
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={actionBusy}
                  onClick={() =>
                    void run('No pude refrescar el árbol.', async () => {
                      const tree = await fetchRegistryTree(
                        fetchImpl,
                        engagementId
                      );
                      setGateNodes(listGateNodes(tree));
                      setGateConfirmRetract(false);
                    })
                  }
                >
                  Refrescar tree
                </Button>
              </div>
            </section>
          </Tabs.Content>

          <Tabs.Content value="pintar">
            <section className={styles.section}>
              {focusFeedback ? (
                <>
                  <p className={styles.lead} id="mlabs-feedback-anchor">
                    💬 Comentario: elegí nodo y nota opcional. El doc queda en
                    Fuentes como <code>mlabs-feedback-….md</code>.
                  </p>
                  <label className={styles.field}>
                    <span>Nodo</span>
                    <select
                      className={styles.textarea}
                      value={feedbackPick}
                      disabled={actionBusy || feedbackNodes.length === 0}
                      onChange={event => setFeedbackPick(event.target.value)}
                      onFocus={() => {
                        if (feedbackNodes.length > 0) return;
                        run('No pude cargar nodos.', async () => {
                          const tree = await fetchRegistryTree(
                            fetchImpl,
                            engagementId
                          );
                          const nodes = buildFeedbackNodes(tree);
                          setFeedbackNodes(nodes);
                          const preferred =
                            matchFeedbackExternalId(nodes, initialFeedbackId) ||
                            matchFeedbackExternalId(nodes, feedbackPick);
                          if (preferred) setFeedbackPick(preferred);
                          else setFeedbackPick('');
                        }).catch(() => {
                          /* run() already notifies */
                        });
                      }}
                    >
                      <option value="">
                        {feedbackNodes.length === 0
                          ? 'Cargá el listado (click aquí)'
                          : '— elegí nodo —'}
                      </option>
                      {feedbackNodes.map(node => (
                        <option key={node.externalId} value={node.externalId}>
                          [{node.kind}] {node.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>Nota (opcional)</span>
                    <textarea
                      className={styles.textarea}
                      value={feedbackNote}
                      onChange={event => setFeedbackNote(event.target.value)}
                      disabled={actionBusy}
                      rows={3}
                      placeholder="Contexto para RAG / HITL…"
                    />
                  </label>
                  <div className={styles.uploadRow}>
                    <Button
                      variant="secondary"
                      disabled={
                        !ready ||
                        actionBusy ||
                        feedbackFiles.length >= MAX_FEEDBACK_FILES
                      }
                      onClick={() => {
                        const input =
                          globalThis.document.createElement('input');
                        input.type = 'file';
                        input.multiple = true;
                        input.accept =
                          '.pdf,.md,.markdown,.txt,.doc,.docx,.csv,.html,.htm,.pptx,.xls,.xlsx,.vtt,.mdx';
                        input.onchange = () => {
                          const picked = Array.from(input.files ?? []);
                          setFeedbackFiles(prev => {
                            const room = MAX_FEEDBACK_FILES - prev.length;
                            if (room <= 0) return prev;
                            const next = [...prev];
                            for (const f of picked) {
                              if (next.length >= MAX_FEEDBACK_FILES) break;
                              if (
                                next.some(
                                  x =>
                                    x.name === f.name &&
                                    x.size === f.size &&
                                    x.lastModified === f.lastModified
                                )
                              ) {
                                continue;
                              }
                              next.push(f);
                            }
                            return next;
                          });
                        };
                        input.click();
                      }}
                    >
                      Adjuntar archivos
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={actionBusy || feedbackFiles.length === 0}
                      onClick={() => setFeedbackFiles([])}
                    >
                      Quitar adjuntos
                    </Button>
                    <span className={styles.fileName}>
                      {feedbackFiles.length === 0
                        ? `Sin adjuntos (máx ${MAX_FEEDBACK_FILES})`
                        : feedbackFiles.map(f => f.name).join(', ')}
                    </span>
                  </div>
                  <p className={styles.lead}>
                    Hasta {MAX_FEEDBACK_FILES} archivos · pdf/md/txt/docx… · 15
                    MB c/u. Se indexan en Fuentes y quedan en el feedback.
                  </p>
                  <div className={styles.actions}>
                    <Button
                      variant="primary"
                      disabled={
                        !ready ||
                        actionBusy ||
                        !feedbackPick ||
                        feedbackNodes.length === 0
                      }
                      loading={actionBusy}
                      onClick={() =>
                        void run('No pude enviar el comentario.', async () => {
                          if (!datasetId) return;
                          const node = feedbackNodes.find(
                            n => n.externalId === feedbackPick
                          );
                          if (!node)
                            throw new Error('Elegí un nodo del árbol.');
                          if (feedbackFiles.length > MAX_FEEDBACK_FILES) {
                            throw new Error(
                              `Máximo ${MAX_FEEDBACK_FILES} archivos por comentario.`
                            );
                          }
                          const attachmentNames: string[] = [];
                          for (const file of feedbackFiles) {
                            const rejection = uploadRejection(
                              file.name,
                              file.size
                            );
                            if (rejection) throw new Error(rejection);
                            const up = await fetchImpl(
                              `${FRAMEWORK}/documents`,
                              {
                                method: 'POST',
                                headers: {
                                  'content-type': 'application/octet-stream',
                                  'x-mlabs-dataset-id': datasetId,
                                  'x-mlabs-file-name': encodeURIComponent(
                                    file.name
                                  ),
                                },
                                body: file,
                              }
                            );
                            if (!up.ok) {
                              throw new Error(await readBridgeError(up));
                            }
                            attachmentNames.push(file.name);
                          }
                          const response = await fetchImpl(
                            `${FRAMEWORK}/feedback`,
                            {
                              method: 'POST',
                              headers: { 'content-type': 'application/json' },
                              body: JSON.stringify({
                                dataset_id: datasetId,
                                page_id: pageId,
                                page_url: pageUrl,
                                external_id: node.externalId,
                                kind: node.kind,
                                label: node.label,
                                statement: node.statement,
                                note: feedbackNote.trim(),
                                attachment:
                                  attachmentNames.length === 1
                                    ? attachmentNames[0]
                                    : undefined,
                                attachments: attachmentNames,
                                engagement_id: engagementId,
                                request_id: crypto.randomUUID(),
                              }),
                            }
                          );
                          if (!response.ok) {
                            throw new Error(await readBridgeError(response));
                          }
                          const body = (await response.json()) as {
                            document?: { name?: string };
                          };
                          notify.success({
                            title: 'Mlabs Framework',
                            message:
                              attachmentNames.length > 0
                                ? `Enviado + ${attachmentNames.length} adjunto(s): ${body.document?.name ?? node.label}`
                                : `Enviado: ${body.document?.name ?? node.label}`,
                          });
                          setFeedbackNote('');
                          setFeedbackFiles([]);
                          if (attachmentNames.length > 0)
                            await refresh(datasetId);
                        })
                      }
                    >
                      💬 Enviar comentario
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <MapPaintBanner
                    mapId={engagementId}
                    client={createBridgeMapPaintClient(
                      FRAMEWORK,
                      'bridge-token',
                      fetchImpl
                    )}
                  />
                  <p className={styles.lead}>
                    Pintar dibuja WHY / WHO / HOW / WHAT desde el archivo de
                    esta página.
                  </p>
                  {teamMissing ? (
                    <>
                      <p className={styles.notice}>
                        Este archivo no trae un equipo. Escribí el nombre para
                        dibujarlo. Si lo dejás vacío, EQUIPOS queda sin
                        tarjetas.
                      </p>
                      <label className={styles.field}>
                        <span>Equipo</span>
                        <Input
                          value={teamName}
                          onChange={setTeamName}
                          disabled={actionBusy}
                          placeholder="Nombre del equipo"
                          maxLength={80}
                        />
                      </label>
                    </>
                  ) : null}
                  <div className={styles.actions}>
                    <Button
                      variant="primary"
                      disabled={actionBusy || !store}
                      loading={actionBusy}
                      onClick={() =>
                        void run('No pude pintar el lienzo.', async () => {
                          const points = pointsOnPage(store, impactPoints);
                          const name = teamName.trim();
                          const count = await paintPeople(
                            store,
                            fetchImpl,
                            engagementId,
                            { writeNote: false, points, teamName: name }
                          );
                          const tree = treeWithNamedTeam(
                            treeWithFilePoints(
                              await fetchRegistryTree(fetchImpl, engagementId),
                              points
                            ),
                            name
                          );
                          lastPaintFpRef.current = treeImpactFingerprint(tree);
                          const missing = !registryHasTeam(tree);
                          setTeamMissing(missing);
                          notify.success({
                            title: 'Mlabs Framework',
                            message: missing
                              ? `Pintados ${count} nodos. Falta el equipo: escribí el nombre y volvé a pintar.`
                              : `Pintados ${count} nodos desde el archivo.`,
                          });
                        })
                      }
                    >
                      Pintar lienzo
                    </Button>
                  </div>
                </>
              )}
            </section>
          </Tabs.Content>

          <Tabs.Content value="preguntar">
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>Consultar el archivo</h3>
              <p className={styles.lead}>
                Pregunta libre sobre el material indexado. La respuesta usa
                fragmentos del dataset en el servidor.
              </p>
              {askIndexingHint ? (
                <p className={styles.notice}>{askIndexingHint}</p>
              ) : null}
              <label className={styles.field}>
                <span>Pregunta</span>
                <textarea
                  className={styles.textarea}
                  value={question}
                  onChange={event => setQuestion(event.target.value)}
                  disabled={!ready || actionBusy}
                  rows={4}
                  placeholder="¿Qué dice el material sobre…?"
                />
              </label>
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  disabled={
                    !ready || actionBusy || question.trim().length === 0
                  }
                  loading={actionBusy}
                  onClick={() =>
                    void run('No pude obtener la respuesta.', async () => {
                      if (!datasetId) return;
                      const response = await fetchImpl(`${FRAMEWORK}/ask`, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                          dataset_id: datasetId,
                          question: question.trim(),
                        }),
                      });
                      if (!response.ok) {
                        throw new Error(await readBridgeError(response));
                      }
                      const body = (await response.json()) as {
                        answer: string;
                        sources: AskSource[];
                      };
                      setAnswer(body.answer);
                      setAskSources(body.sources ?? []);
                    })
                  }
                >
                  Enviar
                </Button>
              </div>
              {answer ? (
                <div className={styles.answerBox}>
                  <h3 className={styles.sectionTitle}>Respuesta</h3>
                  <p className={styles.answerText}>{answer}</p>
                  {askSources.length > 0 ? (
                    <>
                      <h3 className={styles.sectionTitle}>Fragmentos usados</h3>
                      <ul className={styles.list}>
                        {askSources.map((source, index) => (
                          <li
                            key={`${source.document_name}-${index}`}
                            className={styles.item}
                          >
                            <div className={styles.itemMeta}>
                              <span className={styles.itemName}>
                                {source.document_name}
                              </span>
                              <span className={styles.itemStatus}>
                                {source.content_preview}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              <h3 className={styles.sectionTitle}>Aclarar el mapa</h3>
              {impactSections.length === 0 ? (
                <p className={styles.lead}>
                  Sincronizá en Fuentes cuando el archivo diga Listo. Después
                  aparecen las cinco preguntas del mapa: equipo, objetivo,
                  quién, cómo y qué hay que entregar.
                </p>
              ) : (
                <>
                  <p className={styles.lead}>
                    Dudas de esta reunión. Abajo está la respuesta propuesta:
                    guardala si está bien, o editala en el mismo cuadro. Saltá
                    las que no hagan falta.
                  </p>
                  <p className={styles.notice}>
                    {impactAnsweredCount} de {impactSections.length} respondidas
                  </p>
                  <label className={styles.field}>
                    <span>Duda de la reunión</span>
                    <select
                      className={styles.textarea}
                      value={resolvedImpactPick}
                      disabled={!ready || actionBusy}
                      onChange={event => {
                        const id = event.target.value;
                        setImpactSectionPick(id);
                        const section = impactSections.find(s => s.id === id);
                        setImpactAnswerTyping(
                          section
                            ? (impactAnswersSaved[section.shortQuestion] ??
                                section.proposal)
                            : ''
                        );
                      }}
                    >
                      {impactSections.map(section => {
                        const saved = (
                          impactAnswersSaved[section.shortQuestion] ?? ''
                        ).trim();
                        const skipped = impactQuestionsSkipped.has(
                          section.shortQuestion
                        );
                        const tag =
                          saved.length >= 3 ? ' ✓' : skipped ? ' —' : '';
                        return (
                          <option key={section.id} value={section.id}>
                            {section.label}
                            {tag} — {section.shortQuestion}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  {activeImpactSection ? (
                    <label className={styles.field}>
                      <span>{activeImpactSection.shortQuestion}</span>
                      <textarea
                        className={styles.textarea}
                        value={
                          impactAnswerTyping || activeImpactSection.proposal
                        }
                        onChange={event =>
                          setImpactAnswerTyping(event.target.value)
                        }
                        disabled={
                          !ready ||
                          actionBusy ||
                          impactQuestionsSkipped.has(
                            activeImpactSection.shortQuestion
                          )
                        }
                        rows={4}
                        placeholder="Respuesta propuesta…"
                      />
                    </label>
                  ) : null}
                  <div className={styles.actions}>
                    <Button
                      variant="secondary"
                      disabled={
                        !ready ||
                        actionBusy ||
                        !activeImpactSection ||
                        (
                          impactAnswerTyping.trim() ||
                          activeImpactSection.proposal.trim()
                        ).length < 3
                      }
                      onClick={() => {
                        if (!activeImpactSection) return;
                        const q = activeImpactSection.shortQuestion;
                        const text =
                          impactAnswerTyping.trim() ||
                          activeImpactSection.proposal.trim();
                        if (text.length < 3) return;
                        setImpactAnswersSaved(current => ({
                          ...current,
                          [q]: text,
                        }));
                        setImpactQuestionsSkipped(current => {
                          const next = new Set(current);
                          next.delete(q);
                          return next;
                        });
                        notify.success({
                          title: 'Mlabs Framework',
                          message: 'Respuesta guardada.',
                        });
                        advanceImpactQuestion(q);
                      }}
                    >
                      Guardar
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!ready || actionBusy || !activeImpactSection}
                      onClick={() => {
                        if (!activeImpactSection) return;
                        const q = activeImpactSection.shortQuestion;
                        setImpactQuestionsSkipped(current =>
                          new Set(current).add(q)
                        );
                        setImpactAnswerTyping('');
                        advanceImpactQuestion(q);
                      }}
                    >
                      Saltar
                    </Button>
                  </div>
                  <div className={styles.actions}>
                    <Button
                      variant="primary"
                      disabled={
                        !ready || actionBusy || impactAnsweredCount === 0
                      }
                      loading={actionBusy}
                      onClick={() =>
                        void run(
                          'No pude enviar las respuestas al mapa.',
                          async () => {
                            if (!datasetId) return;
                            const answers = impactSections
                              .map(section => ({
                                question: section.shortQuestion,
                                answer: (
                                  impactAnswersSaved[section.shortQuestion] ??
                                  ''
                                ).trim(),
                              }))
                              .filter(row => row.answer.length >= 3);
                            const response = await fetchImpl(
                              `${FRAMEWORK}/answers`,
                              {
                                method: 'POST',
                                headers: { 'content-type': 'application/json' },
                                body: JSON.stringify({
                                  dataset_id: datasetId,
                                  page_id: pageId,
                                  page_url: pageUrl,
                                  points: impactPoints,
                                  answers,
                                }),
                              }
                            );
                            if (!response.ok) {
                              throw new Error(await readBridgeError(response));
                            }
                            const body = (await response.json()) as {
                              ingest?: { status?: string };
                            };
                            syncFrameworkDocNote(
                              store,
                              null,
                              doc,
                              transcriptPageMarkdown(
                                impactPoints,
                                impactQuestions.map(item => item.question),
                                answers
                              )
                            );
                            notify.success({
                              title: 'Mlabs Framework',
                              message: answerIngestMessage(body.ingest?.status),
                            });
                          }
                        )
                      }
                    >
                      Enviar al mapa
                    </Button>
                  </div>
                </>
              )}
            </section>
          </Tabs.Content>
        </Tabs.Root>

        <div className={styles.actions}>
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>

      <Modal
        open={pendingDelete !== null}
        onOpenChange={open => {
          if (!open) setPendingDelete(null);
        }}
        title="Quitar archivo"
        description={
          pendingDelete
            ? `¿Sacar “${pendingDelete.name}” del dataset? También sale del índice.`
            : undefined
        }
        width={420}
      >
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setPendingDelete(null)}>
            Cancelar
          </Button>
          <Button
            variant="error"
            loading={actionBusy}
            onClick={() =>
              void run('No pude quitar el archivo.', async () => {
                if (!pendingDelete || !datasetId) return;
                const response = await fetchImpl(
                  `${FRAMEWORK}/documents?dataset_id=${encodeURIComponent(datasetId)}&document_id=${encodeURIComponent(pendingDelete.id)}`,
                  { method: 'DELETE' }
                );
                if (!response.ok) {
                  throw new Error(await readBridgeError(response));
                }
                setPendingDelete(null);
                await refresh(datasetId);
                notify.success({
                  title: 'Mlabs Framework',
                  message: 'Archivo quitado.',
                });
              })
            }
          >
            Quitar
          </Button>
        </div>
      </Modal>
    </Modal>
  );
}

async function readBridgeError(response: Response) {
  try {
    const body = (await response.json()) as {
      error?: string;
      detail?: string;
    };
    if (body.error) return humanBridgeError(body.error, body.detail);
    return `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}
