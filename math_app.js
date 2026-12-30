/* =========================================================
   수학 10개년 기출 학습지 제작 · 풀이 스튜디오 (math_app.js)
   - 필터 · 문항 검색 · 장바구니 구성
   - 2단 A4 학습지 생성 (3단 헤더 편집, 테마, 학생용/교사용 인쇄, HTML 저장)
   - 스크롤 연동 필기 캔버스 (Apple Pencil + 손가락 모드 ON/OFF)
   - 정답 확인 및 해설서 캡쳐 이미지 표시
   - 저장된 학습지 (localStorage)
   ========================================================= */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    CART: 'math10_cart_v1',
    SAVED_SETS: 'math10_saved_sets_v1',
    INK_PREFIX: 'math10_ink_v1_',
    SOLVER_ANS: 'math10_solver_ans_v1',
    WS_META: 'math10_ws_meta_v1',
    USAGE_CNT: 'math10_usage_count_v1',
    Q_GAPS: 'math10_q_gaps_v1',
    Q_BREAKS: 'math10_q_breaks_v1',
    WS_SCALE: 'math10_ws_scale_v1',
  };

  const CIRCLED = ['①', '②', '③', '④', '⑤'];
  const PAGE_SIZE = 40;

  const state = {
    all: [],
    filtered: [],
    page: 1,
    cartIds: [],
    cartMap: new Map(),
    byId: new Map(),
    activeTab: 'builder',
    solverIdx: 0,
    solverAnswers: {},
    solverExpOpen: {},
    // ink
    fingerDraw: false,
    penColor: '#22201B',
    penWidth: 2.2,
    isHighlighter: false,
    isEraser: false,
    activeInk: {}, // { left: strokes[], right: strokes[] }
    usageCounts: {}, // { [id]: number }
    qGaps: {}, // { [id]: number (mm) }
    qBreaks: {}, // { [id]: 1 } — force question to start at next column
    wsScale: 100, // 65..115 (%)
    ordPanelOpen: false,
  };

  // ==================== HELPERS ====================
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      toast('저장 공간이 부족해 일부 데이터가 저장되지 않았습니다.');
    }
  }

  function getItemId(it) {
    if (it.id) return it.id;
    const base = (it.html_rel || '').split('/').pop().replace('.html', '');
    return `${it.grade}_${it.year}_${base}_${String(it.qnum).padStart(2, '0')}`;
  }

  function getExpImgs(it) {
    return Array.isArray(it.exp_img_rels) ? it.exp_img_rels : [];
  }

  function accNum(it) {
    if (it.accuracy === '' || it.accuracy == null) return null;
    const n = Number(it.accuracy);
    return Number.isFinite(n) ? n : null;
  }

  function accTagClass(a) {
    if (a == null) return '';
    if (a >= 75) return 'tag-acc-ok';
    if (a >= 45) return 'tag-acc-mid';
    return 'tag-acc-hard';
  }

  function shortTitle(t) {
    return String(t || '')
      .replace(/대학수학능력시험/g, '수능')
      .replace(/전국연합학력평가/g, '학평')
      .replace(/모의평가/g, '모평')
      .replace(/수학영역/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function todayStr() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  function getCartItems() {
    return state.cartIds.map((id) => state.byId.get(id)).filter(Boolean);
  }

  function getUsageCount(id) {
    return Number(state.usageCounts[id]) || 0;
  }

  function recordUsage(ids) {
    if (!Array.isArray(ids) || !ids.length) return;
    ids.forEach((id) => {
      state.usageCounts[id] = (Number(state.usageCounts[id]) || 0) + 1;
    });
    saveJson(STORAGE_KEYS.USAGE_CNT, state.usageCounts);
  }

  // ==================== DATA LOADING ====================
  async function loadDB(showMsg = false) {
    const tbody = $('q-tbody');
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:30px;">문항 데이터베이스를 불러오는 중...</td></tr>';
    try {
      const res = await fetch('questions_index.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.all = data.map((it) => {
        it.id = getItemId(it);
        return it;
      });
      state.byId.clear();
      state.all.forEach((it) => state.byId.set(it.id, it));

      // Restore cart, solver answers, usage counts & per-question gaps
      state.cartIds = loadJson(STORAGE_KEYS.CART, []).filter((id) => state.byId.has(id));
      state.solverAnswers = loadJson(STORAGE_KEYS.SOLVER_ANS, {});
      state.usageCounts = loadJson(STORAGE_KEYS.USAGE_CNT, {});
      state.qGaps = loadJson(STORAGE_KEYS.Q_GAPS, {});
      state.qBreaks = loadJson(STORAGE_KEYS.Q_BREAKS, {});
      const savedScale = Number(loadJson(STORAGE_KEYS.WS_SCALE, 100));
      state.wsScale = Number.isFinite(savedScale) && savedScale >= 65 && savedScale <= 115 ? savedScale : 100;
      if ($('ws-scale-val')) $('ws-scale-val').textContent = `${state.wsScale}%`;

      populateFilterOptions();
      applyFilters(true);
      updateCartUI();
      if (state.activeTab === 'worksheet') renderWorksheet();
      if (state.activeTab === 'solver') renderSolver();
      if (state.activeTab === 'saved') renderSavedSets();

      if (showMsg) toast(`${state.all.length.toLocaleString()}문항 새로 고침 완료`);
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:32px;color:#A6264E;">
        <b>questions_index.json</b>을 불러오지 못했습니다 (${esc(err.message)}).<br/>
        <span style="font-size:12.5px;color:#5A554A;"><b>앱_실행.bat</b> 또는 로컬 서버(<code>http://127.0.0.1:8090/app.html</code>)로 열어 주세요.</span>
      </td></tr>`;
    }
  }

  function populateFilterOptions() {
    const years = [...new Set(state.all.map((x) => x.year))].sort((a, b) => Number(b) - Number(a));
    const ySel = $('f-year');
    const prevY = ySel.value;
    ySel.innerHTML = '<option value="">전체 (2017~2026)</option>' + years.map((y) => `<option value="${esc(y)}">${esc(y)}년</option>`).join('');
    if (years.includes(prevY)) ySel.value = prevY;

    const domains = [...new Set(state.all.map((x) => x.domain).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    const dSel = $('f-domain');
    const prevD = dSel.value;
    dSel.innerHTML = '<option value="">전체 영역</option>' + domains.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    if (domains.includes(prevD)) dSel.value = prevD;
  }

  // ==================== FILTERING & TABLE ====================
  function applyFilters(resetPage = true) {
    const g = $('f-grade').value;
    const y = $('f-year').value;
    const dom = $('f-domain').value;
    const pts = $('f-pts').value;
    const accRange = $('f-acc').value;
    const sort = $('f-sort').value;
    const kw = $('f-kw').value.trim().toLowerCase();

    let minA = -1;
    let maxA = 101;
    if (accRange) {
      const parts = accRange.split('-').map(Number);
      minA = parts[0];
      maxA = parts[1];
    }

    const out = state.all.filter((it) => {
      if (g && it.grade !== g) return false;
      if (y && String(it.year) !== y) return false;
      if (dom && it.domain !== dom) return false;
      if (pts && String(it.points) !== pts) return false;
      if (accRange) {
        const a = accNum(it);
        if (a == null || a < minA || a > maxA) return false;
      }
      if (kw) {
        const hay = `${it.intent || ''} ${it.title || ''} ${it.domain || ''} ${it.grade} ${it.year} ${it.qnum}번`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    if (sort === 'acc_asc') {
      out.sort((a, b) => (accNum(a) ?? 999) - (accNum(b) ?? 999));
    } else if (sort === 'acc_desc') {
      out.sort((a, b) => (accNum(b) ?? -1) - (accNum(a) ?? -1));
    } else if (sort === 'pts_desc') {
      out.sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0) || Number(b.year) - Number(a.year));
    } else if (sort === 'used_asc') {
      out.sort((a, b) => getUsageCount(a.id) - getUsageCount(b.id) || Number(b.year) - Number(a.year));
    } else if (sort === 'used_desc') {
      out.sort((a, b) => getUsageCount(b.id) - getUsageCount(a.id) || Number(b.year) - Number(a.year));
    } else {
      out.sort((a, b) => Number(b.year) - Number(a.year) || a.grade.localeCompare(b.grade) || a.title.localeCompare(b.title) || a.qnum - b.qnum);
    }

    state.filtered = out;
    if (resetPage) state.page = 1;

    $('kpi-total-q').textContent = state.all.length.toLocaleString();
    $('kpi-filtered-q').textContent = out.length.toLocaleString();
    renderTable();
  }

  function renderTable() {
    const tbody = $('q-tbody');
    const total = state.filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * PAGE_SIZE;
    const slice = state.filtered.slice(start, start + PAGE_SIZE);
    const inCart = new Set(state.cartIds);

    if (!slice.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:30px;color:#8D8779;">조건에 맞는 문항이 없습니다.</td></tr>';
      $('page-info').textContent = '0건';
      $('btn-pg-prev').disabled = true;
      $('btn-pg-next').disabled = true;
      return;
    }

    tbody.innerHTML = slice
      .map((it) => {
        const checked = inCart.has(it.id);
        const a = accNum(it);
        const accHtml = a == null ? '<span class="tag">-</span>' : `<span class="tag ${accTagClass(a)}">${a.toFixed(1)}%</span>`;
        const ptsHtml = it.points ? `<span class="tag tag-pts">${esc(it.points)}점</span>` : '<span class="tag">-</span>';
        const domHtml = it.domain ? `<span class="tag tag-dom">${esc(it.domain)}</span>` : '<span class="tag">-</span>';
        const intentTxt = it.intent ? esc(it.intent) : '<span style="color:#8D8779;">-</span>';
        const usedCnt = getUsageCount(it.id);
        const usedBadge = usedCnt > 0 ? ` <span class="tag tag-used" title="학습지에 담긴 누적 횟수">${usedCnt}회</span>` : '';
        return `<tr class="${checked ? 'in-cart' : ''}" data-id="${esc(it.id)}">
          <td style="text-align:center;">
            <input type="checkbox" class="q-chk" data-id="${esc(it.id)}" ${checked ? 'checked' : ''} style="width:16px;height:16px;cursor:pointer;" />
          </td>
          <td>
            <div style="font-weight:800;">${esc(it.grade)} ${esc(it.year)} · ${esc(it.qnum)}번${usedBadge}</div>
            <div style="font-size:11.5px;color:#5A554A;">${esc(shortTitle(it.title))}</div>
          </td>
          <td>${ptsHtml}</td>
          <td>${domHtml}</td>
          <td>${accHtml}</td>
          <td style="font-size:12.5px;max-width:340px;line-height:1.4;">${intentTxt}</td>
          <td style="text-align:center;">
            <button class="btn btn-xs btn-pv" data-id="${esc(it.id)}">보기</button>
          </td>
        </tr>`;
      })
      .join('');

    $('page-info').textContent = `총 ${total.toLocaleString()}건 중 ${start + 1}~${Math.min(start + PAGE_SIZE, total)}번 (${state.page} / ${totalPages} 페이지)`;
    $('btn-pg-prev').disabled = state.page <= 1;
    $('btn-pg-next').disabled = state.page >= totalPages;

    tbody.querySelectorAll('.q-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        toggleCart(chk.dataset.id, chk.checked);
      });
    });
    tbody.querySelectorAll('.btn-pv').forEach((btn) => {
      btn.addEventListener('click', () => openPreviewModal(btn.dataset.id));
    });
  }

  function openPreviewModal(id) {
    const it = state.byId.get(id);
    if (!it) return;
    const a = accNum(it);
    const exps = getExpImgs(it);
    const inCart = state.cartIds.includes(id);

    $('pv-title').textContent = `${it.grade} ${it.year} ${shortTitle(it.title)} — ${it.qnum}번`;
    const body = $('pv-body');
    body.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center;">
        ${it.points ? `<span class="tag tag-pts">${esc(it.points)}점</span>` : ''}
        ${it.domain ? `<span class="tag tag-dom">${esc(it.domain)}</span>` : ''}
        ${a != null ? `<span class="tag ${accTagClass(a)}">정답률 ${a.toFixed(1)}%</span>` : ''}
        ${it.answer ? `<span class="tag">정답 ${esc(it.answer)}</span>` : ''}
        ${getUsageCount(it.id) > 0 ? `<span class="tag tag-used">학습지 ${getUsageCount(it.id)}회 담김</span>` : ''}
        <button class="btn btn-sm ${inCart ? '' : 'btn-yellow'}" id="pv-toggle-cart" style="margin-left:auto;">
          ${inCart ? '장바구니에서 빼기' : '+ 학습지에 담기'}
        </button>
      </div>
      ${it.intent ? `<div style="font-size:13px;padding:8px 10px;background:#FFFDF0;border:1px solid #DED7C3;margin-bottom:10px;"><b>[출제의도]</b> ${esc(it.intent)}</div>` : ''}
      <div style="font-size:12px;font-weight:800;color:#5A554A;margin-top:8px;">문제 이미지</div>
      <img src="${esc(it.q_img_rel)}" alt="${esc(it.qnum)}번 문제" />
      <div style="font-size:12px;font-weight:800;color:#5A554A;margin-top:16px;">공식 해설서 캡쳐</div>
      ${
        exps.length
          ? exps.map((src) => `<img src="${esc(src)}" alt="해설서" />`).join('')
          : '<div style="padding:14px;background:#fff;border:1px solid #DED7C3;font-size:13px;color:#8D8779;margin-top:6px;">이 회차는 별도 해설 PDF가 없습니다(짝수형 등).</div>'
      }
    `;
    $('pv-toggle-cart').addEventListener('click', () => {
      const nowIn = state.cartIds.includes(id);
      toggleCart(id, !nowIn);
      openPreviewModal(id);
    });
    $('modal-preview').classList.remove('hidden');
  }

  // ==================== CART ====================
  function toggleCart(id, add) {
    const idx = state.cartIds.indexOf(id);
    if (add && idx === -1) {
      state.cartIds.push(id);
      recordUsage([id]);
    } else if (!add && idx !== -1) {
      state.cartIds.splice(idx, 1);
    }
    saveJson(STORAGE_KEYS.CART, state.cartIds);
    updateCartUI();
    renderTable();
  }

  function moveCart(idx, dir) {
    const ni = idx + dir;
    if (ni < 0 || ni >= state.cartIds.length) return;
    const tmp = state.cartIds[idx];
    state.cartIds[idx] = state.cartIds[ni];
    state.cartIds[ni] = tmp;
    saveJson(STORAGE_KEYS.CART, state.cartIds);
    updateCartUI();
  }

  function updateCartUI() {
    const items = getCartItems();
    const ptsSum = items.reduce((s, it) => s + (Number(it.points) || 0), 0);
    const accs = items.map(accNum).filter((a) => a != null);
    const avgAcc = accs.length ? (accs.reduce((s, a) => s + a, 0) / accs.length).toFixed(1) + '%' : '-';

    $('badge-cart-count').textContent = items.length;
    $('kpi-cart-q').textContent = items.length;
    $('kpi-cart-pts').textContent = `${ptsSum}점`;
    $('cart-cnt-title').textContent = items.length;
    $('cart-avg-acc').textContent = `평균 정답률: ${avgAcc}`;
    $('cart-pts-sum').textContent = `총 배점: ${ptsSum}점`;

    const list = $('cart-list');
    if (!items.length) {
      list.innerHTML = `<div style="text-align:center;padding:24px 8px;font-size:13px;color:var(--ink-3);">
        왼쪽 표에서 체크(담기)하거나<br/><b>[조건 10문항 자동 담기]</b>를 눌러 보세요.
      </div>`;
      return;
    }

    list.innerHTML = items
      .map((it, i) => {
        const a = accNum(it);
        return `<div class="cart-item">
          <div class="cart-item-num">${String(i + 1).padStart(2, '0')}</div>
          <div class="cart-item-info">
            <div class="cart-item-title">${esc(it.grade)} ${esc(it.year)} ${esc(shortTitle(it.title))} #${it.qnum}</div>
            <div class="cart-item-sub">${esc(it.domain || '-')} · ${it.points ? it.points + '점' : '-'} · ${a != null ? a.toFixed(1) + '%' : '-'}</div>
          </div>
          <div style="display:flex;gap:2px;">
            <button class="btn btn-xs btn-mv" data-i="${i}" data-d="-1" title="위로">↑</button>
            <button class="btn btn-xs btn-mv" data-i="${i}" data-d="1" title="아래로">↓</button>
            <button class="btn btn-xs btn-rm" data-id="${esc(it.id)}" title="삭제">✕</button>
          </div>
        </div>`;
      })
      .join('');

    list.querySelectorAll('.btn-mv').forEach((b) => {
      b.addEventListener('click', () => moveCart(Number(b.dataset.i), Number(b.dataset.d)));
    });
    list.querySelectorAll('.btn-rm').forEach((b) => {
      b.addEventListener('click', () => toggleCart(b.dataset.id, false));
    });
  }

  function autoPickTen() {
    if (!state.filtered.length) {
      toast('현재 필터 조건에 맞는 문항이 없습니다.');
      return;
    }
    const existing = new Set(state.cartIds);
    const pool = state.filtered.filter((it) => !existing.has(it.id));
    if (!pool.length) {
      toast('필터 결과의 모든 문항이 이미 담겨 있습니다.');
      return;
    }
    // Fisher-Yates shuffle sample up to 10
    const copy = pool.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    const picked = copy.slice(0, 10);
    picked.forEach((it) => state.cartIds.push(it.id));
    recordUsage(picked.map((it) => it.id));
    saveJson(STORAGE_KEYS.CART, state.cartIds);
    updateCartUI();
    renderTable();
    toast(`${picked.length}문항을 학습지에 담았습니다.`);
  }

  // ==================== TABS ====================
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    ['builder', 'worksheet', 'solver', 'saved'].forEach((t) => {
      $(`tab-${t}`).classList.toggle('hidden', t !== tab);
    });
    if (tab !== 'worksheet' && $('ws-ord-panel')) {
      state.ordPanelOpen = false;
      $('ws-ord-panel').classList.add('hidden');
      if ($('btn-ws-order')) $('btn-ws-order').classList.remove('btn-yellow');
    }
    if (tab === 'worksheet') renderWorksheet();
    if (tab === 'solver') renderSolver();
    if (tab === 'saved') renderSavedSets();
  }

  // ==================== TAB 2: 2-COLUMN A4 WORKSHEET GENERATOR ====================
  function getWsMeta() {
    const gapVal = parseInt($('ws-gap').value, 10);
    const gapNum = Number.isFinite(gapVal) ? gapVal : 24;
    if ($('ws-gap-val')) $('ws-gap-val').textContent = `${gapNum}mm`;
    return {
      school: $('ws-school').value.trim() || '○○고등학교 · 수학영역',
      title: $('ws-title').value.trim() || '10개년 기출 집중 학습지',
      sub: $('ws-sub').value.trim(),
      badge: $('ws-badge').value.trim(),
      theme: $('ws-theme').value,
      gap: `${gapNum}mm`,
      gapNum,
      showTags: $('ws-show-tags').checked,
    };
  }

  function saveWsMeta() {
    saveJson(STORAGE_KEYS.WS_META, getWsMeta());
  }

  function restoreWsMeta() {
    const m = loadJson(STORAGE_KEYS.WS_META, null);
    if (!m) return;
    if (m.school) $('ws-school').value = m.school;
    if (m.title) $('ws-title').value = m.title;
    if (m.sub != null) $('ws-sub').value = m.sub;
    if (m.badge != null && m.badge !== '기출 적용 학습지') $('ws-badge').value = m.badge;
    if (m.theme != null) $('ws-theme').value = m.theme;
    if (m.gap) {
      const n = parseInt(String(m.gap), 10);
      if (Number.isFinite(n)) {
        $('ws-gap').value = String(n);
        if ($('ws-gap-val')) $('ws-gap-val').textContent = `${n}mm`;
      }
    }
    if (typeof m.showTags === 'boolean') $('ws-show-tags').checked = m.showTags;
  }

  function buildWorksheetBlocks(items, meta, basePrefix = '') {
    const ptsSum = items.reduce((s, it) => s + (Number(it.points) || 0), 0);
    const doms = [...new Set(items.map((it) => it.domain).filter(Boolean))];
    const domSummary = doms.slice(0, 3).join(' · ') + (doms.length > 3 ? ` 외 ${doms.length - 3}` : '');
    const badgeBlock = meta.badge
      ? `<div class="wh-badge" contenteditable="true">${esc(meta.badge)}</div>`
      : '';

    const headerHtml = `
      <div class="ws-head-wrap">
        <div class="wh-rule"></div>
        <div class="wh-school" contenteditable="true">${esc(meta.school)}</div>
        <div class="wh-rule-thick"></div>
        <div class="wh-main">
          ${badgeBlock}
          <div class="wh-center">
            <div class="wh-title" contenteditable="true">${esc(meta.title)}</div>
            ${meta.sub ? `<div class="wh-sub" contenteditable="true">${esc(meta.sub)}</div>` : ''}
          </div>
          <table class="wh-name">
            <tr><td class="k">학년</td><td></td></tr>
            <tr><td class="k">반·번</td><td></td></tr>
            <tr><td class="k">이름</td><td></td></tr>
          </table>
        </div>
        <div class="wh-tier3">
          <span><b>영역:</b> ${esc(domSummary || '전체')}</span>
          <span><b>총 ${items.length}문항</b> · ${ptsSum}점 · ${todayStr()}</span>
        </div>
      </div>`;

    const qBlocks = items.map((it, i) => {
      const a = accNum(it);
      const chips = meta.showTags
        ? `${it.points ? `<span class="ws-q-chip">${esc(it.points)}점</span>` : ''}
           ${it.domain ? `<span class="ws-q-chip">${esc(it.domain)}</span>` : ''}
           ${a != null ? `<span class="ws-q-chip">정답률 ${a.toFixed(1)}%</span>` : ''}`
        : '';
      const customMm = state.qGaps[it.id];
      const gapMm = Number.isFinite(customMm) ? customMm : meta.gapNum;
      const hasBrk = !!state.qBreaks[it.id];
      return `<div class="ws-q${hasBrk ? ' has-brk' : ''}" data-qid="${esc(it.id)}"${hasBrk ? ' data-brk="1"' : ''}>
        <div class="ws-q-meta">
          <span class="ws-q-no">${String(i + 1).padStart(2, '0')}.</span>
          ${chips}
          <span class="ws-q-src">${esc(it.year)} ${esc(it.grade)} ${esc(shortTitle(it.title))} #${it.qnum}</span>
        </div>
        <img src="${esc(basePrefix + it.q_img_rel)}" alt="${i + 1}번 문제" />
        <div class="ws-gap" data-qid="${esc(it.id)}" style="--qgap:${gapMm}mm;">풀이 공간 (${gapMm}mm)
          <div class="ws-gap-handle" data-qid="${esc(it.id)}" title="선을 잡아 위아래로 끌어서 간격 조절 · 더블클릭 시 초기화"><span>↕ ${gapMm}mm 조절</span></div>
        </div>
      </div>`;
    });

    const akeyItems = items
      .map((it, i) => {
        const ans = it.answer ? it.answer : '-';
        const disp = ['1', '2', '3', '4', '5'].includes(String(ans)) ? CIRCLED[Number(ans) - 1] : ans;
        return `<span style="display:inline-block;margin-right:10px;">${String(i + 1).padStart(2, '0')}) <b>${esc(disp)}</b></span>`;
      })
      .join('');

    const ansHeaderHtml = `
      <div class="ws-ans-head-wrap">
        <div class="ws-ans-title">${esc(meta.title)} — 정답 및 해설</div>
        <div class="ws-akey">${akeyItems}</div>
      </div>`;

    const expBlocks = items.map((it, i) => {
      const exps = getExpImgs(it);
      const a = accNum(it);
      const ans = it.answer || '-';
      const disp = ['1', '2', '3', '4', '5'].includes(String(ans)) ? CIRCLED[Number(ans) - 1] : ans;
      return `<div class="ws-exp-item">
        <div class="ws-exp-head">
          ${String(i + 1).padStart(2, '0')}번 · 정답 ${esc(disp)} · ${esc(it.points || '-')}점 · ${esc(it.domain || '-')} ${a != null ? `· 정답률 ${a.toFixed(1)}%` : ''}${it.exp_from_odd ? ' · <span style="font-weight:600;color:#555;">(홀수형 해설)</span>' : ''}
        </div>
        ${it.intent ? `<div style="font-size:7.6pt;color:#444;margin-bottom:1.5mm;font-family:'Pretendard',sans-serif;"><b>[출제의도]</b> ${esc(it.intent)}</div>` : ''}
        ${
          exps.length
            ? exps.map((src) => `<img src="${esc(basePrefix + src)}" alt="${i + 1}번 해설" />`).join('')
            : '<div style="font-size:8pt;color:#888;padding:4mm 0;">별도 해설 PDF가 없는 회차입니다.</div>'
        }
      </div>`;
    });

    return { headerHtml, qBlocks, ansHeaderHtml, expBlocks };
  }

  function createA4Page(pageClass, headHtml, meta, gap, label) {
    const page = document.createElement('div');
    page.className = `ws-page ${pageClass}`;
    page.style.setProperty('--qgap', gap);
    const inner = document.createElement('div');
    inner.className = 'ws-pinner';
    if (headHtml) {
      const hWrap = document.createElement('div');
      hWrap.style.flex = 'none';
      hWrap.innerHTML = headHtml;
      inner.appendChild(hWrap);
    }
    const cols = document.createElement('div');
    cols.className = 'ws-pcols';
    const c1 = document.createElement('div');
    c1.className = 'ws-col';
    const c2 = document.createElement('div');
    c2.className = 'ws-col';
    cols.appendChild(c1);
    cols.appendChild(c2);
    inner.appendChild(cols);

    const foot = document.createElement('div');
    foot.className = 'ws-pfoot';
    foot.dataset.label = label;
    foot.textContent = label;
    inner.appendChild(foot);
    page.appendChild(inner);
    return { page, c1, c2, foot };
  }

  function paginateIntoA4(container, blockHtmls, opts) {
    const pages = [];
    const makePage = (isFirst) => {
      const head = isFirst
        ? opts.firstHeadHtml
        : `<div class="ws-phead-mini"><span>${esc(opts.miniTitle)}</span><span>${esc(opts.miniRight)}</span></div>`;
      const p = createA4Page(opts.pageClass, head, opts.meta, opts.gap, '');
      container.appendChild(p.page);
      pages.push(p);
      return p;
    };

    let cur = makePage(true);
    let colIdx = 0; // 0 = left, 1 = right

    for (const html of blockHtmls) {
      const tmp = document.createElement('div');
      tmp.innerHTML = html.trim();
      const el = tmp.firstElementChild;
      if (!el) continue;

      let target = colIdx === 0 ? cur.c1 : cur.c2;

      // Forced column break ("↓ 다음 단으로") when current column is non-empty
      if (el.dataset.brk === '1' && target.children.length > 0) {
        if (colIdx === 0) {
          colIdx = 1;
          target = cur.c2;
        } else {
          cur = makePage(false);
          colIdx = 0;
          target = cur.c1;
        }
      }

      target.appendChild(el);

      // Check if block overflows fixed A4 column height
      const overflow = target.scrollHeight > target.clientHeight + 1;
      if (overflow && target.children.length > 1) {
        // Move to next column or next A4 page
        target.removeChild(el);
        if (colIdx === 0) {
          colIdx = 1;
          target = cur.c2;
          target.appendChild(el);
          if (target.scrollHeight > target.clientHeight + 1 && target.children.length > 1) {
            target.removeChild(el);
            cur = makePage(false);
            colIdx = 0;
            cur.c1.appendChild(el);
          }
        } else {
          cur = makePage(false);
          colIdx = 0;
          cur.c1.appendChild(el);
        }
      }

      // Safety clamp: if a single question + its gap still exceeds the column,
      // shrink only its .ws-gap so the question/gap never disappears off the bottom.
      if (target.scrollHeight > target.clientHeight + 1) {
        const gEl = el.querySelector('.ws-gap');
        if (gEl) {
          const excessPx = target.scrollHeight - target.clientHeight + 4;
          const curPx = gEl.getBoundingClientRect().height;
          const safeMm = Math.max(0, Math.floor((curPx - excessPx) / (96 / 25.4)));
          gEl.style.setProperty('--qgap', `${safeMm}mm`);
          if (gEl.childNodes[0] && gEl.childNodes[0].nodeType === 3) {
            gEl.childNodes[0].nodeValue = `풀이 공간 (${safeMm}mm) `;
          }
        }
      }
    }

    const total = pages.length;
    pages.forEach((p, i) => {
      p.foot.textContent = `${opts.footPrefix}  -  ${i + 1} / ${total}  -`;
    });
    return total;
  }

  function waitImagesIn(el, timeoutMs = 3500) {
    const imgs = [...el.querySelectorAll('img')];
    if (!imgs.length) return Promise.resolve();
    return new Promise((resolve) => {
      let left = imgs.length;
      const done = () => {
        left -= 1;
        if (left <= 0) resolve();
      };
      const timer = setTimeout(resolve, timeoutMs);
      imgs.forEach((im) => {
        if (im.complete) done();
        else {
          im.addEventListener('load', done, { once: true });
          im.addEventListener('error', done, { once: true });
        }
      });
      if (left <= 0) {
        clearTimeout(timer);
        resolve();
      }
    });
  }

  let _wsRenderToken = 0;
  async function renderWorksheet() {
    saveWsMeta();
    const token = ++_wsRenderToken;
    const wrap = $('wsPreview');
    const meta = getWsMeta();
    if (meta.theme) wrap.setAttribute('data-theme', meta.theme);
    else wrap.removeAttribute('data-theme');
    wrap.style.setProperty('--qimgw', `${state.wsScale}%`);
    if ($('ws-scale-val')) $('ws-scale-val').textContent = `${state.wsScale}%`;

    const items = getCartItems();
    if (!items.length) {
      wrap.innerHTML = `<div style="background:#fff;border:1.5px solid #22201B;padding:48px 24px;text-align:center;max-width:560px;margin:0 auto;">
        <h3 style="margin:0 0 8px;">담긴 문항이 없습니다</h3>
        <p style="margin:0 0 16px;color:#5A554A;font-size:13.5px;">[문항 선택 · 구성] 탭에서 문항을 체크하거나 [조건 10문항 자동 담기]를 눌러 주세요.</p>
        <button class="btn btn-yellow" id="btn-ws-go-build">문항 선택하러 가기</button>
      </div>`;
      $('btn-ws-go-build').addEventListener('click', () => switchTab('builder'));
      return;
    }

    const { headerHtml, qBlocks, ansHeaderHtml, expBlocks } = buildWorksheetBlocks(items, meta, '');

    // Preload all images in an off-screen stash so scrollHeight measurement is exact
    const stash = document.createElement('div');
    stash.className = 'ws-measure-stash';
    stash.innerHTML = qBlocks.join('') + expBlocks.join('');
    document.body.appendChild(stash);
    await waitImagesIn(stash);
    stash.remove();
    if (token !== _wsRenderToken) return;

    // Render real A4 2-column pages
    wrap.innerHTML = '';
    const qPageCnt = paginateIntoA4(wrap, qBlocks, {
      pageClass: 'ws-q-page',
      firstHeadHtml: headerHtml,
      miniTitle: `${meta.school} · ${meta.title}`,
      miniRight: 'A4 2단 학습지',
      footPrefix: '학생용',
      meta,
      gap: meta.gap,
    });
    const aPageCnt = paginateIntoA4(wrap, expBlocks, {
      pageClass: 'ws-ans-page',
      firstHeadHtml: ansHeaderHtml,
      miniTitle: `${meta.title} — 정답 및 해설`,
      miniRight: '교사용 해설',
      footPrefix: '정답·해설',
      meta,
      gap: meta.gap,
    });

    // Subtle page summary badge at top of preview stage
    const info = document.createElement('div');
    info.className = 'ws-preview-info';
    info.style.cssText = 'text-align:center;font-family:"Pretendard",sans-serif;font-size:12.5px;font-weight:700;color:#5A554A;margin-bottom:12px;';
    info.textContent = `A4 (210 × 296mm) 자동 쪽 나눔 완료 — 문제지 ${qPageCnt}쪽 · 정답·해설지 ${aPageCnt}쪽 (총 ${items.length}문항) · 문항에 마우스를 올려 단 이동/여백 조절, 아래 점선 드래그로 자유 배치`;
    wrap.prepend(info);

    bindGapDragHandles(wrap);
    decorateWorksheetCols(wrap);
    if (state.ordPanelOpen) renderWsOrderPanel();
  }

  function freePxInCol(col) {
    const qs = [...col.querySelectorAll(':scope > .ws-q')];
    if (!qs.length) return col.clientHeight;
    const last = qs[qs.length - 1];
    return Math.max(0, col.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom);
  }

  function pullQuestionBack(qEl, cols, ci) {
    const PX_PER_MM = 96 / 25.4;
    const qid = qEl.dataset.qid;
    if (qid && state.qBreaks[qid]) {
      delete state.qBreaks[qid];
      saveJson(STORAGE_KEYS.Q_BREAKS, state.qBreaks);
      toast('단 나눔을 해제해 앞 단으로 되돌렸습니다.');
      renderWorksheet();
      return;
    }
    if (ci <= 0) {
      toast('앞에 당겨 올 단이 없습니다.');
      return;
    }
    const prevCol = cols[ci - 1];
    const freePrev = freePxInCol(prevCol);
    const qH = qEl.getBoundingClientRect().height + 6;
    let needPx = qH - freePrev;
    if (needPx <= 0) {
      renderWorksheet();
      return;
    }
    const prevGaps = [...prevCol.querySelectorAll('.ws-gap')];
    const poolPx = prevGaps.reduce((sum, g) => sum + g.getBoundingClientRect().height, 0);
    if (poolPx < needPx) {
      const shortMm = Math.ceil((needPx - poolPx) / PX_PER_MM);
      toast(`앞 단에 약 ${shortMm}mm 모자랍니다. 문항 크기를 줄이거나 앞 단 여백을 조정해 보세요.`);
      return;
    }
    for (let k = prevGaps.length - 1; k >= 0 && needPx > 0; k--) {
      const g = prevGaps[k];
      const gQid = g.dataset.qid;
      const curPx = g.getBoundingClientRect().height;
      const cut = Math.min(curPx, needPx);
      const nextMm = Math.max(0, Math.floor((curPx - cut) / PX_PER_MM));
      if (gQid) state.qGaps[gQid] = nextMm;
      needPx -= cut;
    }
    saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
    toast('앞 단 여백을 줄여 문항을 앞으로 당겨 왔습니다.');
    renderWorksheet();
  }

  function fillColGapsEvenly(col) {
    const PX_PER_MM = 96 / 25.4;
    const gaps = [...col.querySelectorAll(':scope > .ws-q > .ws-gap')];
    if (!gaps.length) return false;
    const freeMm = Math.floor(freePxInCol(col) / PX_PER_MM) - 2;
    if (freeMm < 2) return false;
    const addEach = Math.floor(freeMm / gaps.length);
    const rem = freeMm - addEach * gaps.length;
    gaps.forEach((g, idx) => {
      const qid = g.dataset.qid;
      if (!qid) return;
      const curMm = Math.round(g.getBoundingClientRect().height / PX_PER_MM);
      const bonus = addEach + (idx === gaps.length - 1 ? rem : 0);
      state.qGaps[qid] = Math.min(220, curMm + bonus);
    });
    return true;
  }

  function autoFillAllCols() {
    const wrap = $('wsPreview');
    const cols = [...wrap.querySelectorAll('.ws-q-page .ws-col')];
    let changed = 0;
    cols.forEach((col) => {
      if (fillColGapsEvenly(col)) changed++;
    });
    if (!changed) {
      toast('채울 남은 공간이 있는 단이 없습니다.');
      return;
    }
    saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
    toast(`${changed}개 단의 남은 공간을 풀이 여백으로 균등하게 채웠습니다.`);
    renderWorksheet();
  }

  function decorateWorksheetCols(root) {
    const PX_PER_MM = 96 / 25.4;
    const meta = getWsMeta();
    const cols = [...root.querySelectorAll('.ws-q-page .ws-col')];
    cols.forEach((col, ci) => {
      const freeMm = Math.floor(freePxInCol(col) / PX_PER_MM);
      const qEls = [...col.querySelectorAll(':scope > .ws-q')];
      qEls.forEach((qEl, bi) => {
        const qid = qEl.dataset.qid;
        if (!qid) return;
        const mv = document.createElement('div');
        mv.className = 'ws-mv';

        if (ci > 0 && bi === 0) {
          const btnUp = document.createElement('button');
          btnUp.type = 'button';
          btnUp.textContent = '↑ 앞으로 당기기';
          btnUp.title = '앞 단 여백을 줄여 이 문항을 앞 단으로 당겨 옵니다';
          btnUp.addEventListener('click', (ev) => {
            ev.stopPropagation();
            pullQuestionBack(qEl, cols, ci);
          });
          mv.appendChild(btnUp);
        }

        const isBrk = !!state.qBreaks[qid];
        const btnBrk = document.createElement('button');
        btnBrk.type = 'button';
        btnBrk.textContent = isBrk ? '↓ 밀어내기 해제' : '↓ 다음 단으로';
        btnBrk.title = '이 문항부터 다음 단(또는 다음 쪽)에서 시작합니다';
        if (isBrk) btnBrk.classList.add('on');
        btnBrk.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (state.qBreaks[qid]) delete state.qBreaks[qid];
          else state.qBreaks[qid] = 1;
          saveJson(STORAGE_KEYS.Q_BREAKS, state.qBreaks);
          renderWorksheet();
        });
        mv.appendChild(btnBrk);

        const nudge = (deltaMm) => {
          const cur = Number.isFinite(state.qGaps[qid]) ? state.qGaps[qid] : meta.gapNum;
          state.qGaps[qid] = Math.max(0, Math.min(220, cur + deltaMm));
          saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
          renderWorksheet();
        };

        const btnMinus = document.createElement('button');
        btnMinus.type = 'button';
        btnMinus.textContent = '−10';
        btnMinus.title = '이 문항 풀이 여백 10mm 줄이기';
        btnMinus.addEventListener('click', (ev) => {
          ev.stopPropagation();
          nudge(-10);
        });
        mv.appendChild(btnMinus);

        const btnPlus = document.createElement('button');
        btnPlus.type = 'button';
        btnPlus.textContent = '＋10';
        btnPlus.title = '이 문항 풀이 여백 10mm 늘리기';
        btnPlus.addEventListener('click', (ev) => {
          ev.stopPropagation();
          nudge(10);
        });
        mv.appendChild(btnPlus);

        if (freeMm >= 4) {
          const btnFill = document.createElement('button');
          btnFill.type = 'button';
          btnFill.textContent = '↕ 채우기';
          btnFill.title = `이 단의 남은 공간(${freeMm}mm)을 이 문항 풀이 여백으로 채웁니다`;
          btnFill.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const gEl = qEl.querySelector('.ws-gap');
            const curMm = gEl ? Math.round(gEl.getBoundingClientRect().height / PX_PER_MM) : meta.gapNum;
            state.qGaps[qid] = Math.min(220, curMm + Math.max(0, freeMm - 2));
            saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
            renderWorksheet();
          });
          mv.appendChild(btnFill);
        }

        qEl.appendChild(mv);
      });

      if (qEls.length && freeMm >= 4) {
        const hint = document.createElement('div');
        hint.className = 'ws-freehint';
        hint.innerHTML = `<span>남은 공간 ${freeMm}mm</span>`;
        const fillBtn = document.createElement('button');
        fillBtn.type = 'button';
        fillBtn.className = 'ws-freehint-btn';
        fillBtn.textContent = '이 단 균등 채우기';
        fillBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (fillColGapsEvenly(col)) {
            saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
            renderWorksheet();
          }
        });
        hint.appendChild(fillBtn);
        col.appendChild(hint);
      }
    });
  }

  function renderWsOrderPanel() {
    const panel = $('ws-ord-panel');
    if (!panel) return;
    if (!state.ordPanelOpen) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    const items = getCartItems();
    const prevScroll = panel.scrollTop;
    panel.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'ws-ord-head';
    head.innerHTML = `<b>문항 순서 (${items.length}문항)</b>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-xs';
    closeBtn.textContent = '닫기';
    closeBtn.addEventListener('click', () => {
      state.ordPanelOpen = false;
      $('btn-ws-order').classList.remove('btn-yellow');
      panel.classList.add('hidden');
    });
    head.appendChild(closeBtn);
    panel.appendChild(head);

    const sub = document.createElement('p');
    sub.className = 'ws-ord-sub';
    sub.textContent = '끌어서 옮기거나 ▲▼를 누르세요. 번호·정답·해설 순서가 즉시 함께 바뀝니다.';
    panel.appendChild(sub);

    let dragFrom = -1;
    const clearDrop = () => panel.querySelectorAll('.ws-ord-row').forEach((r) => r.classList.remove('dropb', 'dropa', 'drag'));
    const reorder = (from, to) => {
      if (from === to || to < 0 || to >= state.cartIds.length) return;
      const [moved] = state.cartIds.splice(from, 1);
      state.cartIds.splice(to, 0, moved);
      saveJson(STORAGE_KEYS.CART, state.cartIds);
      updateCartUI();
      renderWorksheet();
    };

    items.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'ws-ord-row';
      row.draggable = true;

      const num = document.createElement('span');
      num.className = 'ws-ord-num';
      num.textContent = String(idx + 1).padStart(2, '0');

      const info = document.createElement('div');
      info.className = 'ws-ord-info';
      info.title = '클릭하면 학습지에서 해당 문항으로 이동합니다';
      info.innerHTML = `<b>${esc(it.year)} ${esc(it.grade)} ${esc(shortTitle(it.title))} #${it.qnum}</b><span>${esc(it.domain || '-')} · ${it.points || '-'}점${state.qBreaks[it.id] ? ' · ↓단나눔' : ''}</span>`;
      info.addEventListener('click', () => {
        const target = document.querySelector(`#wsPreview .ws-q[data-qid="${CSS.escape(it.id)}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('flash');
          setTimeout(() => target.classList.remove('flash'), 1200);
        }
      });

      const btns = document.createElement('div');
      btns.className = 'ws-ord-btns';
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'btn btn-xs';
      up.textContent = '▲';
      up.disabled = idx === 0;
      up.addEventListener('click', (e) => {
        e.stopPropagation();
        reorder(idx, idx - 1);
      });
      const dn = document.createElement('button');
      dn.type = 'button';
      dn.className = 'btn btn-xs';
      dn.textContent = '▼';
      dn.disabled = idx === items.length - 1;
      dn.addEventListener('click', (e) => {
        e.stopPropagation();
        reorder(idx, idx + 1);
      });
      btns.appendChild(up);
      btns.appendChild(dn);

      row.appendChild(num);
      row.appendChild(info);
      row.appendChild(btns);

      row.addEventListener('dragstart', (e) => {
        dragFrom = idx;
        row.classList.add('drag');
        try {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        } catch {}
      });
      row.addEventListener('dragend', () => {
        dragFrom = -1;
        clearDrop();
      });
      row.addEventListener('dragover', (e) => {
        if (dragFrom < 0) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        const after = e.clientY - r.top > r.height / 2;
        row.classList.toggle('dropb', !after);
        row.classList.toggle('dropa', after);
      });
      row.addEventListener('dragleave', () => row.classList.remove('dropb', 'dropa'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom < 0) return;
        const r = row.getBoundingClientRect();
        const after = e.clientY - r.top > r.height / 2;
        let to = idx + (after ? 1 : 0);
        const from = dragFrom;
        if (from < to) to--;
        dragFrom = -1;
        clearDrop();
        reorder(from, to);
      });

      panel.appendChild(row);
    });
    panel.scrollTop = prevScroll;
  }

  function bindGapDragHandles(root) {
    const PX_PER_MM = 96 / 25.4;
    root.querySelectorAll('.ws-gap-handle').forEach((handle) => {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const gapEl = handle.closest('.ws-gap');
        const qid = handle.dataset.qid;
        if (!gapEl || !qid) return;
        const startY = e.clientY;
        const startH = gapEl.getBoundingClientRect().height;
        gapEl.classList.add('dragging');
        const labelSpan = handle.querySelector('span');
        let latestMm = Math.round(startH / PX_PER_MM);

        const colEl = gapEl.closest('.ws-col');
        const qEl = gapEl.closest('.ws-q');
        const colH = colEl ? colEl.clientHeight : 950;
        const fixedQContentH = qEl ? Math.max(0, qEl.getBoundingClientRect().height - startH) : 120;
        const maxSafeMm = Math.max(4, Math.min(200, Math.floor((colH - fixedQContentH - 12) / PX_PER_MM)));

        const onMove = (ev) => {
          const dy = ev.clientY - startY;
          const rawMm = Math.round((startH + dy) / PX_PER_MM);
          const nextMm = Math.max(0, Math.min(maxSafeMm, rawMm));
          latestMm = nextMm;
          gapEl.style.setProperty('--qgap', `${nextMm}mm`);
          gapEl.childNodes[0].nodeValue = `풀이 공간 (${nextMm}mm) `;
          const willPush = colEl && colEl.scrollHeight > colEl.clientHeight + 1;
          if (labelSpan) {
            labelSpan.textContent = willPush ? `↕ ${nextMm}mm (놓으면 다음 단으로 이동)` : `↕ ${nextMm}mm`;
          }
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          gapEl.classList.remove('dragging');
          state.qGaps[qid] = latestMm;
          saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
          renderWorksheet();
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      handle.addEventListener('dblclick', (e) => {
        e.preventDefault();
        const qid = handle.dataset.qid;
        if (!qid) return;
        delete state.qGaps[qid];
        saveJson(STORAGE_KEYS.Q_GAPS, state.qGaps);
        toast('이 문항의 여백을 기본값으로 되돌렸습니다.');
        renderWorksheet();
      });
    });
  }

  function printWorksheet(includeAnswer) {
    const items = getCartItems();
    if (!items.length) {
      toast('먼저 문항을 담아 주세요.');
      return;
    }
    const qPages = [...document.querySelectorAll('.ws-q-page')];
    const ansPages = [...document.querySelectorAll('.ws-ans-page')];
    ansPages.forEach((p) => {
      p.style.display = includeAnswer ? 'flex' : 'none';
    });
    const visiblePages = includeAnswer ? [...qPages, ...ansPages] : qPages;
    visiblePages.forEach((p, idx) => {
      p.style.pageBreakAfter = idx === visiblePages.length - 1 ? 'auto' : 'always';
      p.style.breakAfter = idx === visiblePages.length - 1 ? 'auto' : 'page';
    });
    window.print();
    setTimeout(() => {
      ansPages.forEach((p) => {
        p.style.display = '';
      });
      [...qPages, ...ansPages].forEach((p) => {
        p.style.pageBreakAfter = '';
        p.style.breakAfter = '';
      });
    }, 500);
  }

  function exportWorksheetHtml() {
    const items = getCartItems();
    if (!items.length) {
      toast('먼저 문항을 담아 주세요.');
      return;
    }
    const meta = getWsMeta();
    const preview = $('wsPreview');
    const pages = [...preview.querySelectorAll('.ws-page')];
    if (!pages.length) {
      toast('학습지 페이지를 먼저 생성해 주세요.');
      return;
    }
    const baseOrigin = location.href.startsWith('http') ? location.href.replace(/[^/]*$/, '') : '';
    const pagesHtml = pages
      .map((p) => {
        const clone = p.cloneNode(true);
        clone.querySelectorAll('.ws-gap-handle,.ws-mv,.ws-freehint').forEach((h) => h.remove());
        clone.querySelectorAll('img').forEach((im) => {
          const raw = im.getAttribute('src') || '';
          if (raw && !raw.startsWith('http') && !raw.startsWith('data:')) {
            im.setAttribute('src', baseOrigin + raw);
          }
        });
        return clone.outerHTML;
      })
      .join('\n');
    const themeAttr = meta.theme ? `data-theme="${esc(meta.theme)}"` : '';

    const doc = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.title)} (${items.length}문항 · A4)</title>
<style>
@page{size:A4 portrait;margin:0}
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css');
@import url('https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&display=swap');
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#E7E3D5;font-family:"Gowun Batang","Batang","Malgun Gothic",serif;color:#111}
.tbar{position:sticky;top:0;z-index:10;background:#22201B;color:#FFE066;padding:10px 18px;display:flex;align-items:center;justify-content:space-between;font-family:"Pretendard",sans-serif;font-size:13px}
.tbar button{background:#FFE066;color:#22201B;border:none;padding:7px 14px;font-weight:800;cursor:pointer;border-radius:3px;margin-left:6px}
.tbar button.alt{background:#fff;color:#22201B}
#wsPreview{--ac:#22201B;--acd:#11100D;--acl:#FFF6CC;--acb:#9D9378;padding:18px}
#wsPreview[data-theme="purple"]{--ac:#5b3fa8;--acd:#4a2f96;--acl:#f0ecfa;--acb:#b9a9de}
#wsPreview[data-theme="navy"]{--ac:#1f3864;--acd:#16294a;--acl:#e8edf6;--acb:#93a7c9}
#wsPreview[data-theme="forest"]{--ac:#1f6b45;--acd:#164f33;--acl:#e6f2ec;--acb:#9cc7b1}
#wsPreview[data-theme="ink"]{--ac:#222;--acd:#000;--acl:#eee;--acb:#777}
.ws-page{width:210mm;height:296mm;margin:0 auto 18px;padding:12mm 11mm 10mm;background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;display:flex;flex-direction:column}
.ws-pinner{height:100%;display:flex;flex-direction:column;min-height:0}
.ws-pcols{flex:1;min-height:0;display:flex}
.ws-col{position:relative;width:50%;min-width:0;height:100%;overflow:hidden}
.ws-col:first-child{padding-right:4mm}
.ws-col+.ws-col{border-left:1.2px solid #222;padding-left:4mm}
.ws-pfoot{flex:none;text-align:center;font-family:"Pretendard",sans-serif;font-size:8.2pt;font-weight:600;color:#222;padding-top:2mm;border-top:1px solid #444;margin-top:2mm}
.ws-phead-mini{flex:none;display:flex;justify-content:space-between;align-items:center;font-family:"Pretendard",sans-serif;font-size:8pt;font-weight:700;color:#000;border-bottom:1.2px solid #000;padding-bottom:1.5mm;margin-bottom:3.5mm}
.wh-rule{border-top:1.5px solid #000}.wh-rule-thick{border-top:2.5px solid #000}
.wh-school{text-align:center;font-size:10pt;font-weight:700;color:var(--ac);letter-spacing:.22em;padding:1.8mm 0}
.wh-main{display:flex;align-items:center;gap:3mm;padding:3.2mm 0}
.wh-badge{flex:none;max-width:34mm;min-width:18mm;text-align:center;background:transparent;border:1px dashed var(--acb);border-radius:1.5mm;padding:2mm 2.2mm;font-size:8.6pt;font-weight:700;color:var(--ac);line-height:1.4;white-space:pre-wrap;word-break:keep-all}
.wh-center{flex:1;min-width:0;text-align:center}
.wh-title{font-size:19pt;font-weight:800;color:var(--acd);letter-spacing:.08em;line-height:1.25}
.wh-sub{font-size:9.5pt;color:#222;margin-top:1.2mm}
.wh-name{flex:none;border-collapse:collapse;font-size:8.5pt}
.wh-name td{border:1.2px solid #222;padding:1.2mm 2mm;height:7mm;min-width:32mm}
.wh-name td.k{background:var(--acl);color:#000;font-weight:700;text-align:center;min-width:13mm;width:13mm;white-space:nowrap}
.wh-tier3{display:flex;justify-content:space-between;align-items:center;font-size:8.3pt;font-weight:600;color:#000;background:#FAF9F4;padding:1.6mm 3mm;margin-bottom:4mm;border-bottom:1.2px solid #222;font-family:"Pretendard",sans-serif}
.ws-q{break-inside:avoid;margin-bottom:4mm;padding-bottom:2mm}
.ws-q-meta{display:flex;flex-wrap:wrap;align-items:center;gap:5px;font-family:"Pretendard",sans-serif;font-size:8.4pt;font-weight:700;color:#000;padding-bottom:1.3mm;margin-bottom:1.8mm;border-bottom:1.2px solid #333}
.ws-q-no{font-weight:900;font-size:10.5pt;color:#000}
.ws-q-chip{background:var(--acl);color:#000;border:.8px solid #555;padding:.4mm 1.8mm;border-radius:2px;font-size:7.5pt;font-weight:800}
.ws-q-src{font-size:7.6pt;font-weight:600;color:#222;margin-left:auto}
.ws-q img{width:auto;max-width:${state.wsScale}%;max-height:205mm;height:auto;display:block}
.ws-gap{height:var(--qgap,14mm);border-bottom:1px dotted #666;margin-bottom:2mm;display:flex;align-items:flex-end;justify-content:flex-end;font-size:7.2pt;color:#666;font-family:"Pretendard",sans-serif}
.ws-ans-title{font-size:14pt;font-weight:800;color:#000;padding-bottom:2mm;border-bottom:2.2px solid #000;margin:0 0 3mm}
.ws-akey{border:1.2px solid #000;background:var(--acl);padding:2.5mm 3mm;margin-bottom:4mm;font-size:9.2pt;font-weight:700;line-height:1.7;font-family:"Pretendard",sans-serif;color:#000}
.ws-exp-item{break-inside:avoid;border:1px solid #444;padding:2.5mm;margin-bottom:3.5mm}
.ws-exp-head{font-family:"Pretendard",sans-serif;font-size:8.5pt;font-weight:800;color:#000;border-bottom:1px solid #444;padding-bottom:1mm;margin-bottom:2mm}
.ws-exp-item img{width:auto;max-width:100%;max-height:225mm;height:auto;display:block;margin-bottom:1.5mm}
@media print{@page{size:A4 portrait;margin:0}html,body{background:#fff!important;color:#000!important;height:auto!important;overflow:visible!important;print-color-adjust:exact;-webkit-print-color-adjust:exact}.tbar{display:none!important}#wsPreview{display:block!important;padding:0!important;margin:0!important;height:auto!important;overflow:visible!important}.ws-page{display:block!important;position:relative!important;margin:0!important;box-shadow:none!important;width:210mm!important;height:295mm!important;padding:11mm 11mm 14mm!important;overflow:hidden!important;break-inside:avoid!important;page-break-inside:avoid!important;page-break-after:always!important;break-after:page!important}.ws-page:last-of-type{page-break-after:auto!important;break-after:auto!important}.ws-pinner{display:block!important;height:auto!important}.ws-pcols{display:table!important;width:100%!important;table-layout:fixed!important;border-collapse:collapse!important}.ws-col{display:table-cell!important;vertical-align:top!important;width:50%!important;height:auto!important;overflow:visible!important}.ws-pfoot{position:absolute!important;left:11mm!important;right:11mm!important;bottom:7mm!important;margin:0!important;border-top:1px solid #000!important}.ws-gap{border-bottom:none!important;color:transparent!important}.ws-q img,.ws-exp-item img{filter:none!important}.ws-col+.ws-col{border-left:1.3px solid #000!important}.wh-name td{border:1.2px solid #000!important}.ws-q-meta{border-bottom:1.2px solid #000!important}}
</style>
</head>
<body>
<div class="tbar">
  <span><b>${esc(meta.title)}</b> · ${items.length}문항 · A4 2단 학습지 (${pages.length}쪽)</span>
  <div>
    <button onclick="document.querySelectorAll('.ws-ans-page').forEach(p=>p.style.display='none');window.print();setTimeout(()=>document.querySelectorAll('.ws-ans-page').forEach(p=>p.style.display=''),400);">학생용 인쇄</button>
    <button class="alt" onclick="document.querySelectorAll('.ws-ans-page').forEach(p=>p.style.display='');window.print();">교사용(해설) 인쇄</button>
  </div>
</div>
<div id="wsPreview" ${themeAttr}>${pagesHtml}</div>
</body>
</html>`;

    const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = meta.title.replace(/[\\/:*?"<>|]/g, '_');
    a.href = url;
    a.download = `${safeName}_${todayStr()}_${items.length}문항_A4.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('A4 2단 학습지 HTML 파일을 저장했습니다.');
  }

  // ==================== TAB 3: INTERACTIVE SOLVER + SCROLL-ATTACHED INK ====================
  function getInkKey(qId, side) {
    return `${STORAGE_KEYS.INK_PREFIX}${qId}_${side}`;
  }

  function resizeAndDrawCanvas(side) {
    const inner = $(`s-inner-${side}`);
    const canvas = $(`s-canvas-${side}`);
    if (!inner || !canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = inner.scrollWidth || inner.clientWidth;
    const h = Math.max(inner.scrollHeight, inner.clientHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const strokes = state.activeInk[side] || [];
    for (const st of strokes) {
      if (!st.pts || st.pts.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      if (st.erase) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      }
      ctx.beginPath();
      ctx.moveTo(st.pts[0][0], st.pts[0][1]);
      for (let i = 1; i < st.pts.length; i++) {
        ctx.lineTo(st.pts[i][0], st.pts[i][1]);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function setupInkPane(side) {
    const inner = $(`s-inner-${side}`);
    const canvas = $(`s-canvas-${side}`);
    if (!inner || !canvas || inner._inkReady) return;
    inner._inkReady = true;

    let drawing = false;
    let curStroke = null;
    let activePointerId = null;

    function getPos(e) {
      const rect = inner.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    }

    function canDraw(e) {
      if (e.pointerType === 'pen') return true;
      if (state.fingerDraw && (e.pointerType === 'touch' || e.pointerType === 'mouse')) return true;
      return false;
    }

    inner.addEventListener('pointerdown', (e) => {
      if (!canDraw(e)) return;
      // Don't draw if tapping a button/input while not in finger-pen mode
      if (e.pointerType !== 'pen' && e.target.closest('button, input, select, label, a')) return;
      e.preventDefault();
      drawing = true;
      activePointerId = e.pointerId;
      try { inner.setPointerCapture(e.pointerId); } catch {}
      const [x, y] = getPos(e);
      curStroke = {
        color: state.isEraser ? '#000' : state.penColor,
        width: state.isEraser ? 18 : state.isHighlighter ? 14 : state.penWidth,
        erase: state.isEraser,
        pts: [[x, y]],
      };
      if (!state.activeInk[side]) state.activeInk[side] = [];
      state.activeInk[side].push(curStroke);
      resizeAndDrawCanvas(side);
    }, { passive: false });

    inner.addEventListener('pointermove', (e) => {
      if (!drawing || e.pointerId !== activePointerId || !curStroke) return;
      e.preventDefault();
      const [x, y] = getPos(e);
      curStroke.pts.push([x, y]);
      resizeAndDrawCanvas(side);
    }, { passive: false });

    const endStroke = (e) => {
      if (!drawing || e.pointerId !== activePointerId) return;
      drawing = false;
      activePointerId = null;
      curStroke = null;
      const items = getCartItems();
      const q = items[state.solverIdx];
      if (q) saveJson(getInkKey(q.id, side), state.activeInk[side] || []);
    };
    inner.addEventListener('pointerup', endStroke);
    inner.addEventListener('pointercancel', endStroke);
  }

  function applyFingerModeUI() {
    const btn = $('btn-finger-mode');
    btn.textContent = `손가락 필기 ${state.fingerDraw ? 'ON' : 'OFF'}`;
    btn.classList.toggle('btn-yellow', state.fingerDraw);
    ['left', 'right'].forEach((side) => {
      const c = $(`s-canvas-${side}`);
      if (c) c.classList.toggle('finger-on', state.fingerDraw);
    });
  }

  function renderSolver() {
    const items = getCartItems();
    const pills = $('solver-pills');
    const leftC = $('s-left-content');
    const rightC = $('s-right-content');

    if (!items.length) {
      $('solver-q-meta').textContent = '문항 없음';
      pills.innerHTML = '';
      leftC.innerHTML = `<div style="text-align:center;padding:60px 20px;">
        <h3 style="margin:0 0 8px;">풀 문항이 장바구니에 없습니다</h3>
        <p style="color:#5A554A;font-size:13.5px;margin:0 0 16px;">[문항 선택 · 구성] 탭에서 문항을 담아 바로 풀어보세요.</p>
        <button class="btn btn-yellow" id="btn-s-go-build">문항 선택하러 가기</button>
      </div>`;
      rightC.innerHTML = '';
      $('btn-s-go-build').addEventListener('click', () => switchTab('builder'));
      state.activeInk = { left: [], right: [] };
      resizeAndDrawCanvas('left');
      resizeAndDrawCanvas('right');
      return;
    }

    if (state.solverIdx >= items.length) state.solverIdx = 0;
    const it = items[state.solverIdx];
    const a = accNum(it);
    const exps = getExpImgs(it);
    const userAns = state.solverAnswers[it.id] || '';
    const isExpOpen = !!state.solverExpOpen[it.id];
    const realAns = String(it.answer || '').trim();
    const isObj = ['1', '2', '3', '4', '5'].includes(realAns) || it.qnum <= 15 || (it.qnum >= 23 && it.qnum <= 28);

    $('solver-title').textContent = `${it.grade} ${it.year} ${shortTitle(it.title)} — ${it.qnum}번`;
    $('solver-q-meta').textContent = `${it.points ? it.points + '점 · ' : ''}${it.domain || '수학'}${a != null ? ` · 정답률 ${a.toFixed(1)}%` : ''}`;

    pills.innerHTML = items
      .map((x, i) => {
        const ua = state.solverAnswers[x.id];
        const ra = String(x.answer || '').trim();
        let cls = 's-pill';
        if (i === state.solverIdx) cls += ' active';
        if (ua && ra) cls += ua === ra ? ' ok' : ' bad';
        return `<button class="${cls}" data-idx="${i}">${String(i + 1).padStart(2, '0')}번 (${x.qnum})</button>`;
      })
      .join('');
    pills.querySelectorAll('.s-pill').forEach((p) => {
      p.addEventListener('click', () => {
        state.solverIdx = Number(p.dataset.idx);
        renderSolver();
      });
    });

    // Left: Question image
    leftC.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center;">
        <span class="tag tag-pts">${it.points ? esc(it.points) + '점' : '배점 -'}</span>
        ${it.domain ? `<span class="tag tag-dom">${esc(it.domain)}</span>` : ''}
        ${a != null ? `<span class="tag ${accTagClass(a)}">정답률 ${a.toFixed(1)}%</span>` : ''}
        <span style="font-size:12px;color:#8D8779;margin-left:auto;">필기가 문제 위에 붙어 스크롤을 따라갑니다</span>
      </div>
      ${it.intent ? `<div style="font-size:12.5px;padding:7px 10px;background:#FFFDF0;border:1px solid #DED7C3;margin-bottom:12px;"><b>[출제의도]</b> ${esc(it.intent)}</div>` : ''}
      <img id="solver-q-img" src="${esc(it.q_img_rel)}" alt="${esc(it.qnum)}번 문제" style="width:100%;height:auto;display:block;background:#fff;" />
    `;

    // Right: Answer input + Check + Official Explanation Image
    const checkedHtml = userAns
      ? realAns
        ? userAns === realAns
          ? `<div style="padding:10px 12px;background:#E9F6F2;border:1.5px solid #0E7C61;color:#0E7C61;font-weight:800;font-size:14px;margin-top:8px;">정답입니다! (정답: ${esc(isObj && ['1','2','3','4','5'].includes(realAns) ? CIRCLED[Number(realAns)-1] : realAns)})</div>`
          : `<div style="padding:10px 12px;background:#FCEEF3;border:1.5px solid #A6264E;color:#A6264E;font-weight:800;font-size:14px;margin-top:8px;">오답입니다. 내 답: ${esc(userAns)} / 정답: ${esc(isObj && ['1','2','3','4','5'].includes(realAns) ? CIRCLED[Number(realAns)-1] : realAns)}</div>`
        : `<div style="padding:10px 12px;background:#FFF6DF;border:1px solid #E7CA7E;font-size:13px;margin-top:8px;">저장된 답: <b>${esc(userAns)}</b> (이 회차 정답 메타데이터 없음)</div>`
      : '';

    const choicesRateHtml =
      it.choices && it.choices.length === 5 && (isExpOpen || (userAns && realAns))
        ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;">
            ${it.choices
              .map((v, idx) => {
                const hit = String(idx + 1) === realAns;
                return `<span class="tag ${hit ? 'tag-acc-ok' : ''}">${CIRCLED[idx]} ${v !== '' ? esc(v) + '%' : '-'}</span>`;
              })
              .join('')}
          </div>`
        : '';

    rightC.innerHTML = `
      <div style="font-size:13px;font-weight:800;color:#22201B;margin-bottom:6px;">정답 입력 및 확인</div>
      ${
        isObj
          ? `<div class="ans-choice-grid">
              ${CIRCLED.map((sym, idx) => {
                const val = String(idx + 1);
                let cls = 'ans-c-btn';
                if (userAns === val) {
                  cls += realAns ? (val === realAns ? ' correct' : ' wrong') : ' sel';
                } else if (userAns && realAns && val === realAns) {
                  cls += ' correct';
                }
                return `<button class="${cls}" data-ans="${val}">${sym}</button>`;
              }).join('')}
            </div>`
          : `<div style="display:flex;gap:8px;margin:10px 0;">
              <input id="short-ans-inp" class="f-input" style="flex:1;" placeholder="단답형 정답 입력 (숫자)" value="${esc(userAns)}" />
              <button class="btn btn-yellow" id="btn-check-short">채점</button>
            </div>`
      }
      ${checkedHtml}
      ${choicesRateHtml}

      <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
        <button class="btn btn-yellow" id="btn-toggle-exp" style="flex:1;">
          ${isExpOpen ? '해설서 캡쳐 닫기' : '정답 및 해설서 캡쳐 보기'}
        </button>
        <button class="btn btn-sm" id="btn-prev-q" ${state.solverIdx === 0 ? 'disabled' : ''}>← 이전</button>
        <button class="btn btn-sm" id="btn-next-q" ${state.solverIdx >= items.length - 1 ? 'disabled' : ''}>다음 →</button>
      </div>

      ${
        isExpOpen
          ? `<div class="solver-exp-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <b style="font-size:13.5px;">공식 해설서 캡쳐 (${it.qnum}번${it.exp_from_odd ? ' · 홀수형 해설 매핑' : ''})</b>
                ${realAns ? `<span class="tag tag-acc-ok">정답 ${esc(realAns)}</span>` : ''}
              </div>
              ${
                exps.length
                  ? exps.map((src) => `<img class="solver-exp-img" src="${esc(src)}" alt="공식 해설서" />`).join('')
                  : '<div style="margin-top:8px;font-size:13px;color:#8D8779;">별도 해설 PDF가 없는 회차입니다(짝수형 등).</div>'
              }
            </div>`
          : ''
      }

      <div style="margin-top:18px;border-top:1px dashed #DED7C3;padding-top:10px;font-size:12px;color:#8D8779;">
        연습장 영역 — 아래로 길게 내려서 자유롭게 필기할 수 있습니다. (Apple Pencil 바로 필기 / 손가락은 상단 버튼 ON)
      </div>
    `;

    // Wire answer buttons
    rightC.querySelectorAll('.ans-c-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.solverAnswers[it.id] = b.dataset.ans;
        saveJson(STORAGE_KEYS.SOLVER_ANS, state.solverAnswers);
        renderSolver();
      });
    });
    const shortBtn = $('btn-check-short');
    if (shortBtn) {
      shortBtn.addEventListener('click', () => {
        const val = $('short-ans-inp').value.trim();
        if (!val) return;
        state.solverAnswers[it.id] = val;
        saveJson(STORAGE_KEYS.SOLVER_ANS, state.solverAnswers);
        renderSolver();
      });
    }
    $('btn-toggle-exp').addEventListener('click', () => {
      state.solverExpOpen[it.id] = !state.solverExpOpen[it.id];
      renderSolver();
    });
    $('btn-prev-q').addEventListener('click', () => {
      if (state.solverIdx > 0) {
        state.solverIdx--;
        renderSolver();
      }
    });
    $('btn-next-q').addEventListener('click', () => {
      if (state.solverIdx < items.length - 1) {
        state.solverIdx++;
        renderSolver();
      }
    });

    // Restore ink strokes for this question
    state.activeInk.left = loadJson(getInkKey(it.id, 'left'), []);
    state.activeInk.right = loadJson(getInkKey(it.id, 'right'), []);

    setupInkPane('left');
    setupInkPane('right');
    applyFingerModeUI();

    const redrawBoth = () => {
      resizeAndDrawCanvas('left');
      resizeAndDrawCanvas('right');
    };
    requestAnimationFrame(redrawBoth);
    const qImg = $('solver-q-img');
    if (qImg) qImg.addEventListener('load', () => resizeAndDrawCanvas('left'));
    rightC.querySelectorAll('.solver-exp-img').forEach((im) => {
      im.addEventListener('load', () => resizeAndDrawCanvas('right'));
    });
  }

  // ==================== TAB 4: SAVED WORKSHEETS ====================
  function saveCurrentSet() {
    const items = getCartItems();
    if (!items.length) {
      toast('저장할 문항을 먼저 담아 주세요.');
      return;
    }
    const defaultName = $('ws-title').value.trim() || `맞춤 학습지 (${todayStr()})`;
    const name = prompt('저장할 학습지 이름을 입력하세요:', defaultName);
    if (!name) return;

    const sets = loadJson(STORAGE_KEYS.SAVED_SETS, []);
    sets.unshift({
      id: Date.now().toString(36),
      name: name.trim(),
      createdAt: todayStr(),
      ids: state.cartIds.slice(),
      meta: getWsMeta(),
    });
    saveJson(STORAGE_KEYS.SAVED_SETS, sets);
    toast(`'${name.trim()}' 학습지를 저장했습니다.`);
  }

  function renderSavedSets() {
    const wrap = $('saved-list');
    const sets = loadJson(STORAGE_KEYS.SAVED_SETS, []);
    if (!sets.length) {
      wrap.innerHTML = `<div style="text-align:center;padding:36px;color:#8D8779;font-size:13.5px;">
        아직 저장된 학습지가 없습니다. [문항 선택 · 구성] 탭에서 문항을 담은 뒤 <b>[현재 구성 저장하기]</b>를 눌러 보세요.
      </div>`;
      return;
    }

    wrap.innerHTML = sets
      .map((s) => {
        const pts = s.ids.reduce((sum, id) => sum + (Number(state.byId.get(id)?.points) || 0), 0);
        return `<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border:1.5px solid #DED7C3;background:#FFFDF5;margin-bottom:10px;">
          <div>
            <div style="font-size:15px;font-weight:800;">${esc(s.name)}</div>
            <div style="font-size:12px;color:#5A554A;margin-top:2px;">${esc(s.createdAt)} · ${s.ids.length}문항 · 총 ${pts}점</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm btn-yellow btn-load-ws" data-id="${esc(s.id)}">학습지 열기</button>
            <button class="btn btn-sm btn-ink btn-load-solve" data-id="${esc(s.id)}">바로 풀기</button>
            <button class="btn btn-sm btn-del-set" data-id="${esc(s.id)}">삭제</button>
          </div>
        </div>`;
      })
      .join('');

    wrap.querySelectorAll('.btn-load-ws').forEach((b) => {
      b.addEventListener('click', () => loadSavedSet(b.dataset.id, 'worksheet'));
    });
    wrap.querySelectorAll('.btn-load-solve').forEach((b) => {
      b.addEventListener('click', () => loadSavedSet(b.dataset.id, 'solver'));
    });
    wrap.querySelectorAll('.btn-del-set').forEach((b) => {
      b.addEventListener('click', () => {
        const next = loadJson(STORAGE_KEYS.SAVED_SETS, []).filter((x) => x.id !== b.dataset.id);
        saveJson(STORAGE_KEYS.SAVED_SETS, next);
        renderSavedSets();
        toast('저장된 학습지를 삭제했습니다.');
      });
    });
  }

  function loadSavedSet(setId, targetTab) {
    const sets = loadJson(STORAGE_KEYS.SAVED_SETS, []);
    const s = sets.find((x) => x.id === setId);
    if (!s) return;
    state.cartIds = s.ids.filter((id) => state.byId.has(id));
    saveJson(STORAGE_KEYS.CART, state.cartIds);
    if (s.meta) {
      $('ws-school').value = s.meta.school || '';
      $('ws-title').value = s.meta.title || s.name;
      $('ws-sub').value = s.meta.sub || '';
      $('ws-badge').value = s.meta.badge || '기출 적용 학습지';
      $('ws-theme').value = s.meta.theme || '';
      $('ws-gap').value = s.meta.gap || '14mm';
      $('ws-show-tags').checked = s.meta.showTags !== false;
    }
    updateCartUI();
    renderTable();
    state.solverIdx = 0;
    switchTab(targetTab);
    toast(`'${s.name}' (${state.cartIds.length}문항) 불러옴`);
  }

  // ==================== EVENT WIRING ====================
  function initEvents() {
    document.querySelectorAll('.nav-tab').forEach((b) => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });
    $('btn-reload-db').addEventListener('click', () => loadDB(true));

    ['f-grade', 'f-year', 'f-domain', 'f-pts', 'f-acc', 'f-sort'].forEach((id) => {
      $(id).addEventListener('change', () => applyFilters(true));
    });
    let kwTimer = null;
    $('f-kw').addEventListener('input', () => {
      clearTimeout(kwTimer);
      kwTimer = setTimeout(() => applyFilters(true), 160);
    });

    $('btn-pg-prev').addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        renderTable();
      }
    });
    $('btn-pg-next').addEventListener('click', () => {
      state.page++;
      renderTable();
    });

    $('btn-auto-pick').addEventListener('click', autoPickTen);
    $('btn-cart-clear').addEventListener('click', () => {
      state.cartIds = [];
      saveJson(STORAGE_KEYS.CART, []);
      updateCartUI();
      renderTable();
      toast('장바구니를 비웠습니다.');
    });
    $('btn-go-worksheet').addEventListener('click', () => switchTab('worksheet'));
    $('btn-go-solver').addEventListener('click', () => {
      state.solverIdx = 0;
      switchTab('solver');
    });
    $('btn-save-set').addEventListener('click', saveCurrentSet);

    // Worksheet controls
    ['ws-school', 'ws-title', 'ws-sub', 'ws-badge', 'ws-theme', 'ws-show-tags'].forEach((id) => {
      const el = $(id);
      el.addEventListener(el.tagName === 'INPUT' && el.type === 'text' ? 'input' : 'change', renderWorksheet);
    });
    const gapSlider = $('ws-gap');
    gapSlider.addEventListener('input', () => {
      if ($('ws-gap-val')) $('ws-gap-val').textContent = `${gapSlider.value}mm`;
    });
    gapSlider.addEventListener('change', renderWorksheet);
    $('btn-ws-gap-reset').addEventListener('click', () => {
      state.qGaps = {};
      state.qBreaks = {};
      state.wsScale = 100;
      saveJson(STORAGE_KEYS.Q_GAPS, {});
      saveJson(STORAGE_KEYS.Q_BREAKS, {});
      saveJson(STORAGE_KEYS.WS_SCALE, 100);
      gapSlider.value = '24';
      if ($('ws-gap-val')) $('ws-gap-val').textContent = '24mm';
      if ($('ws-scale-val')) $('ws-scale-val').textContent = '100%';
      renderWorksheet();
      toast('여백·단 나눔·문항 크기를 모두 기본값으로 초기화했습니다.');
    });
    const setScale = (next) => {
      state.wsScale = Math.max(65, Math.min(115, next));
      saveJson(STORAGE_KEYS.WS_SCALE, state.wsScale);
      if ($('ws-scale-val')) $('ws-scale-val').textContent = `${state.wsScale}%`;
      renderWorksheet();
    };
    $('btn-ws-scale-dn').addEventListener('click', () => setScale(state.wsScale - 5));
    $('btn-ws-scale-up').addEventListener('click', () => setScale(state.wsScale + 5));
    $('btn-ws-autofill').addEventListener('click', autoFillAllCols);
    $('btn-ws-order').addEventListener('click', () => {
      state.ordPanelOpen = !state.ordPanelOpen;
      $('btn-ws-order').classList.toggle('btn-yellow', state.ordPanelOpen);
      renderWsOrderPanel();
    });
    $('btn-ws-export-html').addEventListener('click', exportWorksheetHtml);
    $('btn-ws-print-q').addEventListener('click', () => printWorksheet(false));
    $('btn-ws-print-a').addEventListener('click', () => printWorksheet(true));

    // Ink toolbar
    $('btn-finger-mode').addEventListener('click', () => {
      state.fingerDraw = !state.fingerDraw;
      applyFingerModeUI();
      toast(state.fingerDraw ? '손가락 필기 ON (두 손가락/스크롤 잠금)' : '손가락 필기 OFF (터치 스크롤 · Apple Pencil 필기)');
    });
    document.querySelectorAll('.color-dot').forEach((d) => {
      d.addEventListener('click', () => {
        document.querySelectorAll('.color-dot').forEach((x) => x.classList.remove('active'));
        d.classList.add('active');
        state.penColor = d.dataset.c;
        state.isHighlighter = d.dataset.hl === '1';
        state.isEraser = false;
        $('btn-ink-erase').classList.remove('btn-yellow');
      });
    });
    $('btn-ink-erase').addEventListener('click', () => {
      state.isEraser = !state.isEraser;
      $('btn-ink-erase').classList.toggle('btn-yellow', state.isEraser);
    });
    $('btn-ink-clear').addEventListener('click', () => {
      const items = getCartItems();
      const it = items[state.solverIdx];
      if (!it) return;
      state.activeInk = { left: [], right: [] };
      saveJson(getInkKey(it.id, 'left'), []);
      saveJson(getInkKey(it.id, 'right'), []);
      resizeAndDrawCanvas('left');
      resizeAndDrawCanvas('right');
      toast('현재 문항의 필기를 지웠습니다.');
    });

    window.addEventListener('resize', () => {
      if (state.activeTab === 'solver') {
        resizeAndDrawCanvas('left');
        resizeAndDrawCanvas('right');
      }
    });
  }

  restoreWsMeta();
  initEvents();
  loadDB(false);
})();
