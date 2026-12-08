/* oxlint-disable typescript/no-floating-promises -- node:test callbacks are sync */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  answerIngestMessage,
  buildGateMarkdown,
  canonicalPageUrl,
  cardHeightForText,
  cardWidthForText,
  changeLabel,
  CHAR_W,
  clarificationsFromExcerpt,
  coverImpactLanes,
  documentErrorLabel,
  emptyWhy,
  engagementExternalId,
  FOREIGN_GAP,
  foreignMinX,
  frameworkMarkdownFromTree,
  gateNodesFromPoints,
  humanBridgeError,
  impactQuestionLane,
  impactQuestionSections,
  indexingNotice,
  ingestSyncBanner,
  isDocumentIndexing,
  isGateKind,
  isPaintEngagementAllowed,
  LINE_H,
  listGateNodes,
  openRequestBody,
  type PageDoc,
  paintPlan,
  paintPlanFromTree,
  parseClarificationBlocks,
  personCardText,
  planBounds,
  questionsForImpact,
  readDatasetId,
  readWhy,
  registryHasTeam,
  runOnStore,
  SHAPE_PAD,
  shouldAutoPaint,
  shouldWriteFrameworkNote,
  statusLabel,
  syncSummaryLabel,
  syncWaitLabel,
  transcriptPageMarkdown,
  treeImpactFingerprint,
  treeWithFilePoints,
  treeWithNamedTeam,
  uploadRejection,
  visualLen,
  whyRejection,
  workspaceIdFromPageUrl,
  writeDatasetId,
  writeWhy,
} from './panel-model.ts';

test('the dataset id is stored on the page document', () => {
  const doc = memoryDoc();
  assert.equal(readDatasetId(doc), undefined);
  let transacted = false;
  doc.transact = fn => {
    transacted = true;
    fn();
  };
  writeDatasetId(doc, '68080011-1111-4111-8111-111111111111');
  assert.equal(transacted, true);
  assert.equal(readDatasetId(doc), '68080011-1111-4111-8111-111111111111');
});

test('the open body carries the page, the url and the stored id', () => {
  assert.equal(
    openRequestBody({
      pageId: 'page-1',
      pageUrl: 'https://affine-pampa.manticore-labs.cc/workspace/w/page-1',
      datasetId: '68080011-1111-4111-8111-111111111111',
    }),
    '{"command":"mlabs-framework","page_id":"page-1","page_url":"https://affine-pampa.manticore-labs.cc/workspace/w/page-1","dataset_id":"68080011-1111-4111-8111-111111111111"}'
  );
  assert.equal(canonicalPageUrl('javascript:alert(1)'), undefined);
});

test('R0 engagement external_id is affine:workspace:page (not poc-s1)', () => {
  const url = 'https://affine-pampa.manticore-labs.cc/workspace/w/page-1';
  assert.equal(workspaceIdFromPageUrl(url), 'w');
  assert.equal(engagementExternalId('page-1', url), 'affine:w:page-1');
  assert.notEqual(engagementExternalId('page-1', url), 'poc-s1');
});

test('markdown Impact walks why→who→how→what (Confirm≈Paint)', () => {
  const md = frameworkMarkdownFromTree({
    actors: [],
    edges: [],
    artifacts: [
      {
        id: 'w1',
        external_id: 'why-1',
        kind: 'why',
        verification: 'verified',
        body: { label: 'Motivo', statement: 'Ver descuentos' },
      },
      {
        id: 'o1',
        external_id: 'who-1',
        kind: 'who',
        parent_id: 'w1',
        verification: 'verified',
        body: { label: 'Vicky', statement: 'Vicky' },
      },
      {
        id: 'h1',
        external_id: 'how-1',
        kind: 'how',
        parent_id: 'o1',
        verification: 'unverified',
        body: { label: 'Validar', statement: 'Validar Suiza' },
      },
      {
        id: 't1',
        external_id: 'what-1',
        kind: 'what',
        parent_id: 'h1',
        verification: 'unverified',
        body: { label: 'Pantalla', statement: 'Crear pantalla' },
      },
      {
        id: 'h-orphan',
        external_id: 'how-orphan',
        kind: 'how',
        verification: 'unverified',
        body: { label: 'Huérfano', statement: 'Sin padre' },
      },
    ],
  });
  assert.match(md, /Validar Suiza/);
  assert.match(md, /Crear pantalla/);
  assert.match(md, /SIN PADRE/);
  assert.match(md, /Sin padre/);
});

test('GAP-CONFIRM gate markdown matches confirm_parse contract', () => {
  assert.equal(
    buildGateMarkdown({
      action: 'confirm',
      kind: 'what',
      externalId: 'what-0000',
    }),
    '### CONFIRM · what:what-0000\nEsto está confirmado.'
  );
  assert.equal(
    buildGateMarkdown({
      action: 'retract',
      kind: 'why',
      externalId: 'why-0000',
      humanNote: 'No sigue',
    }),
    '### RETRACT · why:why-0000\nNo sigue'
  );
  assert.equal(isGateKind('scenario'), false);
  assert.equal(isGateKind('how'), true);
  const nodes = listGateNodes({
    artifacts: [
      {
        external_id: 'what-1',
        kind: 'what',
        verification: 'unverified',
        body: { statement: 'Panel' },
      },
      {
        external_id: 'scenario-1',
        kind: 'scenario',
        verification: 'unverified',
        body: { statement: 'Gherkin' },
      },
      {
        external_id: 'why-1',
        kind: 'why',
        verification: 'verified',
        body: { statement: 'SLA' },
      },
    ],
  });
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].kind, 'why');
  assert.equal(nodes[1].kind, 'what');
});

test('R6 refuse paint for poc-s1 and empty engagement', () => {
  assert.equal(isPaintEngagementAllowed('poc-s1'), false);
  assert.equal(isPaintEngagementAllowed(''), false);
  assert.equal(isPaintEngagementAllowed('  '), false);
  assert.equal(isPaintEngagementAllowed(null), false);
  assert.equal(isPaintEngagementAllowed('affine:w:page-1'), true);

  assert.deepEqual(shouldAutoPaint('poc-s1', { artifacts: [] }), {
    paint: false,
    reason: 'refuse-poc',
  });
  assert.deepEqual(shouldAutoPaint('', { artifacts: [] }), {
    paint: false,
    reason: 'refuse-empty-id',
  });
  assert.deepEqual(shouldAutoPaint('affine:w:p', null), {
    paint: false,
    reason: 'no-tree',
  });
  // The registry is a previous client. It is not painted.
  assert.deepEqual(shouldAutoPaint('affine:w:p', { artifacts: [] }), {
    paint: false,
    reason: 'not-from-transcript',
  });
});

test('la nota de página espera un archivo y Sincronizar', () => {
  assert.equal(shouldWriteFrameworkNote('auto', 0), false);
  assert.equal(shouldWriteFrameworkNote('auto', 2), false);
  assert.equal(shouldWriteFrameworkNote('sync', 0), false);
  assert.equal(shouldWriteFrameworkNote('sync', 1), false);
  assert.equal(shouldWriteFrameworkNote('pintar', 0), false);
});

test('el directorio del laboratorio no se escribe en la página', () => {
  const md = frameworkMarkdownFromTree({
    actors: [],
    directory_actors: [
      { external_id: 'mlabs:ada', kind: 'person', name: 'Ada' },
    ],
    edges: [],
    artifacts: [],
  });
  assert.equal(md.includes('Directorio lab'), false);
  assert.equal(md.includes('Ada'), false);
});

test('R6 tree fingerprint changes on retract / new art (re-paint signal)', () => {
  const withWhy = {
    artifacts: [
      {
        external_id: 'why-1',
        kind: 'why',
        verification: 'verified',
        parent_id: null as string | null,
      },
    ],
    actors: [{ external_id: 'mlabs:t1', kind: 'team', name: 'T' }],
  };
  const empty = { artifacts: [] as typeof withWhy.artifacts, actors: [] };
  const a = treeImpactFingerprint(withWhy);
  const b = treeImpactFingerprint(empty);
  assert.notEqual(a, b);
  assert.equal(treeImpactFingerprint(withWhy), a);
  assert.equal(treeImpactFingerprint(null), '');
});

test('R0 empty engagement tree paints no demo WHY', () => {
  const plan = paintPlanFromTree(
    {
      engagement: { external_id: 'affine:w:page-new' },
      actors: [],
      edges: [],
      artifacts: [],
    },
    null
  );
  assert.equal(
    plan.shapes.filter(s => s.role === 'why').length,
    0,
    'empty engagement must not inject fallback why-tiempo'
  );
});

test('upload rejection covers empty, huge and zip files', () => {
  assert.equal(uploadRejection('', 10), 'Nombre de archivo inválido.');
  assert.equal(uploadRejection('a.pdf', 0), 'El archivo está vacío.');
  assert.equal(
    uploadRejection('a.pdf', 16 * 1024 * 1024),
    'Supera el tope de 15 MB.'
  );
  assert.match(uploadRejection('a.zip', 10) ?? '', /no sirve/);
  assert.equal(uploadRejection('a.pdf', 10), null);
});

test('a document indexing failure stays one short sentence', () => {
  const raw =
    "HTTPConnectionPool(host='host.docker.internal', port=31416) Traceback (most recent call last):";
  const text = documentErrorLabel(raw);
  assert.match(text ?? '', /servicio de lectura/);
  assert.equal((text ?? '').includes('Traceback'), false);
  assert.ok((text ?? '').length < 120);
  assert.equal(documentErrorLabel(null), null);
});

test('document status labels stay short', () => {
  assert.equal(statusLabel('completed'), 'Listo');
  assert.equal(statusLabel('indexing'), 'Indexando');
  assert.equal(statusLabel('error'), 'Error');
  assert.equal(isDocumentIndexing('indexing'), true);
  assert.equal(isDocumentIndexing('splitting'), true);
  assert.equal(isDocumentIndexing('waiting'), true);
  assert.equal(isDocumentIndexing('completed'), false);
  assert.equal(isDocumentIndexing('error'), false);
  assert.match(
    syncWaitLabel([{ id: '1', name: 'a.txt', indexing_status: 'splitting' }]) ??
      '',
    /Listo/
  );
  assert.equal(
    syncWaitLabel([{ id: '1', name: 'a.txt', indexing_status: 'completed' }]),
    null
  );
});

test('bridge errors are shown in Spanish', () => {
  assert.match(humanBridgeError('dify_unconfigured'), /no está configurada/);
  assert.match(humanBridgeError('bad_request', 'x'), /dataset/);
});

test('indexing notice covers unfinished documents', () => {
  assert.equal(indexingNotice([]), null);
  assert.match(
    indexingNotice([{ id: '1', name: 'a', indexing_status: 'indexing' }]) ?? '',
    /indexa/i
  );
  assert.equal(
    indexingNotice([{ id: '1', name: 'a', indexing_status: 'completed' }]),
    null
  );
  assert.match(
    syncSummaryLabel({ ready: 1, indexing: 0, error: 0 }),
    /Listo 1/
  );
  assert.equal(changeLabel('new'), 'Nueva');
});

test('ingestSyncBanner distinguishes failed Sync from fresh extract', () => {
  const failed = ingestSyncBanner({
    status: 'error',
    stale_tree: true,
    n_parts: 4,
    parts_ok: 0,
    parts_failed: 4,
    detail: 'sync_multipart_error:0/4',
  });
  assert.equal(failed?.tone, 'error');
  assert.match(failed?.text ?? '', /no se muestra/i);
  assert.doesNotMatch(failed?.text ?? '', /mapa anterior|confirmar|pintar/i);
  const ok = ingestSyncBanner({
    status: 'ok',
    stale_tree: false,
    n_parts: 4,
    parts_ok: 4,
    parts_failed: 0,
  });
  assert.equal(ok?.tone, 'ok');
  const skipped = ingestSyncBanner({
    status: 'skipped',
    detail: 'no_ready_docs',
  });
  assert.equal(skipped?.tone, 'error');
  assert.match(skipped?.text ?? '', /indexad/i);
});

test('enviar otra vez el mismo texto no se cuenta como fallo', () => {
  assert.match(answerIngestMessage('queued'), /enviadas/);
  assert.match(answerIngestMessage('what_ready'), /enviadas/);
  assert.match(answerIngestMessage('duplicate'), /ya tenía/);
  assert.match(answerIngestMessage('error'), /no las tomó/);
});

test('una duda de la reunión nombra a la persona y trae una propuesta', () => {
  const excerpt =
    'Participan Ana de Bagó y Luis de Manticore. Dino revisa los avances.';
  const items = clarificationsFromExcerpt(excerpt);
  assert.deepEqual(
    items.map(item => item.lane),
    ['z1', 'why', 'who', 'how', 'what']
  );
  assert.match(items[0].question, /¿Dino pertenece a Bagó o a Manticore\?/);
  assert.match(items[0].proposal, /Dino revisa los avances/);
  assert.equal(
    items.some(item => /Ana pertenece/.test(item.question)),
    false
  );
  assert.equal(
    items.find(item => item.lane === 'why')?.proposal,
    'No queda dicho en la reunión.'
  );
  assert.match(items.find(item => item.lane === 'who')?.question ?? '', /Dino/);
});

test('una persona sin empresa se pregunta contra las empresas de la reunión', () => {
  const excerpt = [
    'ACTION/TODO: Validar archivos de GPF separando FIVEKA y SANA-SANA',
    'SME/EXPERT: Supervisora asignada para validación en Loja',
    'SME/EXPERT: Dianita fue asignada inicialmente para cargar la lista de precios',
    'SME/EXPERT: Gabriela cargaba anteriormente la lista de precios',
  ].join('\n');
  const items = clarificationsFromExcerpt(excerpt);
  assert.deepEqual(
    items.map(item => item.lane),
    ['z1', 'why', 'who', 'how', 'what']
  );
  assert.match(
    items[0].question,
    /Dianita y Gabriela pertenecen a FIVEKA o a SANA/
  );
  assert.match(items[0].proposal, /Dianita fue asignada/);
  assert.match(
    items.find(item => item.lane === 'what')?.question ?? '',
    /Validar archivos/
  );
  assert.equal(
    items.some(item => /¿Supervisora/.test(item.question)),
    false
  );
});

test('impact question sections label the meeting doubt and keep the proposal', () => {
  const points = [{ kind: 'SME/EXPERT', text: 'Dino revisa avances actuales' }];
  const questions = questionsForImpact(points);
  const sections = impactQuestionSections(questions);
  assert.deepEqual(
    sections.map(section => section.label),
    ['Z1', 'WHY', 'WHO', 'HOW', 'WHAT']
  );
  assert.match(sections[0].shortQuestion, /Dino/);
  assert.match(sections[0].proposal, /Dino revisa avances actuales/);
  assert.equal(impactQuestionLane(sections[0].shortQuestion), 'z1');
  assert.match(
    sections.find(section => section.label === 'WHAT')?.proposal ?? '',
    /No queda dicho/
  );
});

test('el modelo puede proponer la respuesta en bloques PREGUNTA PROPUESTA', () => {
  const parsed = parseClarificationBlocks(
    [
      'PREGUNTA: ¿Dino pertenece a Bagó?',
      'PROPUESTA: No queda dicho.',
      'PREGUNTA: ¿Cuál es el objetivo?',
      'PROPUESTA: Cobrar a tiempo.',
    ].join('\n')
  );
  assert.equal(parsed[0].question, '¿Dino pertenece a Bagó?');
  assert.equal(parsed[0].proposal, 'No queda dicho.');
  assert.equal(parsed[0].lane, 'z1');
  assert.equal(parsed[1].lane, 'why');
  const covered = coverImpactLanes(parsed, clarificationsFromExcerpt(''));
  assert.deepEqual(
    covered.map(item => item.lane),
    ['z1', 'why', 'who', 'how', 'what']
  );
  assert.equal(covered[1].proposal, 'Cobrar a tiempo.');
  assert.equal(parseClarificationBlocks('NINGUNA').length, 0);
});

test('el transcript escribe puntos y las dudas de la reunión, no preguntas genéricas', () => {
  const points = [
    { kind: 'SME/EXPERT', text: 'Dino revisa avances actuales' },
    { kind: 'ACTION/TODO', text: 'Validar descuentos de la lista de precios' },
  ];
  const questions = questionsForImpact(points);
  assert.match(questions[0].question, /Dino/);
  assert.equal(
    questions.some(q => q.lane === 'why'),
    true
  );
  assert.match(
    questions.find(q => q.lane === 'what')?.question ?? '',
    /Validar descuentos/
  );
  const md = transcriptPageMarkdown(
    points,
    questions.map(q => q.question)
  );
  assert.match(md, /Validar descuentos/);
  assert.match(md, /Dino/);
  assert.equal(md.includes('Directorio lab'), false);
  assert.equal(md.includes('Affine'), false);
  const withAnswer = transcriptPageMarkdown(
    points,
    questions.map(q => q.question),
    [
      {
        question: questions[0].question,
        answer: 'Dino pertenece a Bagó',
      },
    ]
  );
  assert.match(withAnswer, /## Respuestas/);
  assert.match(withAnswer, /Dino pertenece a Bagó/);
});

test('the WHY contract is stored on the page document', () => {
  const doc = memoryDoc();
  assert.equal(whyRejection(emptyWhy()), 'Escribí el objetivo de negocio.');
  const draft = {
    statement: 'Bajar horas',
    indicator_type: 'leading' as const,
    from: '12',
    to: '8',
    unit: 'horas/semana',
    okr_alignment: 'OKR Q4',
  };
  assert.equal(whyRejection(draft), null);
  writeWhy(doc, draft);
  const stored = readWhy(doc);
  assert.equal(stored.statement, 'Bajar horas');
  assert.equal(stored.from, '12');
  assert.equal(stored.to, '8');
  assert.equal(stored.unit, 'horas/semana');
  assert.equal(stored.okr_alignment, 'OKR Q4');
});

test('bands: EQUIPOS | WHY | WHO | HOW | WHAT + foreign gap', () => {
  assert.equal(foreignMinX([]), null);
  const empty = paintPlan(null);
  assert.ok(empty.shapes.some(s => s.role === 'title' && s.name === 'EQUIPOS'));
  for (const name of ['WHY', 'WHO', 'HOW', 'WHAT']) {
    assert.ok(
      empty.shapes.some(s => s.role === 'title' && s.name === name),
      `missing title ${name}`
    );
  }
  assert.ok(empty.shapes.some(s => s.role === 'team'));
  assert.ok(empty.shapes.some(s => s.role === 'why'));
  assert.match(
    personCardText('Ada', { email: 'a@b.c', title: 'CEO' }),
    /📧 a@b.c/
  );

  const tree = paintPlanFromTree(
    {
      actors: [
        {
          id: 't1',
          external_id: 'mlabs:gestion-admin',
          kind: 'team',
          name: 'Gestión y Administración',
          status: 'active',
          attrs: { hierarchy: 1 },
        },
        {
          id: 'p1',
          external_id: 'mlabs:adrian-eguez',
          kind: 'person',
          name: 'Adrian Eguez',
          status: 'active',
          attrs: {
            email: 'adrian@manticore-labs.cc',
            affine_user_id: 'aff-1',
            title: 'CEO',
          },
        },
        {
          id: 'p2',
          external_id: 'mlabs:mac-adrian',
          kind: 'person',
          name: 'Mac Adrian',
          status: 'active',
          attrs: { email: 'mac@manticore-labs.cc', title: 'CTO' },
        },
      ],
      edges: [
        { from_id: 'p1', to_id: 't1', rel: 'member_of' },
        { from_id: 'p2', to_id: 't1', rel: 'member_of' },
      ],
      artifacts: [
        {
          id: 'w1',
          external_id: 'why-tiempo',
          kind: 'why',
          body: {
            label: 'WHY · Tiempo',
            statement: 'Reducir tiempo',
            needs_human: true,
            question: '¿SLA?',
          },
        },
        {
          id: 'who1',
          external_id: 'who-tiempo',
          kind: 'who',
          parent_id: 'w1',
          body: { label: 'Mesa', statement: 'Owner + Gestor' },
        },
        {
          id: 'how1',
          external_id: 'how-tiempo',
          kind: 'how',
          parent_id: 'w1',
          body: { label: 'Cola', statement: 'Registry' },
        },
        {
          id: 'what1',
          external_id: 'what-tiempo',
          kind: 'what',
          parent_id: 'w1',
          body: { label: 'Lienzo', statement: 'UI' },
        },
        {
          id: 'sc1',
          external_id: 'scenario-drag',
          kind: 'scenario',
          parent_id: 'what1',
          body: {
            label: 'Drag ticket',
            statement: 'Feature: board\nScenario: drag',
          },
        },
      ],
    },
    null
  );
  const titles = tree.shapes.filter(s => s.role === 'title');
  const titleXs = Object.fromEntries(
    titles.map(t => [t.name, Number(t.xywh.match(/^\[(-?\d+)/)?.[1])])
  );
  assert.equal(titleXs.EQUIPOS, 0);
  assert.ok(titleXs.WHY! > titleXs.EQUIPOS!);
  assert.ok(titleXs.WHO! > titleXs.WHY!);
  assert.ok(titleXs.HOW! > titleXs.WHO!);
  assert.ok(titleXs.WHAT! > titleXs.HOW!);
  assert.ok(titleXs.SCENARIOS! > titleXs.WHAT!);

  const who = tree.shapes.find(s => s.role === 'who');
  const how = tree.shapes.find(s => s.role === 'how');
  const what = tree.shapes.find(s => s.role === 'what');
  assert.ok(who && how && what);
  const why = tree.shapes.find(s => s.role === 'why');
  assert.ok(why);
  assert.equal(why!.text.startsWith('WHY'), false);

  const scen = tree.shapes.find(s => s.role === 'scenario');
  assert.ok(scen);
  assert.match(scen!.text, /↳ WHAT:/);
  const whatCard = tree.shapes.find(s => s.role === 'what');
  assert.ok(whatCard);
  const scenX = Number(scen!.xywh.match(/^\[(-?\d+)/)?.[1]);
  const whatX = Number(whatCard!.xywh.match(/^\[(-?\d+)/)?.[1]);
  assert.ok(scenX > whatX);
  assert.ok(
    tree.connectors.some(
      c =>
        c.fromExternalId === 'what-tiempo' && c.toExternalId === 'scenario-drag'
    )
  );
  // Impact Mapping chain: WHY→WHO→HOW→WHAT (not WHY→HOW/WHAT)
  assert.ok(
    tree.connectors.some(
      c => c.fromExternalId === 'why-tiempo' && c.toExternalId === 'who-tiempo'
    )
  );
  assert.ok(
    tree.connectors.some(
      c => c.fromExternalId === 'who-tiempo' && c.toExternalId === 'how-tiempo'
    )
  );
  assert.ok(
    tree.connectors.some(
      c => c.fromExternalId === 'how-tiempo' && c.toExternalId === 'what-tiempo'
    )
  );
  assert.equal(
    tree.connectors.some(
      c => c.fromExternalId === 'why-tiempo' && c.toExternalId === 'how-tiempo'
    ),
    false
  );
  const whyFill = tree.shapes.find(s => s.role === 'why')?.fillColor;
  const whoFill = tree.shapes.find(s => s.role === 'who')?.fillColor;
  const howFill = tree.shapes.find(s => s.role === 'how')?.fillColor;
  const whatFill = tree.shapes.find(s => s.role === 'what')?.fillColor;
  const scenFill = tree.shapes.find(s => s.role === 'scenario')?.fillColor;
  assert.ok(whyFill && whoFill && howFill && whatFill && scenFill);
  assert.equal(
    new Set([whyFill, whoFill, howFill, whatFill, scenFill]).size,
    5
  );
  // SCENARIOS must not reuse teal lane fills
  assert.ok(![howFill, whatFill].includes(scenFill!));
  const teamFillColor = tree.shapes.find(s => s.role === 'team')?.fillColor;
  assert.ok(teamFillColor);
  assert.ok(
    ![whyFill, whoFill, howFill, whatFill, scenFill].includes(teamFillColor!)
  );
  const personFill = tree.shapes.find(s => s.role === 'person')?.fillColor;
  assert.ok(personFill);
  // No neon green on people; indigo distinct from team + WHO lane
  assert.notEqual(personFill, '#3cbc36');
  assert.notEqual(personFill, teamFillColor);
  assert.notEqual(personFill, whoFill);

  const shifted = paintPlanFromTree(
    {
      actors: [
        {
          id: 't1',
          external_id: 'mlabs:t',
          kind: 'team',
          name: 'T',
          attrs: { hierarchy: 1 },
        },
      ],
      edges: [],
      artifacts: [
        {
          id: 'w1',
          external_id: 'why-a',
          kind: 'why',
          body: { label: 'A', statement: 'a' },
        },
      ],
    },
    8000
  );
  const bounds = planBounds(shifted.shapes);
  assert.equal(bounds.maxX + FOREIGN_GAP, 8000);
});

test('card sizing covers long Gherkin + emoji without underestimating', () => {
  assert.ok(visualLen('❓ SLA?') > 'SLA?'.length);
  assert.equal(CHAR_W >= 9, true);
  assert.equal(LINE_H >= 22, true);

  const short = 'Mesa';
  const wShort = cardWidthForText(short, 200, 420);
  assert.ok(wShort >= 200);
  assert.ok(wShort <= 420);

  const gherkin = [
    'Feature: board drag ticket across columns',
    'Scenario: agent moves card to Doing',
    'Given a ticket in Backlog with owner assigned',
    'When the agent drags it onto the Doing column',
    'Then the status updates and SLA clock starts',
    '↳ WHAT: Lienzo',
  ].join('\n');
  const w = cardWidthForText(gherkin, 200, 420);
  const h = cardHeightForText(gherkin, w, 128);
  const lines = gherkin.split('\n').reduce((acc, line) => {
    const inner = Math.max(40, w - SHAPE_PAD[1] * 2);
    const cpl = Math.max(8, Math.floor(inner / CHAR_W));
    return acc + Math.max(1, Math.ceil(visualLen(line) / cpl));
  }, 0);
  const minExpected = SHAPE_PAD[0] * 2 + lines * LINE_H + 8;
  assert.ok(h >= minExpected, `h=${h} < expected ${minExpected}`);
  assert.ok(h > 128, 'long Gherkin must grow past LANE_CHILD_H');

  const q = '❓ ¿Confirmamos el SLA de respuesta en <15m para P1?';
  const qw = cardWidthForText(q, 200, 420);
  const qh = cardHeightForText(q, qw, 128);
  assert.ok(qh >= cardHeightForText(q.replace('❓ ', ''), qw, 128));
});

test('distinct team fills cycle across squads', () => {
  const tree = paintPlanFromTree(
    {
      actors: [
        {
          id: 't1',
          external_id: 'mlabs:t1',
          kind: 'team',
          name: 'Alpha',
          attrs: { hierarchy: 1 },
        },
        {
          id: 't2',
          external_id: 'mlabs:t2',
          kind: 'team',
          name: 'Beta',
          attrs: { hierarchy: 2 },
        },
        {
          id: 't3',
          external_id: 'mlabs:t3',
          kind: 'team',
          name: 'Gamma',
          attrs: { hierarchy: 3 },
        },
      ],
      edges: [],
      artifacts: [],
    },
    null
  );
  const fills = tree.shapes
    .filter(s => s.role === 'team')
    .map(s => s.fillColor);
  assert.equal(fills.length, 3);
  assert.equal(new Set(fills).size, 3);
});

test('store.transact keeps its this when painting', () => {
  let ran = false;
  const store = {
    _shouldTransact: true,
    transact(fn: () => void, flag = this._shouldTransact) {
      assert.equal(flag, true);
      fn();
    },
  };
  runOnStore(store, () => {
    ran = true;
  });
  assert.equal(ran, true);
});

test('file points fill confirm and paint, empty registry does not invent Adrian', () => {
  const points = [
    { kind: 'SME/EXPERT', text: 'Dianita carga la lista de precios' },
    { kind: 'ACTION/TODO', text: 'Validar archivos de GPF' },
  ];
  const nodes = gateNodesFromPoints(points);
  assert.equal(
    nodes.some(n => n.kind === 'who' && n.statement.includes('Dianita')),
    true
  );
  assert.equal(
    nodes.some(n => n.kind === 'what' && n.statement.includes('GPF')),
    true
  );
  const empty = paintPlanFromTree(
    { actors: [], edges: [], artifacts: [] },
    null
  );
  assert.equal(
    empty.shapes.some(s => (s.name || '').includes('Adrian')),
    false
  );
  const plan = paintPlanFromTree(
    treeWithFilePoints({ actors: [], edges: [], artifacts: [] }, points),
    null
  );
  const blob = plan.shapes.map(s => `${s.role} ${s.text || ''}`).join('\n');
  assert.equal(blob.includes('Adrian'), false);
  assert.match(blob, /Dianita/);
  assert.match(blob, /GPF/);
});

test('a typed team name paints EQUIPOS and does not invent people', () => {
  const empty = { actors: [], edges: [], artifacts: [] };
  assert.equal(registryHasTeam(empty), false);
  assert.equal(registryHasTeam(treeWithNamedTeam(empty, '   ')), false);
  const named = treeWithNamedTeam(empty, 'Liquidaciones');
  assert.equal(registryHasTeam(named), true);
  const plan = paintPlanFromTree(named, null);
  const names = plan.shapes.map(shape => shape.name || '').join('\n');
  assert.match(names, /Liquidaciones/);
  assert.equal(names.includes('Adrian'), false);
});

function memoryDoc(): PageDoc {
  const values = new Map<string, string>();
  return {
    getMap(name: string) {
      if (name !== 'mlabs')
        return { get: () => undefined, set: () => undefined };
      return {
        get: (k: string) => values.get(k),
        set: (k: string, v: string) => values.set(k, v),
      };
    },
  } as PageDoc;
}
