/* Visual helpers only: long/short switch. No data logic. */
(function(){
 const $=id=>document.getElementById(id), form=$('tradeForm'), type=$('type');
 if(!form||!type)return;
 const el=(c,h)=>{const d=document.createElement('div');d.className=c;d.innerHTML=h||'';return d};
 const seg=el('jm-seg','<button type="button" data-v="buy">لانگ</button><button type="button" data-v="sell">شورت</button>');
 type.classList.add('jm-hidden');type.tabIndex=-1;type.after(seg);
 seg.onclick=e=>{const b=e.target.closest('button');if(!b)return;type.value=b.dataset.v;['input','change'].forEach(n=>type.dispatchEvent(new Event(n,{bubbles:true})))};
 function sync(){
  seg.querySelectorAll('button').forEach(b=>{const on=b.dataset.v===type.value;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
 }
 ['input','change','click','reset'].forEach(n=>document.addEventListener(n,()=>setTimeout(sync,0),true));
 sync();
})();
/* Home screen (design A): reads the journal, never writes to it. */
(function(){
 const first=document.querySelector('.toolbar-btn[data-section="trade-form"]'), anchor=document.getElementById('trade-form-section');
 if(!first||!anchor)return;
 const home=document.createElement('div');home.id='home-section';home.className='section jm-home';
 home.innerHTML=`<div class="jm-grid"><div class="jm-p"><small>موجودی حساب</small><b id="jmEq" class="jm-big"></b><span id="jmMonth"></span><div class="jm-chart"><canvas id="jmCanvas"></canvas></div></div>
 <div class="jm-p"><h3>آخرین معاملات</h3><div id="jmList"></div><button type="button" class="jm-add">+ معامله جدید</button></div></div><div class="jm-kpis" id="jmKpis"></div>`;
 anchor.before(home);
 const btn=first.cloneNode(true);btn.dataset.section='home';btn.innerHTML='<i class="fas fa-house" aria-hidden="true"></i><span>خانه</span>';btn.onclick=()=>switchSection('home');first.before(btn);
 first.querySelector('span').textContent='معامله جدید';
 home.querySelector('.jm-add').onclick=()=>switchSection('trade-form');
 let chart;const $=id=>document.getElementById(id);
 const money=v=>(v>0?'+':v<0?'−':'')+formatCurrency(Math.abs(v));
 const node=(t,txt,c)=>{const n=document.createElement(t);n.textContent=txt;if(c)n.className=c;return n};
 function draw(){
  if(!home.classList.contains('active-section'))return;
  const mine=trades.filter(t=>t.accountId===activeAccountId), when=t=>new Date(t.closedDate||t.date);
  const closed=mine.filter(t=>t.status==='closed').sort((a,b)=>when(a)-when(b)), now=new Date();
  const fa=d=>new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'numeric'}).format(d);
  const month=closed.filter(t=>fa(when(t))===fa(now)).reduce((s,t)=>s+calculateTradePnL(t),0);
  $('jmEq').textContent=formatCurrency(getEquity());
  $('jmMonth').textContent=money(month)+' این ماه';$('jmMonth').className=month<0?'jm-r':'jm-g';
  let bal=initialAccountBalance;const data=[bal,...closed.map(t=>bal+=calculateTradePnL(t))];if(data.length<2)data.push(bal);
  chart?.destroy();chart=new Chart($('jmCanvas'),{type:'line',data:{labels:data.map((_,i)=>i),datasets:[{data,borderColor:'#c8f560',backgroundColor:'rgba(200,245,96,.10)',borderWidth:3,pointRadius:0,pointHitRadius:12,fill:true,tension:.25}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:false}},scales:{x:{display:false},y:{grid:{color:'rgba(255,255,255,.05)'},ticks:{color:'#8b90a5',maxTicksLimit:5}}}}});
  const list=$('jmList');list.textContent='';
  [...mine].sort((a,b)=>when(b)-when(a)).slice(0,6).forEach(t=>{const open=t.status!=='closed',v=open?0:calculateTradePnL(t),row=node('button','','jm-row');row.type='button';
   const name=node('span','');name.append(node('b',t.symbol),node('small',t.type==='sell'?' شورت':' لانگ'));
   row.append(name,node('b',open?'باز':money(v),open?'jm-o':v<0?'jm-r':'jm-g'));row.onclick=()=>showTradeDetails(t.id);list.append(row)});
  if(!mine.length)list.append(node('p','هنوز معامله‌ای ثبت نکرده‌ای. اولین معامله‌ات را ثبت کن.','jm-empty'));
  const wins=closed.filter(t=>calculateTradePnL(t)>0).length, open=mine.filter(t=>t.status==='open'), risk=open.reduce((s,t)=>s+(t.totalRiskAmount||0),0), eq=getEquity();
  const k=$('jmKpis');k.textContent='';
  [['وین‌ریت',closed.length?Math.round(wins/closed.length*100)+'%':'—'],['سود و ضرر کل',money(calculateTotalPnL())],['ریسک باز',(eq>0?risk/eq*100:0).toFixed(2)+'%'],['تعداد معاملات',mine.length]].forEach(([l,v])=>{const c=node('div','','jm-p');c.append(node('small',l),node('b',v));k.append(c)});
 }
 const oldUpdate=window.updateBalanceDisplay;window.updateBalanceDisplay=function(){oldUpdate.apply(this,arguments);setTimeout(draw,0)};
 const oldSwitch=window.switchSection;window.switchSection=function(id){oldSwitch.apply(this,arguments);if(id==='home'){$('balanceSection')?.classList.add('hidden-section');draw()}};
 window.switchSection('home');setTimeout(draw,900);
})();
