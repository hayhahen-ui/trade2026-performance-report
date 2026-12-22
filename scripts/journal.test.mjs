import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buckets, csvName, readJournal, selectRows, stats} from '../app/journal.js'

const signal = {
  id:'s1', coin:'BTCUSDT', side:'long', loai:'that', diem:69, tsVao:1788224400000,
  sl:69000, giaVao:70000, tp:72000, rr:2
}
const row = (trangThai, ketQua, extra={}) => ({...signal, trangThai, ketQua, ...extra})

test('real journal supports root and nested outcomes, net with gross fallback and zero', () => {
  const data = readJournal({capNhat:'2026-09-10',tinHieu:[
    row('thang',{r:2,netR:1.75,giaKetThuc:72000}),
    row(undefined,{trangThai:'thua',r:-1}),
    row('het_han',{r:0.2,netR:0}),
    row(undefined,{ketQua:'het_han',netR:-0.25}),
    row('thang',{r:3},{loai:'giay'})
  ]})
  const {that,giay}=data.groups
  assert.equal(data.defaultType,'that')
  assert.deepEqual(that.map(x=>x.r),[1.75,-1,0,-0.25])
  assert.equal(that[0].giaKetThuc,72000)
  const s=stats(that)
  assert.deepEqual([s.n,s.net,s.gross,s.basis,s.win,s.total,s.avg,s.pf],[4,3,1,'mixed','25.0%',0.5,0.125,'1.40'])
  assert.equal(s.best.r,1.75)
  assert.equal(s.worst.r,-1)
  assert.equal(stats(giay).total,3)
})

test('unknown, contradictory, incomplete and nonnumeric results never enter aggregates', () => {
  const invalid = [undefined,'unknown','dang_theo_doi','thieu_du_lieu','khong_ro','open','pending','khong_hop_le']
  const source = [
    ...invalid.map(status=>row(status,{r:4,netR:3})),
    row('open',{trangThai:'closed',r:1}), row('thang',{trangThai:'unknown',r:1}),
    row('closed',{r:'2'}), row('thang',{r:null}), row('tp',{r:Infinity}), row('het_han',{})
  ]
  const rows=readJournal(source).groups.that
  assert.equal(rows.length,source.length)
  assert.ok(rows.every(r=>r.r===null && r.basis===null))
  const s=stats(rows)
  assert.deepEqual([s.n,s.total,s.avg,s.win,s.pf,s.basis],[0,null,null,'—','—',null])
})

test('legacy records retain their own group, and paper-only real journals start on an empty real group',()=>{
  const old=row(undefined,{trangThai:'tp',r:2},{loai:'breakout'})
  const paper=row('closed',{netR:null,r:-1},{loai:'giay'})
  const data=readJournal({sample:true,journal:[old]})
  assert.equal(data.defaultType,'other')
  assert.equal(stats(data.groups.other).basis,'gross')
  assert.equal(csvName(data.sample,'other'),'trade-2026-DEMO-other.csv')
  const real=readJournal({tinHieu:[old,paper]})
  assert.equal(real.defaultType,'that')
  assert.deepEqual(selectRows(real,'that',7),[])
  assert.equal(stats(real.groups.giay).total,-1)
  assert.equal(real.groups.other.length,1)
  assert.ok(!csvName(real.sample,'giay').includes('DEMO'))
})

test('coverage compares source size before filtering and handles separate paper totals',()=>{
  const tinHieu=[row('thang',{r:1}),row('thua',{r:-1},{loai:'giay'})]
  assert.equal(readJournal({tinHieu,meta:{banGhi:2}}).truncated,false)
  for(const meta of [{total:5},{meta:{banGhi:5}},{thongKe:{tong:4,giay:{tong:1}}}]){
    const data=readJournal({tinHieu,...meta})
    assert.deepEqual([data.truncated,data.count,data.total],[true,2,5])
  }
  assert.equal(readJournal({tinHieu,sample:true}).sample,true)
  assert.equal(readJournal({tinHieu,truncated:true}).truncated,true)
})

test('bucket boundaries count every eligible signal exactly once',()=>{
  const scores=[0,69,70,79,80,84,85,89,90,100]
  const rows=readJournal(scores.map(diem=>row('closed',{r:0},{diem}))).groups.that
  assert.deepEqual(buckets.map(b=>stats(rows.filter(r=>r.bucket===b)).n),[2,2,2,2,2])
})

test('only the opt-in legacy demo can show a combined overview',()=>{
  const records=[row('thang',{r:1}),row('thua',{r:-1},{loai:'giay'})]
  for(const payload of [{tinHieu:records,sample:true,demoOverview:true},{journal:records,demoOverview:true},{journal:records,sample:true}]){
    const data=readJournal(payload)
    assert.equal(data.defaultType,'that')
    assert.equal(data.groups.overview,undefined)
    assert.equal(stats(selectRows(data,data.defaultType,0)).total,1)
  }
})

test('default demo retains its gross baseline and separate group filters',()=>{
  const data=readJournal(JSON.parse(readFileSync(new URL('../public/journal-sample.json',import.meta.url))))
  assert.equal(data.sample,true)
  assert.equal(data.defaultType,'overview')
  const all=selectRows(data,data.defaultType,0)
  const s=stats(all)
  assert.deepEqual([all.length,s.n,s.win,s.total.toFixed(2),s.pf,s.basis],[240,235,'48.1%','86.40','1.71','gross'])
  assert.match(csvName(data.sample,data.defaultType),/DEMO/)
  for(const [type,size,n,basis] of [['that',180,176,'gross'],['giay',60,59,'gross']]){
    const rows=selectRows(data,type,0)
    assert.deepEqual([rows.length,stats(rows).n,stats(rows).basis],[size,n,basis])
    assert.ok(rows.some(x=>x.diem<70&&x.r!==null))
    const recent=selectRows(data,type,7)
    assert.ok(recent.length>0&&recent.length<size)
    assert.ok(recent.every(x=>x.loai===type && x.tsVao>rows.at(-1).tsVao-7*86400000))
  }
})
