// 旅行路书 4.0 · 无联网依赖，无定位，按行程和日期保存进度。
(() => {
  const root = document.getElementById('travel-mode');
  if (!root) return;
  const memory = new Map();
  const css = document.createElement('style');
  css.textContent = `
    #travel-mode{--co:#204c48;--rust:#a24227;--ln:#ded7c7;color:#233b38;font:16px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;margin:16px auto;max-width:620px;text-align:left}
    #travel-mode *{box-sizing:border-box;letter-spacing:normal}
    #travel-mode :is(button,a){font:inherit;font-size:15px;font-weight:600;display:inline-flex;justify-content:center;align-items:center;gap:6px;min-height:44px;padding:8px 14px;background:#fffef9;color:var(--co);border:1px solid #becac2;border-radius:12px;cursor:pointer;text-decoration:none;text-align:center;white-space:normal}
    #travel-mode :is(button,a):focus-visible{outline:3px solid #d38d36;outline-offset:2px}
    #travel-mode .tm-on{background:var(--co);color:white;border-color:var(--co)}
    #travel-mode .tm-warn{color:var(--rust);font-weight:650}
    #travel-mode .tm-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    #travel-mode .tm-row>*{flex:auto}
    #travel-mode .tm-panel{padding:clamp(14px,4vw,24px);background:#fffdf7;border:1px solid var(--ln);border-radius:20px;box-shadow:0 8px 32px #4835200a}
    #travel-mode .tm-hero{font:700 clamp(26px,5vw,33px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:12px 0 6px}
    #travel-mode .tm-sub{font-size:14px;color:#5b665e}
    #travel-mode .tm-data{display:grid;grid-template-columns:repeat(3,1fr);padding:14px 0;gap:8px;border-block:1px solid var(--ln);margin:16px 0}
    #travel-mode .tm-value{font-size:19px;font-weight:650;font-variant-numeric:tabular-nums}
    #travel-mode .tm-place{padding:14px 0;border-bottom:1px dashed var(--ln)}
    #travel-mode .tm-name{font-weight:700;font-size:18px;margin:0 0 4px;overflow-wrap:anywhere}
    #travel-mode .tm-place .tm-row{margin-top:10px}
    #travel-mode .tm-alert{padding:14px 16px;background:#f9efe3;border-left:3px solid #af5332;border-radius:0 12px 12px 0;margin:16px 0}
    #travel-mode .tm-alert .tm-row{margin:10px 0}
    #travel-mode .tm-alert button{font-size:14px;padding:6px}
    #travel-mode .tm-alert .tm-on{background:#944126;border-color:#944126}
    #travel-mode .tm-foot{margin-top:14px;text-align:center;font-size:13px;color:#576961}
    #travel-mode [hidden]{display:none}
    @media print{#travel-mode{display:none}}
  `;
  document.head.append(css);
  function add(parent, tag, text, cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  }
  const box = (p, cls) => add(p, 'div', '', cls);
  function btn(parent, label, action, active) {
    const b = add(parent, 'button', label, active ? 'tm-on' : '');
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  const time = val => {
    const [h,m] = String(val).split(':').map(Number);
    return h*60+m;
  };
  const validLink = s => {
    try {
      const u = new URL(s);
      return u.origin === 'https://uri.amap.com' &&
        (u.pathname === '/search' || u.pathname === '/navigation');
    } catch (_) { return false; }
  };
  function render(plan) {
    if (!Array.isArray(plan.days) || !plan.days.length) return;
    const key = JSON.stringify(['roadbook4',plan.id,plan.version,plan.start]);
    let state = memory.get(key) || {};
    let persistent = true;
    try {
      const data = JSON.parse(localStorage.getItem(key));
      if (data && typeof data === 'object' && !Array.isArray(data) && !memory.has(key)) state=data;
    } catch (_) { persistent = false; }
    const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    let day = Math.max(0, plan.days.findIndex(d => d.date === today));
    let delay = 0;
    let open = plan.demo === true;
    let note = '';
    function save() {
      memory.set(key, state);
      try { localStorage.setItem(key,JSON.stringify(state)); } catch (_) { persistent=false; }
    }
    function draw() {
      root.replaceChildren();
      if (!open) {
        btn(root,'打开出行模式',()=>{open=true; draw();},true);
        return;
      }
      const p = box(root,'tm-panel');
      const row = box(p,'tm-row');
      plan.days.forEach((d,i)=>{
        const b=btn(row,'第 '+(i+1)+' 天',()=>{day=i; delay=0; note=''; draw();},i===day);
        b.setAttribute('aria-pressed',String(i===day));
      });
      if (!plan.demo) btn(row,'返回画册',()=>{open=false;draw();});
      const d = plan.days[day];
      const status = s => state[day+'/'+s.id];
      const next = d.stops.find(s=>!status(s));
      const last = d.stops[d.stops.length-1];
      const count = d.stops.filter(s=>status(s)==='已游览').length;
      const skipped = d.stops.filter(s=>status(s)==='已跳过').length;
      add(p,'div',d.title,'tm-hero');
      add(p,'div',(d.date || '日期待定')+'  ·  已游览 '+count+'  ·  已跳过 '+skipped,'tm-sub');
      const data = box(p,'tm-data');
      const metrics=d.km ? [['驾车',d.km+' km'],['计划停车',d.park],['当地日落',d.sunset]]
        : [['交通','不挪车'],['步行',d.walk],['当地日落',d.sunset]];
      metrics.forEach(([label,value])=>{
        const item=box(data);
        add(item,'div',label,'tm-sub');
        add(item,'div',value || '待核','tm-value');
      });
      const margin = time(d.sunset)-time(d.park)-delay;
      if (d.km) {
        add(p,'div','纯驾驶 '+Math.floor(d.minutes/60)+' 小时 '+(d.minutes%60)+' 分  ·  步行 '+(d.walk||'待核'),'tm-sub');
        add(p,'div',!Number.isFinite(margin) ? '收车时间待核' :
          (margin <= 0 ? '预计无法在日落前停车，请调整行程' :
            '按原路线，停车距日落余 '+margin+' 分钟'+(margin<(d.buffer??30)?'，低于预留':'')),
          margin<(d.buffer??30)?'tm-warn':'tm-sub');
      }
      const a = box(p,'tm-alert');
      add(a,'strong','晚点怎么办');
      const options = box(a,'tm-row');
      [0,30,60,120].forEach(n=>{
        const b=btn(options,n?n+' 分':'准时',()=>{delay=n;note='';draw();},delay===n);
        b.setAttribute('aria-pressed',String(delay===n));
      });
      add(a,'div',delay ? d.delays[delay] : (d.weather || '出发前查看实时路况。'));
      if (delay) add(a,'div','仅示预案，改线后请用实时导航重算。','tm-sub');
      function nav(parent, stop, label, primary) {
        if (!stop) return;
        if (plan.demo) {
          btn(parent,label,()=>{note='模拟目的地 · '+stop.name+'（演示不打开地图）';draw();},primary);
        } else if (validLink(stop.url)) {
          const link=add(parent,'a',stop.url.includes('/search?')?(label==='返回酒店'?'返回酒店 · 搜索':'搜索地点 · '+stop.name):label,primary?'tm-on':'');
          link.href=stop.url;
        } else {
          add(parent,'span',stop.name+' · 无公开导航','tm-sub');
        }
      }
      const links=box(p,'tm-row');
      if (next) nav(links,next,'下一站 · '+next.name,true);
      else add(links,'strong','今天的行程已处理完');
      if (last && (next!==last || !next)) nav(links,last,day===plan.days.length-1?'返程终点':'返回酒店',false);
      const result=add(p,'div',note,'tm-warn');
      result.setAttribute('role','status');
      d.stops.forEach(s=>{
        const item=box(p,'tm-place');
        add(item,'div',s.time+'　'+s.name+(status(s)?' · '+status(s):''),'tm-name');
        add(item,'div',s.tip,'tm-sub');
        const actions=box(item,'tm-row');
        function mark(v) {
          const k=day+'/'+s.id;
          if (v) state[k]=v;
          else delete state[k];
          note='';save();draw();
        }
        if (status(s)) btn(actions,'撤销',()=>mark(''));
        else {
          btn(actions,'已游览',()=>mark('已游览'));
          btn(actions,'跳过',()=>mark('已跳过'));
        }
        if (next!==s && s!==last) nav(actions,s,'导航',false);
      });
      add(p,'div',(persistent?'进度仅保存在本机浏览器':'无法持久保存，进度仅本次有效')+' · 请停车后操作','tm-foot');
    }
    draw();
  }
  window.renderTravelMode=render;
  const data=document.getElementById('roadbook-data');
  if (data) render(JSON.parse(data.textContent));
})();
