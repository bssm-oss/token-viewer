// ────────────────────────────────────────────
// 설정
// ────────────────────────────────────────────
const TOKEN_KEYWORDS = [
  'token', 'jwt', 'auth', 'access', 'refresh',
  'bearer', 'session', 'credential', 'apikey', 'api_key'
];

let allData       = {};
let currentFilter = 'all';
let searchQuery   = '';
let currentTabId  = null;

// ────────────────────────────────────────────
// LocalStorage 읽기
// ────────────────────────────────────────────
async function getLocalStorageData() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  const [result] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        // ✅ null / undefined 키 방어
        if (key == null) continue;
        const val = localStorage.getItem(key);
        data[key] = val ?? '';
      }
      return data;
    }
  });

  return { data: result?.result ?? {}, url: tab.url, tabId: tab.id };
}

// ────────────────────────────────────────────
// LocalStorage 항목 삭제
// ────────────────────────────────────────────
async function removeItem(tabId, key) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (k) => localStorage.removeItem(k),
    args: [key]
  });
}

// ────────────────────────────────────────────
// LocalStorage 전체 삭제
// ────────────────────────────────────────────
async function clearAll(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => localStorage.clear()
  });
}

// ────────────────────────────────────────────
// JWT 판별 & 디코딩
// ────────────────────────────────────────────
function isJWT(value) {
  // ✅ value가 문자열인지 먼저 확인
  if (typeof value !== 'string') return false;
  return /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*$/.test(value.trim());
}

function decodeJWT(token) {
  try {
    const parts = token.trim().split('.');
    if (parts.length !== 3) return null;

    const decode = (s) => {
      s = s.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(atob(s));
    };

    return { header: decode(parts[0]), payload: decode(parts[1]) };
  } catch {
    return null;
  }
}

// ────────────────────────────────────────────
// 만료 시간 포맷
// ────────────────────────────────────────────
function formatExpiry(exp) {
  const date     = new Date(exp * 1000);
  const diff     = date - Date.now();
  const abs      = Math.abs(diff);
  const mins     = Math.floor(abs / 60000);
  const hours    = Math.floor(mins / 60);
  const days     = Math.floor(hours / 24);

  const humanDiff = days  > 0 ? `${days}일`
                  : hours > 0 ? `${hours}시간 ${mins % 60}분`
                  :             `${mins}분`;

  return {
    label:     date.toLocaleString('ko-KR'),
    diffText:  diff < 0 ? `만료됨 (${humanDiff} 전)` : `${humanDiff} 후 만료`,
    isExpired: diff < 0
  };
}

// ────────────────────────────────────────────
// 유틸
// ────────────────────────────────────────────
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// ✅ key가 null/undefined/비문자열이어도 안전하게 처리
const isTokenKey = (key) => {
  if (typeof key !== 'string') return false;
  const lower = key.toLowerCase();
  return TOKEN_KEYWORDS.some(kw => lower.includes(kw));
};

// ────────────────────────────────────────────
// 렌더링
// ────────────────────────────────────────────
function renderList(data, tabId) {
  const list       = document.getElementById('tokenList');
  const emptyState = document.getElementById('emptyState');
  const badge      = document.getElementById('countBadge');

  list.innerHTML = '';

  // ✅ entries 생성 시 key가 유효한 문자열인 것만 허용
  let entries = Object.entries(data).filter(
    ([k, v]) => typeof k === 'string' && typeof v === 'string'
  );

  if (currentFilter === 'token') {
    entries = entries.filter(([k]) => isTokenKey(k));
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    // ✅ toLowerCase 호출 전 타입 보장됨 (위에서 필터했으므로)
    entries = entries.filter(([k]) => k.toLowerCase().includes(q));
  }

  badge.textContent = entries.length;

  if (entries.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  entries.forEach(([key, value]) => {
    const tokenKey = isTokenKey(key);
    const jwt      = isJWT(value) ? decodeJWT(value) : null;
    const expiry   = jwt?.payload?.exp ? formatExpiry(jwt.payload.exp) : null;

    const card = document.createElement('div');
    card.className = `token-item${tokenKey ? ' is-token' : ''}`;

    card.innerHTML = `
      <div class="item-header">
        <div class="item-key">
          ${tokenKey ? '<span class="token-badge">TOKEN</span>' : ''}
          <span class="key-name" title="${esc(key)}">${esc(key)}</span>
        </div>
        <div class="item-actions">
          <button class="icon-btn copy-btn"   title="복사">📋</button>
          <button class="icon-btn delete-btn" title="삭제">🗑️</button>
        </div>
      </div>

      <div class="item-value">
        ${jwt ? `
          <div class="jwt-decoded">
            ${expiry ? `
              <div class="expiry-badge ${expiry.isExpired ? 'expired' : 'valid'}">
                ⏰ ${esc(expiry.diffText)} · ${esc(expiry.label)}
              </div>
            ` : ''}
            <div class="jwt-section">
              <span class="jwt-label">Header</span>
              <pre>${esc(JSON.stringify(jwt.header, null, 2))}</pre>
            </div>
            <div class="jwt-section">
              <span class="jwt-label">Payload</span>
              <pre>${esc(JSON.stringify(jwt.payload, null, 2))}</pre>
            </div>
          </div>
          <details class="raw-toggle">
            <summary>원본 토큰</summary>
            <div class="raw-value">${esc(value)}</div>
          </details>
        ` : `
          <div class="raw-value">${esc(value)}</div>
        `}
      </div>
    `;

    // 복사
    card.querySelector('.copy-btn').addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(value);
        const btn = e.currentTarget;
        btn.textContent = '✅';
        setTimeout(() => (btn.textContent = '📋'), 1500);
      } catch {
        alert('클립보드 복사에 실패했습니다.');
      }
    });

    // 삭제
    card.querySelector('.delete-btn').addEventListener('click', async () => {
      if (!confirm(`"${key}" 항목을 삭제할까요?`)) return;
      await removeItem(tabId, key);
      await refresh();
    });

    list.appendChild(card);
  });
}

// ────────────────────────────────────────────
// 새로고침
// ────────────────────────────────────────────
async function refresh() {
  try {
    const { data, url, tabId } = await getLocalStorageData();
    allData      = data;
    currentTabId = tabId;

    try {
      document.getElementById('currentUrl').textContent =
        new URL(url).hostname || url;
    } catch {
      document.getElementById('currentUrl').textContent = url;
    }

    renderList(data, tabId);
  } catch (err) {
    document.getElementById('tokenList').innerHTML = `
      <div class="error-card">
        ⚠️ 이 페이지에서는 LocalStorage에 접근할 수 없습니다.
        <small>${esc(err.message)}</small>
      </div>
    `;
    document.getElementById('countBadge').textContent = '0';
  }
}

// ────────────────────────────────────────────
// 초기화
// ────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await refresh();

  // 검색
  document.getElementById('searchInput').addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    renderList(allData, currentTabId);
  });

  // 필터 토글
  document.getElementById('allBtn').addEventListener('click', () => {
    currentFilter = 'all';
    document.getElementById('allBtn').classList.add('active');
    document.getElementById('tokenBtn').classList.remove('active');
    renderList(allData, currentTabId);
  });

  document.getElementById('tokenBtn').addEventListener('click', () => {
    currentFilter = 'token';
    document.getElementById('tokenBtn').classList.add('active');
    document.getElementById('allBtn').classList.remove('active');
    renderList(allData, currentTabId);
  });

  // 새로고침
  document.getElementById('refreshBtn').addEventListener('click', refresh);

  // 전체 삭제
  document.getElementById('clearBtn').addEventListener('click', async () => {
    if (!confirm('LocalStorage의 모든 항목을 삭제할까요?')) return;
    await clearAll(currentTabId);
    await refresh();
  });
});