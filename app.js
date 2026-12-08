// State Penyimpanan Data
const state = {
  activeTab: 'AM',       // 'AM' | 'AS' | 'TOKO'
  struktur: [],          // [{ KODE, TOKO, AS, AM, CAB, KET, KD_GUDANG, NAMA_CAB }]
  storeMap: {},          // KODE -> row struktur
  gudangToCab: {},       // G137 -> JKT2, G080 -> PWK, dll.
  mrbByStoreAll: {},     // KODE -> total Order semua item
  mrbByStoreMatched: {}, // KODE -> total Order item yang cocok dengan realtime
  mrbRawRows: [],        // Simpan baris MRB untuk re-kalkulasi
  realtimeByGudang: {},  // G137 -> { lastUpdate, stores: { KODE: { qty, rp, stock } } }
  realtimeSkus: new Set(),
  currentPage: 1,
  lastComputedRows: []   // Untuk export CSV seluruh data terfilter
};

function $(id) {
  return document.getElementById(id);
}

function onEl(id, eventName, handler) {
  const el = $(id);
  if (el) el.addEventListener(eventName, handler);
}

const REALTIME_TO_MRB_SKU = {
  'MR.BREAD TAWAR': '10029536',
  'MR.BREAD COKLAT KEJU': '10029542',
  'MR.BREAD PISANG CKLT': '10029543',
  'MR.BRD RT.SBK KJU150': '10029545',
  'MR.BREAD TAWAR KUPAS': '10031694',
  'MR.BRD ROTI KASUR150': '10033661',
  'MR.BREAD TW.KPS PAND': '20001203',
  'M.BRD RK KBNSI 6S180': '20010387',
  'M.BRD RK CKLAT 6S180': '20015478',
  'MR.BREAD MANIS CHO 4': '20020008',
  'M/B PDN C/SRKY 4S130': '20041084',
  'MR.BRD TWR GANDUM MS': '20042205',
  'M/B SANDW.CKLT SPCL': '20064211',
  'M.BRD RK C/KJU 4S130': '20069665',
  'M.BRD RK C/SSU 4S130': '20070168',
  'MR.BRD KSR CHO BNANA': '20074955',
  'MR.BRD SANDW KR.KJU': '20087513',
  'MR.BRD SISIR MRGARIN': '20096536',
  'MR.BRD SISIR COKELAT': '20104117',
  'MR.BREAD TAWAR TEBAL': '20117083',
  'MR.BRD SBK SOFT CHSE': '20127047',
  'MR.BRD SNDW MRGRN': '20127597',
  'MR.BRD ISI KEJU SUSU': '20129486',
  'MR.BRD RT ISI DG AYM': '20134627',
  'MR.BRD TAWAR TEBAL4S': '20135659',
  'MR.BRD TWR KUPAS 15S': '20135734',
  'MR.BREAD SOFT CHOCO': '20136705',
  'MR.BREAD CKLT KCNG': '20137419',
  'MR.BREAD MUNG BEAN': '20138653',
  'MR.BREAD SOFT SRKAYA': '20139188',
  'MR.BREAD CRM MEISES': '20140129'
};

// Pemetaan Nama Item Realtime -> Kode SKU di MRB QTY
function mapRealtimeItemToKeywords(rtName) {
  const n = (rtName || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!n) return [];
  if (REALTIME_TO_MRB_SKU[n]) return [REALTIME_TO_MRB_SKU[n]];

  const matched = [];
  for (const [rtKey, skuCode] of Object.entries(REALTIME_TO_MRB_SKU)) {
    if (n.includes(rtKey) || rtKey.includes(n)) {
      matched.push(skuCode);
    }
  }
  if (matched.length > 0) return [...new Set(matched)];

  if (n.includes('KBNSI') && n.includes('180')) return ['20010387'];
  if (n.includes('CKLAT') && n.includes('180')) return ['20015478'];
  if (n.includes('C/SSU') && n.includes('130')) return ['20070168'];
  if (n.includes('C/KJU') && n.includes('130')) return ['20069665'];
  if (n.includes('SBK') && n.includes('KJU') && n.includes('150')) return ['10029545'];
  return [n];
}

// Format Angka Ribuan
const fmt = (num) => Math.round(num || 0).toLocaleString('en-US');

// Gradasi Warna Modern (Coral Soft -> Warm Amber -> Emerald Soft)
function getHeatmapColor(val, min, max, invert = false) {
  if (max === min) return '#fef3c7';
  let ratio = (val - min) / (max - min);
  if (invert) ratio = 1 - ratio;
  let r, g, b;
  if (ratio < 0.5) {
    const t = ratio * 2;
    r = Math.round(254 + (254 - 254) * t);
    g = Math.round(165 + (243 - 165) * t);
    b = Math.round(165 + (199 - 165) * t);
  } else {
    const t = (ratio - 0.5) * 2;
    r = Math.round(254 + (167 - 254) * t);
    g = Math.round(243 + (243 - 243) * t);
    b = Math.round(199 + (208 - 199) * t);
  }
  return `rgb(${r}, ${g}, ${b})`;
}

// Toggle Menu Upload
onEl('btnToggleUpload', 'click', (e) => {
  const sec = $('uploadSection');
  if (!sec) return;
  sec.classList.toggle('hidden');
  e.currentTarget.textContent = sec.classList.contains('hidden') ? '▼ Tampilkan Menu Upload' : '▲ Sembunyikan Menu Upload';
});

// Switch Tab (AM / AS / TOKO) via Delegation
function handleTabSwitch(tabName) {
  if (!tabName) return;
  document.querySelectorAll('.tab-btn').forEach(b => {
    const isMatch = b.dataset.tab === tabName;
    b.classList.toggle('active-tab', isMatch);
    b.classList.toggle('inactive-tab', !isMatch);
  });

  state.activeTab = tabName;
  state.currentPage = 1;
  updateFilterVisibilityAndSortOptions();
  renderDashboard();
}

document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.tab-btn');
  if (tabBtn && tabBtn.dataset.tab) {
    handleTabSwitch(tabBtn.dataset.tab);
  }
});

function updateFilterVisibilityAndSortOptions() {
  const tab = state.activeTab;
  const wrapAs = $('wrapFilterAs');
  const wrapKet = $('wrapFilterKet');
  const wrapStatus = $('wrapFilterStatus');
  const wrapSearch = $('wrapSearchToko');
  const sortSelect = $('sortBy');

  if (wrapAs) wrapAs.classList.toggle('hidden', tab === 'AM');
  if (wrapKet) wrapKet.classList.toggle('hidden', tab !== 'TOKO');
  if (wrapStatus) wrapStatus.classList.toggle('hidden', tab !== 'TOKO');
  if (wrapSearch) wrapSearch.classList.toggle('hidden', tab !== 'TOKO');

  if (sortSelect) {
    if (tab === 'TOKO') {
      sortSelect.innerHTML = [
        '<option value="SALES_QTY_ASC">SALES QTY (Terkecil → Terbesar)</option>',
        '<option value="SALES_QTY_DESC">SALES QTY (Terbesar → Terkecil)</option>',
        '<option value="STOK_DESC">STOK (Terbesar → Terkecil)</option>',
        '<option value="PCT_SOLD_DESC">%SOLD (Terbesar → Terkecil)</option>',
        '<option value="PCT_SOLD_ASC">%SOLD (Terkecil → Terbesar)</option>',
        '<option value="KDTK_ASC">KDTK (A → Z)</option>'
      ].join('');
    } else {
      sortSelect.innerHTML = [
        '<option value="SPD_ASC">SPD (Terkecil → Terbesar)</option>',
        '<option value="SPD_DESC">SPD (Terbesar → Terkecil)</option>',
        '<option value="SALES_RPH_DESC">SALES RPH (Terbesar)</option>',
        '<option value="STOK_DESC">STOK (Terbesar)</option>',
        '<option value="NO_SALES_DESC">TOKO NO SALES (Terbesar)</option>',
        `<option value="CODE_ASC">${tab} (A → Z)</option>`
      ].join('');
    }
  }
}

function showEmptyTableMessage(msg) {
  if ($('paginationBar')) $('paginationBar').classList.add('hidden');
  if ($('tableHead')) $('tableHead').innerHTML = '';
  if ($('tableBody')) {
    $('tableBody').innerHTML = `<tr><td colspan="12" class="text-center py-8 text-gray-500">${msg}</td></tr>`;
  }
}

// Reset Per Bagian Data (Independen)
function resetStrukturOnly(rerender = true) {
  state.struktur = [];
  state.storeMap = {};
  state.gudangToCab = {};
  state.currentPage = 1;
  state.lastComputedRows = [];

  if ($('fileStruktur')) $('fileStruktur').value = '';
  if ($('statusStruktur')) $('statusStruktur').innerHTML = '<span class="text-amber-600">Belum diupload</span>';
  if ($('filterCab')) $('filterCab').innerHTML = '<option value="ALL">SEMUA CABANG</option>';
  if ($('filterAm')) $('filterAm').innerHTML = '<option value="ALL">SEMUA AM</option>';
  if ($('filterAs')) $('filterAs').innerHTML = '<option value="ALL">SEMUA AS</option>';
  if ($('filterKet')) $('filterKet').innerHTML = '<option value="ALL">SEMUA</option>';

  if (rerender) {
    updateBranchBadges();
    showEmptyTableMessage('Master Struktur telah direset. Silakan upload kembali file <b>struktur_update.csv</b> (data MRB QTY & Realtime tetap tersimpan).');
  }
}

function resetMrbOnly(rerender = true) {
  state.mrbByStoreAll = {};
  state.mrbByStoreMatched = {};
  state.mrbRawRows = [];
  state.currentPage = 1;

  if ($('fileMrb')) $('fileMrb').value = '';
  if ($('statusMrb')) $('statusMrb').innerHTML = '<span class="text-amber-600">Belum diupload</span>';

  if (rerender && state.struktur.length > 0) {
    renderDashboard();
  }
}

function resetRealtimeOnly(rerender = true) {
  state.realtimeByGudang = {};
  state.realtimeSkus.clear();
  state.currentPage = 1;

  if ($('txtRealtimeInput')) $('txtRealtimeInput').value = '';
  if ($('fileRealtime')) $('fileRealtime').value = '';
  if ($('statusRealtime')) $('statusRealtime').innerHTML = '<span class="text-amber-600">Belum ada teks realtime (0 Cabang)</span>';
  if ($('branchBadges')) $('branchBadges').innerHTML = '';

  recomputeMrb();
  if (rerender && state.struktur.length > 0) {
    renderDashboard();
  }
}

onEl('btnResetStruktur', 'click', () => resetStrukturOnly(true));
onEl('btnResetMrb', 'click', () => resetMrbOnly(true));
onEl('btnResetRealtime', 'click', () => resetRealtimeOnly(true));

// Reset Semua Data
onEl('btnResetAll', 'click', () => {
  resetStrukturOnly(false);
  resetMrbOnly(false);
  resetRealtimeOnly(false);
  showEmptyTableMessage('Semua data telah direset. Silakan upload kembali file Anda.');
});

// 1. Parse struktur_update.csv (Resilient to delimiter, BOM, casing & errors)
function pickCol(rowMap, candidates) {
  for (const cand of candidates) {
    const target = cand.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    for (const [k, v] of Object.entries(rowMap)) {
      if (k.replace(/[^A-Z0-9]/gi, '').toUpperCase() === target) {
        return (v ?? '').toString().trim();
      }
    }
  }
  return '';
}

onEl('fileStruktur', 'change', (e) => {
  const file = e.target.files && e.target.files[0];
  const statusEl = $('statusStruktur');
  if (!file) return;

  if (statusEl) statusEl.innerHTML = `<span class="text-blue-600">⏳ Memproses ${file.name}...</span>`;

  const reader = new FileReader();
  reader.onerror = () => {
    if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Gagal membaca file. Jika dibuka di Excel, tutup dulu filenya.</span>`;
  };
  reader.onload = (evt) => {
    try {
      let rawText = (evt.target.result || '').replace(/^\uFEFF/, '');
      if (!rawText.trim()) {
        if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ File kosong.</span>`;
        return;
      }

      Papa.parse(rawText, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          state.struktur = [];
          state.storeMap = {};
          state.gudangToCab = {};

          (res.data || []).forEach(row => {
            const kode = pickCol(row, ['KODE', 'KDTK', 'KD_TOKO', 'KD TOKO']);
            const toko = pickCol(row, ['TOKO', 'NAMA_TOKO', 'NAMA TOKO']);
            const cab = pickCol(row, ['CAB', 'CABANG', 'KD_CAB', 'KD CAB']);
            const am = pickCol(row, ['AM']);
            const as = pickCol(row, ['AS']);
            const ket = pickCol(row, ['KET', 'DCI/IGR', 'DCI_IGR', 'STATUS']);
            const gudang = pickCol(row, ['KD GUDANG', 'KD_GUDANG', 'GUDANG']);
            const namaCab = pickCol(row, ['NAMA CAB', 'NAMA_CAB', 'NAMA CABANG']);

            if (kode && cab) {
              const item = { KODE: kode, TOKO: toko, AS: as, AM: am, CAB: cab, KET: ket, KD_GUDANG: gudang, NAMA_CAB: namaCab };
              state.struktur.push(item);
              state.storeMap[kode] = item;
              if (gudang) state.gudangToCab[gudang] = cab;
            }
          });

          if (state.struktur.length === 0) {
            const cols = (res.meta && res.meta.fields) ? res.meta.fields.join(', ') : 'tidak terdeteksi';
            if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ 0 baris valid (Kolom terbaca: ${cols}). Pastikan ada kolom KODE dan CAB.</span>`;
            return;
          }

          const cabCount = new Set(state.struktur.map(s => s.CAB)).size;
          if (statusEl) statusEl.innerHTML = `<span class="text-emerald-600">✔ ${state.struktur.length.toLocaleString()} toko (${cabCount} cabang) dimuat</span>`;
          updateBranchBadges();
          populateFilters();
          renderDashboard();
        },
        error: (err) => {
          if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Error CSV: ${err.message}</span>`;
        }
      });
    } catch (err) {
      if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Gagal memproses file: ${err.message}</span>`;
    }
  };
  reader.readAsText(file);
});

// 2. Parse MRB QTY xxxxx.csv
onEl('fileMrb', 'change', (e) => {
  const file = e.target.files && e.target.files[0];
  const statusEl = $('statusMrb');
  if (!file) return;

  if (statusEl) statusEl.innerHTML = `<span class="text-blue-600">⏳ Memproses file MRB QTY...</span>`;
  const reader = new FileReader();
  reader.onerror = () => {
    if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Gagal membaca file MRB QTY.</span>`;
  };
  reader.onload = (evt) => {
    try {
      const raw = (evt.target.result || '').replace(/^\uFEFF/, '');
      const lines = raw.split(/\r?\n/);
      let headerIdx = lines.findIndex(l => l.includes('Textbox29') && l.includes('Order'));
      if (headerIdx === -1) headerIdx = 3;
      const cleanCsv = lines.slice(headerIdx).join('\n');

      Papa.parse(cleanCsv, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          state.mrbRawRows = res.data || [];
          recomputeMrb();
          if (statusEl) statusEl.innerHTML = `<span class="text-emerald-600">✔ ${state.mrbRawRows.length.toLocaleString()} baris MRB dimuat</span>`;
          renderDashboard();
        },
        error: (err) => {
          if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Error MRB CSV: ${err.message}</span>`;
        }
      });
    } catch (err) {
      if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Gagal memproses file MRB: ${err.message}</span>`;
    }
  };
  reader.readAsText(file);
});

onEl('chkFilterSkuRealtime', 'change', () => {
  recomputeMrb();
  renderDashboard();
});

function recomputeMrb() {
  state.mrbByStoreAll = {};
  state.mrbByStoreMatched = {};

  const activeKeywords = [];
  state.realtimeSkus.forEach(skuName => {
    activeKeywords.push(...mapRealtimeItemToKeywords(skuName));
  });

  state.mrbRawRows.forEach(row => {
    const tb3 = (row['textbox3'] || row['Textbox3'] || '').toString().trim();
    const kode = tb3.split(' - ')[0].trim();
    if (!kode) return;

    const orderVal = parseFloat((row['Order'] || '0').toString().replace(/,/g, '')) || 0;
    if (orderVal === 0) return;

    state.mrbByStoreAll[kode] = (state.mrbByStoreAll[kode] || 0) + orderVal;

    const skuText = (row['textbox2'] || row['Textbox2'] || '').toString().toUpperCase();
    const tb2Text = (row['textbox2'] || row['Textbox2'] || '').toString().toUpperCase();
    const combinedSku = `${skuText} ${tb2Text}`;
    if (activeKeywords.length === 0 || activeKeywords.some(kw => combinedSku.includes(kw))) {
      state.mrbByStoreMatched[kode] = (state.mrbByStoreMatched[kode] || 0) + orderVal;
    }
  });
}

// 3. Input Teks Realtime Cabang (Paste / Ketik langsung multi-item & multi-halaman)
function upgradeRealtimeInputToTextarea() {
  const fileInput = $('fileRealtime');
  if (!fileInput || $('txtRealtimeInput')) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'space-y-2 mt-1';
  wrapper.innerHTML = [
    '<textarea id="txtRealtimeInput" rows="5" placeholder="Tempel (paste) teks laporan realtime di sini, contoh:\nBerikut Sales Item\nM.BRD RK KBNSI 6S180\nCabang: G137\nTOKO:F14R-CEMPAKA PU|   0|         0|   8" class="w-full text-xs font-mono p-2.5 border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"></textarea>',
    '<div class="flex items-center gap-2">',
    '<button type="button" id="btnProsesRealtimeText" class="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition">▶ Proses Teks Realtime</button>',
    '<button type="button" id="btnClearRealtimeText" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 transition">Bersihkan Teks</button>',
    '</div>'
  ].join('');

  fileInput.parentNode.replaceChild(wrapper, fileInput);
}

function handleProcessRealtimeText() {
  const ta = $('txtRealtimeInput');
  const statusEl = $('statusRealtime');
  const rawText = ta ? ta.value : '';
  if (!rawText.trim()) {
    if (statusEl) statusEl.innerHTML = '<span class="text-rose-600">✘ Teks realtime masih kosong. Silakan tempel teks terlebih dahulu.</span>';
    return;
  }
  if (statusEl) statusEl.innerHTML = '<span class="text-blue-600">⏳ Memproses teks realtime...</span>';
  try {
    parseRealtimeText(rawText.replace(/^\uFEFF/, ''));
    recomputeMrb();
    updateBranchBadges();
    renderDashboard();
  } catch (err) {
    if (statusEl) statusEl.innerHTML = `<span class="text-rose-600">✘ Gagal memproses teks realtime: ${err.message}</span>`;
  }
}

function normalizeTimestampSortKey(ts) {
  const m = (ts || '').trim().match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}:\d{2}:\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]} ${m[4]}`;
  return ts || '';
}

function parseRealtimeText(text) {
  const lines = (text || '').split(/\r?\n/);
  let currentItem = '';
  let currentGudang = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (/^berikut sales item/i.test(line)) {
      const sameLineItem = line.replace(/^berikut sales item\s*:?/i, '').trim();
      currentItem = sameLineItem || (lines[i + 1] || '').trim();
      if (currentItem) state.realtimeSkus.add(currentItem);
    } else if (/^cabang\s*:/i.test(line)) {
      currentGudang = line.replace(/^cabang\s*:/i, '').trim();
      if (!state.realtimeByGudang[currentGudang]) {
        state.realtimeByGudang[currentGudang] = { lastUpdate: '', stores: {} };
      }
    } else if (/^last update\s*:/i.test(line)) {
      const ts = line.replace(/^last update\s*:/i, '').trim();
      if (currentGudang && state.realtimeByGudang[currentGudang]) {
        const prevKey = normalizeTimestampSortKey(state.realtimeByGudang[currentGudang].lastUpdate);
        const nextKey = normalizeTimestampSortKey(ts);
        if (!prevKey || nextKey >= prevKey) {
          state.realtimeByGudang[currentGudang].lastUpdate = ts;
        }
      }
    } else if (/^toko\s*:/i.test(line) && currentGudang) {
      const parts = line.split('|');
      if (parts.length >= 4) {
        const kodePart = parts[0].replace(/^toko\s*:/i, '').trim();
        const kode = kodePart.split('-')[0].trim();
        const qty = parseFloat(parts[1].replace(/,/g, '').trim()) || 0;
        const rp = parseFloat(parts[2].replace(/,/g, '').trim()) || 0;
        const stock = parseFloat(parts[3].replace(/,/g, '').trim()) || 0;

        const gData = state.realtimeByGudang[currentGudang];
        if (!gData.stores[kode]) {
          gData.stores[kode] = { qty: 0, rp: 0, stock: 0 };
        }
        gData.stores[kode].qty += qty;
        gData.stores[kode].rp += rp;
        gData.stores[kode].stock += stock;
      }
    }
  }

  const uploadedCount = Object.keys(state.realtimeByGudang).length;
  const statusEl = $('statusRealtime');
  if (statusEl) statusEl.innerHTML = `<span class="text-emerald-600">✔ ${uploadedCount} Gudang/Cabang aktif (${state.realtimeSkus.size} SKU)</span>`;
}

function bindRealtimeTextEvents() {
  upgradeRealtimeInputToTextarea();
  const btnProses = $('btnProsesRealtimeText');
  if (btnProses && !btnProses.dataset.bound) {
    btnProses.dataset.bound = '1';
    btnProses.addEventListener('click', handleProcessRealtimeText);
  }
  const btnClear = $('btnClearRealtimeText');
  if (btnClear && !btnClear.dataset.bound) {
    btnClear.dataset.bound = '1';
    btnClear.addEventListener('click', () => {
      if ($('txtRealtimeInput')) $('txtRealtimeInput').value = '';
    });
  }
}

document.addEventListener('click', (e) => {
  if (e.target && e.target.closest('#btnProsesRealtimeText')) {
    e.preventDefault();
    handleProcessRealtimeText();
  } else if (e.target && e.target.closest('#btnClearRealtimeText')) {
    e.preventDefault();
    if ($('txtRealtimeInput')) $('txtRealtimeInput').value = '';
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindRealtimeTextEvents);
} else {
  bindRealtimeTextEvents();
}

function updateBranchBadges() {
  const container = $('branchBadges');
  if (!container) return;
  container.innerHTML = '';
  Object.entries(state.realtimeByGudang).forEach(([gudang, info]) => {
    const cab = state.gudangToCab[gudang] || gudang;
    const badge = document.createElement('span');
    badge.className = 'px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold border border-emerald-300';
    badge.textContent = `${cab} (${gudang}) • ${(info.lastUpdate || '').split(' ')[1] || 'OK'}`;
    container.appendChild(badge);
  });
}

// Cascading Dropdown Filters: CAB -> AM -> AS & KET
function populateFilters() {
  const filterCab = $('filterCab');
  const prevCab = filterCab ? filterCab.value : 'ALL';
  const cabs = [...new Set(state.struktur.map(s => s.CAB))].sort();

  if (filterCab) {
    filterCab.innerHTML = '<option value="ALL">SEMUA CABANG</option>';
    cabs.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      filterCab.appendChild(opt);
    });
    if (cabs.includes(prevCab)) filterCab.value = prevCab;
  }

  const filterKet = $('filterKet');
  const prevKet = filterKet ? filterKet.value : 'ALL';
  const kets = [...new Set(state.struktur.map(s => s.KET).filter(Boolean))].sort();
  if (filterKet) {
    filterKet.innerHTML = '<option value="ALL">SEMUA</option>';
    kets.forEach(k => {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = k;
      filterKet.appendChild(opt);
    });
    if (kets.includes(prevKet)) filterKet.value = prevKet;
  }

  populateAmFilter();
}

function populateAmFilter() {
  const selectedCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const filterAm = $('filterAm');
  const prevAm = filterAm ? filterAm.value : 'ALL';

  const filtered = selectedCab === 'ALL'
    ? state.struktur
    : state.struktur.filter(s => s.CAB === selectedCab);

  const ams = [...new Set(filtered.map(s => s.AM).filter(Boolean))].sort();
  if (filterAm) {
    filterAm.innerHTML = '<option value="ALL">SEMUA AM</option>';
    ams.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a;
      opt.textContent = a;
      filterAm.appendChild(opt);
    });
    if (ams.includes(prevAm)) filterAm.value = prevAm;
  }

  populateAsFilter();
}

function populateAsFilter() {
  const selectedCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const selectedAm = $('filterAm') ? $('filterAm').value : 'ALL';
  const filterAs = $('filterAs');
  const prevAs = filterAs ? filterAs.value : 'ALL';

  const filtered = state.struktur.filter(s => {
    if (selectedCab !== 'ALL' && s.CAB !== selectedCab) return false;
    if (selectedAm !== 'ALL' && s.AM !== selectedAm) return false;
    return true;
  });

  const asList = [...new Set(filtered.map(s => s.AS).filter(Boolean))].sort();
  if (filterAs) {
    filterAs.innerHTML = '<option value="ALL">SEMUA AS</option>';
    asList.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a;
      opt.textContent = a;
      filterAs.appendChild(opt);
    });
    if (asList.includes(prevAs)) filterAs.value = prevAs;
  }
}

// Event Listeners untuk semua filter & pagination
onEl('filterCab', 'change', () => {
  state.currentPage = 1;
  populateAmFilter();
  renderDashboard();
});
onEl('filterAm', 'change', () => {
  state.currentPage = 1;
  populateAsFilter();
  renderDashboard();
});
onEl('filterAs', 'change', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('filterKet', 'change', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('filterStatus', 'change', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('searchToko', 'input', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('sortBy', 'change', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('pageSize', 'change', () => {
  state.currentPage = 1;
  renderDashboard();
});
onEl('btnPrevPage', 'click', () => {
  if (state.currentPage > 1) {
    state.currentPage--;
    renderDashboard();
  }
});
onEl('btnNextPage', 'click', () => {
  state.currentPage++;
  renderDashboard();
});

// Helper Dapatkan Jam Realtime Header
function getHeaderTime(selCab) {
  let headerTime = '--:--';
  if (selCab !== 'ALL') {
    const gEntry = Object.entries(state.realtimeByGudang).find(([g]) => state.gudangToCab[g] === selCab);
    if (gEntry && gEntry[1].lastUpdate) headerTime = gEntry[1].lastUpdate.split(' ')[1]?.slice(0, 5) || '--:--';
  } else {
    const times = Object.values(state.realtimeByGudang).map(v => v.lastUpdate).filter(Boolean).sort();
    if (times.length) headerTime = times[times.length - 1].split(' ')[1]?.slice(0, 5) || '--:--';
  }
  return headerTime;
}

// Helper Gabungkan Realtime Semua Gudang
function getCombinedRealtimeStores() {
  const all = {};
  Object.values(state.realtimeByGudang).forEach(g => {
    Object.entries(g.stores).forEach(([kode, val]) => {
      if (!all[kode]) all[kode] = { qty: 0, rp: 0, stock: 0 };
      all[kode].qty += val.qty;
      all[kode].rp += val.rp;
      all[kode].stock += val.stock;
    });
  });
  return all;
}

// Render Utama Berdasarkan Active Tab
function renderDashboard() {
  const thead = $('tableHead');
  const tbody = $('tableBody');
  const pagBar = $('paginationBar');

  if (!thead || !tbody || state.struktur.length === 0) return;

  const tab = state.activeTab;
  const selCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const selAm = $('filterAm') ? $('filterAm').value : 'ALL';
  const selAs = $('filterAs') ? $('filterAs').value : 'ALL';
  const selKet = $('filterKet') ? $('filterKet').value : 'ALL';
  const selStatus = $('filterStatus') ? $('filterStatus').value : 'ALL';
  const searchQuery = $('searchToko') ? $('searchToko').value.trim().toUpperCase() : '';
  const sortSelect = $('sortBy');
  const sortBy = sortSelect ? sortSelect.value : 'SPD_ASC';

  const useMatchedMrb = $('chkFilterSkuRealtime') ? ($('chkFilterSkuRealtime').checked && state.realtimeSkus.size > 0) : false;
  const mrbSource = useMatchedMrb ? state.mrbByStoreMatched : state.mrbByStoreAll;
  const allRealtimeStores = getCombinedRealtimeStores();
  const headerTime = getHeaderTime(selCab);

  if ($('sortLabel')) {
    $('sortLabel').textContent = (sortSelect && sortSelect.options[sortSelect.selectedIndex]) ? sortSelect.options[sortSelect.selectedIndex].text : '';
  }

  // TAB 3: DETAIL PER TOKO
  if (tab === 'TOKO') {
    if ($('activeFilterLabel')) {
      $('activeFilterLabel').textContent = `Mode: Detail Per Toko | CAB = ${selCab} | AM = ${selAm} | AS = ${selAs} | DCI/IGR = ${selKet}`;
    }

    let storeRows = [];
    state.struktur.forEach(row => {
      if (selCab !== 'ALL' && row.CAB !== selCab) return;
      if (selAm !== 'ALL' && row.AM !== selAm) return;
      if (selAs !== 'ALL' && row.AS !== selAs) return;
      if (selKet !== 'ALL' && row.KET !== selKet) return;
      if (searchQuery && !row.KODE.toUpperCase().includes(searchQuery) && !row.TOKO.toUpperCase().includes(searchQuery)) return;

      const stokH1 = mrbSource[row.KODE] || 0;
      const rt = allRealtimeStores[row.KODE] || { qty: 0, rp: 0, stock: 0 };
      const adaStokNoSales = (rt.stock > 0 && rt.qty === 0) ? 1 : 0;
      const pctSold = stokH1 > 0 ? Math.round((rt.qty / stokH1) * 100) : 0;

      if (selStatus === 'NO_SALES' && adaStokNoSales !== 1) return;
      if (selStatus === 'HAS_SALES' && rt.qty <= 0) return;
      if (selStatus === 'ZERO_STOCK' && rt.stock > 0) return;

      storeRows.push({
        cab: row.CAB,
        kdtk: row.KODE,
        toko: row.TOKO,
        as: row.AS,
        am: row.AM,
        ket: row.KET || '-',
        stokH1: stokH1,
        salesQty: rt.qty,
        stok: rt.stock,
        salesRph: rt.rp,
        adaStokNoSales: adaStokNoSales,
        pctSold: pctSold
      });
    });

    storeRows.sort((a, b) => {
      if (sortBy === 'SALES_QTY_ASC') return (a.salesQty - b.salesQty) || (b.stok - a.stok);
      if (sortBy === 'SALES_QTY_DESC') return (b.salesQty - a.salesQty) || (b.salesRph - a.salesRph);
      if (sortBy === 'STOK_DESC') return b.stok - a.stok;
      if (sortBy === 'PCT_SOLD_DESC') return b.pctSold - a.pctSold;
      if (sortBy === 'PCT_SOLD_ASC') return a.pctSold - b.pctSold;
      return a.kdtk.localeCompare(b.kdtk);
    });

    state.lastComputedRows = storeRows;

    const tot = { stokH1: 0, salesQty: 0, stok: 0, salesRph: 0, noSales: 0 };
    storeRows.forEach(r => {
      tot.stokH1 += r.stokH1;
      tot.salesQty += r.salesQty;
      tot.stok += r.stok;
      tot.salesRph += r.salesRph;
      tot.noSales += r.adaStokNoSales;
    });
    const totPctSold = tot.stokH1 > 0 ? Math.round((tot.salesQty / tot.stokH1) * 100) : 0;

    thead.innerHTML = [
      '<tr>',
      '<th rowspan="2" class="excel-header w-10">NO</th>',
      '<th rowspan="2" class="excel-header w-20">CAB</th>',
      '<th rowspan="2" class="excel-header w-24">KDTK</th>',
      '<th rowspan="2" class="excel-header text-left">TOKO</th>',
      '<th rowspan="2" class="excel-header w-16">AS</th>',
      '<th rowspan="2" class="excel-header w-16">AM</th>',
      '<th rowspan="2" class="excel-header w-20">DCI / IGR</th>',
      `<th colspan="4" class="excel-header">REALTIME ${headerTime}</th>`,
      '<th rowspan="2" class="excel-header w-32">ADA STOK NO SALES</th>',
      '<th rowspan="2" class="excel-header w-20">%SOLD</th>',
      '</tr>',
      '<tr>',
      '<th class="excel-subheader-blue w-24">STOK H-1</th>',
      '<th class="excel-header w-24">SALES QTY</th>',
      '<th class="excel-header w-24">STOK</th>',
      '<th class="excel-header w-28">SALES RPH</th>',
      '</tr>',
      '<tr class="excel-total-row">',
      `<td colspan="7" class="text-left pl-4">TOTAL ALL TOKO ITEM (${fmt(storeRows.length)} Toko)</td>`,
      `<td class="text-center num-cell">${fmt(tot.stokH1)}</td>`,
      `<td class="text-center num-cell">${fmt(tot.salesQty)}</td>`,
      `<td class="text-center num-cell">${fmt(tot.stok)}</td>`,
      `<td class="text-center num-cell">${fmt(tot.salesRph)}</td>`,
      `<td class="text-center num-cell">${fmt(tot.noSales)}</td>`,
      `<td class="text-center num-cell">${totPctSold}%</td>`,
      '</tr>'
    ].join('');

    if (storeRows.length === 0) {
      if (pagBar) pagBar.classList.add('hidden');
      tbody.innerHTML = '<tr><td colspan="13" class="text-center py-6 text-gray-500">Tidak ada toko yang sesuai filter.</td></tr>';
      return;
    }

    const minQty = Math.min(...storeRows.map(r => r.salesQty)), maxQty = Math.max(...storeRows.map(r => r.salesQty));
    const minStok = Math.min(...storeRows.map(r => r.stok)), maxStok = Math.max(...storeRows.map(r => r.stok));
    const minRph = Math.min(...storeRows.map(r => r.salesRph)), maxRph = Math.max(...storeRows.map(r => r.salesRph));

    const pageSizeVal = $('pageSize') ? $('pageSize').value : '100';
    const pageSize = pageSizeVal === 'ALL' ? storeRows.length : parseInt(pageSizeVal, 10);
    const totalPages = Math.max(1, Math.ceil(storeRows.length / pageSize));
    if (state.currentPage > totalPages) state.currentPage = totalPages;

    const startIdx = (state.currentPage - 1) * pageSize;
    const visibleRows = storeRows.slice(startIdx, startIdx + pageSize);

    if (pagBar) pagBar.classList.remove('hidden');
    if ($('pageInfo')) $('pageInfo').textContent = `Menampilkan ${startIdx + 1} - ${startIdx + visibleRows.length} dari ${fmt(storeRows.length)} toko`;
    if ($('pageNumber')) $('pageNumber').textContent = `${state.currentPage} / ${totalPages}`;
    if ($('btnPrevPage')) $('btnPrevPage').disabled = state.currentPage <= 1;
    if ($('btnNextPage')) $('btnNextPage').disabled = state.currentPage >= totalPages;

    tbody.innerHTML = visibleRows.map((r, i) => {
      const bgQty = getHeatmapColor(r.salesQty, minQty, maxQty, false);
      const bgStok = getHeatmapColor(r.stok, minStok, maxStok, true);
      const bgRph = getHeatmapColor(r.salesRph, minRph, maxRph, false);
      const rowBg = i % 2 === 0 ? 'bg-white' : 'bg-slate-50/70';
      const noSalesBadge = r.adaStokNoSales === 1
        ? '<span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-200">1</span>'
        : '<span class="text-slate-400">0</span>';

      return [
        '<tr class="modern-row">',
        `<td class="text-center ${rowBg} text-slate-500 num-cell">${startIdx + i + 1}</td>`,
        `<td class="text-center ${rowBg}"><span class="badge-cab">${r.cab}</span></td>`,
        `<td class="text-center ${rowBg} font-bold text-slate-800">${r.kdtk}</td>`,
        `<td class="text-left ${rowBg} font-medium text-slate-800">${r.toko}</td>`,
        `<td class="text-center ${rowBg} font-semibold text-slate-700">${r.as}</td>`,
        `<td class="text-center ${rowBg} font-semibold text-slate-700">${r.am}</td>`,
        `<td class="text-center ${rowBg}"><span class="badge-ket">${r.ket}</span></td>`,
        `<td class="text-center ${rowBg} num-cell font-medium text-slate-700">${r.stokH1 === 0 ? '-' : fmt(r.stokH1)}</td>`,
        `<td class="text-center heatmap-cell" style="background-color: ${bgQty}">${fmt(r.salesQty)}</td>`,
        `<td class="text-center heatmap-cell" style="background-color: ${bgStok}">${fmt(r.stok)}</td>`,
        `<td class="text-center heatmap-cell" style="background-color: ${bgRph}">${fmt(r.salesRph)}</td>`,
        `<td class="text-center ${rowBg}">${noSalesBadge}</td>`,
        `<td class="text-center ${rowBg} font-bold text-slate-700 num-cell">${r.pctSold}%</td>`,
        '</tr>'
      ].join('');
    }).join('');
    return;
  }

  // TAB 1 (PER AM) & TAB 2 (PER AS)
  if (pagBar) pagBar.classList.add('hidden');
  const isAsMode = (tab === 'AS');

  if ($('activeFilterLabel')) {
    $('activeFilterLabel').textContent = isAsMode
      ? `Mode: Rekap Per AS | CAB = ${selCab} | AM = ${selAm} | AS = ${selAs}`
      : `Mode: Rekap Per AM | CAB = ${selCab} | AM = ${selAm}`;
  }

  const groups = {};
  state.struktur.forEach(row => {
    if (selCab !== 'ALL' && row.CAB !== selCab) return;
    if (selAm !== 'ALL' && row.AM !== selAm) return;
    if (isAsMode && selAs !== 'ALL' && row.AS !== selAs) return;

    const key = isAsMode ? `${row.CAB}__${row.AS}__${row.AM}` : `${row.CAB}__${row.AM}`;
    if (!groups[key]) {
      groups[key] = {
        cab: row.CAB,
        am: row.AM,
        as: row.AS,
        asSet: new Set(),
        tokoSet: new Set(),
        tokoSalesCount: 0,
        stokH1: 0,
        salesQty: 0,
        stok: 0,
        salesRph: 0,
        noSalesCount: 0
      };
    }

    const g = groups[key];
    if (row.AS) g.asSet.add(row.AS);
    g.tokoSet.add(row.KODE);
    g.stokH1 += (mrbSource[row.KODE] || 0);

    const rt = allRealtimeStores[row.KODE];
    if (rt) {
      g.salesQty += rt.qty;
      g.stok += rt.stock;
      g.salesRph += rt.rp;
      if (rt.qty > 0) g.tokoSalesCount++;
      if (rt.stock > 0 && rt.qty === 0) g.noSalesCount++;
    }
  });

  let rows = Object.values(groups).map(g => {
    const spd = g.tokoSalesCount > 0 ? (g.salesRph / g.tokoSalesCount) : 0;
    return {
      cab: g.cab,
      as: g.as,
      am: g.am,
      asCount: g.asSet.size,
      tokoCount: g.tokoSet.size,
      tokoSales: g.tokoSalesCount,
      stokH1: g.stokH1,
      salesQty: g.salesQty,
      stok: g.stok,
      salesRph: g.salesRph,
      spd: spd,
      noSales: g.noSalesCount
    };
  });

  rows.sort((a, b) => {
    if (sortBy === 'SPD_ASC') return (a.spd - b.spd) || (a.salesRph - b.salesRph);
    if (sortBy === 'SPD_DESC') return b.spd - a.spd;
    if (sortBy === 'SALES_RPH_DESC') return b.salesRph - a.salesRph;
    if (sortBy === 'STOK_DESC') return b.stok - a.stok;
    if (sortBy === 'NO_SALES_DESC') return b.noSales - a.noSales;
    return isAsMode ? a.as.localeCompare(b.as) : a.am.localeCompare(b.am);
  });

  state.lastComputedRows = rows;

  const totals = { as: 0, toko: 0, tokoSales: 0, stokH1: 0, salesQty: 0, stok: 0, salesRph: 0, noSales: 0 };
  rows.forEach(r => {
    totals.as += r.asCount;
    totals.toko += r.tokoCount;
    totals.tokoSales += r.tokoSales;
    totals.stokH1 += r.stokH1;
    totals.salesQty += r.salesQty;
    totals.stok += r.stok;
    totals.salesRph += r.salesRph;
    totals.noSales += r.noSales;
  });
  const totalSpd = totals.tokoSales > 0 ? (totals.salesRph / totals.tokoSales) : 0;

  if (isAsMode) {
    thead.innerHTML = [
      '<tr>',
      '<th rowspan="2" class="excel-header w-10">NO</th>',
      '<th rowspan="2" class="excel-header w-20">CAB</th>',
      '<th rowspan="2" class="excel-header w-20">AS</th>',
      '<th rowspan="2" class="excel-header w-20">AM</th>',
      '<th rowspan="2" class="excel-header w-20">&Sigma;TOKO</th>',
      '<th rowspan="2" class="excel-header w-24">&Sigma;TOKO<br>SALES</th>',
      `<th colspan="5" class="excel-header">REALTIME ${headerTime}</th>`,
      '<th rowspan="2" class="excel-header w-32">&Sigma;TOKO ADA STOK<br>NO SALES</th>',
      '</tr>',
      '<tr>',
      '<th class="excel-subheader-blue w-24">STOK H-1</th>',
      '<th class="excel-header w-24">SALES QTY</th>',
      '<th class="excel-header w-24">STOK</th>',
      '<th class="excel-header w-32">SALES RPH</th>',
      '<th class="excel-header w-28">SPD</th>',
      '</tr>',
      '<tr class="excel-total-row">',
      '<td colspan="4" class="text-left pl-4">TOTAL KESELURUHAN</td>',
      `<td class="text-center num-cell">${fmt(totals.toko)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.tokoSales)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.stokH1)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.salesQty)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.stok)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.salesRph)}</td>`,
      `<td class="text-center num-cell">${fmt(totalSpd)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.noSales)}</td>`,
      '</tr>'
    ].join('');
  } else {
    thead.innerHTML = [
      '<tr>',
      '<th rowspan="2" class="excel-header w-10">NO</th>',
      '<th rowspan="2" class="excel-header w-20">CAB</th>',
      '<th rowspan="2" class="excel-header w-20">AM</th>',
      '<th rowspan="2" class="excel-header w-16">&Sigma;AS</th>',
      '<th rowspan="2" class="excel-header w-20">&Sigma;TOKO</th>',
      '<th rowspan="2" class="excel-header w-24">&Sigma;TOKO<br>SALES</th>',
      `<th colspan="5" class="excel-header">REALTIME ${headerTime}</th>`,
      '<th rowspan="2" class="excel-header w-32">&Sigma;TOKO ADA STOK<br>NO SALES</th>',
      '</tr>',
      '<tr>',
      '<th class="excel-subheader-blue w-24">STOK H-1</th>',
      '<th class="excel-header w-24">SALES QTY</th>',
      '<th class="excel-header w-24">STOK</th>',
      '<th class="excel-header w-32">SALES RPH</th>',
      '<th class="excel-header w-28">SPD</th>',
      '</tr>',
      '<tr class="excel-total-row">',
      '<td colspan="3" class="text-left pl-4">TOTAL KESELURUHAN</td>',
      `<td class="text-center num-cell">${fmt(totals.as)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.toko)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.tokoSales)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.stokH1)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.salesQty)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.stok)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.salesRph)}</td>`,
      `<td class="text-center num-cell">${fmt(totalSpd)}</td>`,
      `<td class="text-center num-cell">${fmt(totals.noSales)}</td>`,
      '</tr>'
    ].join('');
  }

  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="12" class="text-center py-6 text-gray-500">Tidak ada data untuk filter yang dipilih.</td></tr>';
    return;
  }

  const minStok = Math.min(...rows.map(r => r.stok)), maxStok = Math.max(...rows.map(r => r.stok));
  const minRph = Math.min(...rows.map(r => r.salesRph)), maxRph = Math.max(...rows.map(r => r.salesRph));
  const minSpd = Math.min(...rows.map(r => r.spd)), maxSpd = Math.max(...rows.map(r => r.spd));
  const minNoSales = Math.min(...rows.map(r => r.noSales)), maxNoSales = Math.max(...rows.map(r => r.noSales));

  tbody.innerHTML = rows.map((r, idx) => {
    const bgStok = getHeatmapColor(r.stok, minStok, maxStok, true);
    const bgRph = getHeatmapColor(r.salesRph, minRph, maxRph, false);
    const bgSpd = getHeatmapColor(r.spd, minSpd, maxSpd, false);
    const bgNoSales = getHeatmapColor(r.noSales, minNoSales, maxNoSales, true);
    const rowBg = idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70';

    const identityCols = isAsMode
      ? `<td class="text-center ${rowBg}"><span class="badge-cab">${r.cab}</span></td><td class="text-center ${rowBg} font-bold text-slate-800">${r.as}</td><td class="text-center ${rowBg} font-semibold text-slate-700">${r.am}</td>`
      : `<td class="text-center ${rowBg}"><span class="badge-cab">${r.cab}</span></td><td class="text-center ${rowBg} font-bold text-slate-800">${r.am}</td><td class="text-center ${rowBg} num-cell font-medium text-slate-700">${fmt(r.asCount)}</td>`;

    return [
      '<tr class="modern-row">',
      `<td class="text-center ${rowBg} text-slate-500 num-cell">${idx + 1}</td>`,
      identityCols,
      `<td class="text-center ${rowBg} num-cell font-medium text-slate-700">${fmt(r.tokoCount)}</td>`,
      `<td class="text-center ${rowBg} num-cell font-medium text-slate-700">${fmt(r.tokoSales)}</td>`,
      `<td class="text-center ${rowBg} num-cell font-medium text-slate-700">${fmt(r.stokH1)}</td>`,
      `<td class="text-center ${rowBg} num-cell font-semibold text-slate-800">${fmt(r.salesQty)}</td>`,
      `<td class="text-center heatmap-cell" style="background-color: ${bgStok}">${fmt(r.stok)}</td>`,
      `<td class="text-center heatmap-cell" style="background-color: ${bgRph}">${fmt(r.salesRph)}</td>`,
      `<td class="text-center heatmap-cell" style="background-color: ${bgSpd}">${fmt(r.spd)}</td>`,
      `<td class="text-center heatmap-cell" style="background-color: ${bgNoSales}">${fmt(r.noSales)}</td>`,
      '</tr>'
    ].join('');
  }).join('');
}

// Export CSV
onEl('btnExportCSV', 'click', () => {
  const tab = state.activeTab;
  const rows = state.lastComputedRows;
  if (!rows || rows.length === 0) return;

  let csvLines = [];
  if (tab === 'TOKO') {
    csvLines.push(['NO', 'CAB', 'KDTK', 'TOKO', 'AS', 'AM', 'DCI/IGR', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'ADA STOK NO SALES', '%SOLD'].join(','));
    rows.forEach((r, i) => {
      csvLines.push([
        i + 1, `"${r.cab}"`, `"${r.kdtk}"`, `"${(r.toko || '').replace(/"/g, '""')}"`,
        `"${r.as}"`, `"${r.am}"`, `"${r.ket}"`, r.stokH1, r.salesQty, r.stok, r.salesRph, r.adaStokNoSales, `${r.pctSold}%`
      ].join(','));
    });
  } else if (tab === 'AS') {
    csvLines.push(['NO', 'CAB', 'AS', 'AM', 'TOTAL TOKO', 'TOKO SALES', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'SPD', 'TOKO ADA STOK NO SALES'].join(','));
    rows.forEach((r, i) => {
      csvLines.push([
        i + 1, `"${r.cab}"`, `"${r.as}"`, `"${r.am}"`, r.tokoCount, r.tokoSales, r.stokH1, r.salesQty, r.stok, r.salesRph, Math.round(r.spd), r.noSales
      ].join(','));
    });
  } else {
    csvLines.push(['NO', 'CAB', 'AM', 'TOTAL AS', 'TOTAL TOKO', 'TOKO SALES', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'SPD', 'TOKO ADA STOK NO SALES'].join(','));
    rows.forEach((r, i) => {
      csvLines.push([
        i + 1, `"${r.cab}"`, `"${r.am}"`, r.asCount, r.tokoCount, r.tokoSales, r.stokH1, r.salesQty, r.stok, r.salesRph, Math.round(r.spd), r.noSales
      ].join(','));
    });
  }

  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `Laporan_Realtime_${tab}_${$('filterCab') ? $('filterCab').value : 'ALL'}.csv`;
  link.click();
});

// Inisialisasi opsi sort awal
updateFilterVisibilityAndSortOptions();

// ==========================================
// EXPORT GAMBAR (HD PNG) & FITUR TAMBAHAN ANALISA / BAGIKAN GAMBAR
// ==========================================
function getAnalysisStatsSummary() {
  const tab = state.activeTab;
  const rows = state.lastComputedRows || [];
  if (!rows.length) {
    return [
      { label: 'Total Baris', value: '0' },
      { label: 'Sales Qty', value: '0' },
      { label: 'Sales Rph', value: '0' },
      { label: 'Stok No Sales', value: '0' }
    ];
  }

  if (tab === 'TOKO') {
    const totQty = rows.reduce((s, r) => s + r.salesQty, 0);
    const totRph = rows.reduce((s, r) => s + r.salesRph, 0);
    const noSalesCount = rows.filter(r => r.adaStokNoSales === 1).length;
    const totStokH1 = rows.reduce((s, r) => s + r.stokH1, 0);
    const pctSold = totStokH1 > 0 ? Math.round((totQty / totStokH1) * 100) : 0;
    return [
      { label: 'Jumlah Toko', value: fmt(rows.length) },
      { label: 'Sales Qty / %Sold', value: `${fmt(totQty)} (${pctSold}%)` },
      { label: 'Sales Rph', value: fmt(totRph) },
      { label: 'Ada Stok No Sales', value: fmt(noSalesCount) }
    ];
  }

  const totToko = rows.reduce((s, r) => s + r.tokoCount, 0);
  const totTokoSales = rows.reduce((s, r) => s + r.tokoSales, 0);
  const totRph = rows.reduce((s, r) => s + r.salesRph, 0);
  const totNoSales = rows.reduce((s, r) => s + r.noSales, 0);
  const avgSpd = totTokoSales > 0 ? Math.round(totRph / totTokoSales) : 0;

  return [
    { label: 'Toko Sales / Total', value: `${fmt(totTokoSales)} / ${fmt(totToko)}` },
    { label: 'Sales Rph', value: fmt(totRph) },
    { label: 'Rata-rata SPD', value: fmt(avgSpd) },
    { label: 'Toko No Sales', value: fmt(totNoSales) }
  ];
}

function renderAnalysisSummaryCards() {
  const container = $('analysisSummaryCards');
  if (!container) return;
  const cards = getAnalysisStatsSummary();
  container.innerHTML = cards.map(c => (
    `<div class="bg-slate-50 border border-slate-200 rounded-lg p-3"><div class="text-[11px] font-semibold text-slate-500 uppercase">${c.label}</div><div class="text-base font-extrabold text-slate-900 mt-0.5 num-cell">${c.value}</div></div>`
  )).join('');
}

function generateShareAnalysisText(overrideRole = null) {
  const tab = state.activeTab;
  const rows = state.lastComputedRows || [];
  const selCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const selAm = $('filterAm') ? $('filterAm').value : 'ALL';
  const selAs = $('filterAs') ? $('filterAs').value : 'ALL';
  const headerTime = getHeaderTime(selCab);
  const roleChoice = overrideRole || ($('analysisTargetRole') ? $('analysisTargetRole').value : 'AUTO');
  const effectiveRole = roleChoice === 'AUTO' ? tab : roleChoice;

  if (!rows.length) {
    return [
      `📊 *MONITORING SALES & STOK REALTIME (${headerTime})*`,
      `Cabang: ${selCab} | AM: ${selAm} | AS: ${selAs}`,
      '',
      'Belum ada data terhitung. Silakan upload file Struktur, MRB QTY, dan Data Realtime terlebih dahulu.'
    ].join('\n');
  }

  const recipientLabel = effectiveRole === 'AS'
    ? 'Rekan AS (Area Supervisor)'
    : effectiveRole === 'TOKO'
      ? 'Tim Toko & AS/AM'
      : 'Rekan AM (Area Manager)';

  const scopeParts = [`CAB: *${selCab}*`];
  if (selAm !== 'ALL') scopeParts.push(`AM: *${selAm}*`);
  if (selAs !== 'ALL') scopeParts.push(`AS: *${selAs}*`);

  let lines = [
    `📊 *ANALISA REALTIME ${headerTime} — ${effectiveRole}*`,
    `Filter: ${scopeParts.join(' | ')}`,
    `Halo ${recipientLabel}, berikut ringkasan performa & catatan tindak lanjut:`,
    ''
  ];

  if (tab === 'TOKO') {
    const totToko = rows.length;
    const totStokH1 = rows.reduce((s, r) => s + r.stokH1, 0);
    const totQty = rows.reduce((s, r) => s + r.salesQty, 0);
    const totStok = rows.reduce((s, r) => s + r.stok, 0);
    const totRph = rows.reduce((s, r) => s + r.salesRph, 0);
    const noSalesRows = rows.filter(r => r.adaStokNoSales === 1);
    const pctSold = totStokH1 > 0 ? Math.round((totQty / totStokH1) * 100) : 0;

    lines.push(`• *Ringkasan Toko:* ${fmt(totToko)} toko | Sales Qty: *${fmt(totQty)}* | Sales Rp: *Rp ${fmt(totRph)}* | Stok: *${fmt(totStok)}* | %Sold: *${pctSold}%*`);
    lines.push(`• *Ada Stok No Sales:* *${fmt(noSalesRows.length)}* toko`);

    if (noSalesRows.length > 0) {
      const topNoSales = [...noSalesRows].sort((a, b) => b.stok - a.stok).slice(0, 5);
      lines.push('');
      lines.push('⚠️ *Prioritas Cek Stok No Sales (Stok Tertinggi):*');
      topNoSales.forEach((r, idx) => {
        lines.push(`${idx + 1}. ${r.kdtk} - ${r.toko} (AS: ${r.as || '-'} / AM: ${r.am || '-'}) → Stok: *${fmt(r.stok)}*`);
      });
    }

    const topSales = [...rows].filter(r => r.salesQty > 0).sort((a, b) => b.salesRph - a.salesRph).slice(0, 3);
    if (topSales.length > 0) {
      lines.push('');
      lines.push('🏆 *Top Sales Toko:*');
      topSales.forEach((r, idx) => {
        lines.push(`${idx + 1}. ${r.kdtk} - ${r.toko} → Qty: *${fmt(r.salesQty)}* | Rp: *${fmt(r.salesRph)}*`);
      });
    }

    lines.push('');
    lines.push('📌 *Action Plan:* Mohon AS & tim toko melakukan pengecekan display/planogram serta dorong penawaran ke kasir pada toko dengan stok ada namun sales masih 0.');
  } else {
    const totToko = rows.reduce((s, r) => s + r.tokoCount, 0);
    const totTokoSales = rows.reduce((s, r) => s + r.tokoSales, 0);
    const totStokH1 = rows.reduce((s, r) => s + r.stokH1, 0);
    const totQty = rows.reduce((s, r) => s + r.salesQty, 0);
    const totStok = rows.reduce((s, r) => s + r.stok, 0);
    const totRph = rows.reduce((s, r) => s + r.salesRph, 0);
    const totNoSales = rows.reduce((s, r) => s + r.noSales, 0);
    const avgSpd = totTokoSales > 0 ? Math.round(totRph / totTokoSales) : 0;
    const pctTokoSales = totToko > 0 ? Math.round((totTokoSales / totToko) * 100) : 0;

    lines.push(`• *Total Toko / Sales:* *${fmt(totTokoSales)}* / ${fmt(totToko)} toko aktif (*${pctTokoSales}%*)`);
    lines.push(`• *Sales Qty & Rph:* *${fmt(totQty)}* pcs | *Rp ${fmt(totRph)}* | Avg SPD: *${fmt(avgSpd)}*`);
    lines.push(`• *Stok & No Sales:* Stok H-1: *${fmt(totStokH1)}* | Stok Realtime: *${fmt(totStok)}* | No Sales: *${fmt(totNoSales)}* toko`);

    const bySpdAsc = [...rows].sort((a, b) => a.spd - b.spd);
    const bySpdDesc = [...rows].sort((a, b) => b.spd - a.spd);

    const lowCount = Math.min(3, bySpdAsc.length);
    if (lowCount > 0) {
      lines.push('');
      lines.push('⚠️ *Perlu Perhatian (SPD Terendah / No Sales Tinggi):*');
      bySpdAsc.slice(0, lowCount).forEach((r, idx) => {
        const label = tab === 'AS' ? `${r.as} (AM: ${r.am})` : `${r.am} (${r.cab})`;
        lines.push(`${idx + 1}. *${label}* → SPD: *${fmt(r.spd)}* | Sales: *Rp ${fmt(r.salesRph)}* | No Sales: *${fmt(r.noSales)}* toko`);
      });
    }

    const topCount = Math.min(3, bySpdDesc.length);
    if (topCount > 0 && bySpdDesc[0].spd > 0) {
      lines.push('');
      lines.push('✅ *Capaian Terbaik (SPD Tertinggi):*');
      bySpdDesc.slice(0, topCount).forEach((r, idx) => {
        const label = tab === 'AS' ? `${r.as} (AM: ${r.am})` : `${r.am} (${r.cab})`;
        lines.push(`${idx + 1}. *${label}* → SPD: *${fmt(r.spd)}* | Sales: *Rp ${fmt(r.salesRph)}* (${fmt(r.tokoSales)}/${fmt(r.tokoCount)} toko)`);
      });
    }

    lines.push('');
    lines.push(
      effectiveRole === 'AS'
        ? '📌 *Arahan AS:* Fokuskan kunjungan/follow-up ke toko *Ada Stok No Sales* di area masing-masing dan pastikan ketersediaan display di jam ramai.'
        : '📌 *Arahan AM:* Mohon koordinasi bersama para AS untuk mengawal area dengan SPD terendah dan menekan jumlah toko *Ada Stok No Sales* menjelang tutup hari.'
    );
  }

  return lines.join('\n');
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const out = [];
  let curr = '';
  for (const w of words) {
    const test = curr ? `${curr} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && curr) {
      out.push(curr);
      curr = w;
    } else {
      curr = test;
    }
  }
  if (curr) out.push(curr);
  return out;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function getImageExportRows() {
  const allRows = state.lastComputedRows || [];
  if (state.activeTab !== 'TOKO') return allRows;

  const selCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const selAm = $('filterAm') ? $('filterAm').value : 'ALL';
  const selAs = $('filterAs') ? $('filterAs').value : 'ALL';
  const selKet = $('filterKet') ? $('filterKet').value : 'ALL';
  const selStatus = $('filterStatus') ? $('filterStatus').value : 'ALL';

  const isSingleCabAllAmAsAllKetAllStatus =
    selCab !== 'ALL' &&
    selAm === 'ALL' &&
    selAs === 'ALL' &&
    selKet === 'ALL' &&
    selStatus === 'ALL';

  return isSingleCabAllAmAsAllKetAllStatus ? allRows.slice(0, 50) : allRows;
}

function renderExportImageCanvas(forceIncludeAnalysis = null) {
  const canvas = $('exportPreviewCanvas');
  if (!canvas) return;
  const includeAnalysis = forceIncludeAnalysis !== null
    ? forceIncludeAnalysis
    : ($('chkIncludeAnalysisInImg') ? $('chkIncludeAnalysisInImg').checked : false);
  const analysisRaw = ($('analysisTextBox') ? $('analysisTextBox').value : '').replace(/\*/g, '');
  const rows = getImageExportRows();
  const tab = state.activeTab;
  const selCab = $('filterCab') ? $('filterCab').value : 'ALL';
  const selAm = $('filterAm') ? $('filterAm').value : 'ALL';
  const selAs = $('filterAs') ? $('filterAs').value : 'ALL';
  const headerTime = getHeaderTime(selCab);

  const FONT_SANS = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  const width = tab === 'TOKO' ? 1480 : 1340;
  const pad = 28;
  const rowHeight = 36;
  const groupHeaderH = 32;
  const colHeaderH = 36;
  const totalRowH = 38;
  const tableHeaderTotalH = groupHeaderH + colHeaderH + totalRowH;
  const tableHeight = tableHeaderTotalH + Math.max(1, rows.length) * rowHeight;

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.font = `600 14px ${FONT_SANS}`;
  let wrappedAnalysisLines = [];
  if (includeAnalysis && analysisRaw.trim()) {
    analysisRaw.split('\n').forEach(para => {
      if (!para.trim()) {
        wrappedAnalysisLines.push('');
      } else {
        wrappedAnalysisLines.push(...wrapCanvasText(ctx, para, width - pad * 2 - 36));
      }
    });
  }
  ctx.restore();

  const analysisBoxHeight = includeAnalysis && wrappedAnalysisLines.length > 0
    ? (wrappedAnalysisLines.length * 23 + 60)
    : 0;
  const bannerH = 74;
  const gapAfterBanner = 16;
  const gapAfterTable = analysisBoxHeight > 0 ? 18 : 0;
  const height = pad + bannerH + gapAfterBanner + tableHeight + gapAfterTable + analysisBoxHeight + pad;

  // Skala 2x bersih agar teks tajam, tidak berbayang, dan aman untuk banyak baris
  const MAX_CANVAS_DIM = 14000;
  const maxSafeScale = Math.min(MAX_CANVAS_DIM / width, MAX_CANVAS_DIM / height);
  const scale = Math.max(1.5, Math.min(2, maxSafeScale));

  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.style.maxWidth = '100%';
  canvas.style.height = 'auto';

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, width, height);

  const bannerGrad = ctx.createLinearGradient(pad, pad, width - pad, pad + bannerH);
  bannerGrad.addColorStop(0, '#0f172a');
  bannerGrad.addColorStop(1, '#1e3a8a');
  drawRoundedRect(ctx, pad, pad, width - pad * 2, bannerH, 10);
  ctx.fillStyle = bannerGrad;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 19px ${FONT_SANS}`;
  const tabTitle = tab === 'TOKO' ? 'DETAIL PER TOKO' : tab === 'AS' ? 'REKAP PER AS' : 'REKAP PER AM';
  ctx.fillText(`DASHBOARD MONITORING REALTIME (${headerTime}) — ${tabTitle}`, pad + 18, pad + 30);

  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`Filter: CAB = ${selCab} | AM = ${selAm} | AS = ${selAs}   •   Total Ditampilkan: ${fmt(rows.length)} baris`, pad + 18, pad + 54);

  const tableTop = pad + bannerH + gapAfterBanner;
  const colWidths = tab === 'TOKO'
    ? [52, 78, 96, 290, 72, 72, 86, 96, 92, 92, 138, 132, 76]
    : tab === 'AS'
      ? [52, 82, 96, 96, 90, 98, 106, 106, 106, 148, 122, 142]
      : [52, 82, 106, 84, 90, 98, 106, 106, 106, 148, 122, 142];

  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const startX = Math.round(pad + Math.max(0, (width - pad * 2 - totalW) / 2));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(startX, tableTop, totalW, tableHeight);

  const cols = tab === 'TOKO'
    ? ['NO', 'CAB', 'KDTK', 'TOKO', 'AS', 'AM', 'DCI/IGR', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'STOK NO SLS', '%SOLD']
    : tab === 'AS'
      ? ['NO', 'CAB', 'AS', 'AM', 'ΣTOKO', 'TOKO SLS', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'SPD', 'TOKO NO SALES']
      : ['NO', 'CAB', 'AM', 'ΣAS', 'ΣTOKO', 'TOKO SLS', 'STOK H-1', 'SALES QTY', 'STOK', 'SALES RPH', 'SPD', 'TOKO NO SALES'];

  const rtStartCol = tab === 'TOKO' ? 7 : 6;
  const rtSpanCols = tab === 'TOKO' ? 4 : 5;
  let preRtW = 0;
  for (let i = 0; i < rtStartCol; i++) preRtW += colWidths[i];
  let rtW = 0;
  for (let i = rtStartCol; i < rtStartCol + rtSpanCols; i++) rtW += colWidths[i];

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(startX, tableTop, totalW, groupHeaderH);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.strokeRect(startX + preRtW + 0.5, tableTop + 0.5, rtW - 1, groupHeaderH - 1);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 12px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText(`REALTIME ${headerTime}`, Math.round(startX + preRtW + rtW / 2), tableTop + 20);

  const colHeaderY = tableTop + groupHeaderH;
  let curX = startX;
  cols.forEach((c, i) => {
    const isStokH1 = (tab === 'TOKO' && i === 7) || (tab !== 'TOKO' && i === 6);
    ctx.fillStyle = isStokH1 ? '#1d4ed8' : '#1e293b';
    ctx.fillRect(curX, colHeaderY, colWidths[i], colHeaderH);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.strokeRect(curX + 0.5, colHeaderY + 0.5, colWidths[i] - 1, colHeaderH - 1);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 13px ${FONT_SANS}`;
    const isLeft = tab === 'TOKO' && i === 3;
    ctx.textAlign = isLeft ? 'left' : 'center';
    const tx = isLeft ? curX + 10 : Math.round(curX + colWidths[i] / 2);
    ctx.fillText(c, tx, colHeaderY + 23);
    curX += colWidths[i];
  });

  const totRowY = colHeaderY + colHeaderH;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(startX, totRowY, totalW, totalRowH);

  let totVals = [];
  if (tab === 'TOKO') {
    const tH1 = rows.reduce((s, r) => s + r.stokH1, 0);
    const tQty = rows.reduce((s, r) => s + r.salesQty, 0);
    const tStk = rows.reduce((s, r) => s + r.stok, 0);
    const tRph = rows.reduce((s, r) => s + r.salesRph, 0);
    const tNoS = rows.reduce((s, r) => s + r.adaStokNoSales, 0);
    const tPct = tH1 > 0 ? Math.round((tQty / tH1) * 100) : 0;
    totVals = ['', '', '', `TOTAL (${fmt(rows.length)} Toko)`, '', '', '', fmt(tH1), fmt(tQty), fmt(tStk), fmt(tRph), fmt(tNoS), `${tPct}%`];
  } else {
    const tAs = rows.reduce((s, r) => s + r.asCount, 0);
    const tTk = rows.reduce((s, r) => s + r.tokoCount, 0);
    const tTs = rows.reduce((s, r) => s + r.tokoSales, 0);
    const tH1 = rows.reduce((s, r) => s + r.stokH1, 0);
    const tQty = rows.reduce((s, r) => s + r.salesQty, 0);
    const tStk = rows.reduce((s, r) => s + r.stok, 0);
    const tRph = rows.reduce((s, r) => s + r.salesRph, 0);
    const tNoS = rows.reduce((s, r) => s + r.noSales, 0);
    const tSpd = tTs > 0 ? (tRph / tTs) : 0;
    totVals = tab === 'AS'
      ? ['', 'TOTAL', '', '', fmt(tTk), fmt(tTs), fmt(tH1), fmt(tQty), fmt(tStk), fmt(tRph), fmt(tSpd), fmt(tNoS)]
      : ['', 'TOTAL', '', fmt(tAs), fmt(tTk), fmt(tTs), fmt(tH1), fmt(tQty), fmt(tStk), fmt(tRph), fmt(tSpd), fmt(tNoS)];
  }

  curX = startX;
  totVals.forEach((v, i) => {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(curX + 0.5, totRowY + 0.5, colWidths[i] - 1, totalRowH - 1);
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 13.5px ${FONT_SANS}`;
    const isLeft = tab === 'TOKO' && i === 3;
    ctx.textAlign = isLeft ? 'left' : 'center';
    const tx = isLeft ? curX + 10 : Math.round(curX + colWidths[i] / 2);
    ctx.fillText(String(v), tx, totRowY + 24);
    curX += colWidths[i];
  });

  let minQty = 0, maxQty = 0, minStok = 0, maxStok = 0, minRph = 0, maxRph = 0, minSpd = 0, maxSpd = 0, minNoS = 0, maxNoS = 0;
  if (rows.length > 0) {
    minQty = Math.min(...rows.map(r => r.salesQty)); maxQty = Math.max(...rows.map(r => r.salesQty));
    minStok = Math.min(...rows.map(r => r.stok)); maxStok = Math.max(...rows.map(r => r.stok));
    minRph = Math.min(...rows.map(r => r.salesRph)); maxRph = Math.max(...rows.map(r => r.salesRph));
    if (tab !== 'TOKO') {
      minSpd = Math.min(...rows.map(r => r.spd)); maxSpd = Math.max(...rows.map(r => r.spd));
      minNoS = Math.min(...rows.map(r => r.noSales)); maxNoS = Math.max(...rows.map(r => r.noSales));
    }
  }

  const dataStartY = totRowY + totalRowH;
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const y = dataStartY + rIdx * rowHeight;
    const baseRowFill = rIdx % 2 === 0 ? '#ffffff' : '#f8fafc';

    let vals = [];
    let cellBgs = {};
    if (tab === 'TOKO') {
      vals = [
        rIdx + 1, r.cab, r.kdtk, (r.toko || '').slice(0, 30), r.as, r.am, r.ket,
        r.stokH1 === 0 ? '-' : fmt(r.stokH1),
        fmt(r.salesQty), fmt(r.stok), fmt(r.salesRph),
        r.adaStokNoSales, `${r.pctSold}%`
      ];
      cellBgs[8] = getHeatmapColor(r.salesQty, minQty, maxQty, false);
      cellBgs[9] = getHeatmapColor(r.stok, minStok, maxStok, true);
      cellBgs[10] = getHeatmapColor(r.salesRph, minRph, maxRph, false);
      if (r.adaStokNoSales === 1) cellBgs[11] = '#ffe4e6';
    } else if (tab === 'AS') {
      vals = [
        rIdx + 1, r.cab, r.as, r.am, fmt(r.tokoCount), fmt(r.tokoSales),
        fmt(r.stokH1), fmt(r.salesQty), fmt(r.stok), fmt(r.salesRph), fmt(r.spd), fmt(r.noSales)
      ];
      cellBgs[8] = getHeatmapColor(r.stok, minStok, maxStok, true);
      cellBgs[9] = getHeatmapColor(r.salesRph, minRph, maxRph, false);
      cellBgs[10] = getHeatmapColor(r.spd, minSpd, maxSpd, false);
      cellBgs[11] = getHeatmapColor(r.noSales, minNoS, maxNoS, true);
    } else {
      vals = [
        rIdx + 1, r.cab, r.am, fmt(r.asCount), fmt(r.tokoCount), fmt(r.tokoSales),
        fmt(r.stokH1), fmt(r.salesQty), fmt(r.stok), fmt(r.salesRph), fmt(r.spd), fmt(r.noSales)
      ];
      cellBgs[8] = getHeatmapColor(r.stok, minStok, maxStok, true);
      cellBgs[9] = getHeatmapColor(r.salesRph, minRph, maxRph, false);
      cellBgs[10] = getHeatmapColor(r.spd, minSpd, maxSpd, false);
      cellBgs[11] = getHeatmapColor(r.noSales, minNoS, maxNoS, true);
    }

    let x = startX;
    vals.forEach((v, cIdx) => {
      ctx.fillStyle = cellBgs[cIdx] || baseRowFill;
      ctx.fillRect(x, y, colWidths[cIdx], rowHeight);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, colWidths[cIdx] - 1, rowHeight - 1);

      const isBold = Boolean(cellBgs[cIdx]) || cIdx === 1 || cIdx === 2;
      ctx.font = `${isBold ? '700' : '600'} 13.5px ${FONT_SANS}`;
      ctx.fillStyle = (tab === 'TOKO' && cIdx === 11 && r.adaStokNoSales === 1) ? '#be123c' : '#0f172a';
      const isLeft = tab === 'TOKO' && cIdx === 3;
      ctx.textAlign = isLeft ? 'left' : 'center';
      const tx = isLeft ? x + 10 : Math.round(x + colWidths[cIdx] / 2);
      ctx.fillText(String(v ?? ''), tx, y + 23);
      x += colWidths[cIdx];
    });
  }

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(startX, tableTop, totalW, tableHeight);
  ctx.textAlign = 'left';

  if (includeAnalysis && wrappedAnalysisLines.length > 0) {
    const boxY = tableTop + tableHeight + gapAfterTable;
    drawRoundedRect(ctx, pad, boxY, width - pad * 2, analysisBoxHeight, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#4c1d95';
    ctx.font = `700 14px ${FONT_SANS}`;
    ctx.fillText('ANALISA & ARAHAN TINDAK LANJUT (AM / AS)', pad + 18, boxY + 26);

    ctx.fillStyle = '#0f172a';
    ctx.font = `600 13.5px ${FONT_SANS}`;
    wrappedAnalysisLines.forEach((lineStr, idx) => {
      ctx.fillText(lineStr, pad + 18, boxY + 50 + idx * 23);
    });
  }
}

function getExportFilename(withAnalysis = false) {
  const cab = $('filterCab') ? $('filterCab').value : 'ALL';
  return withAnalysis
    ? `Laporan_${state.activeTab}_${cab}_Analisa.png`
    : `Laporan_${state.activeTab}_${cab}.png`;
}

async function shareOrDownloadRenderedImage(forceTableOnly = false) {
  const useAnalysis = forceTableOnly
    ? false
    : ($('chkIncludeAnalysisInImg') ? $('chkIncludeAnalysisInImg').checked : false);
  renderExportImageCanvas(useAnalysis);
  const canvas = $('exportPreviewCanvas');
  if (!canvas) return;
  const fileName = getExportFilename(useAnalysis);

  canvas.toBlob(async (blob) => {
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `Laporan Realtime ${state.activeTab}`,
          files: [file]
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }, 'image/png');
}

function openExportImageModal(defaultIncludeAnalysis = false) {
  if ($('copyFeedback')) $('copyFeedback').textContent = '';
  if ($('chkIncludeAnalysisInImg')) $('chkIncludeAnalysisInImg').checked = defaultIncludeAnalysis;
  if ($('analysisTextBox')) $('analysisTextBox').value = generateShareAnalysisText();
  renderExportImageCanvas(defaultIncludeAnalysis);
  if ($('exportImageModal')) $('exportImageModal').classList.remove('hidden');
}

onEl('btnOpenExportImg', 'click', () => openExportImageModal(false));
onEl('btnCloseExportImg', 'click', () => {
  if ($('exportImageModal')) $('exportImageModal').classList.add('hidden');
});
onEl('analysisTargetRole', 'change', () => {
  if ($('analysisTextBox')) $('analysisTextBox').value = generateShareAnalysisText();
  renderExportImageCanvas();
});
onEl('btnRegenAnalysis', 'click', () => {
  if ($('analysisTextBox')) $('analysisTextBox').value = generateShareAnalysisText();
  renderExportImageCanvas();
});
onEl('analysisTextBox', 'input', () => {
  renderExportImageCanvas();
});
onEl('chkIncludeAnalysisInImg', 'change', () => {
  renderExportImageCanvas();
});
onEl('btnCopyAnalysis', 'click', async () => {
  const txt = $('analysisTextBox') ? $('analysisTextBox').value : '';
  const fb = $('copyFeedback');
  try {
    await navigator.clipboard.writeText(txt);
    if (fb) fb.textContent = '✔ Analisa berhasil disalin ke clipboard!';
  } catch {
    const ta = $('analysisTextBox');
    if (ta) {
      ta.select();
      document.execCommand('copy');
    }
    if (fb) fb.textContent = '✔ Analisa disalin!';
  }
});
onEl('btnShareImgNative', 'click', () => shareOrDownloadRenderedImage(false));
onEl('btnDownloadImg', 'click', () => {
  const useAnalysis = $('chkIncludeAnalysisInImg') ? $('chkIncludeAnalysisInImg').checked : false;
  renderExportImageCanvas(useAnalysis);
  const canvas = $('exportPreviewCanvas');
  if (!canvas) return;
  const link = document.createElement('a');
  link.download = getExportFilename(useAnalysis);
  link.href = canvas.toDataURL('image/png');
  link.click();
});

function openAnalysisMenuModal() {
  if ($('copyFeedbackMenu')) $('copyFeedbackMenu').textContent = '';
  const roleVal = $('analysisTargetRoleMenu') ? $('analysisTargetRoleMenu').value : 'AUTO';
  renderAnalysisSummaryCards();
  if ($('analysisMenuTextBox')) $('analysisMenuTextBox').value = generateShareAnalysisText(roleVal);
  if ($('analysisMenuModal')) $('analysisMenuModal').classList.remove('hidden');
}

function closeAnalysisMenuModal() {
  if ($('analysisMenuModal')) $('analysisMenuModal').classList.add('hidden');
}

onEl('btnOpenAnalysisMenu', 'click', openAnalysisMenuModal);
onEl('btnCloseAnalysisMenu', 'click', closeAnalysisMenuModal);
onEl('btnCloseAnalysisMenuFooter', 'click', closeAnalysisMenuModal);
onEl('analysisTargetRoleMenu', 'change', (e) => {
  if ($('analysisMenuTextBox')) $('analysisMenuTextBox').value = generateShareAnalysisText(e.target.value);
});
onEl('btnRegenAnalysisMenu', 'click', () => {
  const roleVal = $('analysisTargetRoleMenu') ? $('analysisTargetRoleMenu').value : 'AUTO';
  if ($('analysisMenuTextBox')) $('analysisMenuTextBox').value = generateShareAnalysisText(roleVal);
});
onEl('btnCopyAnalysisMenu', 'click', async () => {
  const txt = $('analysisMenuTextBox') ? $('analysisMenuTextBox').value : '';
  const fb = $('copyFeedbackMenu');
  try {
    await navigator.clipboard.writeText(txt);
    if (fb) fb.textContent = '✔ Analisa berhasil disalin!';
  } catch {
    const ta = $('analysisMenuTextBox');
    if (ta) {
      ta.select();
      document.execCommand('copy');
    }
    if (fb) fb.textContent = '✔ Analisa disalin!';
  }
});
onEl('btnJumpToShareImage', 'click', () => {
  const syncedRole = $('analysisTargetRoleMenu') ? $('analysisTargetRoleMenu').value : 'AUTO';
  const syncedText = $('analysisMenuTextBox') ? $('analysisMenuTextBox').value : '';
  closeAnalysisMenuModal();

  if ($('copyFeedback')) $('copyFeedback').textContent = '';
  if ($('analysisTargetRole')) $('analysisTargetRole').value = syncedRole;
  if ($('analysisTextBox')) $('analysisTextBox').value = syncedText;
  if ($('chkIncludeAnalysisInImg')) $('chkIncludeAnalysisInImg').checked = false;
  renderExportImageCanvas(false);
  if ($('exportImageModal')) $('exportImageModal').classList.remove('hidden');
});
onEl('btnQuickShareImg', 'click', () => {
  openExportImageModal(false);
  shareOrDownloadRenderedImage(true);
});
