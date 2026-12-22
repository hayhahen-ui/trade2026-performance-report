export const buckets = ['<70', '70–79', '80–84', '85–89', '90+']
export const typeLabels = { overview: 'Tất cả mẫu', that: 'Thật', giay: 'Giấy', other: 'Chưa phân loại' }
export const basisLabels = { net: 'ròng', gross: 'gộp', mixed: 'hỗn hợp' }

const terminal = new Map([
  ['thang', 'Thắng'], ['thua', 'Thua'], ['het_han', 'Hết hạn'],
  ['tp', 'Chạm TP'], ['sl', 'Chạm SL'], ['closed', 'Đã đóng'],
  ['dong', 'Đã đóng'], ['da_dong', 'Đã đóng'], ['hoa', 'Hòa'],
  ['win', 'Thắng'], ['loss', 'Thua'], ['expired', 'Hết hạn']
])
const unfinished = new Map([
  ['open', 'Đang mở'], ['dang_mo', 'Đang mở'], ['dang_theo_doi', 'Đang theo dõi'],
  ['pending', 'Đang chờ'], ['cho', 'Đang chờ'], ['thieu_du_lieu', 'Thiếu dữ liệu'],
  ['khong_hop_le', 'Không hợp lệ'], ['khong_ro', 'Không rõ']
])

function key(value) {
  return String(value ?? '').trim().toLowerCase()
}

function normalize(record) {
  const { coin, tsVao, diem, ketQua: result } = record
  const side = key(record.side)
  if (typeof coin !== 'string' || !coin.trim() || !Number.isFinite(tsVao) ||
      !Number.isFinite(new Date(tsVao).getTime()) || !Number.isFinite(diem) ||
      !['long', 'short'].includes(side)) throw new Error('Tín hiệu không hợp lệ')

  // A conflicting, open or unknown status vetoes a close, even if an R was supplied.
  const statuses = [record.trangThai, result?.trangThai, result?.ketQua].map(key).filter(Boolean)
  const unresolved = statuses.find(value => !terminal.has(value))
  const closed = statuses.length > 0 && !unresolved
  const net = Number.isFinite(result?.netR)
  const value = net ? result.netR : result?.r
  const r = closed && Number.isFinite(value) ? value : null
  const type = key(record.loai)
  return {
    id: record.id, coin: coin.trim(), side, tsVao, diem,
    giaVao: record.giaVao, sl: record.sl, tp: record.tp, rr: record.rr,
    giaKetThuc: result?.giaKetThuc ?? result?.giaKT ?? null,
    loai: type === 'that' || type === 'giay' ? type : 'other',
    bucket: buckets[diem < 70 ? 0 : diem < 80 ? 1 : diem < 85 ? 2 : diem < 90 ? 3 : 4],
    r, basis: r === null ? null : net ? 'net' : 'gross',
    status: closed
      ? terminal.get(statuses[0]) + (r === null ? ' · thiếu R' : '')
      : unfinished.get(unresolved) ?? (unresolved ? 'Không rõ · ' + unresolved : 'Không rõ')
  }
}

function snapshotInfo(source, count) {
  const { meta = {}, thongKe } = source
  const sample = source.sample === true || meta?.sample === true
  // Trade.2026 reports paper trades separately from thongKe.tong.
  const totals = [source.total, source.tong, source.tongTinHieu, source.totalSignals,
    source.totalCount, source.totalKnown, meta?.banGhi, meta?.total, meta?.tong,
    meta?.tongTinHieu, meta?.totalSignals, meta?.totalCount]
  if (Number.isSafeInteger(thongKe?.tong)) {
    const paper = thongKe.giay?.tong
    totals.push(thongKe.tong + (Number.isSafeInteger(paper) ? paper : 0))
  }
  const total = Math.max(count, ...totals.filter(Number.isSafeInteger))
  const truncated = total > count || source.truncated === true || meta?.truncated === true
  return { sample, count, total, truncated }
}

export function readJournal(source) {
  const real = Array.isArray(source?.tinHieu)
  const records = real ? source.tinHieu : source?.journal ?? source
  if (!Array.isArray(records)) throw new Error('Định dạng nhật ký không hợp lệ')
  const rows = records.map(normalize).sort((a, b) => a.tsVao - b.tsVao)
  const groups = { that: [], giay: [], other: [] }
  for (const row of rows) groups[row.loai].push(row)
  // Only an explicitly marked demo may opt into a combined overview.
  if (!real && source.sample === true && source.demoOverview === true) groups.overview = rows
  const defaultType = groups.overview ? 'overview' : real || groups.that.length ? 'that' : groups.giay.length ? 'giay' : 'other'
  return { groups, defaultType, capNhat: source.capNhat, ...snapshotInfo(source, records.length) }
}

export function selectRows(data, type, days) {
  const rows = data.groups[type]
  if (!rows.length || !days) return rows
  const cutoff = rows.at(-1).tsVao - days * 86400000
  return rows.filter(row => row.tsVao > cutoff)
}

export function stats(rows) {
  let n = 0, net = 0, wins = 0, gain = 0, loss = 0, total = 0, best, worst
  for (const row of rows) {
    if (row.r === null) continue
    n++
    if (row.basis === 'net') net++
    total += row.r
    if (row.r > 0) { wins++; gain += row.r }
    if (row.r < 0) loss -= row.r
    if (!best || row.r >= best.r) best = row
    if (!worst || row.r < worst.r) worst = row
  }
  return {
    n, net, gross: n - net, best, worst,
    basis: !n ? null : !net ? 'gross' : net === n ? 'net' : 'mixed',
    total: n ? total : null, avg: n ? total / n : null,
    win: n ? (100 * wins / n).toFixed(1) + '%' : '—',
    pf: loss ? (gain / loss).toFixed(2) : gain ? '∞' : '—'
  }
}

export function csvName(sample, type) {
  return 'trade-2026-' + (sample ? 'DEMO-' : '') + type + '.csv'
}
