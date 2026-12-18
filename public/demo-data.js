// Synthetic, deterministic demo only; no live workspace data is used.
function demoData(now=new Date()){
 const stores=[{id:'demo-s1',name:'Mağaza 1 · Babək',brand:'AutoLine',address:'Bakı · Babək prospekti'},{id:'demo-s2',name:'Mağaza 2 · 8-ci km',brand:'AutoLine',address:'Bakı · 8-ci km'}];
 const specs=[
 ['Yağ filtri','Filtrlər','MANN-FILTER','W 712/95',19.50,11.20],
 ['Yağ filtri','Filtrlər','MANN-FILTER','W 719/30',24.90,14.80],
 ['Hava filtri','Filtrlər','MANN-FILTER','C 35 154',37,23],
 ['Salon filtri','Filtrlər','MANN-FILTER','CUK 2939/1',48,29],
 ['Ön əyləc bəndi','Əyləc sistemi','Brembo','P 85 126',98,64],
 ['Arxa əyləc diski','Əyləc sistemi','Brembo','08.A202.10',125,82],
 ['Mühərrik yağı 5W-30 (4L)','Yağ və mayelər','Castrol','DEMO-CAST-0530',85,56],
 ['Şam','Elektrik sistemi','NGK','DEMO-NGK-001',17.50,10.10],
 ['Amortizator','Asqı və sükan','KYB','DEMO-KYB-001',142,97],
 ['Stabilizator dayağı','Asqı və sükan','Lemförder','DEMO-LMF-001',46,29],
 ['Su pompası','Mühərrik','SKF','DEMO-SKF-001',105,72],
 ['Generator kəməri','Mühərrik','Gates','DEMO-GAT-001',34,21],
 ['Hava filtri','Filtrlər','Bosch','DEMO-BOS-001',32,19],
 ['Akkumulyator 60Ah','Elektrik sistemi','Varta','DEMO-VAR-060',179,126],
 ['Antifriz 5L','Yağ və mayelər','Liqui Moly','DEMO-LM-AF5',49,29],
 ['Əyləc mayesi DOT4','Yağ və mayelər','Bosch','DEMO-BOS-DOT4',21,12],
 ['Şüşəsilən dəsti','Aksesuarlar','Bosch','DEMO-BOS-WIP',39,24],
 ['Hub rulmanı','Asqı və sükan','SKF','DEMO-SKF-HUB',112,74],
 ['Termostat','Mühərrik','Mahle','DEMO-MAH-T',75,48],
 ['Sürət qutusu yağı 1L','Transmissiya','Motul','DEMO-MOT-ATF',32,19],
 ['Kabin filtri','Filtrlər','Mahle','DEMO-MAH-CAB',28,16],
 ['Yanacaq filtri','Filtrlər','MANN-FILTER','WK 853/17',56,35],
 ['Mühərrik dayağı','Mühərrik','Febi','DEMO-FEB-MNT',89,57],
 ['ABS sensoru','Əyləc sistemi','Bosch','DEMO-BOS-ABS',68,43]
 ];
 const st={stores,products:[],sales:[],expenses:[],moves:[],imports:[],version:2,demo:true,businessSector:'Avtomobil ehtiyat hissələri'};
 let seed=927461, next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}, int=(a,b)=>a+Math.floor(next()*(b-a+1)), seq=0, id=()=> 'demo-'+(++seq), round=x=>Math.round(x*100)/100;
 const start=new Date(now);start.setHours(9,0,0,0);start.setDate(start.getDate()-179);
 function at(d,h=9){const t=new Date(start);t.setDate(t.getDate()+d);t.setHours(h,int(0,59),0,0);if(t>now)return now.toISOString();return t.toISOString()}
 function movement(p,delta,type,when){p.stock+=delta;st.moves.push({at:when,name:p.name,store:p.store,delta,stock:p.stock,type})}
 for(const [si,store] of stores.entries()){
  const ps=specs.map(([name,cat,brand,sku,price,cost],i)=>({id:id(),store:store.id,name,sector:st.businessSector,cat,brand,sku,oem:'',fit:'',barcode:'',bin:'R'+(1+Math.floor(i/6))+'-'+(i%6+1),price:round(price*(si===1?1.02:1)),cost,stock:0}));
  st.products.push(...ps);for(const p of ps)movement(p,int(12,44),'Anbara giriş',at(0,8));
  for(let d=0;d<180;d++){
   const month=Math.floor(d/30), wave=[0.86,1.08,0.94,1.23,1.09,1.38][month], day=new Date(start);day.setDate(day.getDate()+d);
   const weekend= day.getDay()===0?0.62:day.getDay()===6?1.16:1;
   const count=Math.max(1,Math.round((si===0?8:5)*wave*weekend*(0.65+next()*.65)));
   if(d%30===0){for(const [category,note,value] of [['İcarə','Mağaza icarəsi',si===0?1400:950],['Əmək haqqı','İşçi heyəti',si===0?2200:1600],['Kommunal','Kommunal xidmətlər',int(105,195)],['Marketinq','Reklam və tanıtım',int(120,420)]])st.expenses.push({at:at(d,9),store:store.id,category,note,amount:value});}
   if(d%7===0)st.expenses.push({at:at(d,10),store:store.id,category:'Logistika',note:'Məhsul çatdırılması',amount:int(55,170)});
   for(let j=0;j<count;j++){
    const when=at(d,10+Math.floor(j*9/count)), items=[], used=new Set();
    for(let k=0,n=int(1,3);k<n;k++){
     const p=ps[int(0,ps.length-1)];if(used.has(p.id))continue;used.add(p.id);
     const qty=int(1,next()<.15?4:2);if(p.stock<qty+3)movement(p,int(16,42),'Anbara giriş',when);
     const price=round(p.price*(next()<.12?.95:1));items.push({id:p.id,name:p.name,brand:p.brand,qty,price,cost:p.cost});movement(p,-qty,'Satış',when);
    }
    st.sales.push({id:id(),store:store.id,at:when,method:next()<.57?'Kart':'Nağd',items,total:round(items.reduce((s,x)=>s+x.price*x.qty,0)),cost:round(items.reduce((s,x)=>s+x.cost*x.qty,0))});
   }
  }
  // Illustrate realistic replenishment alerts; remaining quantity is accounted for by physical inventory adjustment.
  for(const p of ps.filter((_,i)=>i===3||i===12||i===19)){const target=int(0,5);movement(p,target-p.stock,'Qalıq düzəlişi',now.toISOString())}
 }
 for(const key of ['sales','expenses','moves'])st[key].sort((a,b)=>a.at.localeCompare(b.at));
 return st;
}
