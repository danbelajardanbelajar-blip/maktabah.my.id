// KPI cards for an admin log page. Every figure follows the selected date range; when the range has both ends,
// each card is compared with the equally long range just before it.
export interface LogStatCounts {total:number;unique_ips:number;visits_total?:number;clicks_total?:number;answered?:number;failed?:number;}
export interface LogStats extends LogStatCounts {
  previous?:LogStatCounts|null;
  range?:{from:string|null;to:string|null;previousFrom:string|null;previousTo:string|null};
  interval?:{count:number;minSeconds:number|null;maxSeconds:number|null;avgSeconds:number|null}|null;
}
type CountKey=keyof LogStatCounts;
export interface LogStatCard {key:string;label:string;field?:CountKey;text?:string;note?:string;lowerIsBetter?:boolean;active?:boolean;onClick?:()=>void;hint?:string;}

const num=(n:number)=>n.toLocaleString('id-ID');
const day=(iso:string,year=true)=>new Date(iso+'T00:00:00Z').toLocaleDateString('id-ID',{day:'numeric',month:'short',...(year?{year:'numeric'}:{}),timeZone:'UTC'});
const span=(from:string,to:string)=>from===to?day(from):`${day(from,from.slice(0,4)!==to.slice(0,4))} – ${day(to)}`;
export function periodLabel(range:LogStats['range']){
  if(!range?.from&&!range?.to)return 'Seluruh riwayat';
  if(range.from&&range.to)return span(range.from,range.to);
  return range.from?`Sejak ${day(range.from)}`:`Sampai ${day(range.to!)}`;
}

function Delta({current,previous,lowerIsBetter,label}:{current:number;previous:number;lowerIsBetter?:boolean;label:string}) {
  const title=`Periode sebelumnya (${label}): ${num(previous)}`;
  if(previous===0)return <p className="text-xs text-gray-500" title={title}>{current>0?'Baru — sebelumnya 0':'Sama — tetap 0'}</p>;
  const pct=(current-previous)/previous*100,flat=Math.abs(pct)<0.05;
  const good=flat?null:(pct>0)!==Boolean(lowerIsBetter);
  return <p className="text-xs text-gray-500" title={title}>
    <span className={`font-semibold ${good===null?'text-gray-600':good?'text-emerald-700':'text-rose-700'}`}>
      {flat?'■ 0%':`${pct>0?'▲':'▼'} ${Math.abs(pct).toLocaleString('id-ID',{maximumFractionDigits:1})}%`}
    </span> vs periode sebelumnya
  </p>;
}

export function AdminLogStats({stats,cards}:{stats:LogStats;cards:LogStatCard[]}) {
  const prev=stats.previous,range=stats.range,prevLabel=range?.previousFrom&&range.previousTo?span(range.previousFrom,range.previousTo):'';
  return <div className={`grid gap-3 grid-cols-2 ${cards.length>4?'lg:grid-cols-5':cards.length===4?'lg:grid-cols-4':'lg:grid-cols-3'}`}>
    {cards.map(card=>{
      const value=card.field?Number(stats[card.field]??0):null;
      const body=<>
        <p className="text-xs font-medium text-gray-500">{card.label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900 break-words">{card.text??num(value??0)}</p>
        {card.note&&<p className="text-xs text-gray-500">{card.note}</p>}
        {card.field&&prev&&<Delta current={value??0} previous={Number(prev[card.field]??0)} lowerIsBetter={card.lowerIsBetter} label={prevLabel} />}
      </>;
      const base='min-w-0 rounded-xl border bg-white p-4 text-left';
      return card.onClick
        ? <button key={card.key} type="button" aria-pressed={card.active} title={card.hint} onClick={card.onClick}
            className={`${base} transition-colors hover:border-blue-400 ${card.active?'border-blue-600 ring-2 ring-blue-200':''}`}>{body}</button>
        : <div key={card.key} className={base} title={card.hint}>{body}</div>;
    })}
  </div>;
}
