/**
 * BriefReady — Browser UI Controller
 * Pure client-side state, safe DOM rendering (no innerHTML), copy-button command handling,
 * theme toggling, editable rules, device-only saved history, and document exports.
 */
(function () {
  'use strict';

  const RULES_STORAGE_KEY = 'briefready.rules.v1';
  const HISTORY_STORAGE_KEY = 'briefready.history.v1';
  const THEME_STORAGE_KEY = 'color-scheme';

  const Rules = window.BriefReadyRules;
  const Analyzer = window.BriefReadyAnalyzer;

  // --- Safe Storage Helpers ---
  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  function cloneDefaults() {
    return {
      vagueTerms: Rules.DEFAULT_VAGUE_TERMS.map((item) => ({ ...item })),
      requiredDecisions: Rules.DEFAULT_REQUIRED_DECISIONS.map((item) => ({ ...item })),
    };
  }

  function loadRulesConfig() {
    const saved = readStorage(RULES_STORAGE_KEY, null);
    if (!saved || !Array.isArray(saved.vagueTerms) || !Array.isArray(saved.requiredDecisions)) {
      return cloneDefaults();
    }
    return saved;
  }

  function loadHistory() {
    const list = readStorage(HISTORY_STORAGE_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  // --- Application State ---
  const state = {
    rulesConfig: loadRulesConfig(),
    history: loadHistory(),
    filter: 'all',
    analysis: null,
    editableBrief: [],
    editableDeliverables: [],
    editableQuestionsFirst: [],
    editableQuestionsNext: [],
    customMessageEdited: false,
  };

  // --- DOM References ---
  const els = {
    requestInput: document.getElementById('request-input'),
    charCount: document.getElementById('char-count'),
    sampleButtons: document.getElementById('sample-buttons'),
    analyzeBtn: document.getElementById('analyze-btn'),
    saveHistoryBtn: document.getElementById('save-history-btn'),
    clearBtn: document.getElementById('clear-btn'),
    highlightedOriginal: document.getElementById('highlighted-original'),
    highlightInspector: document.getElementById('highlight-inspector'),
    globalStatus: document.getElementById('global-status'),

    countConfirmed: document.getElementById('count-confirmed'),
    countUnclear: document.getElementById('count-unclear'),
    countMissing: document.getElementById('count-missing'),
    countVague: document.getElementById('count-vague'),

    filterButtons: Array.from(document.querySelectorAll('.filter-btn')),
    decisionsList: document.getElementById('decisions-list'),
    vagueList: document.getElementById('vague-list'),

    briefFields: document.getElementById('brief-fields'),
    briefCopySource: document.getElementById('brief-copy-source'),
    deliverablesContainer: document.getElementById('deliverables-container'),
    newDeliverableInput: document.getElementById('new-deliverable-input'),
    addDeliverableBtn: document.getElementById('add-deliverable-btn'),
    checklistCopySource: document.getElementById('checklist-copy-source'),

    questionsFirst: document.getElementById('questions-first'),
    questionsNext: document.getElementById('questions-next'),
    newQuestionInput: document.getElementById('new-question-input'),
    newQuestionTier: document.getElementById('new-question-tier'),
    addQuestionBtn: document.getElementById('add-question-btn'),
    questionsCopySource: document.getElementById('questions-copy-source'),
    allExportPreview: document.getElementById('all-export-preview'),

    downloadMdBtn: document.getElementById('download-md-btn'),
    downloadTxtBtn: document.getElementById('download-txt-btn'),
    printBtn: document.getElementById('print-btn'),

    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    openRulesBtn: document.getElementById('open-rules-btn'),
    rulesCount: document.getElementById('rules-count'),
    rulesDialog: document.getElementById('rules-dialog'),
    closeRulesBtn: document.getElementById('close-rules-btn'),
    doneRulesBtn: document.getElementById('done-rules-btn'),
    resetRulesBtn: document.getElementById('reset-rules-btn'),
    addVagueForm: document.getElementById('add-vague-form'),
    addDecisionForm: document.getElementById('add-decision-form'),
    rulesVagueList: document.getElementById('rules-vague-list'),
    rulesDecisionsList: document.getElementById('rules-decisions-list'),

    openHistoryBtn: document.getElementById('open-history-btn'),
    historyCount: document.getElementById('history-count'),
    historyDialog: document.getElementById('history-dialog'),
    closeHistoryBtn: document.getElementById('close-history-btn'),
    doneHistoryBtn: document.getElementById('done-history-btn'),
    clearHistoryBtn: document.getElementById('clear-history-btn'),
    historyList: document.getElementById('history-list'),
  };

  // --- Theme Management (dark-mode-toggle specification) ---
  function getSystemScheme() {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function getStoredScheme() {
    try {
      const val = localStorage.getItem(THEME_STORAGE_KEY);
      return val === 'light' || val === 'dark' ? val : null;
    } catch (_) {
      return null;
    }
  }

  function applyThemeMeta(schemeOrNull) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = schemeOrNull || 'light dark';
    }
  }

  function syncThemeAriaLabel() {
    const rendered = getStoredScheme() || getSystemScheme();
    els.themeToggleBtn.setAttribute(
      'aria-label',
      rendered === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
    );
  }

  function toggleTheme() {
    const systemPref = getSystemScheme();
    const rendered = getStoredScheme() || systemPref;
    const target = rendered === 'dark' ? 'light' : 'dark';

    try {
      if (target === systemPref) {
        localStorage.removeItem(THEME_STORAGE_KEY);
        applyThemeMeta(null);
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, target);
        applyThemeMeta(target);
      }
    } catch (_) {
      applyThemeMeta(target);
    }
    syncThemeAriaLabel();
  }

  window.addEventListener('storage', (event) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyThemeMeta(event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : null);
      syncThemeAriaLabel();
    }
  });

  // --- Copy Button Logic (copy-button guidance + Invoker Commands fallback) ---
  const copyTimers = new WeakMap();
  let lastCopyAnnouncement = '';

  function legacyCopy(text) {
    const previousFocus = document.activeElement;
    const field = Object.assign(document.createElement('textarea'), {
      value: text,
      className: 'copy-temp-field',
    });
    field.setAttribute('readonly', '');
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch (_) {
      return false;
    } finally {
      field.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus({ preventScroll: true });
      }
    }
  }

  function reportCopy(button, ok) {
    const tip = button.nextElementSibling;
    if (!tip) return;
    clearTimeout(copyTimers.get(button));
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastCopyAnnouncement) {
      message += '\u00A0';
    }
    lastCopyAnnouncement = message;

    tip.textContent = '';
    void button.offsetWidth;
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
    requestAnimationFrame(() => {
      tip.textContent = message;
    });

    copyTimers.set(
      button,
      setTimeout(() => {
        button.removeAttribute('data-copied');
        button.removeAttribute('data-failed');
        tip.textContent = '';
      }, 2000)
    );
  }

  function handleCopyCommand(button, target) {
    if (!button || !target) return;
    const text = target.matches('input, textarea') ? target.value : target.innerText.trim();
    if (!text) {
      reportCopy(button, false);
      return;
    }

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      reportCopy(button, legacyCopy(text));
      return;
    }

    navigator.clipboard.writeText(text).then(
      () => reportCopy(button, true),
      () => reportCopy(button, legacyCopy(text))
    );
  }

  document.addEventListener(
    'command',
    (event) => {
      if (event.command && event.command.startsWith('--copy')) {
        handleCopyCommand(event.source, event.target);
      }
    },
    true
  );

  if (!('CommandEvent' in window)) {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      const button = event.target.closest('button[command^="--copy"]');
      if (!button) return;
      const target = document.getElementById(button.getAttribute('commandfor'));
      if (target) {
        handleCopyCommand(button, target);
      }
    });
  }

  // --- Safe DOM Helpers ---
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createStatusBadge(status) {
    const map = {
      Confirmed: { cls: 'badge badge-confirmed', label: '✓ Confirmed' },
      Unclear: { cls: 'badge badge-unclear', label: '? Unclear' },
      Missing: { cls: 'badge badge-missing', label: '! Missing' },
      Vague: { cls: 'badge badge-vague', label: '⚑ Vague term' },
    };
    const info = map[status] || map.Unclear;
    return el('span', info.cls, info.label);
  }

  function announceStatus(message) {
    els.globalStatus.textContent = '';
    requestAnimationFrame(() => {
      els.globalStatus.textContent = message;
    });
  }

  // --- Rendering ---
  function renderSamples() {
    const fragment = document.createDocumentFragment();
    for (const sample of Rules.SAMPLE_REQUESTS) {
      const btn = el('button', 'btn btn-secondary btn-sm', sample.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        els.requestInput.value = sample.text;
        state.customMessageEdited = false;
        runAnalysis(true);
      });
      fragment.appendChild(btn);
    }
    els.sampleButtons.replaceChildren(fragment);
  }

  function renderHighlightedOriginal(analysis) {
    if (!analysis || analysis.isEmpty) {
      const empty = el(
        'p',
        'empty-state',
        'Paste a client request on the left (or pick a sample above) to see confirmed details and flagged vague wording highlighted side by side.'
      );
      els.highlightedOriginal.replaceChildren(empty);
      els.highlightInspector.textContent =
        'Click or select any highlighted phrase above to see why it was marked Confirmed, Unclear, or Vague.';
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const seg of analysis.highlightSegments) {
      if (seg.kind === 'plain') {
        fragment.appendChild(document.createTextNode(seg.text));
      } else {
        const cls =
          seg.kind === 'vague'
            ? 'hl-btn hl-vague'
            : seg.kind === 'unclear'
            ? 'hl-btn hl-unclear'
            : 'hl-btn hl-confirmed';

        const btn = el('button', cls, seg.text);
        btn.type = 'button';
        const summaryLabel = seg.annotations.map((a) => a.label).join('; ');
        btn.setAttribute('aria-label', `${seg.text} — ${summaryLabel}`);
        btn.addEventListener('click', () => {
          showInspector(seg);
        });
        fragment.appendChild(btn);
      }
    }
    els.highlightedOriginal.replaceChildren(fragment);
    els.highlightInspector.textContent =
      'Click or focus and press Enter on any highlighted phrase above to inspect the exact reason.';
  }

  function showInspector(segment) {
    const frag = document.createDocumentFragment();
    const strong = el('strong', '', `“${segment.text}”`);
    frag.appendChild(strong);

    const uniqueReasons = [];
    const seen = new Set();
    for (const ann of segment.annotations) {
      const key = `${ann.label}|${ann.reason}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueReasons.push(ann);
      }
    }

    for (const ann of uniqueReasons) {
      frag.appendChild(document.createTextNode(` — ${ann.label}: ${ann.reason}`));
    }
    els.highlightInspector.replaceChildren(frag);
  }

  function renderAudit(analysis) {
    if (!analysis || analysis.isEmpty) {
      els.countConfirmed.textContent = '0';
      els.countUnclear.textContent = '0';
      els.countMissing.textContent = '0';
      els.countVague.textContent = '0';
      els.decisionsList.replaceChildren(el('p', 'empty-state', 'Decisions will appear here once a request is pasted.'));
      els.vagueList.replaceChildren(
        el(
          'p',
          'empty-state',
          'Any vague words such as “modern”, “simple”, “ASAP”, “etc.”, or “a few” will be listed here with why they cannot be built as written.'
        )
      );
      return;
    }

    els.countConfirmed.textContent = String(analysis.counts.confirmed);
    els.countUnclear.textContent = String(analysis.counts.unclear);
    els.countMissing.textContent = String(analysis.counts.missing);
    els.countVague.textContent = String(analysis.counts.vagueTerms);

    const filtered = analysis.decisions.filter((d) => {
      if (state.filter === 'attention') return d.status !== 'Confirmed';
      if (state.filter === 'confirmed') return d.status === 'Confirmed';
      return true;
    });

    if (filtered.length === 0) {
      els.decisionsList.replaceChildren(
        el('p', 'empty-state', 'No decisions match the current filter.')
      );
    } else {
      const decFrag = document.createDocumentFragment();
      for (const d of filtered) {
        const card = el('div', 'decision-item');
        const top = el('div', 'decision-top');
        top.appendChild(el('span', 'decision-title', d.title));
        top.appendChild(createStatusBadge(d.status));
        card.appendChild(top);

        if (d.quotes.length > 0) {
          const quoteRow = el('div', 'quote-row');
          for (const q of d.quotes) {
            quoteRow.appendChild(el('span', 'quote-chip', `“${q.phrase}”`));
          }
          card.appendChild(quoteRow);
        }

        card.appendChild(el('p', 'decision-reason', d.reason));
        decFrag.appendChild(card);
      }
      els.decisionsList.replaceChildren(decFrag);
    }

    if (analysis.vagueFindings.length === 0) {
      els.vagueList.replaceChildren(
        el('p', 'empty-state', 'No vague terms from your active rule list were detected.')
      );
    } else {
      const vagueFrag = document.createDocumentFragment();
      for (const v of analysis.vagueFindings) {
        const card = el('div', 'vague-item');
        const top = el('div', 'vague-top');
        top.appendChild(el('span', 'vague-term', `“${v.phrase}”`));
        top.appendChild(createStatusBadge('Vague'));
        card.appendChild(top);
        card.appendChild(el('p', 'vague-reason', `${v.category}: ${v.reason}`));
        vagueFrag.appendChild(card);
      }
      els.vagueList.replaceChildren(vagueFrag);
    }
  }

  function renderEditableBrief() {
    if (state.editableBrief.length === 0) {
      els.briefFields.replaceChildren(
        el('p', 'empty-state', 'Paste a request to generate an editable draft brief.')
      );
      syncCopySources();
      return;
    }

    const frag = document.createDocumentFragment();
    state.editableBrief.forEach((field, idx) => {
      const row = el('div', 'brief-field-row');
      const head = el('div', 'brief-field-head');

      const inputId = `brief-input-${field.id}`;
      const label = el('label', 'brief-field-label', field.label);
      label.setAttribute('for', inputId);
      head.appendChild(label);
      head.appendChild(createStatusBadge(field.status));
      row.appendChild(head);

      const input = el('input', 'brief-input');
      input.type = 'text';
      input.id = inputId;
      input.value = field.value;
      input.addEventListener('input', () => {
        state.editableBrief[idx].value = input.value;
        syncCopySources();
      });
      row.appendChild(input);

      const sourceNote =
        field.sourceQuotes.length > 0
          ? `Quoted from request: ${field.sourceQuotes.map((q) => `“${q}”`).join(', ')}`
          : 'Not stated in request — kept as “To be confirmed”';
      row.appendChild(el('span', 'brief-source-note', sourceNote));

      frag.appendChild(row);
    });

    els.briefFields.replaceChildren(frag);
    syncCopySources();
  }

  function renderDeliverables() {
    if (state.editableDeliverables.length === 0) {
      els.deliverablesContainer.replaceChildren(
        el(
          'p',
          'empty-state',
          'No confirmed deliverables yet. Unclear or missing items are never assumed—confirm them with the client or add one below.'
        )
      );
      syncCopySources();
      return;
    }

    const frag = document.createDocumentFragment();
    state.editableDeliverables.forEach((item, idx) => {
      const row = el('div', 'deliverable-row');

      const cbId = `deliv-cb-${idx}`;
      const cb = el('input', 'deliverable-checkbox');
      cb.type = 'checkbox';
      cb.id = cbId;
      cb.checked = Boolean(item.checked);
      cb.setAttribute('aria-label', `Include deliverable ${item.text}`);
      cb.addEventListener('change', () => {
        state.editableDeliverables[idx].checked = cb.checked;
        syncCopySources();
      });

      const txt = el('input', 'deliverable-input');
      txt.type = 'text';
      txt.value = item.text;
      txt.setAttribute('aria-label', `Edit deliverable item ${idx + 1}`);
      txt.addEventListener('input', () => {
        state.editableDeliverables[idx].text = txt.value;
        syncCopySources();
      });

      const src = el('span', 'deliverable-source', item.source || 'Added manually');
      src.title = item.source || 'Added manually';

      const removeBtn = el('button', 'btn btn-ghost btn-sm', 'Remove');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove deliverable ${item.text}`);
      removeBtn.addEventListener('click', () => {
        state.editableDeliverables.splice(idx, 1);
        renderDeliverables();
      });

      row.appendChild(cb);
      row.appendChild(txt);
      row.appendChild(src);
      row.appendChild(removeBtn);
      frag.appendChild(row);
    });

    els.deliverablesContainer.replaceChildren(frag);
    syncCopySources();
  }

  function renderQuestionsList(container, list, tierName) {
    if (list.length === 0) {
      container.replaceChildren(el('p', 'empty-state', 'No open questions in this tier.'));
      return;
    }

    const frag = document.createDocumentFragment();
    list.forEach((item, idx) => {
      const row = el('div', 'question-row');
      const top = el('div', 'question-row-top');

      const cb = el('input', 'deliverable-checkbox');
      cb.type = 'checkbox';
      cb.checked = item.enabled !== false;
      cb.setAttribute('aria-label', `Include ${tierName} question ${idx + 1}`);
      cb.addEventListener('change', () => {
        item.enabled = cb.checked;
        state.customMessageEdited = false;
        syncCopySources();
      });

      const tag = el('span', 'question-tag', item.tag || 'Question');
      const removeBtn = el('button', 'btn btn-ghost btn-sm', 'Remove');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove ${tierName} question ${idx + 1}`);
      removeBtn.addEventListener('click', () => {
        list.splice(idx, 1);
        state.customMessageEdited = false;
        renderQuestions();
      });

      top.appendChild(cb);
      top.appendChild(tag);
      top.appendChild(removeBtn);
      row.appendChild(top);

      const input = el('input', 'question-input');
      input.type = 'text';
      input.value = item.text;
      input.setAttribute('aria-label', `Edit ${tierName} question ${idx + 1}`);
      input.addEventListener('input', () => {
        item.text = input.value;
        state.customMessageEdited = false;
        syncCopySources();
      });
      row.appendChild(input);

      frag.appendChild(row);
    });

    container.replaceChildren(frag);
  }

  function renderQuestions() {
    renderQuestionsList(els.questionsFirst, state.editableQuestionsFirst, 'answer first');
    renderQuestionsList(els.questionsNext, state.editableQuestionsNext, 'settle next');
    syncCopySources();
  }

  function buildBriefText() {
    if (state.editableBrief.length === 0) return '';
    const lines = ['PROJECT BRIEF (DRAFT)', '====================='];
    for (const f of state.editableBrief) {
      const val = (f.value || '').trim() || 'To be confirmed';
      lines.push(`- ${f.label} [${f.status}]: ${val}`);
    }
    return lines.join('\n');
  }

  function buildChecklistText() {
    const active = state.editableDeliverables.filter((d) => d.checked && d.text.trim());
    if (active.length === 0) {
      return 'CONFIRMED DELIVERABLES CHECKLIST\n- No confirmed deliverables yet (awaiting client answers)';
    }
    const lines = ['CONFIRMED DELIVERABLES CHECKLIST', '--------------------------------'];
    for (const item of active) {
      lines.push(`[ ] ${item.text.trim()}`);
    }
    return lines.join('\n');
  }

  function buildQuestionsMessage() {
    const first = state.editableQuestionsFirst.filter((q) => q.enabled !== false && q.text.trim());
    const next = state.editableQuestionsNext.filter((q) => q.enabled !== false && q.text.trim());

    if (first.length === 0 && next.length === 0) {
      if (state.analysis && !state.analysis.isEmpty) {
        return 'Thanks for the clear details! Everything key is covered—we are ready to prepare your quote and timeline.';
      }
      return '';
    }

    const lines = ['Thanks for reaching out! Before we quote and lock the schedule, could you confirm a few quick details?'];
    if (first.length > 0) {
      lines.push('', 'Answer first (needed to quote):');
      first.forEach((q, idx) => lines.push(`${idx + 1}. ${q.text.trim()}`));
    }
    if (next.length > 0) {
      lines.push('', 'Settle next (needed before build):');
      next.forEach((q, idx) => lines.push(`${idx + 1}. ${q.text.trim()}`));
    }
    return lines.join('\n');
  }

  function syncCopySources() {
    const briefText = buildBriefText();
    const checklistText = buildChecklistText();
    els.briefCopySource.value = briefText;
    els.checklistCopySource.value = checklistText;

    if (!state.customMessageEdited) {
      els.questionsCopySource.value = buildQuestionsMessage();
    }

    const qText = els.questionsCopySource.value;
    const combined = [briefText, '', checklistText, '', 'CLIENT QUESTIONS', '----------------', qText]
      .filter((part, idx, arr) => !(part === '' && arr[idx - 1] === ''))
      .join('\n')
      .trim();
    els.allExportPreview.value = combined;
  }

  // --- Core Analysis Runner ---
  function runAnalysis(announce) {
    const raw = els.requestInput.value;
    els.charCount.textContent = `${raw.length} chars`;

    const analysis = Analyzer.analyzeRequest(raw, state.rulesConfig);
    state.analysis = analysis;

    if (analysis.isEmpty) {
      state.editableBrief = [];
      state.editableDeliverables = [];
      state.editableQuestionsFirst = [];
      state.editableQuestionsNext = [];
      state.customMessageEdited = false;
    } else {
      state.editableBrief = analysis.briefFields.map((f) => ({ ...f }));
      state.editableDeliverables = analysis.deliverables.map((d) => ({ ...d }));
      state.editableQuestionsFirst = analysis.questions.answerFirst.map((q) => ({ ...q, enabled: true }));
      state.editableQuestionsNext = analysis.questions.settleNext.map((q) => ({ ...q, enabled: true }));
      state.customMessageEdited = false;
    }

    renderHighlightedOriginal(analysis);
    renderAudit(analysis);
    renderEditableBrief();
    renderDeliverables();
    renderQuestions();

    if (announce && !analysis.isEmpty) {
      announceStatus(
        `Review complete: ${analysis.counts.confirmed} confirmed, ${analysis.counts.unclear} unclear, ${analysis.counts.missing} missing, ${analysis.counts.vagueTerms} vague terms flagged.`
      );
    }
  }

  // --- Document Exports ---
  function buildMarkdownDocument() {
    const lines = ['# BriefReady Project Brief', ''];
    if (state.analysis && !state.analysis.isEmpty) {
      lines.push('## Original Request', '', '> ' + state.analysis.originalText.replace(/\n/g, '\n> '), '');
    }
    lines.push('## Editable Draft Brief', '');
    for (const f of state.editableBrief) {
      const val = (f.value || '').trim() || 'To be confirmed';
      lines.push(`- **${f.label}** (${f.status}): ${val}`);
    }
    lines.push('', '## Confirmed Deliverables Checklist', '');
    const activeDeliv = state.editableDeliverables.filter((d) => d.checked && d.text.trim());
    if (activeDeliv.length === 0) {
      lines.push('- No confirmed deliverables yet.');
    } else {
      for (const item of activeDeliv) {
        lines.push(`- [ ] ${item.text.trim()}`);
      }
    }
    lines.push('', '## Client Follow-Up Questions', '', els.questionsCopySource.value || 'None');
    return lines.join('\n');
  }

  function downloadFile(filename, content, mimeType) {
    if (!content.trim()) {
      announceStatus('Paste and review a request before exporting.');
      return;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- Rule Customizer Dialog ---
  function updateHeaderCounts() {
    const enabledVague = state.rulesConfig.vagueTerms.filter((r) => r.enabled !== false).length;
    const enabledDec = state.rulesConfig.requiredDecisions.filter((r) => r.enabled !== false).length;
    els.rulesCount.textContent = String(enabledVague + enabledDec);
    els.historyCount.textContent = String(state.history.length);
  }

  function saveRulesAndRefresh() {
    writeStorage(RULES_STORAGE_KEY, state.rulesConfig);
    updateHeaderCounts();
    renderRulesDialogLists();
    runAnalysis(false);
  }

  function renderRulesDialogLists() {
    // Vague terms
    const vFrag = document.createDocumentFragment();
    state.rulesConfig.vagueTerms.forEach((rule, idx) => {
      const row = el('div', 'rule-manage-row');
      const main = el('div', 'rule-manage-main');

      const cb = el('input', 'deliverable-checkbox');
      cb.type = 'checkbox';
      cb.checked = rule.enabled !== false;
      cb.setAttribute('aria-label', `Enable vague term rule ${rule.term}`);
      cb.addEventListener('change', () => {
        state.rulesConfig.vagueTerms[idx].enabled = cb.checked;
        saveRulesAndRefresh();
      });

      const info = el('div');
      info.appendChild(el('strong', '', `“${rule.term}” (${rule.category || 'Custom'})`));
      info.appendChild(el('div', 'rule-manage-meta', rule.reason));

      main.appendChild(cb);
      main.appendChild(info);
      row.appendChild(main);

      if (rule.isCustom) {
        const del = el('button', 'btn btn-ghost btn-sm', 'Delete');
        del.type = 'button';
        del.addEventListener('click', () => {
          state.rulesConfig.vagueTerms.splice(idx, 1);
          saveRulesAndRefresh();
        });
        row.appendChild(del);
      }

      vFrag.appendChild(row);
    });
    els.rulesVagueList.replaceChildren(vFrag);

    // Required decisions
    const dFrag = document.createDocumentFragment();
    state.rulesConfig.requiredDecisions.forEach((dec, idx) => {
      const row = el('div', 'rule-manage-row');
      const main = el('div', 'rule-manage-main');

      const cb = el('input', 'deliverable-checkbox');
      cb.type = 'checkbox';
      cb.checked = dec.enabled !== false;
      cb.setAttribute('aria-label', `Enable required decision ${dec.title}`);
      cb.addEventListener('change', () => {
        state.rulesConfig.requiredDecisions[idx].enabled = cb.checked;
        saveRulesAndRefresh();
      });

      const info = el('div');
      info.appendChild(el('strong', '', dec.title));
      const detail = dec.isCustom && dec.keywords ? `Keywords: ${dec.keywords}` : dec.missingQuestion;
      info.appendChild(el('div', 'rule-manage-meta', detail));

      main.appendChild(cb);
      main.appendChild(info);
      row.appendChild(main);

      if (dec.isCustom) {
        const del = el('button', 'btn btn-ghost btn-sm', 'Delete');
        del.type = 'button';
        del.addEventListener('click', () => {
          state.rulesConfig.requiredDecisions.splice(idx, 1);
          saveRulesAndRefresh();
        });
        row.appendChild(del);
      }

      dFrag.appendChild(row);
    });
    els.rulesDecisionsList.replaceChildren(dFrag);
  }

  // --- Device-Only History Dialog ---
  function renderHistoryList() {
    if (state.history.length === 0) {
      els.historyList.replaceChildren(
        el('p', 'empty-state', 'No saved briefs yet. Click “Save to Device” after reviewing a request.')
      );
      return;
    }

    const frag = document.createDocumentFragment();
    state.history.forEach((entry, idx) => {
      const row = el('div', 'history-row');
      const info = el('div');
      info.appendChild(el('strong', '', entry.title));
      info.appendChild(el('div', 'rule-manage-meta', `Saved ${entry.savedAt} · ${entry.summaryCounts}`));
      row.appendChild(info);

      const actions = el('div', 'history-actions');
      const loadBtn = el('button', 'btn btn-secondary btn-sm', 'Load');
      loadBtn.type = 'button';
      loadBtn.addEventListener('click', () => {
        els.requestInput.value = entry.rawText;
        runAnalysis(false);
        if (Array.isArray(entry.editableBrief)) {
          state.editableBrief = entry.editableBrief.map((item) => ({ ...item }));
        }
        if (Array.isArray(entry.editableDeliverables)) {
          state.editableDeliverables = entry.editableDeliverables.map((item) => ({ ...item }));
        }
        if (Array.isArray(entry.editableQuestionsFirst)) {
          state.editableQuestionsFirst = entry.editableQuestionsFirst.map((item) => ({ ...item }));
        }
        if (Array.isArray(entry.editableQuestionsNext)) {
          state.editableQuestionsNext = entry.editableQuestionsNext.map((item) => ({ ...item }));
        }
        state.customMessageEdited = Boolean(entry.customMessageEdited);
        renderEditableBrief();
        renderDeliverables();
        renderQuestions();
        if (entry.customMessageEdited && typeof entry.questionsMessage === 'string') {
          els.questionsCopySource.value = entry.questionsMessage;
          syncCopySources();
        }
        els.historyDialog.close();
        announceStatus(`Loaded saved brief: ${entry.title}`);
      });

      const delBtn = el('button', 'btn btn-ghost btn-sm', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        state.history.splice(idx, 1);
        writeStorage(HISTORY_STORAGE_KEY, state.history);
        updateHeaderCounts();
        renderHistoryList();
      });

      actions.appendChild(loadBtn);
      actions.appendChild(delBtn);
      row.appendChild(actions);
      frag.appendChild(row);
    });
    els.historyList.replaceChildren(frag);
  }

  function saveCurrentToHistory() {
    const raw = els.requestInput.value.trim();
    if (!raw || !state.analysis || state.analysis.isEmpty) {
      announceStatus('Paste a request first before saving.');
      return;
    }
    const snippet = raw.replace(/\s+/g, ' ').slice(0, 56) + (raw.length > 56 ? '…' : '');
    const c = state.analysis.counts;
    const entry = {
      id: `hist-${Date.now()}`,
      title: snippet,
      savedAt: new Date().toLocaleString(),
      summaryCounts: `${c.confirmed} confirmed, ${c.unclear} unclear, ${c.missing} missing`,
      rawText: els.requestInput.value,
      editableBrief: state.editableBrief.map((item) => ({ ...item })),
      editableDeliverables: state.editableDeliverables.map((item) => ({ ...item })),
      editableQuestionsFirst: state.editableQuestionsFirst.map((item) => ({ ...item })),
      editableQuestionsNext: state.editableQuestionsNext.map((item) => ({ ...item })),
      customMessageEdited: state.customMessageEdited,
      questionsMessage: els.questionsCopySource.value,
    };
    state.history.unshift(entry);
    if (state.history.length > 25) state.history.pop();
    writeStorage(HISTORY_STORAGE_KEY, state.history);
    updateHeaderCounts();
    announceStatus('Brief saved locally on this device.');
  }

  // --- Event Listeners ---
  els.themeToggleBtn.addEventListener('click', toggleTheme);

  els.requestInput.addEventListener('input', () => {
    runAnalysis(false);
  });

  els.analyzeBtn.addEventListener('click', () => {
    runAnalysis(true);
  });

  els.saveHistoryBtn.addEventListener('click', saveCurrentToHistory);

  els.clearBtn.addEventListener('click', () => {
    els.requestInput.value = '';
    runAnalysis(false);
    els.requestInput.focus();
    announceStatus('Request cleared.');
  });

  els.filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'all';
      els.filterButtons.forEach((other) => {
        const active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderAudit(state.analysis);
    });
  });

  els.addDeliverableBtn.addEventListener('click', () => {
    const val = els.newDeliverableInput.value.trim();
    if (!val) return;
    state.editableDeliverables.push({
      id: `manual-${Date.now()}`,
      text: val,
      source: 'Added manually',
      checked: true,
    });
    els.newDeliverableInput.value = '';
    renderDeliverables();
  });

  els.newDeliverableInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      els.addDeliverableBtn.click();
    }
  });

  els.addQuestionBtn.addEventListener('click', () => {
    const val = els.newQuestionInput.value.trim();
    if (!val) return;
    const tier = els.newQuestionTier.value;
    const item = { id: `q-custom-${Date.now()}`, text: val, tag: 'Added manually', enabled: true };
    if (tier === 'first') state.editableQuestionsFirst.push(item);
    else state.editableQuestionsNext.push(item);
    els.newQuestionInput.value = '';
    state.customMessageEdited = false;
    renderQuestions();
  });

  els.newQuestionInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      els.addQuestionBtn.click();
    }
  });

  els.questionsCopySource.addEventListener('input', () => {
    state.customMessageEdited = true;
    syncCopySources();
  });

  els.downloadMdBtn.addEventListener('click', () => {
    downloadFile('briefready-brief.md', buildMarkdownDocument(), 'text/markdown;charset=utf-8');
  });

  els.downloadTxtBtn.addEventListener('click', () => {
    downloadFile('briefready-brief.txt', els.allExportPreview.value, 'text/plain;charset=utf-8');
  });

  els.printBtn.addEventListener('click', () => {
    window.print();
  });

  // Rules Dialog
  els.openRulesBtn.addEventListener('click', () => {
    renderRulesDialogLists();
    els.rulesDialog.showModal();
  });

  els.closeRulesBtn.addEventListener('click', () => els.rulesDialog.close());
  els.doneRulesBtn.addEventListener('click', () => els.rulesDialog.close());

  els.resetRulesBtn.addEventListener('click', () => {
    state.rulesConfig = cloneDefaults();
    saveRulesAndRefresh();
    announceStatus('Rules reset to defaults.');
  });

  els.addVagueForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const term = document.getElementById('custom-vague-term').value.trim();
    const reason = document.getElementById('custom-vague-reason').value.trim();
    const question = document.getElementById('custom-vague-question').value.trim();
    const priority = document.getElementById('custom-vague-priority').value;
    if (!term || !reason || !question) return;

    state.rulesConfig.vagueTerms.unshift({
      id: `custom-vague-${Date.now()}`,
      term,
      category: 'Custom',
      reason,
      question,
      priority,
      enabled: true,
      isCustom: true,
    });
    els.addVagueForm.reset();
    saveRulesAndRefresh();
  });

  els.addDecisionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('custom-decision-title').value.trim();
    const keywords = document.getElementById('custom-decision-keywords').value.trim();
    const question = document.getElementById('custom-decision-question').value.trim();
    if (!title || !keywords || !question) return;

    state.rulesConfig.requiredDecisions.push({
      id: `custom-dec-${Date.now()}`,
      title,
      briefLabel: title,
      keywords,
      priority: 'next',
      enabled: true,
      isCustom: true,
      missingReason: `${title} was not mentioned in the request.`,
      missingQuestion: question,
    });
    els.addDecisionForm.reset();
    saveRulesAndRefresh();
  });

  // History Dialog
  els.openHistoryBtn.addEventListener('click', () => {
    renderHistoryList();
    els.historyDialog.showModal();
  });

  els.closeHistoryBtn.addEventListener('click', () => els.historyDialog.close());
  els.doneHistoryBtn.addEventListener('click', () => els.historyDialog.close());
  els.clearHistoryBtn.addEventListener('click', () => {
    state.history = [];
    writeStorage(HISTORY_STORAGE_KEY, []);
    updateHeaderCounts();
    renderHistoryList();
    announceStatus('Device history cleared.');
  });

  // Initialize
  renderSamples();
  syncThemeAriaLabel();
  updateHeaderCounts();
  runAnalysis(false);
})();
