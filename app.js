(() => {
  const DATA = window.ODAP_DATA;
  if (!DATA) {
    document.getElementById('cardsContainer').innerHTML =
      '<div class="empty-state">데이터를 불러오지 못했습니다.</div>';
    return;
  }

  const STORAGE_KEY = 'final_odap_note_state_v1';
  const PAGE_SIZE = 30;

  const state = {
    subject: 'all',
    status: 'all',      // all | wrong | checked | both | unreviewed
    imp: 'all',         // all | 1 | 2 | 3 | 0
    onlyHighlighted: false,
    sourceBook: 'all',
    search: '',
    sort: 'default',
    pageLimit: PAGE_SIZE,
    allQuestionsOpen: true,
    allAnswersOpen: true,
    showHanjaRead: true,
    lockedHlColor: null,
    selectedCardId: null,
    theme: 'light',
    // Persisted
    importance: {},     // cid -> 1|2|3
    reviewed: {},       // qid -> true
    highlights: {},     // cardId -> [ { text, color } ]
  };

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.importance) state.importance = saved.importance;
      if (saved.reviewed) state.reviewed = saved.reviewed;
      if (saved.highlights) state.highlights = saved.highlights;
      if (saved.theme) state.theme = saved.theme;
    } catch (_) {}
  }

  function savePersisted() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        importance: state.importance,
        reviewed: state.reviewed,
        highlights: state.highlights,
        theme: state.theme,
      }));
    } catch (_) {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyHighlightsToHtml(htmlStr, cardId) {
    const list = state.highlights[cardId];
    if (!list || !list.length) return htmlStr;
    let out = htmlStr;
    for (const h of list) {
      if (!h.text || h.text.length < 2) continue;
      const escapedTarget = esc(h.text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(${escapedTarget})`, 'g');
      out = out.replace(re, `<mark class="user-hl" data-color="${h.color}" data-card="${cardId}" data-text="${esc(h.text)}">$1</mark>`);
    }
    return out;
  }

  function getCardQuestions(card) {
    return (card.questionIds || [])
      .map(id => DATA.questions[String(id)])
      .filter(Boolean);
  }

  function matchesStatus(q) {
    if (state.status === 'all') return true;
    if (state.status === 'wrong') return q.isWrong;
    if (state.status === 'checked') return q.isChecked;
    if (state.status === 'both') return q.isWrong && q.isChecked;
    if (state.status === 'unreviewed') return !state.reviewed[String(q.qid)];
    return true;
  }

  function matchesSearch(card, qs) {
    const q = state.search.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      card.subject, card.category, card.title, card.sourceBook,
      card.summary, ...(card.keyPoints || []), ...(card.supplementPoints || []), card.mnemonics || '',
      ...qs.flatMap(x => [x.stem, ...(x.options || []), x.answer, x.explanation || ''])
    ].join(' ').toLowerCase();
    return q.split(/\s+/).every(tok => hay.includes(tok));
  }

  function getFilteredCards() {
    const res = [];
    for (const card of DATA.concepts) {
      if (state.subject !== 'all' && card.subject !== state.subject) continue;
      if (state.sourceBook !== 'all' && card.sourceBook !== state.sourceBook) continue;

      const impVal = state.importance[card.id] || 0;
      if (state.imp !== 'all' && String(impVal) !== String(state.imp)) continue;

      if (state.onlyHighlighted && !(state.highlights[card.id] && state.highlights[card.id].length)) continue;

      const allQs = getCardQuestions(card);
      const filteredQs = allQs.filter(matchesStatus);
      if (!filteredQs.length) continue;

      if (!matchesSearch(card, filteredQs)) continue;

      res.push({
        card,
        questions: filteredQs,
        wrongCount: filteredQs.filter(x => x.isWrong).length,
      });
    }

    if (state.sort === 'wrong-desc') {
      res.sort((a, b) => b.wrongCount - a.wrongCount || b.questions.length - a.questions.length);
    } else if (state.sort === 'q-desc') {
      res.sort((a, b) => b.questions.length - a.questions.length);
    } else if (state.sort === 'imp-asc') {
      res.sort((a, b) => (state.importance[a.card.id] || 9) - (state.importance[b.card.id] || 9));
    }
    return res;
  }

  function updateSidebarStats() {
    const allQs = Object.values(DATA.questions);
    const totalQ = allQs.length;
    const totalC = DATA.concepts.length;
    const wrongQ = allQs.filter(q => q.isWrong).length;
    const checkedQ = allQs.filter(q => q.isChecked).length;
    const bothQ = allQs.filter(q => q.isWrong && q.isChecked).length;
    const reviewedQ = allQs.filter(q => state.reviewed[String(q.qid)]).length;
    const pct = totalQ ? Math.round((reviewedQ / totalQ) * 100) : 0;

    document.getElementById('totalStatsSub').textContent =
      `${DATA.subjects.length}과목 · ${totalC}개념 · ${totalQ}문항`;
    document.getElementById('reviewProgressText').textContent =
      `${reviewedQ} / ${totalQ} (${pct}%)`;
    document.getElementById('reviewProgressFill').style.width = `${pct}%`;

    document.getElementById('cntStatusAll').textContent = totalQ;
    document.getElementById('cntStatusWrong').textContent = wrongQ;
    document.getElementById('cntStatusChecked').textContent = checkedQ;
    document.getElementById('cntStatusBoth').textContent = bothQ;
    document.getElementById('cntStatusUnreviewed').textContent = totalQ - reviewedQ;

    let c1 = 0, c2 = 0, c3 = 0, c0 = 0;
    for (const c of DATA.concepts) {
      const v = state.importance[c.id] || 0;
      if (v === 1) c1++;
      else if (v === 2) c2++;
      else if (v === 3) c3++;
      else c0++;
    }
    document.getElementById('cntImpAll').textContent = totalC;
    document.getElementById('cntImp1').textContent = c1;
    document.getElementById('cntImp2').textContent = c2;
    document.getElementById('cntImp3').textContent = c3;
    document.getElementById('cntImp0').textContent = c0;
  }

  function renderSubjectNav() {
    const nav = document.getElementById('subjectNav');
    const totalQ = Object.keys(DATA.questions).length;
    const totalWrong = Object.values(DATA.questions).filter(q => q.isWrong).length;

    let html = `
      <button class="subj-btn ${state.subject === 'all' ? 'active' : ''}" data-subj="all">
        <span>전체 과목</span>
        <span class="subj-counts">
          <span class="subj-wrong-dot">오답 ${totalWrong}</span>
          <span class="subj-badge">${totalQ}</span>
        </span>
      </button>`;

    for (const s of DATA.subjects) {
      html += `
        <button class="subj-btn ${state.subject === s.name ? 'active' : ''}" data-subj="${esc(s.name)}">
          <span>${esc(s.name)}</span>
          <span class="subj-counts">
            <span class="subj-wrong-dot">오답 ${s.wrongCount}</span>
            <span class="subj-badge">${s.questionCount}</span>
          </span>
        </button>`;
    }
    nav.innerHTML = html;
  }

  function populateSourceBooks() {
    const sel = document.getElementById('sourceBookFilter');
    const counts = {};
    for (const c of DATA.concepts) {
      counts[c.sourceBook] = (counts[c.sourceBook] || 0) + 1;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    sel.innerHTML = `<option value="all">모든 개념서 (${DATA.concepts.length}개)</option>` +
      sorted.map(([name, cnt]) => `<option value="${esc(name)}">${esc(name)} (${cnt})</option>`).join('');
  }

  function getAnswerNum(ansStr) {
    const m = String(ansStr || '').match(/^([①②③④⑤])/);
    return m ? m[1] : null;
  }

  function renderQuestionHtml(q, cardId) {
    const isRev = !!state.reviewed[String(q.qid)];
    const ansNum = getAnswerNum(q.answer);
    const ansVisible = state.allAnswersOpen;

    const optsHtml = (q.options || []).map(opt => {
      const optNum = getAnswerNum(opt);
      const isMyWrong = q.isWrong && q.myChoice && optNum === q.myChoice && optNum !== ansNum;
      const isAns = optNum && ansNum && optNum === ansNum;
      const cls = [
        'q-opt',
        isMyWrong ? 'is-my-wrong' : '',
        (ansVisible && isAns) ? 'is-answer-shown' : '',
      ].filter(Boolean).join(' ');
      const suffix = isMyWrong ? '  ◀ 내 선택(오답)' : (ansVisible && isAns ? '  ✓ 정답' : '');
      return `<div class="${cls}" data-is-ans="${isAns ? '1' : '0'}">${esc(opt)}${suffix ? ` <span>${suffix}</span>` : ''}</div>`;
    }).join('');

    const badges = [];
    if (q.isWrong) {
      badges.push(`<span class="q-tag-wrong">❌ 오답${q.myChoice ? ` (내 선택: ${q.myChoice})` : ''}</span>`);
    } else {
      badges.push(`<span class="q-tag-correct">✅ 정답</span>`);
    }
    if (q.isChecked) badges.push(`<span class="q-tag-check">⚑ 체크</span>`);
    if (q.count > 1) badges.push(`<span class="q-tag-dup">🔁 ${q.count}회 중복</span>`);

    const expHtml = applyHighlightsToHtml(esc(q.explanation || '해설 준비 중'), cardId);

    return `
      <div class="q-item ${isRev ? 'reviewed' : ''}" data-qid="${q.qid}">
        <div class="q-top-bar">
          <div class="q-badges">
            <span class="q-num">Q${q.qid}</span>
            ${badges.join('')}
          </div>
          <label class="review-chk-label">
            <input type="checkbox" class="review-chk" data-qid="${q.qid}" ${isRev ? 'checked' : ''} />
            <span>복습 완료</span>
          </label>
        </div>
        <div class="q-stem">${applyHighlightsToHtml(esc(q.stem), cardId)}</div>
        <div class="q-options">${optsHtml}</div>
        <button class="q-answer-toggle" data-qid="${q.qid}">${ansVisible ? '정답·해설 접기' : '정답·해설 보기'}</button>
        <div class="q-explanation-box ${ansVisible ? '' : 'hidden'}">
          <div class="q-ans-line">정답: ${esc(q.answer)}</div>
          <div class="q-exp-text">${expHtml}</div>
        </div>
      </div>
    `;
  }

  function renderCardHtml(entry) {
    const { card, questions } = entry;
    const imp = state.importance[card.id] || 0;
    const impCls = imp ? `imp-level-${imp}` : '';
    const selCls = state.selectedCardId === card.id ? 'selected' : '';
    const qOpen = state.allQuestionsOpen;

    const kpsHtml = (card.keyPoints || []).map(kp =>
      `<li>${applyHighlightsToHtml(esc(kp), card.id)}</li>`
    ).join('');

    const suppHtml = (card.supplementPoints && card.supplementPoints.length)
      ? `<div class="supplement-box">
          <div class="supplement-title">⚡ 오답 문항 핵심 보충 포인트</div>
          <ul>${card.supplementPoints.map(s => `<li>${applyHighlightsToHtml(esc(s), card.id)}</li>`).join('')}</ul>
        </div>`
      : '';

    const mnemHtml = card.mnemonics
      ? `<div class="mnemonic-box"><strong>💡 암기팁:</strong> ${applyHighlightsToHtml(esc(card.mnemonics), card.id)}</div>`
      : '';

    return `
      <article class="concept-card ${impCls} ${selCls}" data-card-id="${card.id}">
        <div class="card-header">
          <div>
            <div class="card-meta-row">
              <span class="badge badge-subj">${esc(card.subject)}</span>
              <span class="badge badge-source">📘 ${esc(card.sourceBook)}</span>
              ${card.category && card.category !== card.subject ? `<span class="badge badge-cat">${esc(card.category)}</span>` : ''}
              <span class="badge badge-qcnt">연결 문제 ${questions.length}개</span>
            </div>
            <h3 class="card-title">${applyHighlightsToHtml(esc(card.title), card.id)}</h3>
          </div>
          <div class="imp-btn-group" title="중요도 설정 (클릭 또는 카드 선택 후 1·2·3)">
            <button class="card-imp-btn ${imp === 1 ? 'active' : ''}" data-card-id="${card.id}" data-imp="1">1</button>
            <button class="card-imp-btn ${imp === 2 ? 'active' : ''}" data-card-id="${card.id}" data-imp="2">2</button>
            <button class="card-imp-btn ${imp === 3 ? 'active' : ''}" data-card-id="${card.id}" data-imp="3">3</button>
          </div>
        </div>

        <div class="concept-body">
          ${card.summary ? `<p class="concept-summary">${applyHighlightsToHtml(esc(card.summary), card.id)}</p>` : ''}
          ${kpsHtml ? `<ul class="concept-points">${kpsHtml}</ul>` : ''}
          ${suppHtml}
          ${mnemHtml}
        </div>

        <div class="questions-section">
          <button class="questions-toggle-bar" data-card-id="${card.id}">
            <span>📝 연결 오답·체크 문제 (${questions.length}문항)</span>
            <span class="q-chevron">${qOpen ? '▲ 접기' : '▼ 펼치기'}</span>
          </button>
          <div class="questions-list ${qOpen ? '' : 'hidden'}">
            ${questions.map(q => renderQuestionHtml(q, card.id)).join('')}
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    const filtered = getFilteredCards();
    const totalQShown = filtered.reduce((acc, e) => acc + e.questions.length, 0);

    document.getElementById('currentSubjectTitle').textContent =
      state.subject === 'all' ? '전과목 최종 오답노트' : `${state.subject} 오답노트`;
    document.getElementById('currentFilterSummary').textContent =
      `표시 중: 개념 ${filtered.length}개 · 연결 문항 ${totalQShown}개`;

    const container = document.getElementById('cardsContainer');
    const pagBar = document.getElementById('paginationBar');

    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state">조건에 해당하는 개념/문항이 없습니다. 필터를 초기화해 보세요.</div>';
      pagBar.classList.add('hidden');
      return;
    }

    const slice = filtered.slice(0, state.pageLimit);
    container.innerHTML = slice.map(renderCardHtml).join('');
    applyHanjaReadingsToElement(container);

    if (filtered.length > state.pageLimit) {
      pagBar.classList.remove('hidden');
      document.getElementById('loadMoreBtn').textContent =
        `더 보기 (${slice.length} / ${filtered.length} 개념)`;
    } else {
      pagBar.classList.add('hidden');
    }
  }

  function applyHanjaReadingsToElement(el) {
    const dict = window.HANJA_READINGS;
    if (!el || !dict) return;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/.test(node.nodeValue)) {
          return NodeFilter.FILTER_REJECT;
        }
        const p = node.parentElement;
        if (!p || p.closest('textarea, input, script, style, svg, .hanja-read')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const textNodes = [];
    let n;
    while ((n = walker.nextNode())) textNodes.push(n);

    const re = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]+/g;
    for (const node of textNodes) {
      const val = node.nodeValue;
      re.lastIndex = 0;
      let match;
      let lastIdx = 0;
      let changed = false;
      const frag = document.createDocumentFragment();
      const parent = node.parentNode;
      const prevSibText = node.previousSibling ? (node.previousSibling.textContent || '') : '';
      const nextSibText = node.nextSibling ? (node.nextSibling.textContent || '') : '';

      while ((match = re.exec(val)) !== null) {
        const word = match[0];
        const start = match.index;
        const end = start + word.length;
        const beforeTxt = start === 0 ? prevSibText : val.slice(0, start);
        const afterTxt = end === val.length ? nextSibText : val.slice(end);

        const alreadyAfter = /^\s*\(\s*[가-힣]/.test(afterTxt);
        const alreadyBefore = /[가-힣][·\s]*\(\s*$/.test(beforeTxt) && /^\s*\)/.test(afterTxt);
        const reading = (!alreadyAfter && !alreadyBefore) ? dict[word] : null;
        if (reading) {
          changed = true;
          frag.appendChild(document.createTextNode(val.slice(lastIdx, end)));
          const span = document.createElement('span');
          span.className = 'hanja-read';
          span.setAttribute('data-read', `(${reading})`);
          span.setAttribute('aria-hidden', 'true');
          frag.appendChild(span);
          lastIdx = end;
        }
      }
      if (changed) {
        if (lastIdx < val.length) frag.appendChild(document.createTextNode(val.slice(lastIdx)));
        if (parent) parent.replaceChild(frag, node);
      }
    }
  }

  // Highlighter logic
  let pendingSelection = null; // { cardId, text }
  const popover = document.getElementById('hlPopover');
  const eraseBtn = document.getElementById('hlPopEraseBtn');

  function addHighlight(cardId, text, color) {
    const clean = text.trim();
    if (clean.length < 2) return;
    if (!state.highlights[cardId]) state.highlights[cardId] = [];
    const existing = state.highlights[cardId].find(h => h.text === clean);
    if (existing) existing.color = color;
    else state.highlights[cardId].push({ text: clean, color });
    savePersisted();
    render();
    updateSidebarStats();
  }

  function removeHighlight(cardId, text) {
    if (!state.highlights[cardId]) return;
    state.highlights[cardId] = state.highlights[cardId].filter(h => h.text !== text);
    if (!state.highlights[cardId].length) delete state.highlights[cardId];
    savePersisted();
    render();
    updateSidebarStats();
  }

  function hidePopover() {
    popover.classList.add('hidden');
    pendingSelection = null;
  }

  document.addEventListener('mouseup', (e) => {
    if (e.target.closest('#hlPopover')) return;
    const mark = e.target.closest('mark.user-hl');
    if (mark && !window.getSelection().toString().trim()) {
      pendingSelection = { cardId: mark.dataset.card, text: mark.dataset.text, isExisting: true };
      eraseBtn.classList.remove('hidden');
      popover.style.left = `${Math.min(window.innerWidth - 180, Math.max(10, e.clientX - 70))}px`;
      popover.style.top = `${Math.max(10, e.clientY - 46)}px`;
      popover.classList.remove('hidden');
      return;
    }

    const sel = window.getSelection();
    const txt = sel ? sel.toString().trim() : '';
    if (!txt || txt.length < 2 || txt.length > 200) {
      hidePopover();
      return;
    }
    const cardEl = sel.anchorNode && sel.anchorNode.parentElement
      ? sel.anchorNode.parentElement.closest('.concept-card')
      : null;
    if (!cardEl) {
      hidePopover();
      return;
    }
    const cardId = cardEl.dataset.cardId;
    if (state.lockedHlColor) {
      addHighlight(cardId, txt, state.lockedHlColor);
      sel.removeAllRanges();
      hidePopover();
      return;
    }
    pendingSelection = { cardId, text: txt, isExisting: false };
    eraseBtn.classList.add('hidden');
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    popover.style.left = `${Math.min(window.innerWidth - 180, Math.max(10, rect.left + rect.width / 2 - 70))}px`;
    popover.style.top = `${Math.max(10, rect.top - 46)}px`;
    popover.classList.remove('hidden');
  });

  popover.addEventListener('click', (e) => {
    const btn = e.target.closest('.hl-pop-btn');
    if (btn && pendingSelection) {
      addHighlight(pendingSelection.cardId, pendingSelection.text, btn.dataset.color);
      window.getSelection().removeAllRanges();
      hidePopover();
      return;
    }
    if (e.target.id === 'hlPopEraseBtn' && pendingSelection) {
      removeHighlight(pendingSelection.cardId, pendingSelection.text);
      hidePopover();
    }
  });

  // Event Listeners
  function bindEvents() {
    // Subject nav
    document.getElementById('subjectNav').addEventListener('click', (e) => {
      const btn = e.target.closest('.subj-btn');
      if (!btn) return;
      state.subject = btn.dataset.subj;
      state.pageLimit = PAGE_SIZE;
      renderSubjectNav();
      render();
      closeMobileSidebar();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Status filter
    document.getElementById('statusFilterGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-pill');
      if (!btn) return;
      state.status = btn.dataset.status;
      state.pageLimit = PAGE_SIZE;
      document.querySelectorAll('#statusFilterGroup .filter-pill').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });

    // Imp filter
    document.getElementById('impFilterGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('.imp-pill');
      if (!btn) return;
      state.imp = btn.dataset.imp;
      state.pageLimit = PAGE_SIZE;
      document.querySelectorAll('#impFilterGroup .imp-pill').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });

    document.getElementById('onlyHighlightedChk').addEventListener('change', (e) => {
      state.onlyHighlighted = e.target.checked;
      state.pageLimit = PAGE_SIZE;
      render();
    });

    document.getElementById('sourceBookFilter').addEventListener('change', (e) => {
      state.sourceBook = e.target.value;
      state.pageLimit = PAGE_SIZE;
      render();
    });

    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.sort = e.target.value;
      render();
    });

    // Search
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    let searchTimer = null;
    searchInput.addEventListener('input', () => {
      clearSearchBtn.classList.toggle('hidden', !searchInput.value);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = searchInput.value;
        state.pageLimit = PAGE_SIZE;
        render();
      }, 150);
    });
    clearSearchBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearSearchBtn.classList.add('hidden');
      state.search = '';
      render();
    });

    // Highlighter lock swatches
    document.querySelectorAll('.hl-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.color;
        if (state.lockedHlColor === col) {
          state.lockedHlColor = null;
          btn.classList.remove('active');
          document.getElementById('hlModeHint').textContent = '드래그+1~4';
        } else {
          state.lockedHlColor = col;
          document.querySelectorAll('.hl-swatch').forEach(b => b.classList.toggle('active', b === btn));
          document.getElementById('hlModeHint').textContent = '연속 칠하기 ON';
        }
      });
    });

    // Global toggles
    document.getElementById('toggleHanjaBtn').addEventListener('click', (e) => {
      state.showHanjaRead = !state.showHanjaRead;
      document.body.classList.toggle('hide-hanja-read', !state.showHanjaRead);
      e.target.textContent = state.showHanjaRead ? '한자음 ON' : '한자음 OFF';
    });

    document.getElementById('toggleAllQuestionsBtn').addEventListener('click', (e) => {
      state.allQuestionsOpen = !state.allQuestionsOpen;
      e.target.textContent = state.allQuestionsOpen ? '문제 접기' : '문제 펼치기';
      render();
    });

    document.getElementById('toggleAllAnswersBtn').addEventListener('click', (e) => {
      state.allAnswersOpen = !state.allAnswersOpen;
      e.target.textContent = state.allAnswersOpen ? '해설 숨김' : '해설 펼침';
      render();
    });

    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      savePersisted();
    });

    document.getElementById('loadMoreBtn').addEventListener('click', () => {
      state.pageLimit += PAGE_SIZE;
      render();
    });

    // Card interactions (delegated)
    document.getElementById('cardsContainer').addEventListener('click', (e) => {
      const impBtn = e.target.closest('.card-imp-btn');
      if (impBtn) {
        const cid = impBtn.dataset.cardId;
        const val = Number(impBtn.dataset.imp);
        if (state.importance[cid] === val) delete state.importance[cid];
        else state.importance[cid] = val;
        savePersisted();
        updateSidebarStats();
        render();
        return;
      }

      const qToggle = e.target.closest('.questions-toggle-bar');
      if (qToggle) {
        const list = qToggle.nextElementSibling;
        const chev = qToggle.querySelector('.q-chevron');
        const isHidden = list.classList.toggle('hidden');
        chev.textContent = isHidden ? '▼ 펼치기' : '▲ 접기';
        return;
      }

      const ansToggle = e.target.closest('.q-answer-toggle');
      if (ansToggle) {
        const qItem = ansToggle.closest('.q-item');
        const box = qItem.querySelector('.q-explanation-box');
        const hidden = box.classList.toggle('hidden');
        ansToggle.textContent = hidden ? '정답·해설 보기' : '정답·해설 접기';
        qItem.querySelectorAll('.q-opt[data-is-ans="1"]').forEach(opt => {
          opt.classList.toggle('is-answer-shown', !hidden);
        });
        return;
      }

      const cardEl = e.target.closest('.concept-card');
      if (cardEl) {
        state.selectedCardId = cardEl.dataset.cardId;
        document.querySelectorAll('.concept-card.selected').forEach(el => el.classList.remove('selected'));
        cardEl.classList.add('selected');
      }
    });

    document.getElementById('cardsContainer').addEventListener('change', (e) => {
      if (e.target.classList.contains('review-chk')) {
        const qid = String(e.target.dataset.qid);
        if (e.target.checked) state.reviewed[qid] = true;
        else delete state.reviewed[qid];
        savePersisted();
        updateSidebarStats();
        const item = e.target.closest('.q-item');
        if (item) item.classList.toggle('reviewed', e.target.checked);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea, select')) return;
      const colorMap = { '1': 'yellow', '2': 'pink', '3': 'green', '4': 'blue' };
      if (pendingSelection && colorMap[e.key]) {
        e.preventDefault();
        addHighlight(pendingSelection.cardId, pendingSelection.text, colorMap[e.key]);
        window.getSelection().removeAllRanges();
        hidePopover();
        return;
      }
      if (state.selectedCardId && ['0', '1', '2', '3'].includes(e.key)) {
        const v = Number(e.key);
        if (v === 0) delete state.importance[state.selectedCardId];
        else state.importance[state.selectedCardId] = v;
        savePersisted();
        updateSidebarStats();
        render();
      }
    });

    // Backup export/import
    document.getElementById('exportBackupBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({
        importance: state.importance,
        reviewed: state.reviewed,
        highlights: state.highlights,
        exportedAt: new Date().toISOString(),
      }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `final-odap-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('백업 JSON을 저장했습니다.');
    });

    document.getElementById('importBackupBtn').addEventListener('click', () => {
      document.getElementById('importFileInput').click();
    });

    document.getElementById('importFileInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed.importance) state.importance = parsed.importance;
          if (parsed.reviewed) state.reviewed = parsed.reviewed;
          if (parsed.highlights) state.highlights = parsed.highlights;
          savePersisted();
          updateSidebarStats();
          render();
          showToast('백업을 성공적으로 불러왔습니다.');
        } catch (_) {
          showToast('올바른 백업 파일이 아닙니다.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Mobile sidebar
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    function openMobileSidebar() { sidebar.classList.add('open'); backdrop.classList.remove('hidden'); }
    function closeMobileSidebar() { sidebar.classList.remove('open'); backdrop.classList.add('hidden'); }
    document.getElementById('openSidebarBtn').addEventListener('click', openMobileSidebar);
    document.getElementById('closeSidebarBtn').addEventListener('click', closeMobileSidebar);
    backdrop.addEventListener('click', closeMobileSidebar);
  }

  loadPersisted();
  applyTheme();
  populateSourceBooks();
  renderSubjectNav();
  updateSidebarStats();
  bindEvents();
  render();
})();
