'use client'
import {useState,useEffect,useMemo,useRef} from 'react'
import Chart from 'chart.js/auto'
import {Activity,CalendarDays,Download,Target,Layers,Scale,TrendingUp,ArrowUpDown,TriangleAlert,ChartNoAxesColumn,Coins,ArrowLeftRight,Info,ChevronLeft,ChevronRight,BookOpen} from 'lucide-react'
import {JOURNAL_URL} from '../config'
import {basisLabels,buckets,csvName,readJournal,selectRows,stats,typeLabels} from './journal'
const date=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t).replace(',','')
const short=t=>date(t).slice(0,5)
const num=x=>x==null?'—':x.toFixed(2)
const signed=x=>x==null?'—':(x>0?'+':'')+num(x)+'R'
const color=x=>x>0?'green':x<0?'red':''

function Notices({data}) {
 return <>
  {data.sample && <aside className="notice demo" role="note">
   <span>DEMO</span><div><strong>Dữ liệu mẫu</strong>Toàn bộ {data.count} tín hiệu trong tệp đều là mô phỏng, không phản ánh lịch sử giao dịch thực tế.</div>
  </aside>}
  {data.truncated && <aside className="notice partial" role="note">
   <TriangleAlert/><div><strong>Bản chụp chưa đầy đủ</strong>
   {data.total > data.count ? `Tệp chỉ chứa ${data.count} trong số ${data.total} tín hiệu. ` : 'Tệp đã được rút gọn. '}
   Báo cáo chỉ tính các tín hiệu có trong tệp.</div>
  </aside>}
 </>
}

function Scope({data,type,onChange,summary}) {
 return <div className="flex report-scope">
  <div className="tabs" role="group" aria-label="Loại tín hiệu">
   {Object.entries(typeLabels).filter(([id])=>data.groups[id] && (id!=='other'||data.groups.other.length)).map(([id,label])=>
    <button key={id} aria-pressed={type===id} className={type===id?'chosen':''} onClick={()=>onChange(id)}>
     {label} <span>{data.groups[id].length}</span>
    </button>)}
  </div>
  <div className="basis" aria-live="polite">
   {type==='overview' && <span>Gộp các nhóm mô phỏng</span>}
   {summary.basis==='mixed' && <span className="amber">R hỗn hợp</span>}
   {summary.net>0 && <span>R ròng (net) · n = {summary.net}</span>}
   {summary.gross>0 && <span>R gộp (gross) · n = {summary.gross}</span>}
   {!summary.n && <span>Chưa có kết quả R hợp lệ</span>}
  </div>
 </div>
}
function Curve({rows}){
 const ref=useRef()
 useEffect(()=>{
 let sum=0
 const a=rows.filter(x=>x.r!=null)
 if(!a.length)return
 const data=[0,...a.map(x=>sum+=x.r)],labels=[short(a[0].tsVao),...a.map(x=>short(x.tsVao))]
 const lime='#bcf659'
 const chart=new Chart(ref.current,{type:'line',data:{labels,datasets:[{data,borderWidth:2,borderColor:lime,pointRadius:0,pointHoverRadius:4,pointBackgroundColor:lime,fill:'start',backgroundColor:({chart:c})=>{
 const g=c.ctx.createLinearGradient(0,0,0,c.height);g.addColorStop(0,'#acf74b42');g.addColorStop(1,'#acf74b01');return g
 }}]},options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{intersect:false,mode:'index'},layout:{padding:{right:12,top:9}},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>signed(c.raw),title:c=>c[0].dataIndex?date(a[c[0].dataIndex-1].tsVao):'Ban đầu'}}},scales:{x:{grid:{display:false},border:{display:false},ticks:{color:'#929aa6',maxRotation:0,maxTicksLimit:innerWidth<600?5:12,padding:9}},y:{border:{display:false,dash:[4,5]},grid:{color:'#282e34'},ticks:{maxTicksLimit:6,color:'#929aa6',padding:9,callback:v=>v+'R'}}}},plugins:[{id:'end',afterDraw(c){let {x,y}=c.getDatasetMeta(0).data.at(-1),ctx=c.ctx;for(let r of [9,4]){ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fillStyle=r===9?lime+'35':lime;ctx.fill()}}}]})
 return ()=>chart.destroy()
 },[rows])
 return <div className="plot">{rows.some(x=>x.r!=null)?<canvas ref={ref} aria-label="Biểu đồ R tích lũy"/>:<center>Chưa có tín hiệu đã đóng với R hợp lệ.</center>}</div>
}
function Breakdown({rows,field,title,icon:Icon,label,groups}){
 const list=groups.map(k=>[k,stats(rows.filter(x=>x[field]===k))])
 return <article><h3><Icon/>{title}</h3><table><thead><tr>{[label,'n','Tỷ lệ thắng','R TB'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{list.map(([k,s])=><tr key={k}><td className={field==='side'?k==='long'?'green':'red':''}>{field==='coin'?k.replace(/USDT$/,''):field==='side'?k==='long'?'↗ Long':'↘ Short':k}</td><td className={s.n<10?'amber':''}>{s.n<10?'⚠ ':''}{s.n}</td><td>{s.win}</td><td className={color(s.avg)}>{signed(s.avg)}</td></tr>)}</tbody></table></article>
}
const cols={tsVao:'Thời gian',coin:'Coin',side:'Hướng',diem:'Điểm',giaVao:'Giá vào',sl:'SL',tp:'TP',rr:'RR',r:'Kết quả',status:'Trạng thái'}
function display(x,k){return k==='tsVao'?date(x[k]):k==='r'?signed(x.r):x[k]??'—'}
function download(rows,sample,type){
 const fields={...cols,loai:'Loại',basis:'Cơ sở R'}
 const csv=[Object.values(fields),...rows.map(x=>Object.keys(fields).map(k=>k==='loai'?typeLabels[x.loai]:k==='basis'?basisLabels[x.basis]||'—':display(x,k)))].map(a=>a.map(v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv'}));link.download=csvName(sample,type);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
function Journal({rows}){
 const [filters,F]=useState({}),[sort,S]=useState(['tsVao',-1]),[page,P]=useState(0)
 const [key,d]=sort,a=rows.filter(x=>Object.entries(filters).every(([k,v])=>!v||x[k]===v)).sort((x,y)=>x[key]==null?1:y[key]==null?-1:d*(typeof x[key]==='string'?x[key].localeCompare(y[key]):x[key]-y[key]))
 return <article id="journal"><div className="flex"><h3><BookOpen/>Nhật ký tín hiệu ({a.length})</h3><div className="controls">{Object.entries({coin:'Coin',side:'Hướng',bucket:'Điểm',status:'Trạng thái'}).map(([k,l])=><select aria-label={l} key={k} value={filters[k]||''} onChange={e=>{F({...filters,[k]:e.target.value});P(0)}}><option value="">{l}</option>{(k==='bucket'?buckets:[...new Set(rows.map(x=>x[k]))].sort()).map(v=><option key={v}>{v}</option>)}</select>)}</div></div>
 <div className="scroll"><table><thead><tr>{Object.entries(cols).map(([k,l])=><th key={k}><button onClick={()=>{S([k,key===k?-d:1]);P(0)}}>{l} {key===k?d===1?'↑':'↓':'↕'}</button></th>)}</tr></thead><tbody>{a.slice(page*15,page*15+15).map((x,i)=><tr key={i}>{Object.keys(cols).map(k=><td key={k} className={k==='r'?color(x.r):k==='side'?x.side==='long'?'green':'red':''}>{display(x,k)}{k==='r'&&x.basis&&<span className="result-basis">{basisLabels[x.basis]}</span>}</td>)}</tr>)}</tbody></table></div>
 {!a.length&&<center>Không có tín hiệu phù hợp.</center>}
 <div className="flex foot">Giờ Việt Nam (UTC+7)<div className="controls"><button aria-label="Trang trước" disabled={!page} onClick={()=>P(page-1)}><ChevronLeft/></button>{page+1} / {Math.ceil(a.length/15)||1}<button aria-label="Trang sau" disabled={(page+1)*15>=a.length} onClick={()=>P(page+1)}><ChevronRight/></button></div></div></article>
}
export default function Report(){
 const [data,setData]=useState(null), [error,setError]=useState(false)
 const [type,setType]=useState('that'), [days,D]=useState(0), [hash,H]=useState('')
 const [attempt,retry]=useState(0)
 useEffect(()=>{
  const controller=new AbortController()
  setError(false)
  fetch(JOURNAL_URL,{signal:controller.signal})
   .then(response=>{if(!response.ok)throw Error();return response.json()})
   .then(readJournal)
   .then(journal=>{
    if(controller.signal.aborted)return
    setType(journal.defaultType)
    setData(journal)
   })
   .catch(()=>{if(!controller.signal.aborted)setError(true)})
  return ()=>controller.abort()
 },[attempt])
 useEffect(()=>{
  function update(){H(location.hash)}
  update()
  window.addEventListener('hashchange',update)
  return ()=>window.removeEventListener('hashchange',update)
 },[])
 const rows=useMemo(()=>data?selectRows(data,type,days):[],[data,type,days])
 const s=stats(rows), sample=data?.sample
 const counts=new Map()
 for(const {coin} of rows)counts.set(coin,(counts.get(coin)??0)+1)
 const coins=[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a))
 const basis=s.basis?' '+basisLabels[s.basis]:''
 return <><header id="overview"><div className="wrap"><strong><i/>Trade<span>.2026</span></strong><nav>{['Tổng quan','Phân tích','Nhật ký'].map((l,i)=>{const h=['#overview','#analysis','#journal'][i];return <a key={l} href={h} className={(hash||'#overview')===h?'active':''}>{l}</a>})}</nav><div className="controls">{sample&&<small>●　Dữ liệu mẫu</small>}<button disabled={!rows.length} onClick={()=>download(rows,sample,type)}><Download/>Xuất CSV</button></div></div></header>
 <main className="wrap">
 {!data?<center role="status">{error?<><div>Không thể tải nhật ký. Vui lòng kiểm tra URL và định dạng JSON.</div><button onClick={()=>retry(attempt+1)}>Thử lại</button></>:'Đang tải nhật ký…'}</center>:<>
 <div className="flex title"><h1>Báo cáo hiệu suất</h1>{rows.length>0&&<div className="dates"><CalendarDays/>{date(rows[0].tsVao).slice(0,10)} – {date(rows.at(-1).tsVao).slice(0,10)}</div>}</div>
 <Notices data={data}/>
 <Scope data={data} type={type} onChange={setType} summary={s}/>
 {!rows.length?<center role="status">{data.count?'Nhóm này chưa có tín hiệu. Hãy chọn nhóm khác.':'Nhật ký chưa có tín hiệu.'}
 {!data.count&&<button onClick={()=>{setData(null);retry(attempt+1)}}>Thử lại</button>}</center>:<>
 <section>{[[Layers,'Tổng tín hiệu',rows.length, s.n+' đã đóng'],[Target,'Tỷ lệ thắng',s.win],[Activity,'Kỳ vọng'+basis,signed(s.avg)],[TrendingUp,'Tổng R'+basis,signed(s.total)],[Scale,'Profit Factor',s.pf],[ArrowUpDown,'Tốt nhất / Tệ nhất',<div key="v"><span className={color(s.best?.r)}>{signed(s.best?.r)}</span> / <span className={color(s.worst?.r)}>{signed(s.worst?.r)}</span></div>]].map(([Icon,l,v,sub],i)=><article key={l}><label><Icon/>{l}</label><b className={i===2||i===3?color(s.total):''}>{v}</b><aside>{sub||((i===5&&s.n?s.best.coin.replace('USDT','')+' / '+s.worst.coin.replace('USDT','')+' · ':'')+'n = '+s.n)}</aside></article>)}</section>
 <p><Info/>Chỉ tính tín hiệu đã đóng có R hợp lệ. Tỷ lệ thắng và kỳ vọng trong quá khứ không đảm bảo lợi nhuận tương lai.</p>
 <article className="chart"><div className="flex"><h3><TrendingUp/>Đường vốn tích lũy <em>n = {s.n}</em></h3><div className="tabs">{[7,30,90,0].map(n=><button key={n} onClick={()=>D(n)} className={days===n?'chosen':''}>{n?n+'N':'Tất cả'}</button>)}</div></div><Curve rows={rows}/></article>
 <div id="analysis" className="flex"><h2>Phân tích hiệu suất</h2><aside className="amber"><TriangleAlert/>n &lt; 10 · Mẫu nhỏ, chưa đủ ý nghĩa thống kê</aside></div>
 <div className="grid"><Breakdown rows={rows} field="bucket" groups={buckets} icon={ChartNoAxesColumn} title="Theo điểm số" label="Điểm"/><Breakdown rows={rows} field="side" groups={['long','short']} icon={ArrowLeftRight} title="Theo hướng" label="Hướng"/><Breakdown rows={rows} field="coin" groups={coins.slice(0,10)} icon={Coins} title="Theo coin · Top 10" label="Coin"/></div>
 <Journal key={type+'-'+days} rows={rows}/></>}</>}</main></>
}
