/* ============ 3D 户型编辑器：配置驱动 + 玻璃墙体 + 家具 + HA 实时控制 ============ */
const PX_PER_M=100; // 1米=100像素（与户型坐标一致）
const WALL_H=Math.round(2*PX_PER_M); // 统一墙高 2 米
/* 灯具预设：参照 house-control-android 的 ceiling/pendant/spots/floor/table/strip */
const LAMP_PRESETS=[
  {key:'ceiling',name:'吸顶灯'},
  {key:'pendant',name:'吊灯'},
  {key:'spots', name:'射灯组'},
  {key:'floor',  name:'落地灯'},
  {key:'table',  name:'台灯'},
  {key:'strip',  name:'灯带'}
];
/* 色温(K)→灯光色：2200 暖橙 → 3000 暖白 → 4200 中性 → 6500 冷白 */
const TEMP_STOPS=[[2200,'#ff9438'],[3000,'#ffbd7a'],[4200,'#ffe2c2'],[6500,'#dfe9ff']];
function tempToColor(k){
  k=Math.min(6500,Math.max(2200,+k||3000));
  const hex2rgb=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
  for(let i=0;i<TEMP_STOPS.length-1;i++){
    const [k0,c0]=TEMP_STOPS[i],[k1,c1]=TEMP_STOPS[i+1];
    if(k<=k1){ const a=hex2rgb(c0),b=hex2rgb(c1),t=(k-k0)/(k1-k0);
      return '#'+a.map((v,j)=>Math.round(v+(b[j]-v)*t).toString(16).padStart(2,'0')).join(''); }
  }
  return TEMP_STOPS[TEMP_STOPS.length-1][1];
}
function lampPreset(k){ return LAMP_PRESETS.find(x=>x.key===k)||LAMP_PRESETS[0]; }
function lampOpt(sel){ return LAMP_PRESETS.map(x=>`<option value="${x.key}" ${x.key===sel?'selected':''}>${x.name}</option>`).join(''); }
const FALLBACK_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiI5NjFkY2JhZWMyNWQ0MWQzOWNlNDRlNzdjYjY5MWRiNCIsImlhdCI6MTc5NTM5MzY3NiwiZXhwIjoyMTEwNzUzNjc2fQ.H5z35xNKYi541-839aZ7lrLPVF1614ievkBcZCMpz2c";
/* 取访问令牌，优先级：HA 登录态 → 面板自存 → URL ?token= → 兜底常量。
   ① hassTokens 是 HA 前端自己存的登录态（同源 iframe 可读），登录 HA 后自动可用，
      不需要手填任何令牌；
   ② auth 是早期版本写在面板里的副本；
   ③ ?token= 用于“不通过 HA 侧边栏、直接打开 /local/... 也能用”的调试场景；
   ④ 兜底常量只在本人实例上保留，对外发布时留空。 */
function getToken(){
  try{
    const t=JSON.parse(localStorage.getItem('hassTokens')||'{}');
    if(t.access_token && (!t.expires || Date.now() < t.expires)) return t.access_token;
  }catch(e){}
  try{ const a=JSON.parse(localStorage.getItem('auth')||'{}'); if(a.access_token) return a.access_token; }catch(e){}
  try{ const q=new URLSearchParams(location.search).get('token'); if(q) return q; }catch(e){}
  return FALLBACK_TOKEN;
}
function apiFetch(path,opts={}){
  opts.headers=opts.headers||{};
  opts.headers['Authorization']='Bearer '+getToken();
  return fetch(path,opts);
}
let states={}, entityList=[];
async function fetchStates(){
  const r=await apiFetch('/api/states');
  if(!r.ok) throw new Error('HTTP '+r.status);
  const list=await r.json();
  states={}; list.forEach(s=>states[s.entity_id]=s);
  entityList=list.map(s=>({id:s.entity_id,name:s.attributes?.friendly_name||s.entity_id.split('.')[1]||s.entity_id,domain:s.entity_id.split('.')[0],state:s.state}))
    .sort((a,b)=>a.id.localeCompare(b.id));
}
async function callService(domain,service,entity_id,data={},silent=false){
  try{
    const r=await apiFetch(`/api/services/${domain}/${service}`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({entity_id,...data})
    });
    if(!r.ok) throw new Error('HTTP '+r.status);
    return true;
  }catch(e){ if(!silent) toast('操作失败：'+e.message); return false; }
}

const $ = id => document.getElementById(id);
const ico = name => `<svg class="icon"><use href="#i-${name||'light'}"/></svg>`;
/* 设备实拍小图：图标名 -> devices/ 下的产品图（米家产品实拍，白底裁切） */
const DEV_IMG={
  'ceiling-light':'ceiling',
  'heater':'heater',
  'cac':'cac',
  'hood':'hood',
  'light':'bulb',
  'curtain':'curtain',
  'ac':'ac',
  'leaf':'purifier',
  'tv':'tv',
  'speaker':'speaker',
  'camera':'camera',
  'plug':'plug',
  'power':'plug',
  'shield':'sensor',
  'wind':'ac'
};
const devIcon = name => DEV_IMG[name]
  ? `<img class="pim" src="devices/${DEV_IMG[name]}.png" alt="" draggable="false">`
  : ico(name);
const esc = s => String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isOn = v => v==='on'||v==='open'||v==='Open'||v==='true'||v==='playing';
const val = id => states[id] ? states[id].state : null;
const attr = (id,k) => states[id] ? states[id].attributes?.[k] : null;
const uid = p => p+'_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.remove('show'),2400); }
/* 点选校验：有些 WebView 会把 3D 抬升（translateZ）在命中测试里压平，
   于是「看得见的卡片」点不到、它正下方的空地反而能点。这里要求点击点必须落在
   元素的真实绘制框内，避免把空地板上的误命中当成设备点击。 */
function tapInside(e, el, pad){
  if(!el || !e) return true;
  const r=partBox(el);
  if(!r) return true;                       // 量不到尺寸就放过，不误伤
  if(!e.clientX && !e.clientY) return true; // 没有坐标（脚本/辅助触发）就不拦
  const p=(pad==null?8:pad);   // 状态点会探出面板 5~7px，留一点余量
  return e.clientX>=r.left-p && e.clientX<=r.right+p && e.clientY>=r.top-p && e.clientY<=r.bottom+p;
}
/* 一块“面”的屏幕框：有的面自身 0×0、靠绝对定位的子元素撑出来
   （典型是 .lg-spots 筒灯组：容器不占位，三个灯头溢出在外），
   这时要连子元素一起量，否则框是空的、等于没拦。 */
function partBox(v){
  if(!v) return null;
  let l=Infinity,t=Infinity,r2=-Infinity,b=-Infinity;
  const add=r=>{ if(!r||(!r.width&&!r.height))return;
    l=Math.min(l,r.left); t=Math.min(t,r.top); r2=Math.max(r2,r.right); b=Math.max(b,r.bottom); };
  try{ add(v.getBoundingClientRect()); }catch(_){ }
  const kids=v.children||[];
  for(let i=0;i<kids.length;i++){ try{ add(kids[i].getBoundingClientRect()); }catch(_){ } }
  if(!isFinite(l)) return null;
  return {left:l,top:t,right:r2,bottom:b,width:r2-l,height:b-t};
}
/* 设备/灯具真正“看得见”的那块面（点选、悬停都按这块面算） */
function visiblePart(root){
  if(!root) return null;
  return root.querySelector('.hv-plan') || root.querySelector('.hd-plan') || root.querySelector('.ac-shell') ||
         root.querySelector('.lg-disc-glow') ||
         root.querySelector('.lg-spots') || root.querySelector('.lg-globe') ||
         root.querySelector('.lg-shade') || root.querySelector('.lg-strip-glow') ||
         root.querySelector('.pin') || root.querySelector('.lampBody') || root;
}

/* ---------- 抬头顶元素（吸顶灯/筒灯/吊灯/灯带/浴霸/中央空调/图钉）的自算命中 ----------
   这些东西都用 translateZ 抬到了天花板附近。很多浏览器/WebView 做命中测试时会把这段抬升
   “压平”：命中区还留在正下方的地面，画面里却画在抬升后的位置。而且带透视时压平位置是
   “朝屏幕中心外扩”的——所以左边房间的灯会表现为“点右边空白才中”，中间房间的灯表现为
   “只能点下半截”。
   这里干脆不用浏览器的 3D 命中：自己按屏幕坐标算，谁的可见面框住了光标就归谁。 */
const RAISED_SEL='.lamp3d[data-dev],.lamp3d[data-light],.heater3d[data-dev],.hood3d[data-dev],.ac3d[data-dev],.marker[data-dev]';
function liftOf(el){
  const v=visiblePart(el); if(!v) return 0;
  const cs=getComputedStyle(el);
  const raw=[v.style.getPropertyValue('--z'), v.style.getPropertyValue('--mz'),
             cs.getPropertyValue('--hz'), cs.getPropertyValue('--mz')];
  for(const s of raw){ const n=parseFloat(s); if(isFinite(n)) return n; }
  return 0;
}
function raisedPick(e){
  if(!e || (!e.clientX && !e.clientY)) return null;
  const plan=$('plan'); if(!plan) return null;
  const list=plan.querySelectorAll(RAISED_SEL);
  let best=null, bestLayer=-1e9, bestArea=Infinity, bestDist=Infinity;
  for(let i=0;i<list.length;i++){
    const el=list[i];
    const v=visiblePart(el); if(!v) continue;
    const cs=getComputedStyle(v);
    if(cs.visibility==='hidden' || +cs.opacity===0) continue;
    const r=partBox(v);                              // 连子元素一起量（筒灯组靠子元素撑框）
    if(!r || (!r.width && !r.height)) continue;      // 量不到就跳过，别乱抢
    const p=6;                                       // 边缘略放宽，指尖/鼠标差一两像素也能中
    if(e.clientX<r.left-p || e.clientX>r.right+p || e.clientY<r.top-p || e.clientY>r.bottom+p) continue;
    // 先比“层”：差 20px 以上算不同高度，越靠近天花板越压在别人上面（吸顶灯盖过图钉）
    // 同层比面积：小件优先（图钉卡片不会被大灯面抢）；再比离光标中心的距离
    const layer=Math.round(liftOf(el)/20);
    const area=r.width*r.height;
    const dist=Math.hypot(e.clientX-(r.left+r.right)/2, e.clientY-(r.top+r.bottom)/2);
    const better = layer>bestLayer
      || (layer===bestLayer && (area<bestArea || (area===bestArea && dist<bestDist)));
    if(better){ bestLayer=layer; bestArea=area; bestDist=dist; best=el; }
  }
  return best;
}
/* 悬停同步：:hover 同样会被压平，只在半截触发，这里按自算结果统一加 .hot */
let hotEl=null;
function setHot(el){
  if(hotEl===el) return;
  if(hotEl){ try{ hotEl.classList.remove('hot'); }catch(_){ } }
  hotEl=el||null;
  if(hotEl) hotEl.classList.add('hot');
}

/* ---------- 图标 / 类型选项 ---------- */
const ICONS_COMMON=[['light','灯泡'],['ceiling-light','吸顶灯'],['heater','浴霸'],['cac','中央空调'],['hood','吸油烟机'],['plug','插座'],['curtain','窗帘'],['leaf','空气净化'],['tv','电视'],['speaker','音箱'],['camera','摄像头'],['kettle','水壶'],['ac','空调'],['power','电源'],['sun','温度/晴'],['cloud','湿度/多云'],['wind','风'],['home','家'],['shield','安防'],['badge','徽章']];
const ICON_GROUPS={
  "照明": [
    [
      "lightbulb",
      "灯泡"
    ],
    [
      "lightbulb-outline",
      "灯泡描边"
    ],
    [
      "lamp",
      "台灯"
    ],
    [
      "floor-lamp",
      "落地灯"
    ],
    [
      "ceiling-light",
      "吸顶灯"
    ],
    [
      "spotlight",
      "射灯"
    ],
    [
      "track-light",
      "轨道灯"
    ],
    [
      "string-lights",
      "灯串"
    ]
  ],
  "窗帘遮阳": [
    [
      "curtains",
      "窗帘"
    ],
    [
      "blinds",
      "百叶帘"
    ],
    [
      "window-shutter",
      "百叶窗"
    ],
    [
      "awning",
      "遮阳棚"
    ]
  ],
  "温控空调": [
    [
      "air-conditioner",
      "空调"
    ],
    [
      "thermostat",
      "恒温器"
    ],
    [
      "fan",
      "风扇"
    ],
    [
      "radiator",
      "暖气片"
    ],
    [
      "fireplace",
      "壁炉"
    ],
    [
      "air-humidifier",
      "加湿器"
    ],
    [
      "snowflake",
      "制冷"
    ]
  ],
  "环境空气": [
    [
      "air-filter",
      "空气净化器"
    ],
    [
      "weather-windy",
      "风"
    ],
    [
      "molecule-co2",
      "二氧化碳"
    ],
    [
      "weather-fog",
      "雾"
    ],
    [
      "weather-hazy",
      "霾"
    ]
  ],
  "家电": [
    [
      "television",
      "电视"
    ],
    [
      "mdi-speaker",
      "音箱"
    ],
    [
      "speaker-wireless",
      "无线音箱"
    ],
    [
      "mdi-kettle",
      "电水壶"
    ],
    [
      "coffee",
      "咖啡机"
    ],
    [
      "fridge",
      "冰箱"
    ],
    [
      "washing-machine",
      "洗衣机"
    ],
    [
      "dishwasher",
      "洗碗机"
    ],
    [
      "toaster",
      "烤箱"
    ],
    [
      "microwave",
      "微波炉"
    ],
    [
      "stove",
      "灶具"
    ],
    [
      "water-boiler",
      "热水器"
    ],
    [
      "robot-vacuum",
      "扫地机器人"
    ],
    [
      "projector",
      "投影仪"
    ]
  ],
  "安防": [
    [
      "video",
      "摄像头"
    ],
    [
      "mdi-camera",
      "相机"
    ],
    [
      "doorbell",
      "门铃"
    ],
    [
      "lock",
      "门锁"
    ],
    [
      "alarm-light",
      "警报灯"
    ],
    [
      "smoke-detector",
      "烟雾报警"
    ],
    [
      "motion-sensor",
      "人体感应"
    ]
  ],
  "门窗": [
    [
      "door",
      "门"
    ],
    [
      "door-closed",
      "关门"
    ],
    [
      "door-open",
      "开门"
    ],
    [
      "garage",
      "车库门"
    ],
    [
      "gate",
      "大门"
    ],
    [
      "window-closed",
      "窗户"
    ],
    [
      "window-open",
      "开窗"
    ]
  ],
  "传感器": [
    [
      "thermometer",
      "温度计"
    ],
    [
      "water-percent",
      "湿度"
    ],
    [
      "gauge",
      "气压表"
    ],
    [
      "brightness-6",
      "光照度"
    ],
    [
      "lightning-bolt",
      "功率"
    ],
    [
      "battery",
      "电池"
    ],
    [
      "battery-50",
      "电量"
    ],
    [
      "human-male",
      "存在感应"
    ],
    [
      "account-group",
      "人数"
    ],
    [
      "map-marker",
      "定位"
    ],
    [
      "wifi",
      "WiFi信号"
    ],
    [
      "lan",
      "有线网络"
    ],
    [
      "bell-ring",
      "门铃"
    ],
    [
      "volume-vibrate",
      "噪音"
    ],
    [
      "weather-rainy",
      "雨量"
    ],
    [
      "weather-sunny",
      "光照"
    ],
    [
      "water-alert",
      "漏水"
    ],
    [
      "fire",
      "火警"
    ],
    [
      "gas-cylinder",
      "燃气"
    ]
  ],
  "开关控制": [
    [
      "toggle-switch",
      "开关"
    ],
    [
      "power-socket-eu",
      "插座"
    ],
    [
      "power-socket-us",
      "美标插座"
    ],
    [
      "mdi-power",
      "电源"
    ]
  ],
  "网络其他": [
    [
      "router-network",
      "路由器"
    ],
    [
      "desktop-classic",
      "电脑"
    ],
    [
      "printer",
      "打印机"
    ],
    [
      "sprinkler",
      "喷淋"
    ],
    [
      "valve",
      "阀门"
    ],
    [
      "robot",
      "机器人"
    ],
    [
      "home-automation",
      "智能家居"
    ],
    [
      "cog",
      "设置"
    ]
  ],
  "天气": [
    [
      "weather-cloudy",
      "多云"
    ],
    [
      "weather-partly-cloudy",
      "多云间晴"
    ],
    [
      "weather-snowy",
      "雪"
    ],
    [
      "weather-lightning",
      "雷阵雨"
    ],
    [
      "weather-sunset",
      "日落"
    ],
    [
      "weather-night",
      "月亮"
    ]
  ]
};
const ICONS=[...ICONS_COMMON.map(x=>x[0]),...Object.values(ICON_GROUPS).flat().map(x=>x[0])];
function iconOpt(sel){
  const mk=(v,l)=>`<option value="${v}" ${v===sel?'selected':''}>${l}</option>`;
  let h='<optgroup label="常用">'+ICONS_COMMON.map(x=>mk(x[0],x[1])).join('')+'</optgroup>';
  for(const g of Object.keys(ICON_GROUPS)) h+=`<optgroup label="${g}">`+ICON_GROUPS[g].map(x=>mk(x[0],x[1])).join('')+'</optgroup>';
  if(sel&&!ICONS.includes(sel)) h=mk(sel,sel)+h;
  return h;
}
const TYPES=[['switch','开关'],['light','灯光'],['ceiling','吸顶灯'],['heater','浴霸'],['cac','中央空调'],['hood','吸油烟机'],['plug','插座'],['curtain','窗帘'],['climate','空调/温控'],['media','媒体播放'],['purifier','空气净化器'],['sensor','传感器(只读)']];
const CATS=[['light','照明'],['curtain','窗帘'],['env','环境'],['security','安防'],['other','其他']];
/* 设备图标配色：参照米家 App 的分类色，白底圆角卡片 + 分类色图标 */
const CAT_COLOR={light:'#ff9f0a',curtain:'#3b82f6',env:'#10b981',security:'#7c5cff',other:'#ff6900'};
function catColor(c){ return CAT_COLOR[c]||CAT_COLOR.other; }
/* rgba 调亮/调暗：k>0 往白色插值，k<0 直接压暗。柜门、顶板、暗缝都用它从柜体色派生 */
function rgbaShift(c,k){
  const m=String(c||'').match(/rgba?\(([^)]+)\)/);
  if(!m) return c;
  const p=m[1].split(',').map(x=>parseFloat(x));
  if(p.length<3||p.slice(0,3).some(x=>!isFinite(x))) return c;
  const cl=v=>Math.max(0,Math.min(255,Math.round(k>0? v+(255-v)*k : v*(1+k))));
  return `rgba(${cl(p[0])},${cl(p[1])},${cl(p[2])},${isFinite(p[3])?p[3]:1})`;
}
function hexRgba(h,a){
  const m=String(h||'').match(/^#?([0-9a-fA-F]{6})$/);
  if(!m) return '';
  const v=parseInt(m[1],16);
  return `rgba(${(v>>16)&255},${(v>>8)&255},${v&255},${a==null?1:a})`;
}
function rgbaHex(c,fb){
  const m=String(c||'').match(/rgba?\(([^)]+)\)/);
  if(!m) return fb||'#8f97b2';
  const p=m[1].split(',').map(x=>parseFloat(x));
  const h=v=>('0'+Math.max(0,Math.min(255,Math.round(v||0))).toString(16)).slice(-2);
  return '#'+h(p[0])+h(p[1])+h(p[2]);
}
/* 家具类型：尺寸单位为画布像素（约 4px = 10cm）。c1 顶面 / c2 侧面 */
const FURN_PRESETS=[
  {key:'sofa',   name:'沙发',     w:190,d:82,h:42,c1:'rgba(108,120,142,.96)',c2:'rgba(78,90,112,.92)'},
  {key:'bed',    name:'床',       w:150,d:200,h:28,c1:'rgba(214,224,240,.95)',c2:'rgba(176,192,216,.9)'},
  {key:'dining', name:'餐桌椅',   w:150,d:96,h:44,c1:'rgba(168,124,84,.96)',c2:'rgba(130,94,60,.92)'},
  {key:'table',  name:'茶几',     w:110,d:66,h:26,c1:'rgba(176,132,92,.96)',c2:'rgba(136,98,64,.92)'},
  {key:'tv',     name:'电视柜',   w:160,d:42,h:46,c1:'rgba(92,102,124,.96)',c2:'rgba(64,74,94,.92)'},
  {key:'cab',    name:'衣柜',     w:140,d:55,h:200,c1:'rgba(150,158,186,.98)',c2:'rgba(108,116,146,.95)'},
  {key:'fridge', name:'冰箱',     w:70, d:68,h:120,c1:'rgba(226,232,240,.96)',c2:'rgba(188,198,212,.92)'},
  {key:'desk',   name:'书桌',     w:130,d:62,h:46,c1:'rgba(176,132,92,.96)',c2:'rgba(136,98,64,.92)'},
  {key:'chair',  name:'椅子',     w:46, d:46,h:48,c1:'rgba(112,122,142,.96)',c2:'rgba(82,92,112,.92)'},
  {key:'plant',  name:'绿植',     w:46, d:46,h:70,c1:'rgba(96,178,124,.95)',c2:'rgba(64,138,88,.9)'},
  {key:'rug',    name:'地毯',     w:180,d:120,h:2, c1:'rgba(120,96,150,.55)',c2:'rgba(92,72,120,.4)'},
  {key:'bathtub',name:'浴缸',     w:130,d:70,h:38,c1:'rgba(238,244,250,.96)',c2:'rgba(198,212,228,.92)'},
  {key:'toilet', name:'智能马桶', w:40, d:62,h:46,c1:'rgba(245,249,253,.98)',c2:'rgba(205,216,229,.95)'},
  {key:'kcab',   name:'橱柜',     w:180,d:60,h:85,c1:'rgba(236,240,246,.98)',c2:'rgba(198,206,218,.95)'},
  {key:'gas',    name:'燃气灶',   w:64, d:40,h:10,c1:'rgba(38,44,54,.98)',c2:'rgba(24,29,37,.96)'},
  // 吸油烟机已移到「设备」里（可绑定开关、随房屋转动、有开关状态点），家具列表不再提供
  {key:'tatami', name:'榻榻米',   w:200,d:160,h:34,c1:'rgba(196,178,138,.96)',c2:'rgba(150,132,96,.94)'},
  {key:'box',    name:'自定义方块',w:80,d:60,h:30,c1:'rgba(200,214,238,.9)',c2:'rgba(160,180,210,.7)'}
];
function furnOpt(sel){ return FURN_PRESETS.map(f=>`<option value="${f.key}" ${f.key===sel?'selected':''}>${f.name}</option>`).join(''); }
function presetOf(k){ return FURN_PRESETS.find(f=>f.key===k)||FURN_PRESETS[FURN_PRESETS.length-1]; }
/* 复合家具构建器：每个函数返回若干 bx 组合，做出带细节的立体模型（坐标相对家具左上角 0,0） */
const WOOD1='rgba(120,88,60,.96)', WOOD2='rgba(92,66,44,.92)';
const FAB1='rgba(228,234,244,.95)', FAB2='rgba(196,208,226,.9)';
const DARK1='rgba(66,76,96,.97)', DARK2='rgba(44,54,72,.94)';
const FURN_BUILDERS={
  sofa:(w,d,h,c1,c2)=>
    bx(0,d*.26,w,d*.74,h*.52,c1,c2)+
    bx(0,0,w,d*.27,h*1.65,c1,c2)+
    bx(0,0,w*.14,d,h*.95,c1,c2)+
    bx(w*.86,0,w*.14,d,h*.95,c1,c2)+
    bx(w*.17,d*.33,w*.29,d*.26,h*.16,FAB1,FAB2,'',h*.52)+
    bx(w*.54,d*.33,w*.29,d*.26,h*.16,FAB1,FAB2,'',h*.52),
  bed:(w,d,h,c1,c2)=>
    bx(0,0,w,d,h*.55,WOOD1,WOOD2)+
    bx(4,4,w-8,d-8,h*.5,c1,c2,'',h*.55)+
    bx(5,d*.44,w-10,d*.53,h*.16,'rgba(74,96,138,.96)','rgba(52,72,110,.92)','',h*1.05)+
    bx(10,10,w*.37,d*.16,h*.12,FAB1,FAB2,'',h*1.05)+
    bx(w*.53,10,w*.37,d*.16,h*.12,FAB1,FAB2,'',h*1.05)+
    bx(0,0,w,6,h*2.1,WOOD1,WOOD2),
  dining:(w,d,h,c1,c2)=>{
    let s=bx(w*.06,d*.12,w*.88,d*.76,h*.16,c1,c2,'',h*.84);
    [[.1,.16],[.88,.16],[.1,.8],[.88,.8]].forEach(p=>s+=bx(w*p[0]-4,d*p[1]-4,8,8,h*.84,WOOD1,WOOD2));
    s+=bx(w*.16,-d*.16,w*.26,d*.14,h*.5,DARK1,DARK2);
    s+=bx(w*.58,-d*.16,w*.26,d*.14,h*.5,DARK1,DARK2);
    s+=bx(w*.16,d*1.02,w*.26,d*.14,h*.5,DARK1,DARK2);
    s+=bx(w*.58,d*1.02,w*.26,d*.14,h*.5,DARK1,DARK2);
    return s;
  },
  table:(w,d,h,c1,c2)=>{
    let s=bx(0,0,w,d,h*.24,c1,c2,'',h*.76);
    [[.08,.14],[.88,.14],[.08,.8],[.88,.8]].forEach(p=>s+=bx(w*p[0]-4,d*p[1]-4,7,7,h*.76,WOOD1,WOOD2));
    return s;
  },
  /* 电视柜 + 电视：柜体在下，电视用两条小支脚站在柜面上，屏体与柜面之间留一段空隙。
     老版屏体底边正好压在柜顶（z0=h*0.62），屏面那层玻璃又写成了 z0=h*1.5，
     于是屏像插进柜子里、玻璃还飘在屏上方——这就是「电视下沉到电视柜里」的观感来源。 */
  tv:(w,d,h,c1,c2,f)=>{
    const onBase=!!(f&&f._onBase);                     // 站在别的柜子上：只画电视，不再画自带柜体
    const bh=onBase?0:h*.48;                           // 柜体高（矮柜，别把柜子画得跟电视一样高）
    const lid=Math.max(1.6,Math.min(2.8,h*.035));      // 顶板厚
    const body=Math.max(0,bh-lid);
    const legH=Math.max(8,h*.20);                      // 支脚高：屏底离柜面的空隙
    const legW=Math.max(6,w*.055), legD=Math.max(9,d*.52);
    const py=bh+legH;                                  // 屏体底边 = 支脚顶
    const ph=h*1.0;                                    // 屏体高
    const sw=w*.86, sd=Math.max(4,Math.min(9,d*.18));  // 屏体宽 / 厚
    const sx=(w-sw)/2, sy=d*.42;                       // 站在柜面中部
    const bez='rgba(28,34,46,.98)', bez2='rgba(18,24,35,.97)';
    const leg1='rgba(96,104,118,.98)', leg2='rgba(62,70,84,.96)';
    let s='';
    if(!onBase){
      s+=bx(0,0,w,d,body,c1,c2)+
        bx(-1.8,-1.8,w+3.6,d+3.6,lid,rgbaShift(c1,.14),rgbaShift(c2,.06),'cab-lid',body)+
        bx(w*.03,d,w*.465,1.6,body-2,rgbaShift(c1,-.12),rgbaShift(c2,-.2),'cab-door',1)+
        bx(w*.505,d,w*.465,1.6,body-2,rgbaShift(c1,-.12),rgbaShift(c2,-.2),'cab-door',1);
    }
    return s+
      bx(sx+sw*.10-legW/2,d*.30,legW,legD,legH,leg1,leg2,'',bh)+               // 左脚
      bx(sx+sw*.90-legW/2,d*.30,legW,legD,legH,leg1,leg2,'',bh)+               // 右脚
      bx(sx,sy,sw,sd,ph,bez,bez2,'',py)+
      bx(sx+sw*.032,sy+sd,sw*.936,0.9,ph*.87,'rgba(92,162,212,.62)','rgba(58,118,168,.5)','',py+ph*.065);
  },
  cab:(w,d,h,c1,c2,f)=>{
    /* 参考图：哑光平板门、无把手、中间一道竖缝、顶板略挑出、底部一条暗缝。
       门扇做成贴在柜体正面的薄盒（厚 1.6px），门与门之间留 1.6px 缝，
       缝里露出柜体正面（更暗）→ 自然形成一道细竖线，不用画描边。 */
    const n=Math.max(1,Math.min(4,Math.round((f&&+f.doors)||2)));
    const lid=Math.min(2.8,Math.max(1.6,h*0.03));        // 顶板厚度
    const bh=Math.max(6,h-lid);                           // 柜体高（顶板另算，总高正好 h）
    const m=Math.max(1.2,Math.min(4,d*0.035+w*0.006));    // 门扇左右留边
    const gap=n>1?2:0;                                    // 门缝（参考图里就是一条细线）
    const dz=Math.max(1,Math.min(2.2,d*0.035));           // 底部暗缝高
    const dh=Math.max(4,bh-dz-0.8);
    const dw=Math.max(5,(w-2*m-(n-1)*gap)/n);
    const face=rgbaShift(c2,0.12);                        // 门面比柜体正面亮一档（哑光板受光）
    const seam=rgbaShift(c2,-0.52);                       // 门缝里的暗线
    let s=bx(0,0,w,d,bh,c1,c2);
    s+=bx(-2.2,-2.2,w+4.4,d+4.4,lid,rgbaShift(c1,0.07),rgbaShift(c2,0.10),'cab-lid',bh); // 顶板挑边（比门面再探出一点）
    s+=bx(m,d+0.1,w-2*m,0.8,dz,rgbaShift(c2,-0.5),rgbaShift(c2,-0.45),'cab-base');       // 底部暗缝（柜脚）
    for(let i=0;i<n;i++){
      const x=m+i*(dw+gap);
      s+=bx(x,d,dw,1.6,dh,face,face,'cab-door',dz);                                       // 门板
      if(i<n-1) s+=bx(x+dw-0.2,d+0.5,gap+0.4,0.8,dh,seam,seam,'cab-seam',dz);             // 门缝暗线
    }
    return s;
  },
  fridge:(w,d,h,c1,c2)=>
    bx(0,0,w,d,h,c1,c2)+
    bx(1,-1,w-2,2,2,'rgba(150,162,180,.85)','rgba(120,132,150,.7)','',h*.42)+
    bx(w*.8,d-2,3,3,h*.16,'rgba(120,132,150,.9)','rgba(96,108,126,.8)','',h*.6),
  desk:(w,d,h,c1,c2)=>{
    let s=bx(0,0,w,d,h*.16,c1,c2,'',h*.84);
    [[.07,.12],[.9,.12],[.07,.85],[.9,.85]].forEach(p=>s+=bx(w*p[0]-4,d*p[1]-4,7,7,h*.84,WOOD1,WOOD2));
    s+=bx(w*.28,d*.1,w*.36,3,h*.5,DARK1,DARK2,'',h);
    return s;
  },
  chair:(w,d,h,c1,c2)=>
    bx(0,0,w,d,h*.4,c1,c2)+
    bx(0,0,w,d*.22,h*1.5,c1,c2)+
    bx(3,d*.2,3,d*.6,h*.4,c1,c2,'',h*.4)+
    bx(w-6,d*.2,3,d*.6,h*.4,c1,c2,'',h*.4),
  plant:(w,d,h,c1,c2)=>
    bx(w*.28,d*.28,w*.44,d*.44,h*.3,'rgba(150,112,80,.96)','rgba(116,86,60,.9)')+
    bx(w*.34,d*.34,w*.32,d*.32,h*.5,c1,c2,'',h*.3)+
    bx(w*.12,d*.18,w*.76,d*.64,h*.28,c1,c2,'',h*.78),
  rug:(w,d,h,c1,c2)=>bx(0,0,w,d,2,c1,c2),
  bathtub:(w,d,h,c1,c2)=>
    bx(0,0,w,d,h,c1,c2)+
    bx(7,7,w-14,d-14,h*.12,'rgba(150,205,238,.55)','rgba(110,170,210,.4)','',h*.82),
  /* 智米智能马桶：一体瓷白、无外露水箱。
     后部是一块略高的智能模组（隐藏水箱 + 机芯），前部椭圆座圈；
     座圈顶面用内联 SVG 画出座圈环与内孔，模组顶面画出盖板铰链缝与冲水键。
     机身右侧一颗带指示灯的旋钮（智米一体机的标志性设计），脚踢按钮藏在前端。 */
  toilet:(w,d,h,c1,c2)=>{
    const seam=rgbaShift(c2,-.34);
    let s='';
    /* 基座：三层阶梯，后宽前窄，做出圆润的一体瓷白轮廓（避免“方块上顶个椭圆”） */
    s+=bx(w*.12,d*.12,w*.76,d*.68,h*.24,c1,c2,'wc-body');
    s+=bx(w*.09,d*.09,w*.82,d*.78,h*.42,c1,c2,'wc-body');
    /* 座圈平台：顶面是椭圆座圈 + 内孔（.wc-seat） */
    s+=bx(w*.05,d*.06,w*.90,d*.86,h*.58,c1,c2,'wc-body wc-seat');
    /* 后部智能模组（隐藏水箱 + 机芯）：贴后沿，略高于座圈 */
    s+=bx(w*.08,d*.02,w*.84,d*.20,h*.76,c1,c2,'wc-tank');
    /* 掀起的盖板：薄薄一片立在后部模组前，俯视是一条竖直白边 */
    s+=bx(w*.14,d*.17,w*.72,Math.max(1.2,w*.03),h*.38,rgbaShift(c1,-.04),rgbaShift(c2,-.08),'',h*.54);
    /* 右侧旋钮 + 指示灯（智米一体机的标志） */
    s+=bx(w*.93,d*.40,w*.08,d*.12,h*.16,'rgba(238,244,251,.98)','rgba(186,197,212,.95)','',h*.28);
    s+=bx(w*.955,d*.435,w*.032,d*.05,h*.04,'rgba(118,238,196,.95)','rgba(72,196,158,.92)','',h*.44);
    /* 底部一条很浅的暗缝，避免整个底座“贴”在地上 */
    s+=bx(w*.12,d*.10,w*.76,d*.74,1.2,seam,seam,'',0);
    return s;
  },
  /* 厨房地柜：柜体 + 石英石台面（前缘挑出并下挂）+ 门板 + 长条拉手 + 内缩踢脚 */
  kcab:(w,d,h,c1,c2,f)=>{
    const n=Math.max(1,Math.min(4,Math.round((f&&+f.doors)||2)));
    const lid=Math.max(2.6,Math.min(4.2,h*.05));       // 台面厚
    const kick=Math.max(4,Math.min(7,h*.07));          // 踢脚高
    const bh=Math.max(8,h-lid-kick);                   // 柜体高
    const m=Math.max(1.2,Math.min(4,d*.035+w*.006));   // 门扇左右留边
    const gap=n>1?2:0;
    const dz=Math.max(1,Math.min(2.2,d*.03));          // 门底暗缝
    const dh=Math.max(4,bh-dz-1.2);
    const dw=Math.max(5,(w-2*m-(n-1)*gap)/n);
    const face='rgba(238,242,248,.99)';                // 哑光门板（比柜体亮一点）
    const seam=rgbaShift(c2,-.42);
    const stone='rgba(226,231,238,.99)', stone2='rgba(186,194,206,.97)';   // 石英石台面
    let s=bx(1,d*.07,w-2,d*.86,kick,'rgba(58,66,80,.92)','rgba(40,46,58,.9)'); // 踢脚（内缩）
    s+=bx(0,0,w,d*.9,bh,c1,c2,'',kick);                                       // 柜体
    s+=bx(-2,0,w+4,d+2,lid,stone,stone2,'kcab-top',kick+bh);                  // 台面（左右前各挑出）
    s+=bx(-2,d+2,w+4,1.2,Math.max(2.6,lid*1.7),stone,stone2,'',kick+bh-Math.max(1.6,lid*.7)); // 前沿下挂
    for(let i=0;i<n;i++){
      const x=m+i*(dw+gap);
      s+=bx(x,d*.9,dw,1.8,dh,face,face,'cab-door',kick+dz);
      if(i<n-1) s+=bx(x+dw-.2,d*.9+.5,gap+.4,.8,dh,seam,seam,'cab-seam',kick+dz);
      /* 拉手：门板上部一条细金属条（横拉手） */
      s+=bx(x+dw*.16,d*.9+1.8,dw*.68,1.4,1.5,'rgba(200,208,220,.99)','rgba(142,152,168,.96)','',kick+dz+dh*.74);
    }
    return s;
  },
  /* 燃气灶：黑色钢化玻璃面板 + 两个铸铁炉头 + 前排旋钮，默认“坐”在橱柜台面上 */
  gas:(w,d,h,c1,c2)=>{
    const glass='rgba(32,37,46,.99)', glass2='rgba(19,23,30,.97)';
    const top='rgba(48,54,64,.99)';
    const knob1='rgba(158,168,182,.98)', knob2='rgba(104,114,130,.94)';
    let s=bx(0,0,w,d,h*.55,glass,glass2);                              // 底壳
    s+=bx(1.6,1.6,w-3.2,d-3.2,Math.max(1,h*.24),top,glass2,'',h*.52);   // 玻璃面板（略高一层）
    const bw=w*.36, bd=d*.62;
    /* 两个炉头：顶面 SVG 画炉圈（.burner） */
    s+=bx(w*.05,d*.14,bw,bd,1.6,'rgba(22,26,32,.96)','rgba(14,18,23,.94)','burner',h*.78);
    s+=bx(w*.59,d*.14,bw,bd,1.6,'rgba(22,26,32,.96)','rgba(14,18,23,.94)','burner',h*.78);
    /* 前排三个旋钮 */
    for(let i=0;i<3;i++)
      s+=bx(w*(.12+i*.10),d*.92,w*.05,d*.09,Math.max(2,h*.42),knob1,knob2);
    /* 面板四周一圈细金属压边 */
    s+=bx(1.6,1.6,w-3.2,.8,Math.max(1,h*.2),'rgba(96,106,120,.9)','rgba(70,80,94,.88)','',h*.5);
    return s;
  },
  /* 吸油烟机（顶吸式）：两侧薄翼 + 中间隆起的电机罩 + 顶部细烟管。
     “宽扁机翼 + 中间鼓包 + 一根烟管”是顶吸最容易被认出来的轮廓；
     翼面上再嵌一圈深色玻璃，和白色墙面拉开对比。默认吊在离地 150。 */
  hood:(w,d,h,c1,c2)=>{
    const wingH=Math.max(6,h*.14);                     // 两侧机翼厚
    const capH=Math.max(9,h*.28);                      // 中间电机罩总高
    const ductW=w*.16, ductD=d*.30;
    const steel='rgba(96,104,118,.99)', steel2='rgba(66,74,88,.97)';
    const chrome='rgba(176,185,198,.98)';
    const dark='rgba(44,51,62,.98)', dark2='rgba(28,34,42,.96)';
    let s='';
    s+=bx(0,d*.13,w,d*.82,wingH,c1,c2);                                            // 机翼（深灰玻璃机身）
    /* 翼面前缘一条黑色玻璃（进风装饰面），俯视一眼能认出是油烟机 */
    s+=bx(w*.02,d*.60,w*.96,d*.30,Math.max(.7,wingH*.13),'rgba(72,80,94,.99)','rgba(50,57,70,.97)','',wingH+0.12);
    /* 电机罩做成阶梯两层（下宽上窄），避免看起来像一根柱子 */
    s+=bx(w*.34,d*.22,w*.32,d*.56,capH*.55,steel,steel2);
    s+=bx(w*.38,d*.28,w*.24,d*.44,capH*.45,steel,steel2,'',capH*.55);
    s+=bx(w*.09,d*.86,w*.46,1.6,Math.max(1.4,capH*.14),'rgba(232,238,246,.98)','rgba(168,178,192,.94)','',capH*.40); // 前缘控制条
    s+=bx(w*.06,d*.84,w*.05,d*.05,Math.max(1.2,capH*.1),'rgba(236,226,186,.96)','rgba(190,178,132,.92)','',capH*.36); // 照明灯
    s+=bx(w*.89,d*.84,w*.05,d*.05,Math.max(1.2,capH*.1),'rgba(236,226,186,.96)','rgba(190,178,132,.92)','',capH*.36);
    s+=bx((w-ductW)/2,d*.35,ductW,ductD,Math.max(7,h-capH),'rgba(150,158,172,.98)','rgba(112,120,134,.96)','',capH);  // 烟管
    s+=bx((w-ductW)/2-1,d*.35-1,ductW+2,ductD+2,1.6,chrome,steel2,'',h-1.6);        // 烟管顶帽
    return s;
  },
  /* 榻榻米：木质地台 + 若干块蔺草席（草席顶面用编织纹理），席子四周加深色布边 */
  tatami:(w,d,h,c1,c2)=>{
    let s=bx(0,0,w,d,h,c1,c2);
    const pad=5, n=Math.max(2,Math.round(w/95)), gap=3;
    const cw=(w-pad*2-gap*(n-1))/n;
    for(let i=0;i<n;i++){
      const x=pad+i*(cw+gap);
      s+=bx(x,pad,cw,d-pad*2,4,'rgba(216,224,178,.98)','rgba(176,186,132,.96)','tatami',h);
      s+=bx(x,pad,cw,5,4,'rgba(72,92,80,.95)','rgba(50,68,58,.92)','',h+4);
      s+=bx(x,d-pad-5,cw,5,4,'rgba(72,92,80,.95)','rgba(50,68,58,.92)','',h+4);
    }
    return s;
  },
  box:(w,d,h,c1,c2)=>bx(0,0,w,d,h,c1,c2)
};
/* 电视的“落座”：电视压在别的家具（电视柜/矮柜）上时，自动抬到那件家具的顶面，
   并且只画电视本体、不再画它自带的柜体——否则自带柜体会跟着一起抬起来变成柜摞柜，
   屏体也容易埋进下面那件柜子里（就是用户说的“下沉到电视柜里”）。 */
function furnRect(o){ return {x:+o.x||0,y:+o.y||0,w:+o.w||0,d:+o.d||0}; }
/* 会自动“坐”到别的家具顶面上的家具：电视坐矮柜、燃气灶坐橱柜台面 */
const SIT_ON_FURN={tv:1,gas:1};
function furnBaseOf(f){
  const z=+f.z0||0;
  if(!SIT_ON_FURN[f.key]) return z;
  if(z>0) return z;                       // 手动填了离地高度：尊重用户，按本体站在那个高度画
  const A=furnRect(f); let base=0;
  (CFG.furn||[]).forEach(o=>{
    if(o===f||o.key==='rug'||SIT_ON_FURN[o.key]) return;
    // 悬空/吊挂的家具（油烟机、吊柜）不算台面，否则灶具会“坐”到油烟机顶上
    if((+o.z0||0)>0) return;
    const B=furnRect(o);
    const ix=Math.min(A.x+A.w,B.x+B.w)-Math.max(A.x,B.x);
    const iy=Math.min(A.y+A.d,B.y+B.d)-Math.max(A.y,B.y);
    if(ix<=0||iy<=0) return;
    const inter=ix*iy, minA=Math.min(A.w*A.d,B.w*B.d)||1;
    if(inter/minA<0.4) return;             // 只是擦边就不算“放在上面”
    const top=(+o.z0||0)+(+o.h||0);
    if(top>base) base=top;
  });
  return base;
}
function buildFurnModel(f){
  const w=f.w||80,d=f.d||60,h=f.h||30,c1=f.c1||F1,c2=f.c2||F2;
  const b=FURN_BUILDERS[f.key]||FURN_BUILDERS.box;
  return b(w,d,h,c1,c2,f);
}
const WIN_PRESETS=[
  {key:'normal', name:'普通窗户',w:120,h:72, z0:66},
  {key:'floor',  name:'落地窗',  w:160,h:140,z0:0},
  {key:'door',   name:'房门（木门）',w:74, h:132,z0:0},
  {key:'aludoor',name:'铝塑门',  w:80, h:160,z0:0},
  {key:'opening',name:'门洞（无门扇）',w:96,h:150,z0:0}
];
function winPreset(k){ return WIN_PRESETS.find(w=>w.key===k)||WIN_PRESETS[0]; }
function winOpt(sel){ return WIN_PRESETS.map(w=>`<option value="${w.key}" ${w.key===sel?'selected':''}>${w.name}</option>`).join(''); }

function typeOpt(sel){ return TYPES.map(([v,n])=>`<option value="${v}" ${v===sel?'selected':''}>${n}</option>`).join(''); }
function catOpt(sel){ return CATS.map(([v,n])=>`<option value="${v}" ${v===sel?'selected':''}>${n}</option>`).join(''); }

/* ---------- 默认配置 ---------- */
function DEFAULT_SCENES(){
  const cs=['cover.dooya_cn_2044739665_m7p_s_2_curtain','cover.dooya_cn_2001322440_m7p_s_2_curtain','cover.dooya_cn_2097866601_m7p_s_2_curtain','cover.dooya_cn_414017059_m1_s_2_curtain','cover.dooya_cn_746904878_m1p_s_2_curtain'];
  return [
    {name:'全开窗帘',color:'#f59e0b',actions:cs.map(id=>({domain:'cover',service:'open_cover',entity_id:id}))},
    {name:'全关窗帘',color:'#6366f1',actions:cs.map(id=>({domain:'cover',service:'close_cover',entity_id:id}))},
    {name:'回家模式',color:'#22c55e',actions:[{domain:'light',service:'turn_on',entity_id:'light.yeelink_cn_589571075_v6_s_2_light'},{domain:'switch',service:'turn_on',entity_id:'switch.zhimi_cn_54890157_m1_on_p_2_1'}]},
    {name:'离家模式',color:'#3b82f6',actions:[{domain:'light',service:'turn_off',entity_id:'light.yeelink_cn_589571075_v6_s_2_light'},{domain:'switch',service:'turn_off',entity_id:'switch.zhimi_cn_54890157_m1_on_p_2_1'}]},
    {name:'观影模式',color:'#ec4899',actions:[{domain:'cover',service:'close_cover',entity_id:'cover.dooya_cn_2044739665_m7p_s_2_curtain'},{domain:'light',service:'turn_off',entity_id:'light.yeelink_cn_589571075_v6_s_2_light'}]},
    {name:'睡眠模式',color:'#0ea5e9',actions:[{domain:'light',service:'turn_off',entity_id:'light.yeelink_cn_589571075_v6_s_2_light'},{domain:'cover',service:'close_cover',entity_id:'cover.dooya_cn_414017059_m1_s_2_curtain'}]}
  ];
}
function defaultConfig(){
  return {
    version:2,
    title:'我的家',
    image:null,
    imageBox:{x:0,y:0,w:1000,h:880},
    rooms:[
      {id:'r_kitchen',name:'厨房',  x:285,y:60, w:285,h:160,pts:[[285,60],[570,60],[570,220],[285,220]],color:'#7cc4ff',env:'sensor.miaomiaoc_cn_blt_3_177bsc2tke800_t2_temperature_p_2_1'},
      {id:'r_dining', name:'餐厅',  x:285,y:220,w:285,h:180,pts:[[285,220],[570,220],[570,400],[285,400]],color:'#7cc4ff'},
      {id:'r_bedA',   name:'次卧',  x:578,y:60, w:342,h:305,pts:[[578,60],[920,60],[920,365],[578,365]],color:'#a78bfa',occ:'binary_sensor.linp_cn_blt_3_1jv5uqr3gcc00_es2_occupancy_status_p_2_1078'},
      {id:'r_bath',   name:'卫生间',x:720,y:365,w:200,h:155,pts:[[720,365],[920,365],[920,520],[720,520]],color:'#38bdf8',light:'light.yeelink_cn_589571075_v6_s_2_light'},
      {id:'r_bedB',   name:'主卧',  x:635,y:520,w:285,h:260,pts:[[635,520],[920,520],[920,780],[635,780]],color:'#a78bfa'},
      {id:'r_living', name:'客厅',  x:285,y:400,w:350,h:380,pts:[[285,400],[635,400],[635,780],[285,780]],color:'#34d399'},
      {id:'r_study',  name:'书房',  x:30, y:495,w:255,h:285,pts:[[30,495],[285,495],[285,780],[30,780]],color:'#fbbf24'},
      {id:'r_balcony',name:'阳台',  x:400,y:780,w:235,h:100,pts:[[400,780],[635,780],[635,880],[400,880]],color:'#94a3b8'}
    ],
    devices:[
      {id:'d1', name:'空气净化器', x:560,y:690, icon:'leaf',   type:'purifier',cat:'env',     entity:'switch.zhimi_cn_54890157_m1_on_p_2_1', extra:'select.zhimi_cn_54890157_m1_mode_p_2_2'},
      {id:'d2', name:'客厅窗帘',   x:320,y:415, icon:'curtain',type:'curtain', cat:'curtain', entity:'cover.dooya_cn_2044739665_m7p_s_2_curtain'},
      {id:'d3', name:'纱帘',       x:390,y:415, icon:'curtain',type:'curtain', cat:'curtain', entity:'cover.dooya_cn_2001322440_m7p_s_2_curtain'},
      {id:'d4', name:'布帘',       x:460,y:415, icon:'curtain',type:'curtain', cat:'curtain', entity:'cover.dooya_cn_2097866601_m7p_s_2_curtain'},
      {id:'d5', name:'小米电视',   x:500,y:440, icon:'tv',      type:'media',   cat:'light',   entity:'media_player.xiaomi_cn_479382032_mih1'},
      {id:'d6', name:'小爱音箱',   x:600,y:620, icon:'speaker', type:'media',   cat:'light',   entity:'media_player.xiaomi_cn_423857993_l7a'},
      {id:'d7', name:'室外摄像头', x:450,y:820, icon:'camera',  type:'switch',  cat:'security',entity:'switch.isa_cn_1063956480_hlc8_on_p_2_1'},
      {id:'d8', name:'移动侦测',   x:540,y:830, icon:'camera',  type:'switch',  cat:'security',entity:'switch.isa_cn_1063956480_hlc8_motion_detection_p_2_8'},
      {id:'d9', name:'养生壶',     x:450,y:100, icon:'kettle',  type:'switch',  cat:'light',   entity:'switch.chuangmi_cn_433740400_212a01_on_p_2_1'},
      {id:'d10',name:'浴霸照明',   x:760,y:400, icon:'light',   type:'light',   cat:'light',   entity:'light.yeelink_cn_589571075_v6_s_2_light'},
      {id:'d11',name:'浴霸风暖',   x:860,y:485, icon:'ac',      type:'climate', cat:'env',     entity:'climate.yeelink_cn_589571075_v6'},
      {id:'d12',name:'卧室窗帘',   x:665,y:550, icon:'curtain', type:'curtain', cat:'curtain', entity:'cover.dooya_cn_414017059_m1_s_2_curtain'},
      {id:'d13',name:'小爱音箱 Play',x:820,y:745,icon:'speaker',type:'media',   cat:'light',   entity:'media_player.xiaomi_cn_634927071_l05b'},
      {id:'d14',name:'书房窗帘',   x:70, y:520, icon:'curtain', type:'curtain', cat:'curtain', entity:'cover.dooya_cn_746904878_m1p_s_2_curtain'}
    ],
    badges:[
      {id:'b1',name:'室内温度', x:120,y:70, icon:'sun',  entity:'sensor.miaomiaoc_cn_blt_3_177bsc2tke800_t2_temperature_p_2_1',unit:'°C'},
      {id:'b2',name:'湿度',    x:120,y:130,icon:'cloud',entity:'',unit:'%'},
      {id:'b3',name:'空气质量',x:120,y:190,icon:'leaf', entity:'',unit:''}
    ],
    scenes:DEFAULT_SCENES(),
    walls:[], windows:[], furn:[],
    wallStyles:{},              // 房间边界墙的独立样式，key = 两端点坐标
    snap:true, showDims:true, showLabels:true,
    showFurniture:true, showWalls:true
  };
}
const CFG_KEY='plan3d.config.v2';
let CFG=loadConfig();
function loadConfig(){
  try{
    const raw=localStorage.getItem(CFG_KEY);
    if(raw){
      const c=normalize(JSON.parse(raw));
      // 迁移过的配置立刻写回：否则每次打开都重跑一遍，用户改过的颜色也会被反复覆盖
      if(c._dirty){ delete c._dirty; try{ localStorage.setItem(CFG_KEY,JSON.stringify(c)); }catch(e){} }
      return c;
    }
  }catch(e){}
  const cfg=defaultConfig();
  try{
    const c=JSON.parse(localStorage.getItem('smartHomePanel.config.v1')||'null');
    if(c){
      (c.devices||[]).forEach(u=>{ const d=cfg.devices.find(x=>x.name===u.name); if(d){ if(u.entity)d.entity=u.entity; if(u.extra)d.extra=u.extra; if(u.icon)d.icon=u.icon; } });
      if(Array.isArray(c.scenes)&&c.scenes.length) cfg.scenes=c.scenes;
    }
  }catch(e){}
  return normalize(cfg);
}
function normalize(c){
  const d=defaultConfig();
  c=c||{};
  c.rooms=Array.isArray(c.rooms)?c.rooms:d.rooms;
  c.devices=Array.isArray(c.devices)?c.devices:d.devices;
  c.badges=Array.isArray(c.badges)?c.badges:d.badges;
  c.scenes=Array.isArray(c.scenes)?c.scenes:d.scenes;
  c.walls=Array.isArray(c.walls)?c.walls:[];
  c.wallStyles=(c.wallStyles&&typeof c.wallStyles==='object'&&!Array.isArray(c.wallStyles))?c.wallStyles:{};
  c.snap=c.snap!==false;
  c.showDims=c.showDims!==false;
  c.showLabels=c.showLabels!==false;
  c.windows=Array.isArray(c.windows)?c.windows:[];
  c.furn=Array.isArray(c.furn)?c.furn:[];
  // 一次性迁移（幂等）：吸油烟机从「家具」挪到「设备」（可绑定开关实体、有开/关状态、随房屋转动）
  if(c.furn.some(f=>f&&f.key==='hood')){
    const left=[];
    c.furn.forEach(f=>{
      if(!f||f.key!=='hood'){ left.push(f); return; }
      const w=+f.w||72, d=+f.d||44;
      c.devices.push({
        id:f.id||uid('d'), name:f.name||'吸油烟机',
        x:(+f.x||0)+w/2, y:(+f.y||0)+d/2,      // 家具坐标是左上角，设备坐标是中心
        icon:'hood', type:'hood', cat:'env', entity:'',
        lampW:w, lampD:d, z0:(+f.z0||150), rot:+f.rot||0
      });
    });
    c.furn=left; c._dirty=true;
  }
  c.imageBox=c.imageBox||d.imageBox;
  c.title=c.title||d.title;
  c.version=c.version||2;
  c.showFurniture=c.showFurniture!==false;
  c.showWalls=c.showWalls!==false;
  c.rooms.forEach(r=>{
    r.id=r.id||uid('r'); r.color=r.color||'#7cc4ff'; r.light=r.light||'';
    // 地面材质与颜色：旧配置按房间名推断，默认木地板/地砖
    if(r.floor!=='wood'&&r.floor!=='tile'&&r.floor!=='solid') r.floor=/厨|卫|浴|阳台|卫生间/.test(r.name||'')?'tile':'wood';
    if(!r.floorColor) r.floorColor=r.floor==='tile'?'#cdd6de':'#b7936b';
    if(!LAMP_PRESETS.some(x=>x.key===r.lampType)) r.lampType='ceiling';
    r.lampSize=Math.min(120,Math.max(20,+r.lampSize||52)); // 吸顶灯直径（像素≈厘米）
    r.lampShape=r.lampShape==='square'?'square':'round';
    r.temp=Math.min(6500,Math.max(2200,+r.temp||3000));
    // 旧矩形配置 → 4 点多边形
    if(!Array.isArray(r.pts)||r.pts.length<3){
      r.pts=[[r.x||0,r.y||0],[(r.x||0)+(r.w||100),r.y||0],[(r.x||0)+(r.w||100),(r.y||0)+(r.h||100)],[r.x||0,(r.y||0)+(r.h||100)]];
    }
    syncRoomBox(r);
  });
  c.devices.forEach(x=>{
    x.id=x.id||uid('d'); x.type=x.type||'switch'; x.cat=x.cat||'other';
    // 图标为吸顶灯的设备自动按吸顶灯处理（兼容此前只换了图标、类型仍是开关/灯光的老配置）
    if(x.icon==='ceiling-light'&&x.type!=='ceiling') x.type='ceiling';
    if(x.type==='ceiling'){
      x.icon='ceiling-light'; x.cat='light';
      // 吸顶灯尺寸：W/D 独立可调（圆形时 D 跟随 W），支持长方形/正方形
      const w0=Math.min(200,Math.max(20,+x.lampW||+x.lampSize||52));
      const d0=Math.min(200,Math.max(20,+x.lampD||+x.lampW||+x.lampSize||52));
      x.lampW=w0; x.lampD=d0; x.lampSize=w0;
      // 形状：round 圆形 / square 正方形 / rect 长方形；旧配置的 square 实际是自由长宽，迁移为 rect
      x.lampShape=x.lampShape==='square'?'rect':(['round','rect'].includes(x.lampShape)?x.lampShape:'round');
      if(x.lampShape!=='rect') x.lampD=x.lampW;
      x.lampColor=/^#[0-9a-fA-F]{6}$/.test(x.lampColor||'')?x.lampColor:'#ffffff';
      x.lampBodyColor=/^#[0-9a-fA-F]{6}$/.test(x.lampBodyColor||'')?x.lampBodyColor:'#33405a';
    }
    if(x.type==='hood'){
      x.icon='hood'; x.cat='env';
      x.lampW=Math.min(200,Math.max(30,+x.lampW||72));       // 宽（厘米）
      x.lampD=Math.min(120,Math.max(24,+x.lampD||44));       // 深（厘米）
      x.z0=Math.min(WALL_H-30,Math.max(60,+x.z0||150));      // 机身底面离地高度（留 30 给机身+烟管）
      x.rot=+x.rot||0;
    }
    x.icon=x.icon||'light';
  });
  c.badges.forEach(b=>{
    b.id=b.id||uid('b'); b.icon=b.icon||'sun';
    // 自由摆放的位置：屏幕百分比（0–1）。没有就按默认顶部一行排
    if(typeof b.bx==='number'&&isFinite(b.bx)) b.bx=Math.max(0,Math.min(1,b.bx)); else delete b.bx;
    if(typeof b.by==='number'&&isFinite(b.by)) b.by=Math.max(0,Math.min(1,b.by)); else delete b.by;
    if(typeof b.bx!=='number'||typeof b.by!=='number'){ delete b.bx; delete b.by; }
    delete b._clamp;                 // 编辑态的临时标记，不要跟着配置存下去
  });
  c.furn.forEach(f=>{
    const p=presetOf(f.key);
    f.id=f.id||uid('f'); f.name=f.name||p.name;
    f.x=+f.x||0; f.y=+f.y||0; f.w=+f.w||p.w; f.d=+f.d||p.d; f.h=+f.h||p.h; f.rot=+f.rot||0;
    // 离地高度：新家具（油烟机）有默认吊挂高度，老家具没有就落地
    f.z0=(f.z0==null)?(+p.z0||0):(+f.z0||0);
    f.c1=f.c1||p.c1; f.c2=f.c2||p.c2;
  });
  c.walls.forEach(w=>{
    w.id=w.id||uid('w'); w.name=w.name||(w.glass===false?'实墙':'透明墙');
    w.x=+w.x||0; w.y=+w.y||0; w.w=+w.w||160; w.d=+w.d||6; w.h=+w.h||140; w.rot=+w.rot||0;
    w.glass=w.glass!==false;
  });
  c.windows.forEach(w=>{
    // 门窗类型校验：旧配置里可能没有「门洞」「铝塑门」，未知类型回落到普通窗
    if(!WIN_PRESETS.some(x=>x.key===w.type)) w.type='normal';
    const p=winPreset(w.type), isAlu=w.type==='aludoor';
    w.id=w.id||uid('win');
    w.name=w.name||p.name;
    w.x=+w.x||0; w.y=+w.y||0; w.w=+w.w||p.w; w.d=6; w.h=+w.h||p.h; w.z0=w.z0==null?p.z0:+w.z0; w.rot=+w.rot||0;
    // 门开合角度：0=关闭，默认 70° 半开；合页默认在左，门扇/门框颜色可自定义
    w.openAngle=Math.min(120,Math.max(0,+(w.openAngle==null?((w.type==='door'||isAlu)?70:0):w.openAngle)||0));
    w.hinge=w.hinge==='right'?'right':'left';
    w.doorColor=/^#[0-9a-fA-F]{6}$/.test(w.doorColor||'')?w.doorColor:(isAlu?'#f5f7fa':'#b28c62');
    w.doorFrameColor=/^#[0-9a-fA-F]{6}$/.test(w.doorFrameColor||'')?w.doorFrameColor:(isAlu?'#e6eaf0':'#787f8b');
    // 铝塑门改版（白色型材 + 整片玻璃）：旧配置里存下的灰蓝框/微蓝门扇换成瓷白，用户自定义过的颜色不动
    if(isAlu){
      if(w.doorColor==='#eef1f5') w.doorColor='#f5f7fa';
      if(w.w===78&&w.h===132){ w.w=80; w.h=160; }   // 旧默认尺寸偏矮，按 2m 门洞拉高，顶部留出门楣
      if(w.doorFrameColor==='#c6cdd8') w.doorFrameColor='#e6eaf0';
    }
    if(w.type==='opening') w.openAngle=0;
  });
  // 一次性迁移：所有墙高度统一 2 米（换标记确保旧配置也更新；之后用户单独调整会保留）
  if(!c.wallH2m){
    Object.values(c.wallStyles||{}).forEach(st=>{ if(st&&typeof st==='object') st.h=WALL_H; });
    (c.walls||[]).forEach(w=>{ w.h=WALL_H; });
    c.wallH2m=true;
  }
  // 一次性迁移：老衣柜是米色平板（206,198,184），换成参考图的哑光板式衣柜 + 2 开门
  if(!c.cabStyle2){
    (c.furn||[]).forEach(f=>{
      if(f.key!=='cab') return;
      if(!f.c1 || f.c1.indexOf('206,198,184')>=0){
        f.c1='rgba(150,158,186,.98)'; f.c2='rgba(108,116,146,.95)';
        if(f.w===130) f.w=140;
        if(f.d===50)  f.d=55;
        if(f.h===104) f.h=200;
      }
      if(f.doors==null) f.doors=2;
    });
    c.cabStyle2=true; c._dirty=true;
  }
  // 一次性迁移：老马桶（44×60 的白瓷方块）换成智米智能马桶的造型与尺寸
  if(!c.wcSmart1){
    (c.furn||[]).forEach(f=>{
      if(f.key!=='toilet') return;
      if(f.w===44&&f.d===60){ f.w=40; f.d=62; f.h=46; }
      if(f.name==='马桶') f.name='智能马桶';
      f.c1='rgba(245,249,253,.98)'; f.c2='rgba(205,216,229,.95)';
    });
    c.wcSmart1=true; c._dirty=true;
  }
  return c;
}
function saveConfig(silent){
  try{ localStorage.setItem(CFG_KEY,JSON.stringify(CFG)); if(!silent) toast('已保存到此浏览器'); }
  catch(e){ toast('保存失败：空间不足，请导出备份（图片过大）'); }
}

/* 浴霸识别：显式 heater 类型，或绑在 climate 实体上的「浴霸/风暖」——后者也要按吸顶浴霸渲染，
   不能再画成挂墙空调，否则会和浴霸板叠成两个图形 */
const BATH_KW=['浴霸','风暖','暖风','bath'];
function isBathHeater(d){
  if(!d) return false;
  if(d.type==='heater') return true;
  if(d.type!=='climate'&&!(d.entity||'').startsWith('climate.')) return false;
  const t=((d.name||'')+' '+(d.entity||'')).toLowerCase();
  for(let i=0;i<BATH_KW.length;i++){ if(t.indexOf(BATH_KW[i])>=0) return true; }
  return false;
}
/* 中央空调（吸顶风管机 / 嵌入式）：也是「一块吸顶板 + 一条长条风口」，
   和图钉、挂墙空调都不同，单独识别，避免同一台机器被画成好几份 */
function isCeilAC(d){ return !!d && d.type==='cac'; }
/* 浴霸/温控的可用能力：模式、预设、温度范围，以及同一台机器上的灯
   （易来等集成把浴霸拆成 climate + light + button 几个实体，只发 turn_on/off 等于只用了三分之一） */
function pairLight(d){
  if(!d) return '';
  if(d.light && states[d.light]) return d.light;
  const eid=d.entity||''; if(!eid) return '';
  const base=eid.split('.')[1]||''; if(base.length<4) return '';
  const same=Object.keys(states).filter(k=>k.indexOf('light.')===0 && k.indexOf(base)>=0);
  if(same.length) return same[0];
  const pref=base.split('_').slice(0,3).join('_');
  if(pref.length<8) return '';
  const loose=Object.keys(states).filter(k=>k.indexOf('light.')===0 && k.indexOf(pref)>=0);
  return loose.length===1?loose[0]:'';
}
function heatCaps(d){
  if(!d) return null;
  const eid=d.entity||'';
  if(eid.indexOf('climate.')!==0) return null;
  const modes=attr(eid,'hvac_modes'), presets=attr(eid,'preset_modes');
  return {
    hvac:Array.isArray(modes)?modes:[],
    presets:Array.isArray(presets)?presets:[],
    min:Number(attr(eid,'min_temp')), max:Number(attr(eid,'max_temp')),
    step:Number(attr(eid,'target_temp_step'))||1,
    target:attr(eid,'temperature'), current:attr(eid,'current_temperature'),
    preset:attr(eid,'preset_mode'), action:attr(eid,'hvac_action'),
    fan:attr(eid,'fan_mode'), swing:attr(eid,'swing_mode'),
    light:pairLight(d)
  };
}
/* ---------- 状态判定 ---------- */
/* 是否真的“在吹风”：按设备的实际运行状态判断，而不是“灯亮着”。
   空调/中央空调：climate 状态不是 off、且没在待机；
   浴霸：climate 状态不是 off、preset 不是待机 —— 只开了照明（配对灯亮、机器停在待机/idle）不算吹风。 */
function airOn(d){
  const s=val(d.entity);
  if(s==null||s==='off'||s==='关闭'||s==='unavailable'||s==='unknown') return false;
  const pres=String(attr(d.entity,'preset_mode')||'');
  if(pres && /待机|停止|关闭|standby|^off$/i.test(pres)) return false;
  const act=String(attr(d.entity,'hvac_action')||'');
  if(act==='off'||act==='none') return false;
  if(act==='idle'){                       // 到温待机 / 只点亮了照明
    const l=pairLight(d);
    if(l && isOn(val(l))) return false;
  }
  return true;
}
/* 送风颜色：制热＝暖橙、干燥＝暖白、换气＝薄荷、吹风/制冷＝冷白蓝 */
function airTint(d){
  const pres=String(attr(d.entity,'preset_mode')||'');
  const st=String(val(d.entity)||'');
  const k=pres+' '+st;
  if(/制热|暖风|heat/i.test(k)) return 'rgba(255,186,110,.95)';
  if(/干燥|dry/i.test(k)) return 'rgba(255,214,158,.92)';
  if(/换气|vent/i.test(k)) return 'rgba(176,236,208,.92)';
  if(isCeilAC(d)||/cool|制冷/i.test(k)) return 'rgba(158,214,255,.95)';
  return 'rgba(205,234,255,.95)';   // 吹风：偏冷的白
}
function devState(d){
  const s=val(d.entity);
  if(d.type==='sensor') return {on:false,label:s==null?'--':(s+ (attr(d.entity,'unit_of_measurement')||''))};
  if(s==null||s==='unavailable'||s==='unknown') return {on:false,label:'离线'};
  if(d.type==='curtain'){
    const label=s==='open'?'已打开':s==='closed'?'已关闭':s==='opening'?'开启中':s==='closing'?'关闭中':s;
    return {on:s==='open'||s==='opening',label};
  }
  if(isBathHeater(d)){
    // 浴霸常绑在 climate 实体上（状态是 heat/cool/auto 而不是 on），这里都算「已启动」
    const offs=['off','关闭','idle','standby','closed','none'];
    const on=isOn(s)||(!offs.includes(s)&&s!=='unavailable'&&s!=='unknown');
    const pres=attr(d.entity,'preset_mode');
    const tgt=attr(d.entity,'temperature');
    const cur=attr(d.entity,'current_temperature');
    const bits=[];
    if(on&&pres) bits.push(pres);
    if(tgt!=null) bits.push('目标'+tgt+'°C');
    if(cur!=null) bits.push('当前'+cur+'°C');
    // 照明是独立的一路：配对灯亮着就点亮面板，跟机器是否在吹风无关
    const pl=pairLight(d);
    const lit = pl ? isOn(val(pl)) : on;
    return {on,air:airOn(d),lit,label:on?(bits.length?bits.join(' · '):'已启动'):'已关闭'};
  }
  if(isCeilAC(d)){
    const offs=['off','关闭','idle','standby','closed','none'];
    const on=isOn(s)||(!offs.includes(s)&&s!=='unavailable'&&s!=='unknown');
    const act=attr(d.entity,'hvac_action');
    const acts={cooling:'制冷',heating:'制热',drying:'除湿',fan:'送风',idle:'待机',preheating:'预热',defrosting:'除霜'};
    const pres=attr(d.entity,'preset_mode');
    const tgt=attr(d.entity,'temperature'), cur=attr(d.entity,'current_temperature');
    const bits=[];
    if(on){ if(act&&acts[act]) bits.push(acts[act]); else if(pres) bits.push(pres); }
    if(tgt!=null) bits.push('设定'+tgt+'°C');
    if(cur!=null) bits.push('室温'+cur+'°C');
    return {on,air:airOn(d),label:on?(bits.length?bits.join(' · '):'已启动'):'已关闭'};
  }
  if(d.type==='climate'){
    // climate 的运行态是 heat/cool/dry/fan_only 之类，不是 on —— 只要不是 off 就算开着
    const offs=['off','关闭','standby','closed','none'];
    const on=isOn(s)||!offs.includes(s);
    const t=attr(d.entity,'temperature');
    const acts={heat:'制热',cool:'制冷',heat_cool:'冷暖',auto:'自动',dry:'除湿',fan_only:'送风'};
    const act=acts[attr(d.entity,'hvac_action')]||acts[s]||'运行';
    return {on,air:airOn(d),label:(on?act+(t!=null?' '+t+'°C':''):'已关闭')};
  }
  if(d.type==='media') return {on:s==='playing'||s==='on',label:s==='playing'?'播放中':s==='idle'?'待机':s};
  if(d.type==='purifier') return {on:isOn(s),label:isOn(s)?(val(d.extra)||'运行中'):'已关闭'};
  if(d.type==='plug'){
    const pw=attr(d.entity,'power')??attr(d.entity,'current_power_w');
    return {on:isOn(s),label:isOn(s)?('通电'+(pw!=null?' '+pw+'W':'')):'断电'};
  }
  return {on:isOn(s),label:isOn(s)?'开启':'关闭'};
}
function badgeVal(b){
  if(!b.entity) return {text:'--',on:false};
  const s=val(b.entity);
  if(s==null||s==='unavailable'||s==='unknown') return {text:'--',on:false};
  return {text:s+(b.unit||attr(b.entity,'unit_of_measurement')||''),on:isOn(s)||parseFloat(s)>0};
}
/* ---------- 多边形几何 ---------- */
function syncRoomBox(r){
  if(!Array.isArray(r.pts)||!r.pts.length) return;
  const xs=r.pts.map(p=>+p[0]), ys=r.pts.map(p=>+p[1]);
  r.x=Math.min(...xs); r.y=Math.min(...ys);
  r.w=Math.max(...xs)-r.x; r.h=Math.max(...ys)-r.y;
}
function pointInPoly(x,y,pts){
  let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const xi=+pts[i][0],yi=+pts[i][1],xj=+pts[j][0],yj=+pts[j][1];
    if(((yi>y)!==(yj>y)) && (x<(xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
  }
  return inside;
}
function polyCenter(pts){
  let x=0,y=0; pts.forEach(p=>{x+=+p[0];y+=+p[1];});
  return {x:x/pts.length,y:y/pts.length};
}
function inRect(d,r){ return r.pts?pointInPoly(d.x,d.y,r.pts):(d.x>=r.x&&d.x<=r.x+r.w&&d.y>=r.y&&d.y<=r.y+r.h); }
/* 房间最长边的角度（度，按 15° 取整）：浴霸板面按它对齐，长边贴最长的那面墙 */
function longestWallAngle(pts){
  let best=0,bl=0;
  for(let i=0;i<pts.length;i++){
    const a=pts[i],b=pts[(i+1)%pts.length];
    const l=Math.hypot(+b[0]-+a[0],+b[1]-+a[1]);
    if(l>bl){ bl=l; best=Math.atan2(+b[1]-+a[1],+b[0]-+a[0])*180/Math.PI; }
  }
  let ang=Math.round(best/15)*15;
  ang=((ang%360)+360)%360;
  return ang;
}
function roomInfo(r){
  const ds=CFG.devices.filter(d=>inRect(d,r));
  const active=ds.filter(d=>devState(d).on).length;
  let temp=''; if(r.env){ const n=parseFloat(val(r.env)); if(!isNaN(n)) temp=n.toFixed(1)+'°C'; }
  return {active,total:ds.length,temp};
}
/* 房间关联的灯：房间属性绑定的灯实体 + 房间范围内的灯光设备（去重） */
function roomLights(r){
  const ids=[];
  if(r.light) ids.push(r.light);
  (CFG.devices||[]).forEach(d=>{
    if(!d.entity || !inRect(d,r)) return;
    if(d.type==='light' || (d.entity||'').startsWith('light.')) ids.push(d.entity);
  });
  return [...new Set(ids)];
}
function lightState(r){
  const ids=roomLights(r);
  if(!ids.length) return {bound:false,on:false};
  const on=ids.some(id=>isOn(val(id)));
  return {bound:true,on};
}

/* ---------- 3D 几何生成 ---------- */
/* 把颜色按系数压暗，保持 alpha 不变（等价于 filter:brightness()）。
   原来是给每个侧面挂 filter:brightness()，3D 旋转时每帧都要重新栅格化，
   31 个方块 = 93 个滤镜层，是拖动掉帧的主因。改成构建时算好深色直接填，
   只在渲染时画一次，视觉一致但没有逐帧成本。 */
function dimC(c,f){
  if(!c) return c;
  const s=String(c).trim();
  let r,g,b,a=1;
  if(s[0]==='#'){
    let h=s.slice(1);
    if(h.length===3) h=h.split('').map(x=>x+x).join('');
    if(h.length<6) return s;
    r=parseInt(h.slice(0,2),16); g=parseInt(h.slice(2,4),16); b=parseInt(h.slice(4,6),16);
    if(h.length>=8) a=parseInt(h.slice(6,8),16)/255;
  }else{
    const m=s.match(/rgba?\(([^)]+)\)/);
    if(!m) return s;
    const p=m[1].split(',').map(v=>parseFloat(v));
    r=p[0]||0; g=p[1]||0; b=p[2]||0;
    if(p.length>3 && !isNaN(p[3])) a=p[3];
  }
  const q=v=>Math.max(0,Math.min(255,Math.round(v*f)));
  return `rgba(${q(r)},${q(g)},${q(b)},${a})`;
}
function bx(x,y,w,d,h,c1,c2,cls='',z0=0){
  // 各类方块的明暗系数：默认 背 .82 / 左 .90 / 右 .78；
  // 榻榻米、马桶座圈原来单独调过（且是覆盖而不是叠加），这里照原值给
  let fb=.82, fl=.90, fr=.78, ff=1;
  if(/\btatami\b/.test(cls)){ fb=.94; fl=.86; fr=.86; ff=.94; }
  if(/\bwc-seat\b/.test(cls)){ fb=.97; fl=.97; fr=.97; ff=.97; }
  const b=dimC(c2,fb), l=dimC(c2,fl), r=dimC(c2,fr), f=dimC(c2,ff);   // 背面 / 左侧 / 右侧 / 正面
  return `<div class="bx ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${d}px;--h:${h}px;--d:${d}px;--c1:${c1};--c2:${c2};--c2b:${b};--c2l:${l};--c2r:${r};--c2f:${f};--z0:${z0}px"><i class="bt"></i><i class="bf"></i><i class="bb"></i><i class="bl"></i><i class="br"></i></div>`;
}
/* 竖直平面：以 (x,y) 为上沿，向"上"延伸 h，z 为离地高度。
   门窗玻璃/门套用它，避免盒子顶、底两个面在墙面上多出两条横线 */
function planeV(x,y,w,h,c,z,cls=''){
  return `<div class="plane ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;--pc:${c};transform:translateZ(${z}px) rotateX(90deg)"></div>`;
}
const G1='rgba(226,238,252,.20)', G2='rgba(178,200,230,.11)';
const F1='rgba(238,246,255,.86)', F2='rgba(186,208,236,.52)';
const W1='rgba(255,255,255,.92)', W2='rgba(214,228,246,.66)';
const D1='rgba(150,170,200,.85)', D2='rgba(112,134,170,.62)';
const T1='rgba(196,222,248,.82)', T2='rgba(148,184,224,.55)';
function wall(x,y,w,d){ return bx(x,y,w,d,WALL_H,G1,G2,'glass'); }
function win(x,y,w,horiz=true){
  const c1='rgba(240,248,255,.82)', c2='rgba(205,228,252,.52)';
  if(horiz) return bx(x,y,w,2,60,c1,c2,'',36)+bx(x+w/2-1,y,2,2,60,c1,c2,'',36)+bx(x,y,w,2,2,c1,c2,'',64);
  return bx(x,y,2,w,60,c1,c2,'',36)+bx(x,y+w/2-1,2,2,60,c1,c2,'',36)+bx(x,y,2,w,2,c1,c2,'',64);
}
function bed(x,y,w,d){
  return bx(x,y,w,d,24,T1,T2)+bx(x+6,y+6,w-12,d-12,12,W1,W2,'',24)
    +bx(x+12,y+12,w/2-18,22,8,W1,W2,'',36)+bx(x+w/2+6,y+12,w/2-18,22,8,W1,W2,'',36)
    +bx(x-4,y-4,w+8,6,58,D1,D2);
}
function autoFurniture(){
  let s='';
  const byName=(kw)=>CFG.rooms.find(r=>r.name.includes(kw));
  const kitchen=byName('厨房'), dining=byName('餐厅'),
        bedA=CFG.rooms.find(r=>r.id==='r_bedA')||byName('次卧'),
        bath=byName('卫生间')||byName('卫浴'),
        bedB=CFG.rooms.find(r=>r.id==='r_bedB')||byName('主卧'),
        living=byName('客厅'), study=byName('书房'), balcony=byName('阳台');
  if(kitchen){ const r=kitchen,x=r.x+10,y=r.y+10;
    s+=bx(x,y,r.w-20,30,58,F1,F2)+bx(x,y,r.w-20,30,3,D1,D2,'',58);
    s+=bx(x,y,55,30,62,F1,F2)+bx(x,y,55,30,3,D1,D2,'',62);
    s+=bx(x+r.w-70,y+4,50,18,24,W1,W2,'',62); }
  if(dining){ const r=dining; s+=bx(r.x+r.w/2-45,r.y+r.h/2-33,90,66,36,'rgba(214,190,160,.92)','rgba(176,148,118,.72)');
    s+=bx(r.x+r.w/2-75,r.y+r.h/2-45,26,24,30,W1,W2)+bx(r.x+r.w/2+50,r.y+r.h/2-45,26,24,30,W1,W2);
    s+=bx(r.x+r.w/2-75,r.y+r.h/2+22,26,24,30,W1,W2)+bx(r.x+r.w/2+50,r.y+r.h/2+22,26,24,30,W1,W2); }
  if(bedA){ const r=bedA; s+=bed(r.x+r.w-130,r.y+50,110,Math.min(175,r.h-70)); s+=bx(r.x+r.w-45,r.y+58,28,28,36,W1,W2); }
  if(bedB){ const r=bedB; s+=bed(r.x+r.w-135,r.y+65,115,Math.min(185,r.h-90)); s+=bx(r.x+r.w-48,r.y+72,30,30,36,W1,W2); }
  if(bath){ const r=bath; s+=bx(r.x+10,r.y+13,58,52,92,'rgba(210,232,255,.20)','rgba(180,212,245,.10)','glass');
    s+=bx(r.x+90,r.y+17,44,30,46,W1,W2); s+=bx(r.x+100,r.y+93,34,40,38,W1,W2); }
  if(living){ const r=living,cx=r.x+r.w/2,cy=r.y+r.h/2;
    s+=bx(cx-100,cy-90,200,180,2,'rgba(255,255,255,.24)','rgba(255,255,255,.10)','',1);
    s+=bx(cx-95,cy+75,180,50,32,D1,D2)+bx(cx-95,cy+75,180,12,68,D1,D2);
    s+=bx(cx+75,cy-75,50,140,32,D1,D2)+bx(cx+118,cy-75,12,140,68,D1,D2);
    s+=bx(cx-30,cy-10,85,52,20,W1,W2);
    s+=bx(cx-70,r.y+10,140,28,36,D1,D2)+bx(cx-55,r.y+12,110,6,52,'rgba(90,110,140,.9)','rgba(58,74,100,.85)','',36); }
  if(study){ const r=study; s+=bx(r.x+60,r.y+r.h/2-30,120,44,46,T1,T2);
    s+=bx(r.x+100,r.y+r.h/2+25,44,42,40,F1,F2)+bx(r.x+100,r.y+r.h/2+25,44,9,72,F1,F2);
    s+=bx(r.x+15,r.y+r.h-95,140,28,84,F1,F2); }
  if(balcony){ const r=balcony; s+=bx(r.x+r.w/2-30,r.y+20,50,50,48,W1,W2); }
  return s;
}
/* 墙的唯一 key：两端点坐标排序组成；墙样式按此 key 存储 */
function wallKey(a,b){ return [a[0].toFixed(1)+','+a[1].toFixed(1), b[0].toFixed(1)+','+b[1].toFixed(1)].sort().join('|'); }
/* 稳定墙 ID：用「房间 id + 边序号」标识一面墙，拖动顶点坐标也不变。
   相邻房间共享同一条边时，取所有归属 (rid:vi) 排序拼接，保证两侧一致。 */
function segSid(refs){ return refs.map(x=>x.rid+':'+x.vi).sort().join('|'); }
/* 收集所有房间边，共享边去重（3D Home 模型：墙由房间边界生成，但可独立选中编辑） */
function collectWallSegs(cfg){
  const C=cfg||CFG, seen=new Map();
  C.rooms.forEach(r=>{
    const pts=r.pts; if(!pts||pts.length<2) return;
    for(let i=0;i<pts.length;i++){
      const a=pts[i], b=pts[(i+1)%pts.length], k=wallKey(a,b);
      if(!seen.has(k)) seen.set(k,{a,b,k,refs:[]});
      seen.get(k).refs.push({rid:r.id,vi:i});
    }
  });
  const arr=[...seen.values()];
  arr.forEach(s=>{ s.sid=segSid(s.refs); });
  return arr;
}
/* 样式读取：优先稳定 ID，兼容旧坐标 key */
function wallStyle(k,seg){
  const WS=CFG.wallStyles||{};
  return (seg&&WS[seg.sid])||WS[k]||null;
}
function setWallStyle(seg,patch){
  const WS=CFG.wallStyles=CFG.wallStyles||{};
  const st=WS[seg.sid]=WS[seg.sid]||WS[seg.k]||{};
  Object.assign(st,patch); WS[seg.k]=st; return st;
}
/* 拖动顶点后保持样式：稳定 sid 不变；旧坐标 key 按端点距离兜底迁移（阈值放宽到 300px） */
function migrateWallStyles(oldStyles){
  if(!oldStyles) return;
  const segs=collectWallSegs(), used=new Set();
  segs.forEach(s=>{ if(CFG.wallStyles[s.sid]) used.add(s.sid); });
  Object.keys(oldStyles||{}).forEach(ok=>{
    if(ok.indexOf(':')>=0){ if(!CFG.wallStyles[ok]) CFG.wallStyles[ok]=oldStyles[ok]; used.add(ok); return; }
    const parts=ok.split('|'); if(parts.length!==2||!parts[0].includes(',')) return;
    const [a,b]=parts.map(t=>t.split(',').map(Number));
    let best=null,bestD=300;
    segs.forEach(sg=>{
      if(used.has(sg.sid)) return;
      const d=Math.min(
        Math.hypot(a[0]-sg.a[0],a[1]-sg.a[1])+Math.hypot(b[0]-sg.b[0],b[1]-sg.b[1]),
        Math.hypot(a[0]-sg.b[0],a[1]-sg.b[1])+Math.hypot(b[0]-sg.a[0],b[1]-sg.a[1]));
      if(d<bestD){bestD=d;best=sg;}
    });
    if(best){ setWallStyle(best,oldStyles[ok]); used.add(best.sid); }
  });
}
/* 沿任意线段生成一面墙：可指定高度起点 z0 与沿墙区间 [from,to]，用于门窗开孔 */
function wallSeg(x1,y1,x2,y2,thick=6,h=WALL_H,c1=G1,c2=G2,solid=false,z0=0,from=0,to=null,segId=''){
  const dx=x2-x1, dy=y2-y1;
  const len=Math.hypot(dx,dy); if(len<1) return '';
  from=Math.max(0,Math.min(len,+from||0));
  to=to==null?len:Math.max(from,Math.min(len,+to||len));
  const segLen=to-from; if(segLen<1) return '';
  const ang=Math.atan2(dy,dx)*180/Math.PI;
  const sx=x1+dx*from/len, sy=y1+dy*from/len;
  // 只在整面墙的外端延长半个墙厚，覆盖墙角接缝；开孔边缘不延长
  const ex0=from<0.5?thick/2:0, ex1=to>len-0.5?thick/2:0;
  const total=segLen+ex0+ex1;
  // 洞口一侧的截面（墙厚 6px 的侧面）在斜视角下会露出一条竖线，贴着窗/门两侧像是多余的边框
  // from>0.5 说明左端是开孔边（不是墙端点），to<len-0.5 说明右端是开孔边
  const cut=(from>0.5?'open-l ':'')+(to<len-0.5?'open-r ':'')+((from>0.5||to<len-0.5)?'seg-cut ':'');
  return `<div class="wall-rot" data-seg="${segId}" data-z0="${z0}" data-from="${from.toFixed(1)}" data-to="${to.toFixed(1)}" style="position:absolute;left:${sx}px;top:${sy}px;width:${total}px;height:0px;transform-style:preserve-3d;transform-origin:0 0;transform:rotateZ(${ang.toFixed(2)}deg)">`
       + bx(-ex0,-thick/2,total,thick,h,c1,c2,(solid?'':'glass')+' '+cut,z0)
       + `</div>`;
}
/* 找出落在某面墙上的门窗开孔区间（水平位置 + 垂直高度）
   lintel=true：洞口上方补一段墙（现在段高按 z1-z0 计算，过梁不会再"冲出天花板"） */
function wallOpenings(e,wallH){
  const dx=e.b[0]-e.a[0], dy=e.b[1]-e.a[1], len=Math.hypot(dx,dy);
  if(len<10) return [];
  const wallAng=Math.atan2(dy,dx)*180/Math.PI;
  const holes=[];
  (CFG.windows||[]).forEach(w=>{
    const p=winPreset(w.type), W=+w.w||p.w, ang=+w.rot||0;
    const mx=w.x+Math.cos(ang*Math.PI/180)*W/2;
    const my=w.y+Math.sin(ang*Math.PI/180)*W/2;
    const t=((mx-e.a[0])*dx+(my-e.a[1])*dy)/(len*len);
    const along=t*len;
    const perp=Math.abs((mx-e.a[0])*dy-(my-e.a[1])*dx)/len;
    let diff=Math.abs(ang-wallAng); diff=Math.min(diff,Math.abs(180-diff));
    if(perp>12||along<0||along>len||diff>15) return;
    const s0=Math.max(0,along-W/2), s1=Math.min(len,along+W/2);
    if(s1-s0<4) return;
    const z0=Math.max(0,+w.z0||0);
    const z1=Math.min(wallH,z0+(+w.h||p.h));
    if(z1<=z0) return;
    holes.push({s0,s1,z0,z1,lintel:true});
  });
  holes.sort((a,b)=>a.s0-b.s0);
  // 重叠开孔合并，避免重复切割
  const merged=[];
  holes.forEach(o=>{
    const last=merged[merged.length-1];
    if(last&&o.s0<last.s1-1){ last.s1=Math.max(last.s1,o.s1); last.z0=Math.min(last.z0,o.z0); last.z1=Math.max(last.z1,o.z1); last.lintel=last.lintel||o.lintel; }
    else merged.push(Object.assign({},o));
  });
  return merged;
}
/* 生成所有墙：房间边界自动生成、共享边去重；门窗位置自动开孔 */
function buildWalls(){
  if(!CFG.showWalls) return '';
  let s='';
  collectWallSegs().forEach(e=>{
    const st=wallStyle(e.k,e)||{};
    const type=st.type||'glass';
    if(type==='none') return; // 开放式：不渲染墙
    const solid=type==='solid';
    const th=+st.d||6, h=+st.h||WALL_H;
    const c1=solid?'rgba(224,230,242,.94)':G1;
    const c2=solid?'rgba(178,190,212,.82)':G2;
    // 墙段：z0 为离地起点，z1 为顶面高度；段高取 z1-z0（原来直接用整墙高会把窗下墙画成通高）
    const push=(s0,s1,z0=0,z1=h)=>{
      if(z1-z0<1) return;
      s+=wallSeg(e.a[0],e.a[1],e.b[0],e.b[1],th,z1-z0,c1,c2,solid,z0,s0,s1,e.k);
    };
    const holes=wallOpenings(e,h);
    let cursor=0;
    holes.forEach(o=>{
      push(cursor,o.s0);
      if(o.z0>0) push(o.s0,o.s1,0,o.z0);       // 窗下墙（窗台）
      if(o.lintel&&o.z1<h-1) push(o.s0,o.s1,o.z1,h); // 窗顶以上的墙面（落地窗上方补墙）
      cursor=Math.max(cursor,o.s1);
    });
    push(cursor,Math.hypot(e.b[0]-e.a[0],e.b[1]-e.a[1]));
  });
  return s;
}
/* 铝塑门扇：白色型材四边框 + 整片透明玻璃 + 深色密封胶条 + 单只执手。
   造型按业主家的白色铝塑平开门：没有中横档、没有下裙板，玻璃几乎占满门扇，
   框内侧一圈黑色胶条，执手在自由边中部。空心结构（不画门板），
   所以透过玻璃能直接看到屋里的灯光和家具。
   ox：右合页时门扇往左画，所以整体横坐标平移。 */
function aluLeaf(ox,W,H,th,z,dc,fc,right){
  const lw=W-4, lh=H-4;
  const fw=Math.max(6,Math.round(lw*.085));               // 白色型材宽度：照片里约占门宽 8%
  const y0=-th/2, dep=th;
  const fr1=shadeHex(dc,.10), fr2=shadeHex(dc,-.14);      // 门扇型材（受光/背光）
  const gx=ox+fw, gz=z+fw, gw=lw-fw*2, gh=lh-fw*2;        // 洞口（型材内沿）
  const ring=2.2;                                          // 密封胶条可见宽度
  let s='';
  /* 白色型材四边框：正面比玻璃略凸，形成有厚度的门框 */
  s+=bx(ox,y0-.6,fw,dep+1.2,lh,fr1,fr2,'',z);                              // 左竖框
  s+=bx(ox+lw-fw,y0-.6,fw,dep+1.2,lh,fr1,fr2,'',z);                        // 右竖框
  s+=bx(ox+fw,y0-.6,lw-fw*2,dep+1.2,fw,fr1,fr2,'',z);                      // 下横框
  s+=bx(ox+fw,y0-.6,lw-fw*2,dep+1.2,fw,fr1,fr2,'',z+lh-fw);                // 上横框
  /* 黑胶条：沿玻璃四边压一圈细框（凸出玻璃一点点），任何角度看都是一道黑边 */
  const sy0=y0-.72, sd=dep+1.44;
  const sk1='rgba(46,51,58,.97)', sk2='rgba(28,32,38,.95)';
  s+=bx(gx,sy0,gw,sd,ring,sk1,sk2,'',gz);                                  // 下胶条
  s+=bx(gx,sy0,gw,sd,ring,sk1,sk2,'',gz+gh-ring);                          // 上胶条
  s+=bx(gx,sy0,ring,sd,gh-ring*2,sk1,sk2,'',gz+ring);                      // 左胶条
  s+=bx(gx+gw-ring,sy0,ring,sd,gh-ring*2,sk1,sk2,'',gz+ring);              // 右胶条
  /* 整片透明玻璃：嵌在胶条内圈，两面都带反光 */
  s+=bx(gx+ring,y0-.62,gw-ring*2,dep+1.24,gh-ring*2,
        'rgba(204,232,252,.56)','rgba(152,198,234,.42)','alu-glass',gz+ring);
  /* 执手：自由边中部一块底板 + 横向小执手；正反两面都有，门开着从哪个角度看都能认出来 */
  const hz=z+lh*.47, hh=Math.max(21,Math.round(lh*.15));
  const hpx=right?ox+0.8:ox+lw-6.2;
  const hlx=right?ox+2.0:ox+lw-15.6;
  s+=bx(hpx,y0-3.4,5.4,4.6,hh,'rgba(158,168,182,.99)','rgba(92,102,116,.98)','',hz);              // 底板（贴自由边型材）
  s+=bx(hlx,y0-3.4,9.4,3.0,2.6,'rgba(170,180,194,.99)','rgba(96,108,124,.99)','',hz+hh*.47);      // 执手（与底板同前平面，投影才不会错位）
  // 只画正面这一套：玻璃透明，背面板/杆会落在门扇另一侧，投影错位后像"浮"在玻璃里
  return s;
}
/* 门窗：玻璃与门套都用「单张竖直平面」，窗洞/门洞只留框、洞体透明。
   门型分三种：door 木门 / aludoor 铝塑门（都有门扇，可开合、可设合页），
   opening 只有门洞（垭口，无门扇）。 */
function buildWindows(){
  const th=6, yF=-th/2-1, yG=-th/2;   // yF 贴在墙前表面，yG 位于墙中面（略微错开避免共面闪烁）
  return (CFG.windows||[]).map(w=>{
    const p=winPreset(w.type), W=w.w||p.w, H=w.h||p.h, z=w.z0==null?p.z0:w.z0;
    let model='';
    if(w.type==='door'||w.type==='aludoor'||w.type==='opening'){
      const isDoor=w.type==='door'||w.type==='aludoor';
      const isAlu=w.type==='aludoor';
      const fc=/^#[0-9a-fA-F]{6}$/.test(w.doorFrameColor||'')?w.doorFrameColor:(isAlu?'#e6eaf0':'#787f8b');
      const f1=shadeHex(fc,.12), f2=shadeHex(fc,-.36);
      const jb=Math.max(5,Math.min(12,Math.round(W*.07))); // 门套宽
      // 只画左右门套 + 上槛，门洞本身不填任何板（原来那块深色板就是"黑洞"的来源）
      model=planeV(0,yF,jb,H,f1,z,'frame-p')
           +planeV(W-jb,yF,jb,H,f1,z,'frame-p')
           +planeV(0,yF,W,jb,f2,z+H-jb,'frame-p');
      if(isDoor){
        const ang=Math.min(120,Math.max(0,+w.openAngle||0));
        const rad=ang*Math.PI/180, right=w.hinge==='right';
        const dc=/^#[0-9a-fA-F]{6}$/.test(w.doorColor||'')?w.doorColor:(isAlu?'#f5f7fa':'#b28c62');
        const d1=shadeHex(dc,.12), d2=shadeHex(dc,-.22);
        const sx=right?W*2:W;                       // 弧线圆心（svg 坐标，viewBox 从 -W 开始）
        const endX=right?W*2-W*Math.cos(rad):W*Math.cos(rad);
        const endY=W*Math.sin(rad);
        const sweep=right?0:1;
        const leaf=isAlu
          ? aluLeaf(right?-(W-4):0,W,H,th,z+1,dc,fc,right)
          : bx(right?-(W-4):0,-th/2,W-4,th,H-4,d1,d2,'',z+1);
        model+=`<div class="door-leaf" style="left:${right?W:0}px;transform-origin:0 0;transform:rotateZ(${right?-ang:ang}deg)">`
             +leaf
             +`</div>`
             +`<svg class="door-arc-svg" viewBox="${-W} 0 ${W*2} ${W}" style="left:${-W}px;top:0;width:${W*2}px;height:${W}px;transform:translateZ(${z+2}px)">`
             +`<path d="M ${sx.toFixed(1)} 0 A ${W} ${W} 0 0 ${sweep} ${endX.toFixed(1)} ${endY.toFixed(1)}"/>`
             +`<line x1="${sx.toFixed(1)}" y1="0" x2="${endX.toFixed(1)}" y2="${endY.toFixed(1)}"/></svg>`;
      }
    }else{
      // 玻璃：一张竖直平面；窗框：四条窄面 + 中竖档，都是平面，不产生多余的顶/底横线
      const mw=4, fc='rgba(228,242,255,.96)';
      model=planeV(0,yG,W,H,'linear-gradient(180deg,rgba(150,210,250,.40),rgba(96,166,220,.20) 55%,rgba(150,210,250,.34))',z,'glass-p')
           +planeV(0,yF,mw,H,fc,z,'frame-p')
           +planeV(W-mw,yF,mw,H,fc,z,'frame-p')
           +planeV(0,yF,W,mw,fc,z,'frame-p')
           +planeV(0,yF,W,mw,fc,z+H-mw,'frame-p')
           +planeV(W/2-mw/2,yF,mw,H,'rgba(214,234,252,.9)',z,'frame-p');
    }
    return `<div class="wall-rot" style="position:absolute;left:${w.x}px;top:${w.y}px;width:${W+th}px;height:0;transform-style:preserve-3d;transform-origin:0 0;transform:rotateZ(${w.rot||0}deg)">${model}</div>`;
  }).join('');
}
function buildFurniture(){
  let s='';
  // 底层自动家具已移除：只渲染用户自己添加的家具（复合立体模型）
  (CFG.furn||[]).forEach(f=>{
    const z=furnBaseOf(f);
    const model=buildFurnModel(z>0?Object.assign({},f,{_onBase:true}):f);
    if(f.rot||z) s+=`<div class="furn-rot" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.d}px;transform-origin:center center;transform:translateZ(${z}px) rotateZ(${f.rot||0}deg)">${model}</div>`;
    else s+=`<div class="furn-at" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.d}px">${model}</div>`;
  });
  return s;
}
/* 地面材质：木地板/地砖/纯色，颜色按房间独立 */
function floorDefs(prefix='fl'){
  return (CFG.rooms||[]).map(r=>{
    const f=r.floor||'wood', c=r.floorColor||(f==='tile'?'#cdd6de':'#b7936b');
    if(f==='tile') return `<pattern id="${prefix}-${r.id}" width="30" height="30" patternUnits="userSpaceOnUse"><rect width="30" height="30" fill="${c}"/><path d="M0 0 H30 V30 H0 Z" stroke="rgba(0,0,0,.3)" stroke-width="1.2" fill="none"/><path d="M15 0 V30 M0 15 H30" stroke="rgba(255,255,255,.16)" stroke-width=".6" fill="none"/></pattern>`;
    if(f==='wood') return `<pattern id="${prefix}-${r.id}" width="26" height="10" patternUnits="userSpaceOnUse"><rect width="26" height="10" fill="${c}"/><path d="M0 2 H26 M0 7 H26" stroke="rgba(0,0,0,.2)" stroke-width="1"/><path d="M6 0 V10 M19 0 V10" stroke="rgba(255,255,255,.22)" stroke-width=".6"/></pattern>`;
    return '';
  }).join('');
}
function floorFill(r,prefix='fl'){
  const f=r.floor||'wood', c=r.floorColor||(f==='tile'?'#cdd6de':'#b7936b');
  return f==='solid'?c:`url(#${prefix}-${r.id})`;
}
/* 房间地面染色：优先用房内已开灯的吸顶灯颜色，其次用房间绑定灯光的色温色 */
function roomLightTint(r){
  const devs=(CFG.devices||[]).filter(d=>d.type==='ceiling' && devState(d).on && r.pts && pointInPoly(d.x,d.y,r.pts));
  if(devs.length){
    const c=devs[0].lampColor;
    return {on:true,color:/^#[0-9a-fA-F]{6}$/.test(c||'')?c:'#ffffff'};
  }
  const ls=lightState(r);
  if(ls.bound&&ls.on) return {on:true,color:tempToColor(r.temp)};
  return {on:false,color:'#ffffff'};
}
function renderStatic(){
  // 房间地板：木纹/瓷砖纹理 + 灯光叠加染色层（开灯整片染成灯光色，亮度压低）
  const defs=`<defs>${floorDefs()}</defs>`;
  const shapes=CFG.rooms.filter(r=>r.pts&&r.pts.length>=3).map(r=>{
    const pts=r.pts.map(p=>`${(+p[0]).toFixed(1)},${(+p[1]).toFixed(1)}`).join(' ');
    const tint=roomLightTint(r), on=tint.on, lcol=tint.color;
    const tex=floorFill(r);
    // 底层纹理恒定；上层灯光染色：颜色跟随灯光，开灯淡染、关灯透明
    let s=`<polygon points="${pts}" style="fill:${tex};stroke:rgba(30,20,12,.5);stroke-width:2.5"></polygon>`;
    s+=`<polygon class="room-floor ${on?'lit':''}" data-room="${r.id}" points="${pts}" style="--fc:${hexA(lcol,.55)};fill:${on?hexA(lcol,.26):'transparent'};stroke:${on?hexA(lcol,.55):'transparent'}"></polygon>`;
    return s;
  }).join('');
  const floors=`<svg class="room-shape" viewBox="0 0 1000 880">${defs}${shapes}</svg>`;
  // 房间标签定位到多边形中心；房间本身不再自带灯具，只有在该房间放置「吸顶灯」设备才会显示灯具
  const rooms=CFG.rooms.map(r=>{
    const c=r.pts&&r.pts.length?polyCenter(r.pts):{x:r.x+r.w/2,y:r.y+r.h/2};
    const ls=lightState(r);
    return `<div class="room-zone" style="left:0;top:0;width:0;height:0"><div class="floor-label ${ls.on?'lit':''}" id="lab-${r.id}" style="left:${c.x-14}px;top:${c.y-8}px"><i class="rm-dot"></i><b>${esc(r.name)}</b><small></small></div></div>`;
  }).join('');
  // 导入的户型图：成品视图不显示（仅编辑模式作参考）
  $('plan').innerHTML=floors+rooms+buildWalls()+buildWindows()+buildFurniture()+buildAC()+buildDeviceLamps()+buildHeaters()+buildHoodDevices()
    +'<div id="markersWrap" class="mk-layer">'+renderMarkers()+'</div>';
  paintBadges();
  bbInvalidate();                 // 3D 内容重建过：billboard 元素缓存作废
  $('houseTitle').firstChild.textContent=CFG.title+' ';  renderLabels();
}
/* 挂机的朝向：长边贴最近的墙、出风口朝房间里
   返回 rotateZ 角度，使盒子局部 +Y 面（出风口那一面）指向房内 */
function acFacingAng(d){
  const ra=parseFloat(d.rot);
  if(isFinite(ra)) return ra;
  let best=null;
  (CFG.rooms||[]).forEach(r=>{
    if(!r||!r.pts||!inRect(d,r)) return;
    const p=r.pts;
    for(let i=0;i<p.length;i++){
      const a=p[i], b=p[(i+1)%p.length];
      const ax=+a[0], ay=+a[1], bx2=+b[0], by2=+b[1];
      const vx=bx2-ax, vy=by2-ay, L2=vx*vx+vy*vy||1;
      let t=((d.x-ax)*vx+(d.y-ay)*vy)/L2; t=Math.max(0,Math.min(1,t));
      const px=ax+vx*t, py=ay+vy*t;
      const dist=Math.hypot(d.x-px,d.y-py);
      const L=Math.sqrt(L2);
      if(!best||dist<best.dist) best={dist,px,py,nx:-vy/L,ny:vx/L};
    }
  });
  if(!best) return 0;
  // 房间重心在法线的哪一侧：那一侧才是室内，出风口要朝它
  let sign=1;
  const room=CFG.rooms.find(r=>r.pts&&inRect(d,r));
  if(room&&room.pts.length){
    let sx=0,sy=0; room.pts.forEach(p=>{sx+=+p[0];sy+=+p[1];});
    sx/=room.pts.length; sy/=room.pts.length;
    sign=((sx-best.px)*best.nx+(sy-best.py)*best.ny)>=0?1:-1;
  }
  // 局部 +Y 经 rotateZ(a) 映射到 (-sin a, cos a)，令它等于 sign*法线
  return Math.round(Math.atan2(-sign*best.nx, sign*best.ny)*180/Math.PI);
}
/* 空调室内机：真 3D 盒子（宽 × 深 × 高，六个面都有明暗），长边贴墙、出风口朝房内，
   随房子一起旋转（不是 billboard）。运行时出风口泛冷光、导风板张开、下方送风。 */
function buildAC(){
  return (CFG.devices||[]).filter(d=>(d.type==='climate'||(d.entity||'').startsWith('climate.'))&&!isBathHeater(d)&&!isCeilAC(d)).map(d=>{
    const st=devState(d), on=st.on;
    const room=CFG.rooms.find(r=>inRect(d,r));
    const rid=room?room.id:'';
    const w=Math.min(180,Math.max(56,+d.acW||90));        // 机身宽
    const dep=Math.min(44,Math.max(14,+d.acD||22));       // 进深（挂机一般 20cm 出头）
    const h=Math.min(60,Math.max(16,+d.acH||30));         // 机身厚
    const z=Math.max(90,WALL_H-h-6);                      // 底边离地：贴着天花装
    const rot=acFacingAng(d);
    return `<div class="ac3d ${on?'on':''}${st.air?' blow':''}" data-dev="${d.id}" data-room-id="${rid}"
      style="left:${d.x}px;top:${d.y}px;--acw:${w}px;--acd:${dep}px;--ach:${h}px;--acrot:${rot}deg;--acz:${z}px;--hz:${z}px"
      title="${esc(d.name)} · ${esc(st.label)} · 点击打开控制">
      <div class="ac-unit">
        ${bx(0,0,w,dep,h,'#fbfdff','#dbe4ef','ac-shell',0)}
        <div class="ac-front"><i class="ac-vent"></i><i class="ac-flap"></i><i class="ac-led"></i></div>
      </div>
      <div class="ac-air"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    </div>`;
  }).join('');
}
/* 浴霸：吸顶式 30×60 铝面板 —— 左侧照明面板 + 中部按键/指示灯 + 右侧竖栅格出风口
   整块板挂在 y=2m 天花下（略低于顶），并随房屋一起转动（--hrot 为板面朝向） */
function buildHeaters(){
  // 同一位置只画一块板（历史配置里可能既有 climate 浴霸又有新增的 heater 浴霸，重叠会看成两个图标）
  const drawn=[];
  return (CFG.devices||[]).filter(d=>isBathHeater(d)||isCeilAC(d)).filter(d=>{
    const x=+d.x||0,y=+d.y||0;
    if(drawn.some(p=>Math.abs(p.x-x)<18&&Math.abs(p.y-y)<18)) return false;
    drawn.push({x,y}); return true;
  }).map(d=>{
    const st=devState(d), on=st.on;
    const cac=isCeilAC(d);
    const w=Math.min(320,Math.max(24,+d.lampW||(cac?110:60)));
    const dd=Math.min(320,Math.max(20,+d.lampD||(cac?30:30)));
    const room=CFG.rooms.find(r=>inRect(d,r));
    const ra=parseFloat(d.rot);
    const rot=isFinite(ra)?ra:(room&&room.pts?longestWallAngle(room.pts):0);
    const col=/^#[0-9a-fA-F]{6}$/.test(d.lampColor||'')?d.lampColor:(cac?'#9fd8ff':'#fff2d8');
    const body=/^#[0-9a-fA-F]{6}$/.test(d.lampBodyColor||'')?d.lampBodyColor:(cac?'#f4f7fc':'#e8ebef');
    const slats=Math.max(4,Math.min(14,Math.round(dd/4.4)));
    const bars=Math.max(3,Math.min(12,Math.round(w/12)));
    const keys=cac?'':'<i></i>'.repeat(6);
    const nm=d.name||(cac?'中央空调':'浴霸');
    const th=Math.max(6,Math.min(14,Math.round(cac?11:8)));   // 板厚：看得见侧面才算立体
    return `<div class="heater3d ${cac?'cac':''} ${on?'on':''}${st.lit?' lit':''}${st.air?' blow':''}" data-dev="${d.id}" style="left:${d.x}px;top:${d.y}px;--hw:${w}px;--hd:${dd}px;--hrot:${rot}deg;--hz:${WALL_H-th-2}px;--hvt:${th}px;--hslat:${slats};--hbars:${bars};--hcol:${col};--hbody:${body};--hair:${airTint(d)}" title="${esc(nm)} · ${esc(st.label)} · 点击打开控制">
      <div class="hv-plan">
        ${bx(0,0,w,dd,th,'#f8fbfe','#c9d4e3','hv-slab',0)}
        <div class="hv-face">
          <div class="hv-body"></div>
          <div class="hv-panel"></div>
          <div class="hv-keys">${keys}</div>
          <div class="hv-grill"></div>
          <i class="hv-dot"></i>
        </div>
      </div>
      ${cac?'':'<div class="hv-pool"></div>'}<div class="hv-air">${'<i></i>'.repeat(5)}</div>
    </div>`;
  }).join('');
}
/* 吸油烟机（设备）：顶吸式，机身底面吊在 z0（默认 150），烟管通到天花，
   和浴霸/中央空调一样随房屋一起转动（--hrot），有开关状态点。
   依附到烹饪区：拖动/改 x,y 就换位置，宽度/深度/挂高都能在属性面板里改。 */
function hoodModel(w,d,h){
  const wingH=Math.max(6,h*.14);                     // 两侧机翼厚
  const capH=Math.max(9,h*.28);                      // 中间电机罩总高
  const ductW=w*.16, ductD=d*.30;
  const steel='rgba(96,104,118,.99)', steel2='rgba(66,74,88,.97)';
  const chrome='rgba(176,185,198,.98)';
  const dark='rgba(44,51,62,.98)', dark2='rgba(28,34,42,.96)';
  let s='';
  s+=bx(0,d*.13,w,d*.82,wingH,dark,dark2);                                          // 机翼
  s+=bx(w*.02,d*.60,w*.96,d*.30,Math.max(.7,wingH*.14),'rgba(72,80,94,.99)','rgba(50,57,70,.97)','',wingH+0.12);
  s+=bx(w*.34,d*.22,w*.32,d*.56,capH*.55,steel,steel2);                              // 电机罩（阶梯两层）
  s+=bx(w*.38,d*.28,w*.24,d*.44,capH*.45,steel,steel2,'',capH*.55);
  s+=bx(w*.09,d*.86,w*.46,1.6,Math.max(1.4,capH*.14),'rgba(232,238,246,.98)','rgba(168,178,192,.94)','hd-bar',capH*.40);
  s+=bx(w*.06,d*.84,w*.05,d*.05,Math.max(1.2,capH*.1),'rgba(236,226,186,.96)','rgba(190,178,132,.92)','hd-lamp',capH*.36);
  s+=bx(w*.89,d*.84,w*.05,d*.05,Math.max(1.2,capH*.1),'rgba(236,226,186,.96)','rgba(190,178,132,.92)','hd-lamp',capH*.36);
  s+=bx((w-ductW)/2,d*.35,ductW,ductD,Math.max(7,h-capH),'rgba(150,158,172,.98)','rgba(112,120,134,.96)','',capH);
  s+=bx((w-ductW)/2-1,d*.35-1,ductW+2,ductD+2,1.6,chrome,steel2,'',h-1.6);          // 烟管顶帽
  return s;
}
function buildHoodDevices(){
  return (CFG.devices||[]).filter(d=>d.type==='hood').map(d=>{
    const st=devState(d), on=st.on;
    const w=Math.min(200,Math.max(30,+d.lampW||72));
    const dd=Math.min(120,Math.max(24,+d.lampD||44));
    const z=Math.min(WALL_H-30,Math.max(60,+d.z0||150));
    const h=Math.min(82,Math.max(28,WALL_H-z));       // 机身 + 烟管总高：烟管正好顶到天花
    const room=CFG.rooms.find(r=>inRect(d,r));
    const ra=parseFloat(d.rot);
    const rot=isFinite(ra)?ra:(room&&room.pts?longestWallAngle(room.pts):0);
    return `<div class="hood3d ${on?'on':''}${st.air?' blow':''}" data-dev="${d.id}" style="left:${d.x}px;top:${d.y}px;--hw:${w}px;--hd:${dd}px;--hz:${z}px;--hh:${h}px;--hrot:${rot}deg" title="${esc(d.name||'吸油烟机')} · ${esc(st.label)} · 点击打开控制">
      <div class="hd-plan">${hoodModel(w,dd,h)}<i class="hd-dot"></i></div>
    </div>`;
  }).join('');
}
/* 吸顶灯：立体灯罩 + 发光灯泡 + 向下的光锥 + 地面光斑。位置在房间中心上方 */
function lamp3D(r,c,on){
  const t=r.lampType||'ceiling';
  let col=tempToColor(r.temp); const H=WALL_H;
  const M1='#39414e', M2='#1b212b'; // 深色金属灯体
  let model='', L;
  if(t==='pendant'){
    // 吊灯：顶座 + 吊杆 + 发光球
    L=Math.round(H*0.72);
    model=bx(-9,-9,18,18,4,M1,M2,'lampBody',H-4)
         +bx(-2,-2,4,4,Math.max(6,H-L-4),M1,M2,'lampBody',L)
         +`<div class="lg-globe" style="--z:${L-17}px"></div>`;
  }else if(t==='spots'){
    // 射灯组：吊杆 + 横杆 + 三个锥形灯头
    L=H-16;
    model=bx(-2,-2,4,4,16,M1,M2,'lampBody',L)
         +bx(-50,-3,100,6,6,M1,M2,'lampBody',L-6)
         +`<div class="lg-spots" style="--z:${L-14}px"><i></i><i></i><i></i></div>`;
  }else if(t==='floor'){
    // 落地灯：圆盘底座 + 立杆 + 锥形灯罩
    L=135;
    model=bx(-14,-14,28,28,3,M1,M2,'lampBody',0)
         +bx(-2,-2,4,4,L-3,M1,M2,'lampBody',3)
         +`<div class="lg-shade" style="--z:${L-30}px"></div>`;
  }else if(t==='table'){
    // 台灯：底座 + 短杆 + 小锥形罩
    L=50;
    model=bx(-11,-11,22,22,3,M1,M2,'lampBody',0)
         +bx(-2,-2,4,4,L-3,M1,M2,'lampBody',3)
         +`<div class="lg-shade sm" style="--z:${L-20}px"></div>`;
  }else if(t==='strip'){
    // 灯带：长条灯槽 + 发光面
    L=Math.round(H*0.45);
    model=bx(-60,-5,120,10,5,M1,M2,'lampBody',L)
         +`<div class="lg-strip-glow" style="--z:${L+5}px"></div>`;
  }else{
    // 吸顶灯（极简款④）：没有灯体外壳，只有一块发光面，靠自身光晕立形
    // 宽 W / 深 D 独立可调（圆形时取 W）；只有灯光颜色，没有灯体颜色
    L=H-12;
    col=/^#[0-9a-fA-F]{6}$/.test(r.lampColor||'')?r.lampColor:'#ffffff';
    const shape=r.lampShape==='round'?'round':(r.lampShape==='square'?'square':'rect');
    const w=Math.min(200,Math.max(20,+r.lampW||+r.lampSize||52));
    const d=shape==='rect'?Math.min(200,Math.max(20,+r.lampD||w)):w;
    const radius=shape==='round'?'50%':'8px';
    model=`<div class="lg-disc-glow bare" style="--z:${H-6}px;--gsw:${w}px;--gsd:${d}px;--glbr:${radius}"><i class="lg-dot"></i></div>`;
  }
  return `<div class="lamp3d lt-${t} ${on?'on':''}${t==='ceiling'?' lg-bare':''}" style="left:${c.x}px;top:${c.y}px;--L:${L}px;--lcol:${col};--lsz:${(r.lampType||'ceiling')==='ceiling'?Math.max(+r.lampW||52,+r.lampD||52):52}px" data-light="${r.id}" title="${on?'点击关灯':'点击开灯'}">
    <div class="lg-pool"></div><div class="lg-beam"></div><div class="lg-beam b2"></div>
    ${model}
  </div>`;
}
/* 设备型吸顶灯：复用房间灯具几何，但挂在设备坐标上并可点击开关 */
function deviceCeilingLamp(d){
  const on=devState(d).on;
  const html=lamp3D({id:d.id,lampType:'ceiling',lampW:d.lampW,lampD:d.lampD,lampSize:d.lampW,lampShape:d.lampShape,lampColor:d.lampColor,lampBodyColor:d.lampBodyColor,temp:3000},{x:d.x,y:d.y},on);
  return html.replace(`data-light="${d.id}"`,`data-dev="${d.id}"`)
             .replace(`title="${on?'点击关灯':'点击开灯'}"`,`title="${esc(d.name||'吸顶灯')} · ${on?'点击关灯':'点击开灯'}"`);
}
function buildDeviceLamps(){
  return (CFG.devices||[]).filter(d=>d.type==='ceiling').map(deviceCeilingLamp).join('');
}
function hexA(hex,a){
  const h=(hex||'#7cc4ff').replace('#','');
  const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h.slice(0,6),16);
  return `rgba(${(n>>16)&255},${(n>>8)&255},${n&255},${a})`;
}
/* 调亮/调暗一个十六进制颜色：amt>0 提亮，amt<0 压暗 */
function shadeHex(hex,amt){
  const h=(hex||'#888888').replace('#','');
  const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h.slice(0,6),16);
  const f=v=>Math.max(0,Math.min(255,Math.round(amt>=0?v+(255-v)*amt:v*(1+amt))));
  return '#'+[f((n>>16)&255),f((n>>8)&255),f(n&255)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function renderMarkers(){
  // 成品视图：若某灯设备的实体已被某房间绑定为灯光，则不再画地面灯图标（与3D吸顶灯重复）
  const boundLights=new Set((CFG.rooms||[]).map(r=>r.light).filter(Boolean));
  return CFG.devices.filter(d=>{
    if(d.type==='ceiling') return false; // 设备型吸顶灯已在 3D 场景中渲染，不再画地面图标
    if(isBathHeater(d)) return false;    // 浴霸（含 climate 浴霸）是吸顶板，已在 3D 场景里渲染
    if(isCeilAC(d)) return false;        // 中央空调同样是吸顶板，不再画地面图钉
    if(d.type==='hood') return false;    // 吸油烟机是吊装立体机，已在 3D 场景里渲染
    if(d.type==='climate') return false; // 挂机是墙上的立体盒子，本身就是可点设备，不再叠一张图钉
    const isLight=d.type==='light'||(d.entity||'').startsWith('light.');
    return !(isLight && d.entity && boundLights.has(d.entity));
  }).map(d=>{
    const st=devState(d);
    const pic=!!DEV_IMG[d.icon];
    return `<div class="marker ${st.on?'on':''} ${selectedId===d.id?'sel':''}" data-dev="${d.id}" style="left:${d.x}px;top:${d.y}px;--mz:118px;--dc:${catColor(d.cat)}">
      <i class="stem"></i><span class="pin${pic?' has-img':''}">${devIcon(d.icon)}<span class="tip">${esc(d.name)} · ${esc(st.label)}</span></span>
    </div>`;
  }).join('');
}
function renderBadges3D(){
  return (CFG.badges||[]).map(b=>{
    const v=badgeVal(b);
    const has=typeof b.bx==='number'&&typeof b.by==='number';
    const pos=has?` style="left:${(b.bx*100).toFixed(2)}%;top:${(b.by*100).toFixed(2)}%"`:'';
    return `<div class="badge-pin${has?' placed':''}" data-id="${b.id}" title="${esc(b.name)}"${pos}>
      <div class="badge-card ${v.on?'on':''}">${ico(b.icon)}<span class="btx">${esc(b.name)}</span><span class="bval">${esc(v.text)}</span></div>
    </div>`;
  }).join('');
}
function renderLabels(){
  CFG.rooms.forEach(r=>{
    const el=$('lab-'+r.id); if(!el) return;
    const info=roomInfo(r), ls=lightState(r);
    el.querySelector('.rm-dot').className='rm-dot '+(info.active?'':'idle');
    el.querySelector('small').textContent=(info.temp?info.temp+' · ':'')+(info.total?info.active+'/'+info.total:'');
    el.classList.toggle('lit',ls.on);
    const btn=el.querySelector('.room-light-btn');
    if(btn){ btn.classList.toggle('on',ls.on); btn.title=ls.on?'关灯':'开灯'; }
  });
}
function renderPlan(){ renderStatic(); applyView(); }

/* ---------- 抽屉 / 设备控制 ---------- */
function renderDevList(){
  $('devList').innerHTML=CFG.devices.map(d=>{
    const st=devState(d);
    const room=CFG.rooms.find(r=>inRect(d,r))?.name||'';
    const canMini=d.type!=='curtain'&&d.type!=='sensor';
    return `<div class="dev-row ${st.on?'on':''} ${selectedId===d.id?'sel':''}" data-dev="${d.id}">
      <div class="di${DEV_IMG[d.icon]?' has-img':''}" style="--dc:${catColor(d.cat)}">${devIcon(d.icon)}</div><div class="dn">${esc(d.name)}</div><div class="dr">${esc(room)}</div>
      ${canMini?`<button class="mini ${st.on?'on':''}" data-mini="${d.id}" title="快速开关"></button>`:''}
    </div>`;
  }).join('');
  $('devCount').textContent=CFG.devices.length+' 个';
}
function renderScenes(){
  $('sceneList').innerHTML=(CFG.scenes||[]).map((s,i)=>`<button class="scene-btn" data-scene="${i}" style="border-color:${s.color||'#7cc4ff'}55">${esc(s.name)}</button>`).join('');
}
function renderDetail(){
  const d=CFG.devices.find(x=>x.id===selectedId);
  if(!d){ $('detail').classList.remove('show'); return; }
  const st=devState(d);
  $('detailIco').innerHTML=devIcon(d.icon);
  $('detailIco').classList.toggle('has-img',!!DEV_IMG[d.icon]);
  $('detailIco').style.setProperty('--dc',catColor(d.cat));
  $('detailName').textContent=d.name;
  $('detailSub').textContent=d.entity||'未绑定实体';
  $('detailState').innerHTML='当前状态：<b>'+esc(st.label)+'</b>';
  let ctrl='';
  if(d.type==='curtain'){
    ctrl=`<button class="ctrl primary" data-act="cover" data-svc="open_cover" data-id="${d.id}">${ico('sun')} 打开</button>
      <button class="ctrl" data-act="cover" data-svc="stop_cover" data-id="${d.id}">${ico('pause')} 停止</button>
      <button class="ctrl" data-act="cover" data-svc="close_cover" data-id="${d.id}">${ico('moon')} 关闭</button>`;
  }else if(d.type==='sensor'){
    ctrl=`<div style="font-size:12px;color:rgba(230,242,255,.75)">只读传感器，当前值：<b>${esc(st.label)}</b></div>`;
  }else{
    const caps=heatCaps(d);
    const lon=caps&&caps.light?isOn(val(caps.light)):false;
    ctrl=`<button class="ctrl primary" data-act="toggle" data-id="${d.id}">${ico('power')} ${st.on?'关闭':'开启'}</button>`;
    if(caps&&caps.light) ctrl+=`<button class="ctrl ${lon?'on':''}" data-act="light" data-entity="${caps.light}" data-on="${lon?0:1}" data-id="${d.id}">${ico('light')} ${lon?'关灯':'开灯'}</button>`;
    if(d.type==='media') ctrl+=`<button class="ctrl" data-act="media" data-svc="media_play_pause" data-id="${d.id}">${ico(val(d.entity)==='playing'?'pause':'play')} 播放/暂停</button>
      <button class="ctrl" data-act="media" data-svc="volume_up" data-id="${d.id}">+ 音量</button>`;
    if(caps&&caps.presets.length){
      const cur=caps.preset||'';
      ctrl+=`<div class="hc-sec"><div class="lbl">运行模式</div><div class="row">`+
        caps.presets.map(p=>`<button class="ctrl ${p===cur?'on':''}" data-act="preset" data-opt="${esc(p)}" data-id="${d.id}">${esc(p)}</button>`).join('')+
        `</div></div>`;
    }
    if(caps&&isFinite(caps.min)&&isFinite(caps.max)&&caps.max>caps.min){
      ctrl+=`<div class="hc-sec"><div class="lbl">目标温度 ${caps.target!=null?caps.target+'°C':'--'} · 当前 ${caps.current!=null?caps.current+'°C':'--'} · 范围 ${caps.min}–${caps.max}°C</div><div class="row">`
        +`<button class="ctrl" data-act="temp" data-step="-1" data-id="${d.id}">− ${caps.step}°C</button>`
        +`<button class="ctrl" data-act="temp" data-step="1" data-id="${d.id}">+ ${caps.step}°C</button></div></div>`;
    }else if(d.type==='climate') ctrl+=`<button class="ctrl" data-act="temp" data-step="-1" data-id="${d.id}">− 温度</button><button class="ctrl" data-act="temp" data-step="1" data-id="${d.id}">+ 温度</button>`;
    if(d.type==='purifier'&&d.extra){
      const opts=attr(d.extra,'options')||[],cur=val(d.extra);
      if(opts.length) ctrl+=opts.map(o=>`<button class="ctrl ${o===cur?'primary':''}" data-act="mode" data-id="${d.id}" data-opt="${esc(o)}">${esc(o)}</button>`).join('');
    }
  }
  $('detailCtrl').innerHTML=ctrl;
  $('detail').classList.add('show');
  badgePutBack();                          // 面板会把右下角让出来：原来停在那里的徽章往外挪一挪
  setTimeout(badgePutBack,340);            // 面板是滑入的，等位移动画结束再按最终位置校正一次
}
let selectedId=null;
function selectDevice(id){ selectedId=id; renderPlan(); renderDevList(); renderDetail(); }

/* ---------- HUD ---------- */
function updateHud(){
  const temps=[];
  Object.values(states).forEach(s=>{ if(s.entity_id.startsWith('sensor.')&&/temperature/.test(s.entity_id)){ const n=parseFloat(s.state); if(!isNaN(n)&&n>-30&&n<60) temps.push(n); } });
  const envId=CFG.rooms.find(r=>r.env)?.env;
  const t=parseFloat(val(envId));
  const main=!isNaN(t)?t:(temps.length?temps[0]:null);
  if(main!=null) $('homeTemp').textContent=Math.round(main)+'°';
  $('tempRange').textContent=temps.length?Math.min(...temps).toFixed(1)+'–'+Math.max(...temps).toFixed(1)+'°':(main!=null?main.toFixed(1)+'°':'--');
  let hum=null;
  Object.values(states).forEach(s=>{ if(s.entity_id.startsWith('sensor.')&&/humidity/.test(s.entity_id)){ const n=parseFloat(s.state); if(!isNaN(n)&&hum==null) hum=n; } });
  $('humidity').textContent=hum!=null?Math.round(hum)+'%':'--';
  const w=Object.values(states).find(s=>s.entity_id.startsWith('weather.'));
  if(w) $('weatherText').textContent=w.state;
  const occ=Object.values(states).filter(s=>s.entity_id.startsWith('binary_sensor.')&&/occupancy|presence|motion/.test(s.entity_id)&&s.state==='on').length;
  $('peopleCount').textContent=occ+' 个感应';
}

/* ---------- 视角 ---------- */
let rx=62, rz=-42, zoom=1, baseScale=1;
/* 视角更新分两档，拖动是否跟手全靠这个区分：
   quick=true —— 拖动/捏合中每帧走这里，只写三个角度变量，一次 DOM 尺寸都不读。
     以前这里还顺手算了 stageTop()（内含 hud.getBoundingClientRect）和 applyEditScale()
     （内含 clientHeight + getComputedStyle），而它们都发生在样式刚被写脏之后，
     浏览器只能立刻同步重排整篇文档；触摸屏 pointermove 又能到 120Hz，于是每帧重排两三次，
     手感就发涩。舞台尺寸在拖动过程中根本不会变，没必要重算。
   quick=false —— 布局真的变了才走（初始化、窗口尺寸变化、进出编辑态、手势结束收尾）。
   另外角度变量挂在 #plan 上而不是 documentElement：--rx/--rz 被 marker 图钉、浴霸、
   中央空调、房间标签等几十个元素引用，挂在根节点等于每帧让整棵树（含顶栏、底部导航、
   徽章层）的样式全部失效重算；收窄到 plan 子树后只重算真正用到的那些元素。 */
/* ---------- billboard 反向补偿 ----------
   图钉卡片、房间标签、送风幕要始终正对镜头，所以各自抵消场景的 rotateX/rotateZ。
   两条硬要求：
   ① 拖动中必须每帧更新。早先只在松手时写一次，图钉会"跟着房子躺下、松手才摆正"，
      手指在动、图标不动，看起来就是卡。
   ② 每帧的代价要小。角度写在 #plan 的 --irx/--irz 上会被 400 多个后代继承，
      每帧整棵子树重算样式（实测 12ms/帧）；改成写自定义属性到每个元素上也不行——
      实测 34 个元素 9ms/帧。最后走「直接写各元素自己的 transform」：
      只有这 20 来个元素重算，且不牵扯继承。
   悬停气泡已挪进 .pin 内部，跟着图钉一起摆正，不再单独占一个每帧要写的元素。 */
let bbEls=null, bbKey='';
const BB_SEL='.pin,.floor-label,.hv-air,.ac-air';
function bbInvalidate(){ bbEls=null; bbKey=''; }
/* 缓存每个元素的「抬升」前缀：图钉抬 --mz、房间标签抬 6px、送风幕抬到灯板下沿。
   只在重建时读一次 getComputedStyle，拖动中一次都不读。 */
function bbCollect(){
  const plan=$('plan'); bbEls=[];
  if(!plan) return;
  const list=plan.querySelectorAll(BB_SEL);
  for(let i=0;i<list.length;i++){
    const el=list[i]; let base;
    if(el.classList.contains('floor-label')) base='translateZ(6px) ';
    else if(el.classList.contains('hv-air'))
      base='translateZ('+((parseFloat(getComputedStyle(el).getPropertyValue('--hz'))||191)-6)+'px) ';
    else if(el.classList.contains('ac-air'))
      base='translateZ('+((parseFloat(getComputedStyle(el).getPropertyValue('--acz'))||167)-4)+'px) ';
    else base='translateZ('+((getComputedStyle(el).getPropertyValue('--mz')||'').trim()||'150px')+') ';
    bbEls.push({el:el,base:base});
  }
}
function bbSet(vx,vz){
  if(!bbEls) bbCollect();
  if(!bbEls.length) return;
  const key=vx+'|'+vz;
  if(key===bbKey) return;                    // 量化后没变：这一帧整个跳过
  bbKey=key;
  const rot='rotateZ('+vz+') rotateX('+vx+')';
  for(let i=0;i<bbEls.length;i++){
    const b=bbEls[i];
    b.el.style.transform=b.base+rot;
  }
}
/* 一次性视角切换（重置视角、切平面/立体）前调用：清掉内联 transform，
   让它们退回 CSS 里引用 --irx/--irz 的写法，跟着 .plan 的过渡一起平滑摆正 */
function bbClear(){
  if(!bbEls) bbCollect();
  for(let i=0;i<bbEls.length;i++) bbEls[i].el.style.removeProperty('transform');
  bbKey='';
}
/* 角度量化到 1.2°：慢速拖动时相邻两帧常常只差零点几度，量化后这一帧就不用碰 DOM。
   1.2° 在 40px 的卡片上位移不到半个像素，看不出来。 */
function bbQ(v){ return (Math.round(v/1.2)*1.2).toFixed(1); }

function applyView(quick){
  const plan=$('plan'); if(!plan) return;
  /* 视角只写 #plan 自己的内联 transform。
     原来写的是 --rx/--rz 两个自定义属性，而自定义属性会被后代继承，
     每次改动都要把整棵子树（400 多个元素）的样式重新算一遍：
     实测 60 步旋转触发 13.3 万次样式重算、占用 283ms，比绘制还贵。
     transform 不参与继承，改它不会牵连后代。 */
  const flat=document.body.classList.contains('flat');
  plan.style.transform = flat
    ? `rotateX(0deg) rotateZ(0deg) scale(${zoom.toFixed(3)})`
    : `rotateX(${rx.toFixed(1)}deg) rotateZ(${rz.toFixed(1)}deg) scale(${zoom.toFixed(3)})`;
  /* 反向补偿：拖动中每帧写一次，图钉才跟手（平面模式没有旋转，不用补偿）。
     非拖动时不写内联（只写 #plan 上的 --irx/--irz），这样「重置视角」清掉内联后
     它们还能跟着 .plan 的过渡平滑摆正。 */
  if(quick){
    if(!flat) bbSet(bbQ(-rx)+'deg',bbQ(-rz)+'deg');
    return;
  }
  plan.style.setProperty('--irx',rx.toFixed(1)+'deg');
  plan.style.setProperty('--irz',rz.toFixed(1)+'deg');
  const pc=$('planCenter'); if(pc) pc.style.top=stageTop()+'px';
  applyEditScale();
}
/* 拖动期间关掉 .plan 的 transform 过渡，视角才能严格跟着手指走；
   同时给 body 挂 orbiting，把覆盖层的毛玻璃换成实色（backdrop-filter 每帧重采样太贵） */
function setPlanAnim(on){
  const plan=$('plan'); if(!plan) return;
  plan.classList.toggle('no-anim',!on);
  document.body.classList.toggle('orbiting',!on);
}
/* 手势收尾：走一次全量（补上舞台测量与编辑缩放）。
   注意这里故意不做 rAF 排队——写样式本身不会立即绘制，浏览器会在帧边界自行合并同一帧内的
   多次写入；再用 rAF 推迟一次反而多出一帧延迟，手指会感觉"黏"。流畅的关键是
   quick 档里不读 DOM，而不是把应用推迟。 */
function applyViewNow(){
  applyView(false);
}
/* 舞台布局：顶部让出徽章条/HUD，底部让出 dock，剩下的高度决定图形缩放；
   plan-center 的位置也按同样算法落点，保证图形上沿永远在顶部信息条下面 */
const STAGE_BOTTOM=120, SHAPE_H=870;   // SHAPE_H：默认俯视角下 1000×880 平面的实际投影高
/* 顶部安全线 = 顶部信息条（HUD 里含徽章）的下沿；徽章换行变高时自动往下让 */
function stageTopSafe(){
  const s=$('scene');
  const base=Math.min(206,Math.max(176,Math.round(s.clientHeight*.24)));
  const hud=document.querySelector('header.hud');
  let bottom=0;
  if(hud && !document.body.classList.contains('editing')){
    const r=hud.getBoundingClientRect();
    if(r.height>0) bottom=r.bottom;
  }
  return Math.round(Math.min(s.clientHeight*.46,Math.max(base,bottom+12)));
}
function stageBottomY(){
  const s=$('scene');
  return Math.max(stageTopSafe()+240,s.clientHeight-STAGE_BOTTOM);
}
let stageDy=78;      // 透视下图形视觉中心比 plan-center 高的补偿量，calcBase() 会实测校正
function stageTop(){
  const mid=(stageTopSafe()+stageBottomY())/2;
  return Math.round(document.body.classList.contains('flat')?mid+8:mid+stageDy);
}
/* 实测户型内容（含立起来的墙、吸顶灯）的屏幕上下沿 */
function measureShape(){
  const plan=$('plan'); if(!plan) return null;
  let t=1e9,b=-1e9;
  plan.querySelectorAll('*').forEach(e=>{
    const r=e.getBoundingClientRect();
    if(r.width<=0||r.height<=0) return;
    const cs=getComputedStyle(e);
    if(cs.display==='none'||cs.visibility==='hidden') return;
    if(r.top<t) t=r.top;
    if(r.bottom>b) b=r.bottom;
  });
  return b>t?{t,b}:null;
}
function calcBase(){
  const s=$('scene');
  const top=stageTopSafe(), bottom=stageBottomY(), avail=bottom-top;
  const kw=(s.clientWidth-140)/1000;
  let k=Math.max(.24,Math.min(1,kw,avail/SHAPE_H));
  stageDy=78;
  const pl=$('plan'); if(pl) pl.classList.add('nofx');   // 量之前关掉 .55s 过渡，否则量到中间帧
  baseScale=k; zoom=k; applyView();
  // 透视会让立起来的墙体比平面框高出不少，用实测值把缩放和落点各校正一次
  for(let i=0;i<6;i++){
    const box=measureShape(); if(!box) break;
    const h=box.b-box.t;
    if(h>avail+2 && baseScale>.24){
      k=Math.max(.24,baseScale*avail/h); baseScale=k; zoom=k; applyView(); continue;
    }
    const d=top-box.t;
    if(Math.abs(d)>1.5){ stageDy+=d; applyView(); continue; }
    break;
  }
  if(pl){ pl.getBoundingClientRect(); pl.classList.remove('nofx'); }
}
$('resetBtn').addEventListener('click',()=>{ rx=62;rz=-42;zoom=baseScale;document.body.classList.remove('flat');$('viewBtn').classList.remove('active');applyView();toast('视角已重置'); });
/* 编辑画布缩放：按钮 + 滚轮 + 双击标签回适应窗口 */
$('editZoomCtl').addEventListener('click',e=>{
  const b=e.target.closest('[data-ez]'); if(!b) return;
  const op=b.dataset.ez;
  if(op==='in') zoomEditBy(1.2);
  else if(op==='out') zoomEditBy(1/1.2);
  else setEditZoom(1);
});
$('ezVal').addEventListener('click',()=>setEditZoom(1));
$('editWrap').addEventListener('wheel',e=>{
  if(!document.body.classList.contains('editing')) return;
  e.preventDefault();
  zoomEditBy(e.deltaY<0?1.1:1/1.1);
},{passive:false});
$('viewBtn').addEventListener('click',()=>{ const flat=document.body.classList.toggle('flat');$('viewBtn').classList.toggle('active',flat);if(flat){rx=0;rz=0;}else{rx=62;rz=-42;}bbClear();applyView(); });
$('refreshBtn').addEventListener('click',()=>{ $('refreshBtn').classList.add('spin'); refresh().finally(()=>$('refreshBtn').classList.remove('spin')); });
$('backBtn').addEventListener('click',()=>{ location.href='index.html?_t='+Date.now(); });
$('menuBtn').addEventListener('click',()=>$('drawer').classList.add('open'));
$('closeDrawer').addEventListener('click',()=>$('drawer').classList.remove('open'));
function closeDetail(){ if(selectedId==null) return; selectedId=null; renderPlan(); renderDevList(); renderDetail(); }
$('closeDetail').addEventListener('click',closeDetail);

/* 点空白处关闭设备面板：只认“没点中任何器件/控件 + 没拖动视角”的那一下
   - 拖动旋转场景、拖动徽章/吸顶灯：位移 > 6px，不算点击，面板留着
   - 点设备/图钉/房间灯/按钮/抽屉/面板自身：各自有处理，不在这里关
   - 只做关闭、不拦事件，避免影响原有交互 */
let blankDx=0,blankDy=0;
window.addEventListener('pointerdown',e=>{ blankDx=e.clientX; blankDy=e.clientY; },true);
/* 顶栏/底栏/工具条/抽屉是“外壳”，它们很多区域 pointer-events:none，点下去 target 会漏成场景；
   这些地方按坐标排除，避免点一下顶栏就把面板关掉 */
function inChrome(x,y){
  return ['header.hud','#dock','#editbar','#drawer','#detail'].map(s=>document.querySelector(s)).some(el=>{
    if(!el) return false;
    const cs=getComputedStyle(el);
    if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity===0) return false;
    const b=el.getBoundingClientRect();
    return b.width>0 && x>=b.left && x<=b.right && y>=b.top && y<=b.bottom;
  });
}
window.addEventListener('click',e=>{
  if(selectedId==null) return;
  if(document.body.classList.contains('editing')) return;
  if(!$('detail').classList.contains('show')) return;
  if(Math.hypot(e.clientX-blankDx,e.clientY-blankDy)>6) return;   // 拖动过：不当成点空白
  if(inChrome(e.clientX,e.clientY)) return;                        // 点在外壳 UI 上
  if(raisedPick(e)) return;                                        // 抬升后落到平面外的器件也算点中设备
  if(e.target.closest('#detail,.marker,.lamp3d,.heater3d,.hood3d,.ac3d,.room-lamp,.badge-pin,button,a,input,select,textarea,.drawer,.dock,.editbar,.toast,.hud,header')) return;
  closeDetail();
});
$('micBtn').addEventListener('click',()=>toast('语音控制未接入'));

/* 手势统一走 Pointer Events：触摸屏不会补发 mousemove，老写法在手机上既转不动也拖不动。
   单指/左键 = 旋转视角；双指捏合 = 缩放（替代只有桌面的 wheel）。 */
let dragging=false,sx=0,sy=0,srx=0,srz=0;
let dragPid=null;                     // 正在旋转的那根手指/鼠标
const pinchPts=new Map();             // 场景上按住的指针位置（用于捏合）
let pinchD0=0,pinchZ0=0;
const scene=$('scene');
scene.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse' && e.button!==0) return;
  pinchPts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pinchPts.size===2){                                  // 第二根手指落下 → 改判为捏合缩放
    const [a,b]=[...pinchPts.values()];
    pinchD0=Math.hypot(a.x-b.x,a.y-b.y); pinchZ0=zoom;
    dragging=false; dragPid=null; scene.classList.remove('dragging');
    setPlanAnim(false);
    return;
  }
  if(pinchPts.size>2) return;
  if(document.body.classList.contains('editing')) return;
  if(e.target.closest('.marker,.badge-pin,button,.room-lamp,.lamp3d,.heater3d,.hood3d')) return;
  dragging=true;dragPid=e.pointerId;sx=e.clientX;sy=e.clientY;srx=rx;srz=rz;
  setPlanAnim(false);                    // 关过渡：视角要严格跟手，不能追缓动
  scene.classList.add('dragging');$('hint').classList.add('hide');
  try{ scene.setPointerCapture(e.pointerId); }catch(_){}
});
window.addEventListener('pointermove',e=>{
  if(pinchPts.has(e.pointerId)) pinchPts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pinchPts.size>=2){                                   // 捏合：按两指间距比例缩放
    if(!pinchD0) return;
    const [a,b]=[...pinchPts.values()];
    const d=Math.hypot(a.x-b.x,a.y-b.y);
    if(d>0){ zoom=Math.max(baseScale*.5,Math.min(1.8,pinchZ0*(d/pinchD0))); applyView(true); }
    return;
  }
  if(!dragging||e.pointerId!==dragPid) return;
  if(e.cancelable) e.preventDefault();
  rz=srz-(e.clientX-sx)*.28; rx=Math.max(18,Math.min(74,srx-(e.clientY-sy)*.22)); applyView(true);
});
function endSceneGesture(e){
  if(e) pinchPts.delete(e.pointerId);
  if(pinchPts.size<2) pinchD0=0;
  if(dragging && (!e || e.pointerId===dragPid)){ dragging=false; dragPid=null; scene.classList.remove('dragging'); }
  if(!dragging && pinchPts.size<2){      // 手势全部结束：恢复过渡，并把补偿角度一次性摆正
    setPlanAnim(true);
    applyViewNow();
    flushLive();
  }
}
window.addEventListener('pointerup',endSceneGesture);
window.addEventListener('pointercancel',endSceneGesture);
/* 拖动中途切走（来电、切 App、锁屏）时可能收不到 pointerup，兜一下：
   否则 .no-anim 会一直挂着，图钉也停在倾斜状态 */
window.addEventListener('blur',()=>{
  if(dragging||pinchPts.size){
    dragging=false; dragPid=null; pinchPts.clear(); pinchD0=0;
    scene.classList.remove('dragging');
    setPlanAnim(true); applyViewNow();
  }
});
let wheelT=0;
scene.addEventListener('wheel',e=>{
  if(document.body.classList.contains('editing'))return;
  e.preventDefault();
  zoom=Math.max(baseScale*.5,Math.min(1.8,zoom+(e.deltaY<0?baseScale*.07:-baseScale*.07)));
  setPlanAnim(false);
  clearTimeout(wheelT);
  wheelT=setTimeout(()=>{ setPlanAnim(true); applyViewNow(); },200);   // 滚轮停下再摆正
  applyView(true);
},{passive:false});
window.addEventListener('resize',()=>{calcBase();syncEditTop();applyEditScale();badgePutBack();});

/* 徽章自由摆放：按住卡片拖到任意位置，松手把位置存成屏幕百分比（bx/by）；
   没移动就是单击 → 进编辑并打开「徽章属性」 */

/* 徽章可放范围：整页（左右 12px、上下 10px），
   只避开真正会挡住它的东西——3D 视图躲底部导航；编辑态躲开顶部工具条。
   设备面板只占右下角，不在这里整行抬高（否则左边/中间的徽章也会跟着往上跳），
   由 badgePutBack 按「是否真的压在面板上」逐个处理。 */
function badgeBand(lr){
  lr = lr || ($('badgeLayer')||document.body).getBoundingClientRect();
  const H=lr.height, W=lr.width;
  const editing=document.body.classList.contains('editing');
  let top=lr.top+10, bottom=lr.top+H-14;
  if(editing){
    const bar=$('editbar');
    // 用 offsetTop/offsetHeight 量：工具条是从屏幕上方滑下来的，刚进编辑时
    // getBoundingClientRect 还在负坐标，会把「可放范围」错算成从页面顶部开始
    if(bar){
      const barBottom=bar.offsetTop+bar.offsetHeight;
      if(barBottom>0) top=Math.max(top,barBottom+8);
    }
  }else{
    const dock=document.getElementById('dock');
    if(dock && getComputedStyle(dock).display!=='none'){
      const r=dock.getBoundingClientRect();
      if(r.height>0 && r.top>lr.top+H*.5) bottom=Math.min(bottom,r.top-10);
    }
  }
  return {l:lr.left+12,t:top,r:lr.left+W-12,b:Math.max(top+40,bottom)};
}
/* 把落到“看不见的地方”的徽章挪回可放范围；挪完会压住别人的，就退回顶部默认一行。
   （换分辨率、被底栏/设备面板挡住、坐标被写坏时都能自动救回来） */
function badgePutBack(){
  const bl=$('badgeLayer'); if(!bl||bdrag) return false;
  const lr=bl.getBoundingClientRect();
  if(!lr.width||!lr.height) return false;
  const band=badgeBand(lr);
  // 设备面板是右下角一块，只有在水平方向真的压到它时才需要往上让
  const detail=document.getElementById('detail');
  const dr=(detail&&detail.classList.contains('show'))?detail.getBoundingClientRect():null;
  // 顶栏右侧是刷新/编辑/切换等按钮，徽章盖上去会把按钮挡掉（z-index 更高），
  // 落到这块上就往下让到按钮下面
  const hudR=(!document.body.classList.contains('editing'))?document.querySelector('.hud-right'):null;
  const hr=hudR?hudR.getBoundingClientRect():null;
  const kept=[], reset=[];
  let changed=false;
  bl.querySelectorAll('.badge-pin').forEach(pin=>{
    const r=pin.getBoundingClientRect();
    if(!r.width||!r.height) return;
    const hitPanel=!!dr&&r.right>dr.left-6&&r.left<dr.right+6;
    const bLimit=hitPanel?Math.min(band.b,dr.top-8):band.b;
    const hitHud=!!hr&&hr.width>0&&r.right>hr.left-6&&r.left<hr.right+6&&r.top<hr.bottom+6&&r.bottom>hr.top-6;
    const tLimit=hitHud?Math.max(band.t,hr.bottom+8):band.t;
    const inside=r.left>=band.l-4&&r.right<=band.r+4&&r.top>=tLimit-4&&r.bottom<=bLimit+4;
    if(inside){ kept.push(r); return; }                       // 在范围内：不动
    const w=r.width,h=r.height;
    const cx=Math.max(band.l+w/2,Math.min(band.r-w/2,r.left+w/2));
    const cy=Math.max(tLimit+h/2,Math.min(bLimit-h/2,r.top+h/2));
    const nr={left:cx-w/2,right:cx+w/2,top:cy-h/2,bottom:cy+h/2};
    const clash=kept.some(k=>{
      const ow=Math.min(k.right,nr.right)-Math.max(k.left,nr.left);
      const oh=Math.min(k.bottom,nr.bottom)-Math.max(k.top,nr.top);
      const kArea=(k.right-k.left)*(k.bottom-k.top);
      return ow>0&&oh>0&&(ow*oh)>Math.min(w*h,kArea)*.4;
    });
    if(clash){ reset.push(pin.dataset.id); changed=true; return; }  // 挪过来会压住别人：回默认一行
    pin.style.left=((cx-lr.left)/lr.width*100).toFixed(2)+'%';
    pin.style.top=((cy-lr.top)/lr.height*100).toFixed(2)+'%';
    const b=(CFG.badges||[]).find(x=>x.id===pin.dataset.id);
    if(b){ b.bx=(cx-lr.left)/lr.width; b.by=(cy-lr.top)/lr.height; if(document.body.classList.contains('editing')) b._clamp=1; }
    kept.push(nr); changed=true;
  });
  if(reset.length){
    (CFG.badges||[]).forEach(b=>{ if(reset.includes(b.id)){ delete b.bx; delete b.by; } });
  }
  if(changed) saveConfig(true);
  return changed;
}

let bdrag=null, badgeMoved=false, badgeEditSnap=null;
$('badgeLayer').addEventListener('pointerdown',e=>{
  const pin=e.target.closest('.badge-pin'); if(!pin) return;
  if(e.button&&e.button!==0) return;
  // 编辑态也允许拖动：拖到工具条以下、页面任意位置；不移动就当作单击打开属性
  const lr=$('badgeLayer').getBoundingClientRect(), r=pin.getBoundingClientRect();
  bdrag={pin,lr,sx:e.clientX,sy:e.clientY,cx:r.left+r.width/2,cy:r.top+r.height/2,hw:r.width/2,hh:r.height/2,moved:false};
  badgeMoved=false;
  try{ pin.setPointerCapture(e.pointerId); }catch(_){}
  e.preventDefault();
});
window.addEventListener('pointermove',e=>{
  if(!bdrag) return;
  const dx=e.clientX-bdrag.sx, dy=e.clientY-bdrag.sy;
  if(!bdrag.moved && Math.hypot(dx,dy)<4) return;
  const {pin,lr,hw,hh}=bdrag;
  if(!bdrag.moved){
    bdrag.moved=true;
    // 可放范围在整个拖动过程中不变，开拖时量一次就够。
    // 原来每帧都调 badgeBand()，里面要读底部导航的 getBoundingClientRect + getComputedStyle，
    // 等于每帧强制同步布局一次。
    bdrag.band=badgeBand(bdrag.lr);
    // 开拖的一瞬间把「默认一行」里其它徽章就地钉住，避免它们重新居中跳一下
    $('badgeLayer').querySelectorAll('.badge-pin:not(.placed)').forEach(el=>{
      const r=el.getBoundingClientRect();
      el.classList.add('placed');
      el.style.left=((r.left+r.width/2-lr.left)/lr.width*100).toFixed(2)+'%';
      el.style.top=((r.top+r.height/2-lr.top)/lr.height*100).toFixed(2)+'%';
    });
  }
  pin.classList.add('dragging');
  const band=bdrag.band;
  const x=Math.max(band.l+bdrag.hw,Math.min(band.r-bdrag.hw,bdrag.cx+dx));
  const y=Math.max(band.t+bdrag.hh,Math.min(band.b-bdrag.hh,bdrag.cy+dy));
  pin.style.left=((x-bdrag.lr.left)/bdrag.lr.width*100).toFixed(2)+'%';
  pin.style.top=((y-bdrag.lr.top)/bdrag.lr.height*100).toFixed(2)+'%';
});
function endBadgeDrag(){
  if(!bdrag) return;
  const pin=bdrag.pin, moved=bdrag.moved; bdrag=null;
  pin.classList.remove('dragging');
  flushLive();
  const b=(CFG.badges||[]).find(x=>x.id===pin.dataset.id);
  if(!b) return;
  if(!moved){                                  // 没拖动 = 单击：进编辑并打开「徽章属性」
    if(!document.body.classList.contains('editing')) enterEdit();
    openProp('badge',b.id);
    return;
  }
  badgeMoved=true;
  // 把整层里已经落位的徽章（含被就地钉住的）都写回数据
  const bl=$('badgeLayer');
  (CFG.badges||[]).forEach(b2=>{
    const el=bl.querySelector(`.badge-pin[data-id="${b2.id}"]`);
    if(!el||!el.classList.contains('placed')) return;
    const x=parseFloat(el.style.left), y=parseFloat(el.style.top);
    if(!isFinite(x)||!isFinite(y)) return;
    b2.bx=Math.max(0,Math.min(1,x/100));
    b2.by=Math.max(0,Math.min(1,y/100));
    if(b2.id===b.id) delete b2._clamp;        // 用户亲手拖过：退出编辑时不要还原
  });
  saveConfig(true);
  paintBadges();                 // 按数据重绘一遍（顺便清掉 dragging 类）
  if(document.body.classList.contains('editing')) syncEditTop();
  toast((b.name||'徽章')+' 位置已保存（'+Math.round(b.bx*100)+'% / '+Math.round(b.by*100)+'%）');
}
window.addEventListener('pointerup',endBadgeDrag);
window.addEventListener('pointercancel',endBadgeDrag);

/* 3D 视图中直接拖动吸顶灯改位置：小位移仍视为点击开关，超过 4px 才进入拖动（鼠标/手指通用） */
let lampDragId=null,lampDsx=0,lampDsy=0,lampStart={x:0,y:0},lampMoved=false,suppressLampClick=0,lampPid=null;
let lampEl=null;                    // 按下时抓住元素引用：拖动中不再每帧 querySelector
$('plan').addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse' && e.button!==0) return;
  if(document.body.classList.contains('editing'))return;
  const rp=raisedPick(e);
  if(rp && !(rp.classList.contains('lamp3d')||rp.classList.contains('heater3d')||rp.classList.contains('hood3d'))){
    e.stopPropagation(); return;              // 图钉/其它：别让地面把这下手势当成转场景
  }
  const ll=(rp && rp.dataset.dev ? rp : null) || e.target.closest('.lamp3d[data-dev],.heater3d[data-dev],.hood3d[data-dev]');
  if(!ll){ if(rp) e.stopPropagation(); return; }   // 命中但不可拖（房间灯）：也别让地面把这手当成转场景
  const d=CFG.devices.find(x=>x.id===ll.dataset.dev);
  if(!d){ e.stopPropagation(); return; }   // 房间灯（data-light）不可拖：但别让地面把这下手势当成转场景
  lampDragId=d.id; lampDsx=e.clientX; lampDsy=e.clientY; lampStart={x:d.x,y:d.y}; lampMoved=false; lampPid=e.pointerId;
  lampEl=ll;
  e.stopPropagation();
});
window.addEventListener('pointermove',e=>{
  if(!lampDragId)return;
  if(lampPid!=null && e.pointerId!==lampPid) return;
  const d=CFG.devices.find(x=>x.id===lampDragId); if(!d)return;
  if(!lampMoved && Math.hypot(e.clientX-lampDsx,e.clientY-lampDsy)<4) return;
  lampMoved=true;
  if(e.cancelable) e.preventDefault();
  const z=zoom||1, cr=Math.max(.25,Math.cos(rx*Math.PI/180)), ar=rz*Math.PI/180;
  const A=(e.clientX-lampDsx)/z, B=(e.clientY-lampDsy)/(z*cr);
  const lx=A*Math.cos(ar)+B*Math.sin(ar);
  const ly=-A*Math.sin(ar)+B*Math.cos(ar);
  d.x=Math.round(Math.max(0,Math.min(1000,lampStart.x+lx)));
  d.y=Math.round(Math.max(0,Math.min(880,lampStart.y+ly)));
  if(lampEl){ lampEl.style.left=d.x+'px'; lampEl.style.top=d.y+'px'; }
});
function endLampDrag(){
  if(lampDragId){
    if(lampMoved){ suppressLampClick=Date.now()+300; saveConfig(true); }
    lampDragId=null; lampPid=null; lampEl=null;
  }
  flushLive();
}
window.addEventListener('pointerup',endLampDrag);
window.addEventListener('pointercancel',endLampDrag);

/* ---------- 3D 视图交互 ---------- */
/* 悬停：抬升元素按自算命中加 .hot（CSS 里与 :hover 同款），避免只亮半截。
   只认鼠标——触摸没有悬停，合成出来的 mousemove 会把高亮一直留在某个器件上。 */
$('plan').addEventListener('pointermove',e=>{
  if(e.pointerType!=='mouse'){ setHot(null); return; }
  if(document.body.classList.contains('editing') || lampDragId || dragging){ setHot(null); return; }
  setHot(raisedPick(e));
});
$('plan').addEventListener('pointerleave',()=>setHot(null));
$('plan').addEventListener('mouseleave',()=>setHot(null));

$('plan').addEventListener('click',async e=>{
  const pickEl=raisedPick(e);                                   // 抬头顶元素：命中框自己算，别让压平结果决定
  const dl=(pickEl && pickEl.dataset.dev && !pickEl.classList.contains('marker') ? pickEl : null)
        || e.target.closest('.lamp3d[data-dev],.heater3d[data-dev],.hood3d[data-dev]');
  if(dl){
    if(Date.now()<suppressLampClick){ e.stopPropagation(); return; } // 刚拖动过，不触发开关
    if(!pickEl && !tapInside(e,visiblePart(dl))){ e.stopPropagation(); return; }  // 抬升后的面以外：视为点空
    const d=CFG.devices.find(x=>x.id===dl.dataset.dev);
    if(d){
      // 浴霸/温控：点板面直接打开控制面板（面板里才有模式、温度、灯；只发开关等于只用了一半服务）
      if(heatCaps(d)) selectDevice(d.id);
      else await toggleDev(d);
    }
    e.stopPropagation(); return;
  }
  const lb=(pickEl && !pickEl.classList.contains('marker') ? pickEl : null)
        || e.target.closest('.room-light-btn,.room-lamp,.lamp3d,.heater3d');
  if(lb){
    if(!pickEl && (lb.classList.contains('lamp3d')||lb.classList.contains('heater3d')||lb.classList.contains('hood3d'))){
      if(!tapInside(e,visiblePart(lb))){ e.stopPropagation(); return; }
    }
    const r=CFG.rooms.find(x=>x.id===lb.dataset.light);
    if(r){
      const ids=roomLights(r);                    // 房间绑定的灯 + 房间内灯光设备
      if(ids.length){
        const turnOn=!lightState(r).on;           // 统一按当前状态决定开/关
        const rs=await Promise.all(ids.map(id=>callService(id.split('.')[0],turnOn?'turn_on':'turn_off',id)));
        if(rs.some(Boolean)) setTimeout(refresh,450);
      }else{
        toast('该房间未绑定灯光实体：编辑模式下选中房间，在右侧「房间灯光实体」里选择');
      }
    }
    e.stopPropagation(); return;
  }
  const m=(pickEl && pickEl.classList.contains('marker') ? pickEl : null) || e.target.closest('.marker');
  if(m){
    if(!pickEl && !tapInside(e,m.querySelector('.pin'),4)){ e.stopPropagation(); return; } // 只认那张卡片
    const d=CFG.devices.find(x=>x.id===m.dataset.dev);
    if(d&&(d.type==='light'||(d.entity||'').startsWith('light.'))){ await toggleDev(d); e.stopPropagation(); return; }
    selectDevice(m.dataset.dev);
  }
});
$('devList').addEventListener('click',async e=>{
  const mini=e.target.closest('[data-mini]');
  if(mini){ e.stopPropagation(); const d=CFG.devices.find(x=>x.id===mini.dataset.mini); await toggleDev(d); return; }
  const row=e.target.closest('.dev-row'); if(row) selectDevice(row.dataset.dev);
});
$('detailCtrl').addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]'); if(!b)return;
  const d=CFG.devices.find(x=>x.id===b.dataset.id); if(!d)return;
  b.classList.add('busy');
  if(b.dataset.act==='toggle') await toggleDev(d);
  else if(b.dataset.act==='cover') await callService('cover',b.dataset.svc,d.entity);
  else if(b.dataset.act==='media') await callService('media_player',b.dataset.svc,d.entity);
  else if(b.dataset.act==='temp'){
    const caps=heatCaps(d)||{};
    const min=isFinite(caps.min)?caps.min:16, max=isFinite(caps.max)?caps.max:32;
    const step=isFinite(caps.step)&&caps.step>0?caps.step:1;
    const cur=parseFloat(attr(d.entity,'temperature'));
    const base=isFinite(cur)?cur:(min+max)/2;
    const next=Math.max(min,Math.min(max,base+parseInt(b.dataset.step)*step));
    await callService('climate','set_temperature',d.entity,{temperature:next});
  }
  else if(b.dataset.act==='preset'){
    const p=b.dataset.opt;
    let ok=false;
    if(val(d.entity)==='off'||val(d.entity)==='关闭'){
      const modes=attr(d.entity,'hvac_modes'); const list=Array.isArray(modes)?modes:[];
      await callService('climate','set_hvac_mode',d.entity,{hvac_mode:list.find(m=>m!=='off')||'auto'},true);
    }
    ok=await callService('climate','set_preset_mode',d.entity,{preset_mode:p},true);
    if(!ok) ok=await callService('climate','turn_on',d.entity,{preset_mode:p},true);
    toast(ok?'已切到「'+p+'」':'该设备不支持模式「'+p+'」');
  }
  else if(b.dataset.act==='light'){
    const on=b.dataset.on==='1';
    if(await callService('light',on?'turn_on':'turn_off',b.dataset.entity)) toast(on?'浴霸灯已开':'浴霸灯已关');
  }
  else if(b.dataset.act==='mode') await callService('select','select_option',d.extra,{option:b.dataset.opt});
  setTimeout(refresh,600);
});
async function toggleDev(d){
  if(!d||!d.entity){ toast('这台设备还没绑定 HA 实体'); return; }
  const st=devState(d); let domain=d.entity.split('.')[0],svc=st.on?'turn_off':'turn_on',ok=false;
  if(d.type==='curtain'){domain='cover';svc=st.on?'close_cover':'open_cover'; ok=await callService(domain,svc,d.entity);}
  else if(domain==='climate'){
    // 浴霸/温控多为 climate 实体，很多集成只认 set_hvac_mode，直接 turn_on/turn_off 会 400「操作失败」
    const modes=attr(d.entity,'hvac_modes'); const list=Array.isArray(modes)?modes:[];
    const onMode=list.find(m=>m!=='off')||'heat';
    ok=await callService('climate','set_hvac_mode',d.entity,{hvac_mode:st.on?'off':onMode},true);
    if(!ok) ok=await callService('climate',st.on?'turn_off':'turn_on',d.entity);
  }
  else ok=await callService(domain,svc,d.entity);
  if(ok){toast('已'+(st.on?'关闭':'开启')+' '+d.name);setTimeout(refresh,500);}
}
$('sceneList').addEventListener('click',async e=>{
  const b=e.target.closest('[data-scene]'); if(!b)return;
  const s=CFG.scenes[+b.dataset.scene]; b.classList.add('busy');
  const rs=await Promise.all((s.actions||[]).map(a=>apiFetch(`/api/services/${a.domain}/${a.service}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entity_id:a.entity_id,...(a.data||{})})}).then(r=>r.ok).catch(()=>false)));
  b.classList.remove('busy');toast(rs.length&&rs.every(Boolean)?'已执行「'+s.name+'」':'场景执行失败');setTimeout(refresh,700);
});
$('dock').addEventListener('click',e=>{
  const b=e.target.closest('[data-cat]'); if(!b)return;
  document.querySelectorAll('#dock button').forEach(x=>x.classList.remove('active'));
  b.classList.add('active');
  const cat=b.dataset.cat;
  CFG.devices.forEach(d=>{ const m=document.querySelector(`.marker[data-dev="${d.id}"]`); if(m) m.classList.toggle('hidden',cat!=='all'&&d.cat!==cat); });
});

/* ================= 编辑器 ================= */
let editing=false, selEdit=null, selVtx=-1, addVtxMode=false;
function syncModeBtns(){
  if($('btnSnap')) $('btnSnap').classList.toggle('active',CFG.snap!==false);
  if($('btnDims')) $('btnDims').classList.toggle('active',CFG.showDims!==false);
  if($('btnLabels')) $('btnLabels').classList.toggle('active',CFG.showLabels!==false);
}
function enterEdit(){
  editing=true; document.body.classList.add('editing');
  $('detail').classList.remove('show'); $('drawer').classList.remove('open');
  // 记一下原来的自由位置：编辑态工具条会占住顶部，停在页头的徽章先被挪下来；
  // 退出编辑时若用户没动过它，就还回原位（动过的保留新位置）
  badgeEditSnap={};
  (CFG.badges||[]).forEach(b=>{ if(typeof b.bx==='number'&&typeof b.by==='number') badgeEditSnap[b.id]={bx:b.bx,by:b.by}; });
  syncModeBtns(); renderEditCanvas(); syncEditTop(); applyEditScale();
  badgePutBack();                 // 停在工具条范围内的徽章挪到工具条下面，免得被压住点不到
  toast('编辑模式：点墙/房间/家具改属性；拖黄色顶点改户型；关“吸附”可自由定位');
}
function exitEdit(){
  editing=false; document.body.classList.remove('editing');
  if(badgeEditSnap){
    (CFG.badges||[]).forEach(b=>{
      const s=badgeEditSnap[b.id];
      if(s&&b._clamp){ b.bx=s.bx; b.by=s.by; }   // 只是被工具条临时挤下来的：回到原位
      delete b._clamp;
    });
    badgeEditSnap=null;
  }
  setAddVtxMode(false); selVtx=-1;
  closeProp(); saveConfig(true); renderPlan(); renderDevList(); renderScenes();
  calcBase();   // 顶栏（徽章可能换行）恢复后重新算舞台安全线
}
$('editBtn').addEventListener('click',()=>editing?exitEdit():enterEdit());

/* 编辑画布缩放：fit 是"适应窗口"的基准比例，editZoomK 是用户在此基础上的手动倍率 */
let editZoomK=1;
/* 编辑态顶部占位：工具条（可能换行）+ 未摆放那行徽章，实测后用 CSS 变量下推 */
function syncEditTop(){
  const body=document.body;
  const bar=$('editbar'), bl=$('badgeLayer');
  const barBottom=bar?(bar.offsetTop+bar.offsetHeight):60;
  if(!body.classList.contains('editing')){
    body.style.removeProperty('--hudEditTop'); body.style.removeProperty('--editTop'); return;
  }
  const badgeTop=Math.round(barBottom+10);
  body.style.setProperty('--hudEditTop',badgeTop+'px');
  // 画布让位：只按「还排在默认行里」的徽章算。已经自由摆放的徽章浮在页面上，
  // 不能拿它的位置去推画布，否则把徽章拖到页面底部会把画布顶到看不见。
  let maxBottom=0;
  if(bl) bl.querySelectorAll('.badge-pin:not(.placed)').forEach(p=>{ const r=p.getBoundingClientRect(); if(r.height>0) maxBottom=Math.max(maxBottom,r.bottom); });
  body.style.setProperty('--editTop',Math.round(maxBottom>0?maxBottom+14:barBottom+16)+'px');
}
function editFitScale(){
  const w=$('editWrap'); const s=$('scene');
  const W=(w&&w.clientWidth)||s.clientWidth, H=(w&&w.clientHeight)||s.clientHeight;
  const padTop=(w?parseFloat(getComputedStyle(w).paddingTop):124)||124;
  return Math.min(1,(W-48)/1000,(H-padTop-24)/880);   // 顶部让出工具条 + 徽章条，再留 24px 边距
}
/* 用 CSS zoom 而不是 transform：zoom 参与布局，放大后滚动条能滚到每一个角落 */
function canvasScale(){
  const c=$('editCanvas'); if(!c) return 1;
  const z=parseFloat(getComputedStyle(c).zoom);
  return (isFinite(z)&&z>0)?z:1;
}
function centerEditScroll(){
  const w=$('editWrap'); if(!w) return;
  w.scrollLeft=Math.max(0,(w.scrollWidth-w.clientWidth)/2);
  w.scrollTop=Math.max(0,(w.scrollHeight-w.clientHeight)/2);
}
function applyEditScale(){
  const c=$('editCanvas'); if(!c) return;
  const k=Math.max(.25,Math.min(3,editFitScale()*editZoomK));
  c.style.transform='none';
  c.style.zoom=k.toFixed(4);
  const lbl=$('ezVal'); if(lbl) lbl.textContent=Math.round(k*100)+'%';
}
function setEditZoom(k){
  editZoomK=Math.max(.3,Math.min(4,k));
  applyEditScale();   // 保持当前滚动位置：放大后从顶部看起，需要时自己滚
}
function zoomEditBy(f){ setEditZoom(editZoomK*f); }
/* 房间多边形 + 墙线（同一个 svg 里的全部内容）。
   单独抽出来是为了拖动房间时只重绘这层：设备、家具、门窗、顶点都是 div，
   没必要跟着每帧重建——那才是拖动发涩的主因。 */
function roomsSvgInner(){
  const selRoom=selEdit?.type==='room'?CFG.rooms.find(r=>r.id===selEdit.id):null;
  const polys=CFG.rooms.map(r=>{
    const pts=r.pts.map(p=>`${(+p[0]).toFixed(1)},${(+p[1]).toFixed(1)}`).join(' ');
    const sel=selEdit?.type==='room'&&selEdit.id===r.id?'sel':'';
    return `<polygon data-kind="room" data-id="${r.id}" class="${sel}" points="${pts}" style="fill:${floorFill(r,'ef')};fill-opacity:.5;stroke:${r.color}"></polygon>`;
  }).join('');
  const wallLines=collectWallSegs().map(s=>{
    const st=wallStyle(s.k,s)||{}, type=st.type||'glass';
    const isSel=selEdit?.type==='wall'&&selEdit.id===s.sid;
    const len=Math.round(Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]));
    const dim=CFG.showDims?`<text class="ec-wall-dim" x="${(s.a[0]+s.b[0])/2}" y="${(s.a[1]+s.b[1])/2-6}">${len}</text>`:'';
    const hit=`<line data-kind="wall" data-id="${esc(s.sid)}" class="ec-wall-hit" x1="${s.a[0]}" y1="${s.a[1]}" x2="${s.b[0]}" y2="${s.b[1]}"/>`;
    if(type==='none') return hit+`<line data-kind="wall" data-id="${esc(s.sid)}" class="ec-wall-line none ${isSel?'sel':''}" x1="${s.a[0]}" y1="${s.a[1]}" x2="${s.b[0]}" y2="${s.b[1]}"/>`+dim;
    return hit+`<line data-kind="wall" data-id="${esc(s.sid)}" class="ec-wall-line ${type} ${isSel?'sel':''}" x1="${s.a[0]}" y1="${s.a[1]}" x2="${s.b[0]}" y2="${s.b[1]}"/>`+dim;
  }).join('');
  return `<defs>${floorDefs('ef')}</defs>${polys}${wallLines}`;
}
function roomNamesHtml(){
  if(!CFG.showLabels) return '';
  return CFG.rooms.map(r=>{ const c2=polyCenter(r.pts); return `<div class="ec-room-name" data-rid="${r.id}" style="left:${c2.x}px;top:${c2.y}px">${esc(r.name)}</div>`; }).join('');
}
function renderEditCanvas(){
  const c=$('editCanvas');
  const box=CFG.imageBox||{x:0,y:0,w:1000,h:880};
  c.style.width='1000px'; c.style.height='880px';
  if(CFG.image){
    c.classList.remove('blank');
    c.style.backgroundImage=`url('${CFG.image}')`;
    c.style.backgroundSize=`${box.w}px ${box.h}px`;
    c.style.backgroundPosition=`${box.x}px ${box.y}px`;
  }else{ c.classList.add('blank'); c.style.backgroundImage='none'; }
  // 房间：多边形，选中后显示可拖拽顶点
  const selRoom=selEdit?.type==='room'?CFG.rooms.find(r=>r.id===selEdit.id):null;
  const rooms=`<svg class="ec-rooms" viewBox="0 0 1000 880">${roomsSvgInner()}</svg>`+roomNamesHtml();
  const editBar=(o,kind,cls)=>{
    const isSel=selEdit?.type===kind&&selEdit.id===o.id;
    const handles=isSel?`<div class="ec-furn-rot" data-fh="rot" data-id="${o.id}" title="拖动旋转方向"></div><div class="ec-furn-size" data-fh="size" data-id="${o.id}" title="拖动改变长度"></div>`:'';
    return `<div class="${cls} ${isSel?'sel':''}" data-kind="${kind}" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.d||6}px;--rot:${o.rot||0}deg"><span>${esc(o.name||'')}</span>${handles}</div>`;
  };
  const wins=(CFG.windows||[]).map(w=>editBar(w,'window','ec-window'+(w.type==='door'?' ec-door':(w.type==='aludoor'?' ec-aludoor':(w.type==='opening'?' ec-opening':''))))).join('');
  const furn=(CFG.furn||[]).map(f=>{
    const isSel=selEdit?.type==='furn'&&selEdit.id===f.id;
    const rot=+f.rot||0;
    const handles=isSel?`<div class="ec-furn-rot" data-fh="rot" data-id="${f.id}" title="拖动旋转方向"></div><div class="ec-furn-size" data-fh="size" data-id="${f.id}" title="拖动改变大小（按住 Shift 等比）"></div>`:'';
    return `<div class="ec-furn ${isSel?'sel':''}" data-kind="furn" data-id="${f.id}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.d}px;background:${f.c1||F1};border-color:${f.c2||F2};--rot:${rot}deg"><span>${esc(f.name)}</span>${handles}</div>`;
  }).join('');
  const devs=CFG.devices.map(d=>`<div class="ec-dev ${selEdit?.type==='device'&&selEdit.id===d.id?'sel':''}" data-kind="device" data-id="${d.id}" style="left:${d.x}px;top:${d.y}px;--dc:${catColor(d.cat)}">${devIcon(d.icon)}<span class="dl">${esc(d.name)}</span></div>`).join('');
  // 徽章在 3D 里固定排在户型上方，2D 画布不再画它们（点 3D 里的徽章卡片进编辑）
  const bdg='';
  let vtx='';
  if(selRoom){
    vtx=selRoom.pts.map((p,i)=>`<div class="ec-vtx ${selVtx===i?'sel':''}" data-room="${selRoom.id}" data-vi="${i}" style="left:${p[0]}px;top:${p[1]}px" title="顶点 ${i+1}：拖动或在右侧输入 X/Y 精确定位；双击删除"><span class="vtx-no">${i+1}</span></div>`).join('');
  }
  c.innerHTML=rooms+wins+furn+devs+bdg+vtx;
}
let dragEl=null,dragMode=null,dsx=0,dsy=0,dragPts=null,dragRoomId=null,dragVi=-1,dragScale=1,dragPtsVtx={x:0,y:0};
let canvasPid=null;                 // 画布拖拽用的那根指针（手指/鼠标）
let dragFh=null,dragFurnId=null,dragFurnStart=null,dragCenter={x:0,y:0};
let dragOldWallStyles=null;
function snapPt(x,y,roomId,vi){
  if(CFG.snap===false){ // 关闭吸附：顶点放到任意像素位置
    return {x:Math.max(0,Math.min(1000,Math.round(x))),y:Math.max(0,Math.min(880,Math.round(y))),snapped:false};
  }
  // 先网格吸附（10px）
  let nx=Math.round(x/10)*10, ny=Math.round(y/10)*10, snapped=false;
  // 再吸附到其它房间的顶点（12px 内），让相邻房间的墙精确重合
  let best=null,bd=12;
  CFG.rooms.forEach(r=>{
    if(r.id===roomId) return;
    (r.pts||[]).forEach(p=>{ const d=Math.hypot(p[0]-nx,p[1]-ny); if(d<bd){bd=d;best=p;} });
  });
  if(best){ nx=+best[0]; ny=+best[1]; snapped=true; }
  return {x:Math.max(0,Math.min(1000,nx)),y:Math.max(0,Math.min(880,ny)),snapped};
}
/* 画布坐标 / 任意位置加顶点 / 顶点精确输入 */
function canvasPoint(e){
  const c=$('editCanvas'), rect=c.getBoundingClientRect();
  const k=canvasScale()||1;
  return {x:(e.clientX-rect.left)/k, y:(e.clientY-rect.top)/k};
}
function distToSeg(px,py,a,b){
  const vx=b[0]-a[0], vy=b[1]-a[1], wx=px-a[0], wy=py-a[1];
  const c1=vx*wx+vy*wy;
  if(c1<=0) return Math.hypot(px-a[0],py-a[1]);
  const c2=vx*vx+vy*vy;
  if(c2<=c1) return Math.hypot(px-b[0],py-b[1]);
  const t=c1/c2;
  return Math.hypot(px-(a[0]+t*vx),py-(a[1]+t*vy));
}
function insertVtxAt(r,x,y){
  x=Math.max(0,Math.min(1000,Math.round(x)));
  y=Math.max(0,Math.min(880,Math.round(y)));
  let bestI=0,bestD=Infinity;
  for(let i=0;i<r.pts.length;i++){
    const d=distToSeg(x,y,r.pts[i],r.pts[(i+1)%r.pts.length]);
    if(d<bestD){bestD=d;bestI=i;}
  }
  const oldStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
  r.pts.splice(bestI+1,0,[x,y]); syncRoomBox(r);
  migrateWallStyles(oldStyles);
  return bestI+1;
}
function targetRoomFromEvent(e,p){
  const poly=e.target.closest?.('polygon[data-kind="room"]');
  if(poly) return CFG.rooms.find(r=>r.id===poly.dataset.id);
  if(selEdit?.type==='room') return CFG.rooms.find(r=>r.id===selEdit.id);
  return CFG.rooms.find(r=>pointInPoly(p.x,p.y,r.pts));
}
function setAddVtxMode(on){
  addVtxMode=!!on;
  document.body.classList.toggle('add-vtx',addVtxMode);
  document.querySelectorAll('#editbar [data-op="addvtx"]').forEach(b=>b.classList.toggle('active',addVtxMode));
  if($('p_addv')) $('p_addv').textContent=addVtxMode?'取消加点':'画布任意位置加顶点';
  if(addVtxMode) toast('在画布上点击要放顶点的位置；Esc 或再点按钮退出');
}
function syncVtxProp(){
  const r=selEdit?.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null;
  if(!r||selVtx<0||!r.pts[selVtx])return;
  if($('p_vx')) $('p_vx').value=Math.round(r.pts[selVtx][0]);
  if($('p_vy')) $('p_vy').value=Math.round(r.pts[selVtx][1]);
}
$('editCanvas').addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse' && e.button!==0) return;
  canvasPid=e.pointerId;
  cvRect=null; cvVtxEls=null; cvFurnEl=null;   // 每次开拖清掉上一轮的缓存引用
  if(addVtxMode){
    const p=canvasPoint(e), r=targetRoomFromEvent(e,p);
    if(!r){ toast('请点在房间内，或先选中一个房间'); return; }
    const vi=insertVtxAt(r,p.x,p.y);
    selEdit={type:'room',id:r.id}; selVtx=vi;
    renderEditCanvas(); openProp('room',r.id); saveConfig(true);
    toast('已在该位置加顶点；继续点击可再加，Esc 退出');
    e.preventDefault(); return;
  }
  // 家具旋转 / 缩放手柄
  const fh=e.target.closest('[data-fh]');
  if(fh){
    const f=(CFG.furn||[]).find(x=>x.id===fh.dataset.id)
         ||(CFG.windows||[]).find(x=>x.id===fh.dataset.id);
    if(!f)return;
    const p=canvasPoint(e), cx=f.x+f.w/2, cy=f.y+(f.d||6)/2;
    dragFh=fh.dataset.fh; dragFurnId=f.id; dragCenter={x:cx,y:cy};
    dragFurnStart={
      w:f.w, d:f.d, rot:+f.rot||0,
      ang:Math.atan2(p.y-cy,p.x-cx)*180/Math.PI
    };
    dragMode='furnHandle'; dsx=e.clientX; dsy=e.clientY;
    dragScale=canvasScale();
    e.preventDefault(); return;
  }
  // 顶点拖拽
  const vtx=e.target.closest('.ec-vtx');
  if(vtx){
    const roomId=vtx.dataset.room, vi=+vtx.dataset.vi;
    const r=CFG.rooms.find(x=>x.id===roomId); if(!r)return;
    selEdit={type:'room',id:roomId}; selVtx=vi;
    dragOldWallStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
    dragMode='vertex'; dragRoomId=roomId; dragVi=vi;
    dragPtsVtx={x:+r.pts[vi][0],y:+r.pts[vi][1]};
    dsx=e.clientX; dsy=e.clientY;
    dragScale=canvasScale();
    renderEditCanvas(); openProp('room',roomId);
    e.preventDefault(); return;
  }
  const el=e.target.closest('[data-kind]');
  if(!el){ selEdit=null; selVtx=-1; closeProp(); renderEditCanvas(); return; }
  const {kind,id}=el.dataset; selEdit={type:kind,id};
  selVtx=kind==='room'?0:-1;
  const obj=getObj(kind,id); if(!obj)return;
  if(kind==='wall'){ renderEditCanvas(); openProp('wall',id); e.preventDefault(); return; } // 墙只选中，位置由房间顶点决定
  if(kind==='badge'){ renderEditCanvas(); openProp('badge',id); e.preventDefault(); return; } // 徽章固定在顶部条，不需要拖位置
  if(kind==='room') dragOldWallStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
  dragEl=el; dragMode='move';
  dsx=e.clientX; dsy=e.clientY;
  dragPts=kind==='room'?(obj.pts||[]).map(p=>[+p[0],+p[1]]):null;
  if(kind!=='room'){ obj.x0=obj.x; obj.y0=obj.y; }
  dragScale=canvasScale();
  e.preventDefault();
  renderEditCanvas(); openProp(kind,id);
  cvFurnEl=null; cvVtxEls=null;      // 上面重绘过 DOM，缓存引用作废，第一帧重新取
});
/* 画布拖动同样按帧合并：pointermove 只记最新坐标，真正的计算与写样式放到 rAF 里。
   以前房间平移走的是 renderEditCanvas()，那是一次 innerHTML 全量重建
   （房间多边形 + 墙线 + 全部设备图标 + 家具 + 门窗 + 顶点），触摸屏每帧一次必然掉帧。 */
let cvX=0,cvY=0,cvShift=false,cvRaf=0,cvRect=null,cvVtxEls=null,cvFurnEl=null;
function scheduleCanvasDrag(){
  if(cvRaf) return;
  cvRaf=requestAnimationFrame(()=>{ cvRaf=0; applyCanvasDrag(); });
}
window.addEventListener('pointermove',e=>{
  if(!dragMode)return;
  if(canvasPid!=null && e.pointerId!==canvasPid) return;
  if(e.cancelable) e.preventDefault();
  cvX=e.clientX; cvY=e.clientY; cvShift=e.shiftKey;
  scheduleCanvasDrag();
});
function applyCanvasDrag(){
  if(!dragMode) return;
  const k=dragScale||1, dx=(cvX-dsx)/k, dy=(cvY-dsy)/k;
  if(dragMode==='furnHandle'){
    const f=(CFG.furn||[]).find(x=>x.id===dragFurnId)
         ||(CFG.windows||[]).find(x=>x.id===dragFurnId);
    if(!f)return;
    if(dragFh==='rot'){
      const r=cvRect||(cvRect=$('editCanvas').getBoundingClientRect());
      const p={x:(cvX-r.left)/k, y:(cvY-r.top)/k};
      const ang=Math.atan2(p.y-dragCenter.y,p.x-dragCenter.x)*180/Math.PI;
      let rot=dragFurnStart.rot+(ang-dragFurnStart.ang);
      if(cvShift) rot=Math.round(rot/15)*15;
      f.rot=Math.round(((rot%360)+360)%360);
    }else{
      let nw=Math.max(20,dragFurnStart.w+dx), nd=Math.max(20,dragFurnStart.d+dy);
      if(cvShift){
        const sc=Math.max(nw/dragFurnStart.w,nd/dragFurnStart.d);
        nw=Math.max(20,Math.round(dragFurnStart.w*sc));
        nd=Math.max(20,Math.round(dragFurnStart.d*sc));
      }
      f.w=Math.round(nw); f.d=selEdit?.type==='window'?6:Math.round(nd);
    }
    if(!cvFurnEl) cvFurnEl=$('editCanvas').querySelector(`[data-id="${dragFurnId}"].ec-furn,[data-id="${dragFurnId}"].ec-wall,[data-id="${dragFurnId}"].ec-window`);
    if(cvFurnEl){
      cvFurnEl.style.width=f.w+'px'; cvFurnEl.style.height=(f.d||6)+'px'; cvFurnEl.style.setProperty('--rot',(f.rot||0)+'deg');
    }
    if($('p_rot')) $('p_rot').value=f.rot||0;
    if($('p_w')) $('p_w').value=f.w;
    if($('p_d')) $('p_d').value=f.d;
    return;
  }
  if(dragMode==='vertex'){
    const r=CFG.rooms.find(x=>x.id===dragRoomId); if(!r)return;
    const sp=snapPt(dragPtsVtx.x+dx,dragPtsVtx.y+dy,dragRoomId,dragVi);
    r.pts[dragVi]=[sp.x,sp.y]; syncRoomBox(r);
    const vEl=$('editCanvas').querySelector(`.ec-vtx[data-room="${dragRoomId}"][data-vi="${dragVi}"]`);
    if(vEl){ vEl.style.left=sp.x+'px'; vEl.style.top=sp.y+'px'; vEl.classList.toggle('snap',sp.snapped); }
    syncVtxProp();
    return;
  }
  if(!dragEl||!selEdit)return;
  const obj=getObj(selEdit.type,selEdit.id); if(!obj)return;
  if(dragMode==='move'){
    if(dragPts){ // 房间：平移所有顶点，只重绘房间那一层（多边形 + 墙线）
      obj.pts=dragPts.map(p=>[Math.max(0,Math.min(1000,p[0]+dx)),Math.max(0,Math.min(880,p[1]+dy))]);
      syncRoomBox(obj);
      const c=$('editCanvas');
      const svg=c.querySelector('svg.ec-rooms');
      if(svg) svg.innerHTML=roomsSvgInner();
      const nm=c.querySelector(`.ec-room-name[data-rid="${obj.id}"]`);
      if(nm){ const cc=polyCenter(obj.pts); nm.style.left=cc.x+'px'; nm.style.top=cc.y+'px'; }
      if(!cvVtxEls) cvVtxEls=[...c.querySelectorAll('.ec-vtx')].filter(v=>v.dataset.room===obj.id);
      cvVtxEls.forEach(v=>{ const p=obj.pts[+v.dataset.vi]; if(p){ v.style.left=p[0]+'px'; v.style.top=p[1]+'px'; } });
    }else{ // 设备/徽章
      obj.x=Math.round(Math.max(0,Math.min(1000,obj.x0!==undefined?obj.x0+dx:obj.x+dx)));
      obj.y=Math.round(Math.max(0,Math.min(880,obj.y0!==undefined?obj.y0+dy:obj.y+dy)));
      if(!cvFurnEl) cvFurnEl=$('editCanvas').querySelector(`[data-id="${selEdit.id}"]`);
      if(cvFurnEl){ cvFurnEl.style.left=obj.x+'px'; cvFurnEl.style.top=obj.y+'px'; }
      syncPropPos(obj);
    }
  }
}
function endCanvasDrag(){
  canvasPid=null;
  if(cvRaf){ cancelAnimationFrame(cvRaf); cvRaf=0; }
  if(dragMode){
    // 设备/徽章清理临时起点
    if(selEdit&&selEdit.type!=='room'&&selEdit.type!=='wall'){ const o=getObj(selEdit.type,selEdit.id); if(o){delete o.x0;delete o.y0;} }
    if(dragOldWallStyles){ migrateWallStyles(dragOldWallStyles); dragOldWallStyles=null; }
    dragMode=null; dragEl=null; saveConfig(true);
  }
  cvRect=null; cvVtxEls=null; cvFurnEl=null;
  flushLive();
}
window.addEventListener('pointerup',endCanvasDrag);
window.addEventListener('pointercancel',endCanvasDrag);
// 双击顶点 → 删除（至少保留 3 点）
function editCanvasDbl(e){
  const vtx=e.target.closest('.ec-vtx');
  if(vtx){
    const r=CFG.rooms.find(x=>x.id===vtx.dataset.room); if(!r)return;
    if(r.pts.length<=3){ toast('房间至少保留 3 个顶点'); return; }
    const oldStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
    r.pts.splice(+vtx.dataset.vi,1); syncRoomBox(r); migrateWallStyles(oldStyles);
    renderEditCanvas(); saveConfig(true); toast('已删除顶点'); return;
  }
  const poly=e.target.closest('polygon[data-kind="room"]');
  if(poly){
    const r=CFG.rooms.find(x=>x.id===poly.dataset.id); if(!r)return;
    const p=canvasPoint(e), vi=insertVtxAt(r,p.x,p.y);
    selEdit={type:'room',id:r.id}; selVtx=vi;
    renderEditCanvas(); openProp('room',r.id); saveConfig(true); toast('已在双击位置添加顶点，可输入 X/Y 精确定位');
  }
}
let _tapT=0,_tapX=0,_tapY=0,_dblAt=0;
$('editCanvas').addEventListener('pointerup',e=>{
  if(e.pointerType==='mouse') return;               // 鼠标交给原生 dblclick
  const now=Date.now();
  if(now-_tapT<380 && Math.hypot(e.clientX-_tapX,e.clientY-_tapY)<26){
    _tapT=0; _dblAt=now; editCanvasDbl(e);          // 触摸双击：删顶点 / 房间内加点
  }else{ _tapT=now; _tapX=e.clientX; _tapY=e.clientY; }
});
$('editCanvas').addEventListener('dblclick',e=>{
  if(Date.now()-_dblAt<600) return;                 // 触摸那一下已经处理过，别再删一次
  editCanvasDbl(e);
});
function getObj(kind,id){
  if(kind==='room') return CFG.rooms.find(r=>r.id===id);
  if(kind==='device') return CFG.devices.find(d=>d.id===id);
  if(kind==='badge') return (CFG.badges||[]).find(b=>b.id===id);
  if(kind==='furn') return (CFG.furn||[]).find(f=>f.id===id);
  if(kind==='wall'){
    const seg=collectWallSegs().find(s=>s.k===id||s.sid===id); if(!seg) return null;
    const st=wallStyle(id,seg)||{};
    return {...seg, name:st.name||'', type:st.type||'glass', d:+st.d||6, h:+st.h||WALL_H};
  }
  if(kind==='window') return (CFG.windows||[]).find(w=>w.id===id);
}

function entListFor(type){
  if(type==='light'||type==='ceiling') return entityList.filter(e=>['light','switch'].includes(e.domain));
  if(type==='curtain') return entityList.filter(e=>e.domain==='cover');
  if(type==='climate') return entityList.filter(e=>e.domain==='climate');
  if(type==='media') return entityList.filter(e=>e.domain==='media_player');
  if(type==='sensor') return entityList.filter(e=>e.domain==='sensor'||e.domain==='binary_sensor');
  if(type==='purifier') return entityList.filter(e=>['switch','fan','select'].includes(e.domain));
  if(type==='plug') return entityList.filter(e=>['switch','light','input_boolean','fan','sensor'].includes(e.domain));
  if(type==='heater') return entityList.filter(e=>['switch','fan','light','climate','sensor'].includes(e.domain));
  if(type==='cac') return entityList.filter(e=>['climate','switch','fan','sensor'].includes(e.domain));
  return entityList;
}
function entityOptions(sel,type){
  const list=entListFor(type);
  const none=`<option value="">— 未绑定 —</option>`;
  return none+list.map(e=>`<option value="${esc(e.id)}" ${e.id===sel?'selected':''}>${esc(e.name)} (${esc(e.id)})</option>`).join('');
}
/* 实体选择器：点开才出现搜索框（原生 select 在触屏/长列表里没法内嵌输入框）
   互动元素是 .ent-field 按钮 + #entPop 浮层；真正的值仍写回隐藏的 <select id="...">，
   openProp 里按 id 绑的 change 逻辑一行都不用改 */
function entPickHTML(selId,sel,type,hint){
  const list=entListFor(type);
  const cur=list.find(e=>e.id===sel)||null;
  return `<div class="entpick" data-entwrap="${selId}">
    <button type="button" class="ent-field${cur?' bound':''}" data-entbtn="${selId}">
      <span class="ent-fname">${cur?esc(cur.name):'— 未绑定 —'}</span>
      <span class="ent-fid">${cur?esc(cur.id):''}</span>
      <svg class="ent-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <select id="${selId}" class="ent-native" data-type="${esc(type||'')}" tabindex="-1" aria-hidden="true">${entityOptions(sel,type)}</select>
    ${hint?`<div class="ent-note">${hint}</div>`:''}
  </div>`;
}
function entFieldLabel(selId){
  const wrap=document.querySelector(`[data-entwrap="${selId}"]`); if(!wrap) return;
  const selEl=$(selId); if(!selEl) return;
  const e=entityList.find(x=>x.id===selEl.value)||null;
  const fn=wrap.querySelector('.ent-fname'), fi=wrap.querySelector('.ent-fid');
  if(fn) fn.textContent=e?e.name:'— 未绑定 —';
  if(fi) fi.textContent=e?e.id:'';
  wrap.querySelector('.ent-field')?.classList.toggle('bound',!!e);
}
/* ---- 浮层：搜索 + 列表（全站只用一个，定位在按钮下方，空间不够就向上翻） ---- */
let entPopId=null, entOpts=[], entHi=-1;
function openEntPop(selId,btn){
  const pop=$('entPop'); if(!pop) return;
  entPopId=selId; entHi=-1;
  $('entPopInput').value='';
  renderEntList('');
  const r=btn.getBoundingClientRect();
  const w=Math.max(230,Math.round(r.width));
  pop.style.width=w+'px';
  pop.hidden=false;
  const h=pop.getBoundingClientRect().height;
  const left=Math.max(8,Math.min(r.left,window.innerWidth-w-8));
  let top=r.bottom+6;
  if(top+h>window.innerHeight-8) top=Math.max(8,r.top-h-6);
  pop.style.left=Math.round(left)+'px'; pop.style.top=Math.round(top)+'px';
  setTimeout(()=>{ const i=$('entPopInput'); if(i&&document.activeElement!==i) i.focus({preventScroll:true}); },0);
}
function closeEntPop(){ entPopId=null; const p=$('entPop'); if(p) p.hidden=true; }
function renderEntList(q){
  const selEl=$(entPopId), list=$('entPopList'); if(!selEl||!list) return;
  const all=entListFor(selEl.dataset.type||'');
  const k=String(q||'').trim().toLowerCase();
  entOpts=k?all.filter(e=>((e.name||'')+' '+e.id).toLowerCase().includes(k)):all;
  if(entHi>=entOpts.length) entHi=entOpts.length-1;
  let html=`<button type="button" class="ent-opt${selEl.value?'':' cur'}" data-val=""><span class="chk"></span><span class="nm">— 未绑定 —</span><span class="eid"></span></button>`;
  html+=entOpts.map((e,i)=>{
    const on=e.id===selEl.value;
    return `<button type="button" class="ent-opt${on?' cur':''}${i===entHi?' hi':''}" data-val="${esc(e.id)}"><span class="chk">${on?'✓':''}</span><span class="nm">${esc(e.name)}</span><span class="eid">${esc(e.id)}</span></button>`;
  }).join('');
  if(!entOpts.length) html+='<div class="ent-empty">没有匹配的实体</div>';
  list.innerHTML=html;
  list.scrollTop=0;
}
function pickEnt(val){
  const selEl=$(entPopId); if(!selEl) return;
  const id=entPopId;
  selEl.value=val;
  selEl.dispatchEvent(new Event('change',{bubbles:true}));
  entFieldLabel(id);
  closeEntPop();
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-entbtn]');
  if(btn){
    e.preventDefault(); e.stopPropagation();
    const id=btn.dataset.entbtn;
    if(entPopId===id) closeEntPop(); else openEntPop(id,btn);
    return;
  }
  const opt=e.target.closest('#entPop .ent-opt');
  if(opt){ e.preventDefault(); e.stopPropagation(); pickEnt(opt.dataset.val); return; }
  if(entPopId && !e.target.closest('#entPop')) closeEntPop();
});
$('entPopInput').addEventListener('input',e=>{ entHi=-1; renderEntList(e.target.value); });
$('entPopInput').addEventListener('keydown',e=>{
  if(e.key==='Escape'){ e.preventDefault(); closeEntPop(); return; }
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const n=entOpts.length; if(!n) return;
    entHi=e.key==='ArrowDown'?(entHi+1)%n:(entHi<=0?n-1:entHi-1);
    renderEntList($('entPopInput').value);
    const hi=document.querySelector('#entPop .ent-opt.hi');
    if(hi) hi.scrollIntoView({block:'nearest'});
    return;
  }
  if(e.key==='Enter'){
    e.preventDefault();
    if(entOpts.length) pickEnt(entOpts[Math.max(0,entHi)].id);
  }
});
window.addEventListener('resize',closeEntPop);
/* 面板/页面滚动时浮层会飘走，直接收起；但列表内部自己的滚动不能算 */
document.addEventListener('scroll',e=>{
  if(!entPopId) return;
  const t=e.target;
  if(t&&t.closest&&t.closest('#entPop')) return;
  closeEntPop();
},true);

/* 在「默认顶部一行」里找一个放得下的空位（按卡片实际宽度，依次试每一行） */
function defaultBadgeSlot(w,h,skipId){
  const bl=$('badgeLayer'); if(!bl) return {bx:.5,by:.04};
  const editing=document.body.classList.contains('editing');
  const bar=editing?$('editbar'):null;
  const TOP=editing&&bar?Math.round(bar.offsetTop+bar.offsetHeight+10):20;
  const lr=bl.getBoundingClientRect(), L=30, R=lr.width-30, GAP=9, ROW=7;
  const boxes=[];
  bl.querySelectorAll('.badge-pin').forEach(el=>{
    if(skipId&&el.dataset.id===skipId) return;
    const r=el.getBoundingClientRect();
    boxes.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
  });
  for(let row=0;row<6;row++){
    const cy=TOP+row*(h+ROW)+h/2;
    if(cy+h/2>lr.height-8) break;
    const occ=boxes.filter(b=>b.bottom>cy-h/2-4&&b.top<cy+h/2+4);
    if(!occ.length) return {bx:.5,by:cy/lr.height};          // 空行：居中
    const right=Math.max(...occ.map(b=>b.right));            // 有徽章：接在最右边那个后面
    const cx=right+GAP+w/2;
    if(cx+w/2<=R) return {bx:cx/lr.width,by:cy/lr.height};
  }
  return {bx:.5,by:TOP/lr.height};
}
/* 徽章位置输入：X/Y 百分比；清空 = 回到默认一行 */
function badgePosBind(id){
  const get=()=>(CFG.badges||[]).find(x=>x.id===id);
  const pinOf=b=>{ const bl=$('badgeLayer'); return bl?bl.querySelector(`.badge-pin[data-id="${b.id}"]`):null; };
  const refresh=()=>{
    const b=get(); if(!b) return;
    const bx=$('p_bx'), by=$('p_by');
    if(bx) bx.value=typeof b.bx==='number'?Math.round(b.bx*100):'';
    if(by) by.value=typeof b.by==='number'?Math.round(b.by*100):'';
  };
  const apply=which=>{
    const b=get(); if(!b) return;
    const inp=$(which); if(!inp) return;
    const raw=(inp.value||'').trim();
    if(raw===''){
      const pin=pinOf(b), s=defaultBadgeSlot(pin?pin.offsetWidth:120,pin?pin.offsetHeight:33,b.id);
      b.bx=s.bx; b.by=s.by;
    }else{
      const n=Math.max(0,Math.min(100,parseFloat(raw)));
      if(!isFinite(n)){ refresh(); return; }
      if(which==='p_bx') b.bx=n/100; else b.by=n/100;
      // 只填了一个轴：另一轴用卡片当前实际位置补上，避免跳到 (0,0)
      if(typeof b.bx!=='number'||typeof b.by!=='number'){
        const bl=$('badgeLayer'), pin=pinOf(b);
        if(bl&&pin){
          const lr=bl.getBoundingClientRect(), r=pin.getBoundingClientRect();
          if(typeof b.bx!=='number') b.bx=Math.max(0,Math.min(1,(r.left+r.width/2)/lr.width));
          if(typeof b.by!=='number') b.by=Math.max(0,Math.min(1,(r.top+r.height/2)/lr.height));
        }else{ delete b.bx; delete b.by; }
      }
    }
    delete b._clamp;                       // 手动改过坐标：退出编辑时以这里为准
    saveConfig(true); paintBadges(); refresh();
    if(document.body.classList.contains('editing')) syncEditTop();
  };
  ['p_bx','p_by'].forEach(eid=>{ const el=$(eid); if(el) el.addEventListener('change',()=>apply(eid)); });
  const rs=$('p_badgeReset');
  if(rs) rs.addEventListener('click',()=>{
    const b=get(); if(!b) return;
    const pin=pinOf(b), s=defaultBadgeSlot(pin?pin.offsetWidth:120,pin?pin.offsetHeight:33,b.id);
    b.bx=s.bx; b.by=s.by; saveConfig(true); paintBadges(); refresh();
    if(document.body.classList.contains('editing')) syncEditTop();

    toast('已复位到顶部默认位置');
  });
}
function openProp(kind,id){
  const obj=getObj(kind,id); if(!obj)return;
  closeEntPop();
  $('propPanel').classList.add('open');
  let html='';
  if(kind==='room'){
    $('propTitle').textContent='房间属性';
    if(selVtx<0||selVtx>=obj.pts.length) selVtx=0;
    const vopts=obj.pts.map((p,i)=>`<option value="${i}" ${selVtx===i?'selected':''}>顶点 ${i+1}</option>`).join('');
    const cv=obj.pts[selVtx]||[0,0];
    html=`<div class="pf"><label>名称</label><input id="p_name" value="${esc(obj.name||'')}"></div>
      <div class="pf"><label>标注颜色</label><input type="color" id="p_color" value="${(obj.color||'#7cc4ff').slice(0,7)}"></div>
      <div class="pf row"><div><label>地面材质</label><select id="p_floor">
        <option value="wood" ${(obj.floor||'wood')==='wood'?'selected':''}>木地板（底板）</option>
        <option value="tile" ${obj.floor==='tile'?'selected':''}>地砖</option>
        <option value="solid" ${obj.floor==='solid'?'selected':''}>纯色</option>
      </select></div><div><label>地面颜色</label><input type="color" id="p_floorColor" value="${(obj.floorColor||'#b7936b').slice(0,7)}"></div></div>
      <div class="pf"><label>温度/占用传感器（可选）</label>${entPickHTML('p_env',obj.env||obj.occ||'','sensor','用于房间标签显示温度')}</div>
      <div class="pf"><label>房间灯光实体</label>${entPickHTML('p_light',obj.light||'','light','开灯时房间发光、关灯时变暗；房间标签上会出现开关按钮')}</div>
      <div class="pf row"><div><label>灯具样式</label><select id="p_lampType">${lampOpt(obj.lampType||'ceiling')}</select></div><div><label>色温 K（2200–6500）</label><input type="number" id="p_temp" min="2200" max="6500" step="100" value="${obj.temp||3000}"></div></div>
      <div class="ent-note">房间本身不再自带灯具：需要灯具时请在「设备」里添加「吸顶灯」并放进该房间。这里的色温用于房间开灯时的地面光色。</div>
      <div class="pf"><label>顶点精确定位</label>
        <div class="pf row">
          <div><label>选择顶点</label><select id="p_vtx">${vopts}</select></div>
          <div><label>X（0–1000）</label><input type="number" id="p_vx" value="${Math.round(cv[0])}"></div>
          <div><label>Y（0–880）</label><input type="number" id="p_vy" value="${Math.round(cv[1])}"></div>
        </div>
        <div class="ent-note">点画布黄色圆点选中顶点，或在上方选择后输入 X/Y；修改后立即生效。</div>
      </div>
      <div class="pf"><label>形状</label><div class="ent-note" style="font-size:11px;color:rgba(160,215,255,.9)">共 ${obj.pts.length} 个顶点。<br>• 双击房间任意位置：在该位置加顶点<br>• 点“画布任意位置加顶点”可连续加点<br>• 拖动黄色圆点；双击顶点删除（最少3点）<br>• 靠近其它房间顶点会自动吸附，墙自动重合</div></div>
      <div class="pf-actions"><button id="p_addv" class="addv">${addVtxMode?'取消加点':'画布任意位置加顶点'}</button><button id="p_delv">删除该顶点</button><button id="p_del" class="danger">删除房间</button></div>`;
  }else if(kind==='device'){
    $('propTitle').textContent='设备属性';
    html=`<div class="pf"><label>显示名称</label><input id="p_name" value="${esc(obj.name||'')}"></div>
      <div class="pf row"><div><label>设备类型</label><select id="p_type">${typeOpt(obj.type)}</select></div><div><label>图标</label><select id="p_icon">${iconOpt(obj.icon)}</select></div></div>
      <div class="pf"><label>分类（底部导航筛选）</label><select id="p_cat">${catOpt(obj.cat)}</select></div>
      <div class="pf"><label>绑定 HA 实体</label>${entPickHTML('p_entity',obj.entity||'',obj.type,'共 '+entityList.length+' 个实体，已按类型过滤')}</div>
      <div class="pf"><label>附加实体（可选）</label>${entPickHTML('p_extra',obj.extra||'','purifier')}</div>
      ${obj.type==='ceiling'?`<div class="pf row"><div><label>灯宽 W（厘米）</label><input type="number" id="p_lampW" min="20" max="200" step="2" value="${obj.lampW||obj.lampSize||52}"></div><div><label>灯深 D（厘米）</label><input type="number" id="p_lampD" min="20" max="200" step="2" value="${obj.lampD||obj.lampW||obj.lampSize||52}"></div></div>
      <div class="pf row"><div><label>形状</label><select id="p_lampShape"><option value="round" ${(obj.lampShape||'round')==='round'?'selected':''}>圆形</option><option value="square" ${obj.lampShape==='square'?'selected':''}>正方形</option><option value="rect" ${obj.lampShape==='rect'?'selected':''}>长方形</option></select></div><div><label>灯光颜色</label><input type="color" id="p_lampColor" value="${/^#[0-9a-fA-F]{6}$/.test(obj.lampColor||'')?obj.lampColor:'#ffffff'}"></div></div>
      <div class="pf"><label>当前外形（改数字即时生效，不用回车）</label><input type="text" id="p_lampDims" value="${(obj.lampShape==='rect'?'长方形 ':(obj.lampShape==='square'?'正方形 ':'圆形 '))}${obj.lampW||obj.lampSize||52} × ${(obj.lampD||obj.lampW||obj.lampSize||52)} 厘米" readonly></div>
      <div class="ent-note">圆形按 W 作为直径；正方形 W=D 自动联动；长方形 W、D 各自独立，选长方形后 D 会自动缩成 W 的 60%，再按需要改。当前为极简款：没有灯体外壳，只保留一块发光面，颜色只影响开灯后的光。</div>`:''}
      ${(isBathHeater(obj)||isCeilAC(obj))?`<div class="pf row"><div><label>长 W（厘米）</label><input type="number" id="p_lampW" min="24" max="320" step="2" value="${obj.lampW||(isCeilAC(obj)?110:60)}"></div><div><label>宽 D（厘米）</label><input type="number" id="p_lampD" min="20" max="320" step="2" value="${obj.lampD||30}"></div></div>
      <div class="pf row"><div><label>板面朝向（度）</label><input type="number" id="p_rot" min="0" max="360" step="15" value="${obj.rot||0}"></div><div><label>照明 / 加热色</label><input type="color" id="p_lampColor" value="${/^#[0-9a-fA-F]{6}$/.test(obj.lampColor||'')?obj.lampColor:'#fff2d8'}"></div></div>
      <div class="pf row"><div><label>面板颜色</label><input type="color" id="p_lampBody" value="${/^#[0-9a-fA-F]{6}$/.test(obj.lampBodyColor||'')?obj.lampBodyColor:'#e8ebef'}"></div><div><label>出风口格栅</label><input type="text" value="自动 ${Math.max(4,Math.min(14,Math.round((+obj.lampD||30)/4.4)))} 条" readonly></div></div>
      <div class="ent-note">${isCeilAC(obj)?'中央空调是吸顶风管板：白色窄长板 + 中间一条长条风口，和房屋一起转动。板面朝向 0° = 风口沿东西向（贴南北墙），90° = 风口沿南北向。':'浴霸是吸顶板，和房屋一起转动：拖动视角时它的朝向跟着房子走，不会像图钉那样始终正对你。<br>板面朝向 0° = 长边水平（贴南北墙），90° = 长边竖直（贴东西墙）；改完点「+浴霸」时会自动按所选房间最长的那面墙对齐。'}</div>`:''}
      ${obj.type==='hood'?`<div class="pf row"><div><label>宽 W（厘米）</label><input type="number" id="p_lampW" min="30" max="200" step="2" value="${obj.lampW||72}"></div><div><label>深 D（厘米）</label><input type="number" id="p_lampD" min="24" max="120" step="2" value="${obj.lampD||44}"></div></div>
      <div class="pf row"><div><label>机身离地（厘米）</label><input type="number" id="p_z0" min="60" max="170" step="5" value="${obj.z0==null?150:obj.z0}"></div><div><label>朝向（度）</label><input type="number" id="p_rot" min="0" max="359" step="15" value="${obj.rot||0}"></div></div>
      <div class="ent-note">吸油烟机是吊装式设备：绑定 switch 实体后可直接开关（右下角状态点变绿），开灯时两个小灯发暖光，烟管自动顶到天花。离地 150 是常规高度，改小会往下压；拖动位置即可对准灶台。</div>`:''}
      <div class="pf row"><div><label>X</label><input type="number" id="p_x" value="${obj.x}"></div><div><label>Y</label><input type="number" id="p_y" value="${obj.y}"></div></div>
      <div class="pf-actions"><button id="p_del" class="danger">删除设备</button></div>`;
  }else if(kind==='wall'){
    $('propTitle').textContent='墙体属性';
    const len=Math.round(Math.hypot(obj.b[0]-obj.a[0],obj.b[1]-obj.a[1]));
    html=`<div class="pf"><label>墙体类型</label><select id="p_walltype">
        <option value="glass" ${obj.type==='glass'?'selected':''}>透明墙（玻璃隔断）</option>
        <option value="solid" ${obj.type==='solid'?'selected':''}>实墙（不透明）</option>
        <option value="none" ${obj.type==='none'?'selected':''}>无墙（开放式，如厨房连通客厅）</option>
      </select><div class="ent-note">3D Home 方式：墙由房间边界生成，这里只改这一面墙的样式。改为“无墙”即可做出开放式空间。</div></div>
      <div class="pf row"><div><label>长度</label><input value="${len}" disabled></div><div><label>厚度</label><input type="number" id="p_d" value="${obj.d}"></div></div>
      <div class="pf"><label>高度（米）</label><input type="number" step="0.1" id="p_h" value="${((obj.h||WALL_H)/PX_PER_M).toFixed(2)}"><div class="ent-note">当前墙统一 2 米；可单独调整某一面墙。</div></div>
      <div class="pf"><label>墙面标注（可选）</label><input id="p_name" value="${esc(obj.name||'')}" placeholder="如：隔断 / 落地窗墙"></div>
      <div class="ent-note">墙体位置由两端房间的顶点决定：拖动房间的黄色顶点即可改变这面墙的位置与长度。</div>
      <div class="pf-actions"><button id="p_delwall" class="danger">设为无墙</button></div>`;
  }else if(kind==='window'){
    const isDoorT=obj.type==='door'||obj.type==='aludoor';
    $('propTitle').textContent=obj.type==='opening'?'门洞属性':(obj.type==='aludoor'?'铝塑门属性':(obj.type==='door'?'房门属性':'窗户属性'));
    html=`<div class="pf"><label>类型</label><select id="p_wintype">${winOpt(obj.type)}</select><div class="ent-note">「门洞」= 只有门套的垭口，没有门扇；「铝塑门」= 白色型材包边 + 整片透明玻璃（带黑胶条）。墙体会自动开孔，洞口透明。</div></div>
      <div class="pf"><label>名称</label><input id="p_name" value="${esc(obj.name||'')}"></div>
      <div class="pf row"><div><label>X</label><input type="number" id="p_x" value="${obj.x}"></div><div><label>Y</label><input type="number" id="p_y" value="${obj.y}"></div></div>
      <div class="pf row"><div><label>宽度 W</label><input type="number" id="p_w" value="${obj.w}"></div><div><label>旋转角度</label><input type="number" id="p_rot" value="${obj.rot||0}"></div></div>
      <div class="pf row"><div><label>高度 H</label><input type="number" id="p_h" value="${obj.h}"></div><div><label>离地高度</label><input type="number" id="p_z0" value="${obj.z0}"></div></div>
      ${isDoorT?`<div class="pf row"><div><label>门开合角度（0–120°）</label><input type="number" id="p_openAngle" min="0" max="120" step="5" value="${obj.openAngle==null?70:obj.openAngle}"></div><div><label>合页位置</label><select id="p_hinge"><option value="left" ${(obj.hinge||'left')==='left'?'selected':''}>合页在左</option><option value="right" ${obj.hinge==='right'?'selected':''}>合页在右</option></select></div></div>
      <div class="pf row"><div><label>门扇颜色</label><input type="color" id="p_doorColor" value="${/^#[0-9a-fA-F]{6}$/.test(obj.doorColor||'')?obj.doorColor:(obj.type==='aludoor'?'#f5f7fa':'#b28c62')}"></div><div><label>门框颜色</label><input type="color" id="p_doorFrame" value="${/^#[0-9a-fA-F]{6}$/.test(obj.doorFrameColor||'')?obj.doorFrameColor:(obj.type==='aludoor'?'#e6eaf0':'#787f8b')}"></div></div>
      <div class="ent-note">0° 关闭，70° 半开；墙体在门的位置自动开孔，洞口透明不填色。${obj.type==='aludoor'?'铝塑门为白色型材包边 + 整片透明玻璃，框内一圈黑色密封胶条：型材边框跟随「门扇颜色」，外侧门套跟随「门框颜色」。':''}合页在左时门向左转开，在右时向右转开。</div>`:''}
      ${obj.type==='opening'?`<div class="pf row"><div><label>门套颜色</label><input type="color" id="p_doorFrame" value="${/^#[0-9a-fA-F]{6}$/.test(obj.doorFrameColor||'')?obj.doorFrameColor:'#787f8b'}"></div><div><label>门洞形式</label><input type="text" value="垭口 · 无门扇" readonly></div></div>
      <div class="ent-note">只保留左右门套与上槛，中间完全透空（不做门扇）。适合客厅—餐厅、过道等不装门的开口。</div>`:''}
      <div class="pf-actions"><button id="p_del" class="danger">删除${isDoorT?'门扇':(obj.type==='opening'?'门洞':'窗户')}</button></div>`;
  }else if(kind==='furn'){
    $('propTitle').textContent='家具属性';
    html=`<div class="pf"><label>家具类型</label><select id="p_furnkey">${furnOpt(obj.key)}</select></div>
      <div class="pf"><label>名称</label><input id="p_name" value="${esc(obj.name||'')}"></div>
      <div class="pf row"><div><label>X</label><input type="number" id="p_x" value="${obj.x}"></div><div><label>Y</label><input type="number" id="p_y" value="${obj.y}"></div></div>
      <div class="pf row"><div><label>宽度 W</label><input type="number" id="p_w" value="${obj.w}"></div><div><label>深度 D</label><input type="number" id="p_d" value="${obj.d}"></div></div>
      <div class="pf row"><div><label>高度 H</label><input type="number" id="p_h" value="${obj.h||30}"></div><div><label>离地高度（100px=1m）</label><input type="number" id="p_z0" min="0" max="300" step="1" value="${obj.z0||0}"></div></div>
      <div class="pf row"><div><label>旋转角度（0–359°）</label><input type="number" id="p_rot" value="${obj.rot||0}"></div>${(obj.key==='cab'||obj.key==='kcab')?`<div><label>开门数</label><select id="p_doors">${[1,2,3,4].map(n=>`<option value="${n}" ${(+obj.doors||2)===n?'selected':''}>${n} 开门</option>`).join('')}</select></div>`:''}</div>
      <div class="pf"><label>柜体颜色</label><input type="color" id="p_furnColor" value="${rgbaHex(obj.c2,'#8f97b2')}"><div class="ent-note">改数字/尺寸即时生效；离地高度让柜子悬空（如吊柜 140），0 就是落地。${obj.key==='tv'?'电视会自动坐在与它重叠的矮柜上（离地填 0 时），屏体不会埋进柜子里。':''}${obj.key==='gas'?'燃气灶离地填 0 时会自动坐到与它重叠的橱柜台面上。':''}${obj.key==='hood'?'吸油烟机默认吊在离地 140，改小就往下挪。':''}</div></div>
      <div class="pf-actions"><button id="p_del" class="danger">删除家具</button></div>`;
  }else{
    $('propTitle').textContent='徽章属性';
    const hasPos=typeof obj.bx==='number'&&typeof obj.by==='number';
    html=`<div class="pf"><label>标题</label><input id="p_name" value="${esc(obj.name||'')}"></div>
      <div class="pf row"><div><label>图标</label><select id="p_icon">${iconOpt(obj.icon)}</select></div><div><label>单位</label><input id="p_unit" value="${esc(obj.unit||'')}" placeholder="°C / %"></div></div>
      <div class="pf"><label>绑定 HA 实体</label>${entPickHTML('p_entity',obj.entity||'','sensor')}</div>
      <div class="pf row"><div><label>位置 X（%）</label><input type="number" id="p_bx" min="0" max="100" step="1" placeholder="默认" value="${hasPos?Math.round(obj.bx*100):''}"></div><div><label>位置 Y（%）</label><input type="number" id="p_by" min="0" max="100" step="1" placeholder="默认" value="${hasPos?Math.round(obj.by*100):''}"></div></div>
      <div class="ent-note">直接按住页面上的徽章卡片就能拖到任意位置（百分比按屏幕算，换分辨率不会跑出屏幕）；这里也可以精确输入，或者点下面「复位」回到顶部默认一行。</div>
      <div class="pf-actions"><button id="p_badgeReset">复位到默认位置</button><button id="p_del" class="danger">删除徽章</button></div>`;
  }
  $('propBody').innerHTML=html;
  if(kind==='badge') badgePosBind(id);
  const map={'p_name':'name','p_color':'color','p_entity':'entity','p_extra':'extra','p_icon':'icon','p_type':'type','p_cat':'cat','p_unit':'unit','p_env':'env','p_light':'light','p_x':'x','p_y':'y','p_w':'w','p_d':'d','p_h':'h','p_rot':'rot','p_walltype':'type','p_wintype':'type','p_z0':'z0','p_floor':'floor','p_floorColor':'floorColor','p_lampType':'lampType','p_temp':'temp','p_lampSize':'lampSize','p_lampW':'lampW','p_lampD':'lampD','p_lampShape':'lampShape','p_lampColor':'lampColor','p_lampBody':'lampBodyColor','p_doors':'doors','p_openAngle':'openAngle','p_hinge':'hinge','p_doorColor':'doorColor','p_doorFrame':'doorFrameColor'};
  // 数字输入边打边生效：手机端不点空白/不收键盘时 change 不触发，改尺寸会像「没反应」
  const LIVE=['lampW','lampD','lampSize','temp','x','y','rot','w','d','h','z0'];
  Object.keys(map).forEach(eid=>{
    if(!$(eid)||!LIVE.includes(map[eid])) return;
    const tp=$(eid).type||'';
    if(tp!=='number'&&tp!=='text'&&tp!=='range') return;
    let tm=0;
    $(eid).addEventListener('input',()=>{
      clearTimeout(tm);
      tm=setTimeout(()=>{
        let v=parseInt($(eid).value);
        if(!isFinite(v)) return;
        if(map[eid]==='lampW'||map[eid]==='lampD'||map[eid]==='lampSize') v=Math.min(200,Math.max(20,v));
        if(map[eid]==='temp') v=Math.min(6500,Math.max(2200,v));
        if(map[eid]==='rot') v=Math.min(359,Math.max(0,v));
        // 家具：尺寸/离地高度按真实家具范围收一下，避免拖到负数把模型翻过去
        if(kind==='furn'){
          if(map[eid]==='w') v=Math.min(600,Math.max(10,v));
          if(map[eid]==='d') v=Math.min(600,Math.max(6,v));
          if(map[eid]==='h') v=Math.min(400,Math.max(2,v));
          if(map[eid]==='z0') v=Math.min(300,Math.max(0,v));
        }
        obj[map[eid]]=v;
        if(kind==='device'&&obj.type==='ceiling'){
          if(map[eid]==='lampW'||map[eid]==='lampSize'){
            obj.lampSize=v;
            // 圆形 / 正方形是「等宽等深」，D 跟着 W 走；长方形各改各的
            if((obj.lampShape||'round')!=='rect'){
              obj.lampD=v;
              if($('p_lampD')&&document.activeElement!==$('p_lampD')) $('p_lampD').value=v;
            }
          }
          if(map[eid]==='lampD'){
            if((obj.lampShape||'round')!=='rect'&&v!==(obj.lampW||obj.lampSize||52)){
              // 圆/方灯上单独改 D：说明想要长方形，直接切过去，别再把输入值顶回去
              obj.lampShape='rect';
              const sel=$('p_lampShape'); if(sel) sel.value='rect';
            }
          }
          if($('p_lampDims')){
            const w=obj.lampW||obj.lampSize||52, dd2=obj.lampD||w;
            $('p_lampDims').value=(obj.lampShape==='rect'?'长方形 ':(obj.lampShape==='square'?'正方形 ':'圆形 '))+w+' × '+dd2+' 厘米';
          }
        }
        renderPlan();
      },90);
    });
  });
  Object.keys(map).forEach(eid=>{
    if(!$(eid))return;
    $(eid).addEventListener('change',()=>{
      let v=$(eid).value;
      if(kind==='wall'&&eid==='p_h') v=Math.round((parseFloat(v)||2)*PX_PER_M)||WALL_H; // 米→像素
      else if(['x','y','w','d','h','rot','z0','temp','lampSize','lampW','lampD','openAngle'].includes(map[eid])) v=parseInt(v)||0;
      if(eid==='p_temp') v=Math.min(6500,Math.max(2200,v||3000));
      if(eid==='p_lampSize') v=Math.min(200,Math.max(20,v||52));
      if(eid==='p_lampW'||eid==='p_lampD') v=Math.min(200,Math.max(20,v||52));
      if(eid==='p_openAngle') v=Math.min(120,Math.max(0,v||0));
      if(kind==='wall'){ const sg=collectWallSegs().find(x=>x.k===id||x.sid===id); if(sg) setWallStyle(sg,{[map[eid]]:v}); renderPlan(); }
      else obj[map[eid]]=v;
      if(kind==='device'&&eid==='p_type'&&v==='ceiling'){
        obj.icon='ceiling-light'; obj.cat='light';
        obj.lampW=obj.lampW||obj.lampSize||52; obj.lampD=obj.lampD||obj.lampW;
        obj.lampShape=obj.lampShape||'round'; obj.lampColor=obj.lampColor||'#ffffff'; obj.lampSize=obj.lampW;
        obj.lampBodyColor=obj.lampBodyColor||'#33405a';
      }
      // 只改图标为吸顶灯时，也自动切到吸顶灯类型（避免图标是灯、样式却不是灯）
      if(kind==='device'&&eid==='p_icon'&&v==='ceiling-light'&&obj.type!=='ceiling'){
        obj.type='ceiling'; obj.cat='light';
        obj.lampW=obj.lampW||obj.lampSize||52; obj.lampD=obj.lampD||obj.lampW;
        obj.lampShape=obj.lampShape||'round'; obj.lampColor=obj.lampColor||'#ffffff'; obj.lampSize=obj.lampW;
        obj.lampBodyColor=obj.lampBodyColor||'#33405a';
        saveConfig(true); openProp(kind,id); renderPlan();
      }
      // 改成插座类型时，图标自动换成插座实拍图（已经是电源图标也一起换）
      if(kind==='device'&&eid==='p_type'&&v==='plug'&&(obj.icon!=='plug')){
        obj.icon='plug'; obj.cat=obj.cat||'other';
      }
      // 只把图标改成插座时，类型也跟着切到插座，避免图标是插座却不能开关
      if(kind==='device'&&eid==='p_icon'&&v==='plug'&&obj.type!=='plug'&&obj.type!=='sensor'){
        obj.type='plug';
        saveConfig(true); openProp(kind,id); renderPlan();
      }
      // 改成浴霸类型时，图标换浴霸、给默认 60×30 板面，并按所在房间的长墙对齐朝向
      if(kind==='device'&&eid==='p_type'&&v==='heater'){
        obj.icon='heater'; obj.cat=obj.cat||'env';
        obj.lampW=obj.lampW||60; obj.lampD=obj.lampD||30;
        const rr=CFG.rooms.find(x=>inRect(obj,x));
        obj.rot=rr&&rr.pts?longestWallAngle(rr.pts):(obj.rot||0);
        obj.lampColor=obj.lampColor||'#fff2d8'; obj.lampBodyColor=obj.lampBodyColor||'#e8ebef';
      }
      // 改成中央空调类型：默认 110×30 白色风管板，朝向按房间长墙
      if(kind==='device'&&eid==='p_type'&&v==='cac'){
        obj.icon='cac'; obj.cat=obj.cat||'env';
        obj.lampW=obj.lampW||110; obj.lampD=obj.lampD||30;
        obj.lampColor=obj.lampColor||'#9fd8ff'; obj.lampBodyColor=obj.lampBodyColor||'#f4f7fc';
        const rr=CFG.rooms.find(x=>inRect(obj,x));
        if(rr&&rr.pts&&obj.rot==null) obj.rot=longestWallAngle(rr.pts);
      }
      // 只把图标改成浴霸时，类型也跟着切过去，否则 3D 里仍是个图钉
      if(kind==='device'&&eid==='p_icon'&&v==='heater'&&obj.type!=='heater'){
        obj.type='heater'; obj.cat=obj.cat||'env';
        obj.lampW=obj.lampW||60; obj.lampD=obj.lampD||30;
        obj.rot=obj.rot||0;
        obj.lampColor=obj.lampColor||'#fff2d8'; obj.lampBodyColor=obj.lampBodyColor||'#e8ebef';
        saveConfig(true); openProp(kind,id); renderPlan();
      }
      // 图标选到中央空调时，类型跟着切过去，否则 3D 里只是个图钉
      if(kind==='device'&&eid==='p_icon'&&v==='cac'&&obj.type!=='cac'){
        obj.type='cac'; obj.cat=obj.cat||'env';
        obj.lampW=obj.lampW||110; obj.lampD=obj.lampD||30;
        obj.lampColor=obj.lampColor||'#9fd8ff'; obj.lampBodyColor=obj.lampBodyColor||'#f4f7fc';
        const rr=CFG.rooms.find(x=>inRect(obj,x));
        if(obj.rot==null) obj.rot=rr&&rr.pts?longestWallAngle(rr.pts):0;
        saveConfig(true); openProp(kind,id); renderPlan();
      }
      // 吸油烟机：图标或类型切过来时补上吊装尺寸（宽/深/离地），否则 3D 里没有机身
      if(kind==='device'&&((eid==='p_icon'&&v==='hood')||(eid==='p_type'&&v==='hood'))){
        obj.type='hood'; obj.icon='hood'; obj.cat=obj.cat||'env';
        obj.lampW=+obj.lampW||72; obj.lampD=+obj.lampD||44;
        if(obj.z0==null||+obj.z0<60) obj.z0=150;
        const rr=CFG.rooms.find(x=>inRect(obj,x));
        if(obj.rot==null) obj.rot=rr&&rr.pts?longestWallAngle(rr.pts):0;
        saveConfig(true); openProp(kind,id); renderPlan();
      }
      // 从吸顶灯改成其它类型时，把图标从吸顶灯换回普通灯泡
      if(kind==='device'&&eid==='p_type'&&v!=='ceiling'&&obj.icon==='ceiling-light'){ obj.icon='light'; }
      if(kind==='device'&&eid==='p_lampW'&&obj.type==='ceiling'){
        obj.lampSize=v;
        // 圆形 / 正方形只有单一尺寸，深度跟随宽度；长方形保持独立
        if((obj.lampShape||'round')!=='rect'){ obj.lampD=v; if($('p_lampD')) $('p_lampD').value=v; }
      }
      if(kind==='device'&&eid==='p_lampD'&&obj.type==='ceiling'&&(obj.lampShape||'round')!=='rect'){
        // 只有长方形能改 D，其它形状 D 始终等于 W
        obj.lampD=obj.lampW||obj.lampSize||52; if($('p_lampD')) $('p_lampD').value=obj.lampD;
      }
      if(kind==='device'&&eid==='p_lampShape'&&obj.type==='ceiling'){
        if(v==='rect'){
          // 切成长方形时给个明显不同的深度，立即看出是长方形
          if(!obj.lampD||obj.lampD===(obj.lampW||obj.lampSize||52)) obj.lampD=Math.max(20,Math.round((obj.lampW||obj.lampSize||52)*0.6));
        }else{
          obj.lampD=obj.lampW||obj.lampSize||52;
        }
        if($('p_lampD')) $('p_lampD').value=obj.lampD;
      }
      saveConfig(true);
      if(map[eid]==='type'||eid==='p_floor'||eid==='p_lampType'||eid==='p_wintype'){ openProp(kind,id); }
      // 家具：尺寸、离地、门数、颜色改了要重画 3D（原来只重画 2D 编辑层，3D 要等下次刷新才变）
      if(kind==='furn'&&['w','d','h','rot','z0','doors','x','y'].includes(map[eid])) renderPlan();
      if(kind==='room'&&(eid==='p_floor'||eid==='p_floorColor'||eid==='p_lampType'||eid==='p_temp')) renderPlan();
      if(kind==='window'&&(eid==='p_openAngle'||eid==='p_hinge'||eid==='p_doorColor'||eid==='p_doorFrame')) renderPlan();
      if(kind==='device'&&(eid==='p_lampW'||eid==='p_lampD'||eid==='p_lampShape'||eid==='p_lampColor'||eid==='p_lampBody'||eid==='p_rot'||eid==='p_x'||eid==='p_y'||eid==='p_type'||(obj.type==='hood'&&eid==='p_z0'))){ renderPlan(); if(eid==='p_lampShape'||eid==='p_lampW'||eid==='p_rot') openProp(kind,id); }
      renderEditCanvas();
    });
  });
  if($('p_furnColor')) $('p_furnColor').addEventListener('input',()=>{
    if(kind!=='furn') return;
    const h=$('p_furnColor').value;
    const base=hexRgba(h,.95);
    if(!base) return;
    obj.c2=base;                       // 正面：取用户选的颜色
    obj.c1=rgbaShift(base,.14);        // 顶面亮一档，顶板再亮一点，立体感才出得来
    saveConfig(true); renderPlan(); renderEditCanvas();
  });
  if($('p_wintype')) $('p_wintype').addEventListener('change',()=>{
    if(kind!=='window')return;
    const p=winPreset($('p_wintype').value);
    obj.type=p.key; obj.h=p.h; obj.z0=p.z0;
    if(p.key==='door'||p.key==='aludoor'){
      // 从门洞/窗户切到门扇类时，默认给个半开角度，一眼能看出是门扇
      if(!obj.openAngle) obj.openAngle=70;
      if(!obj.hinge) obj.hinge='left';
      if(p.key==='aludoor'){
        if(!/^#[0-9a-fA-F]{6}$/.test(obj.doorColor||'')) obj.doorColor='#f5f7fa';
        if(!/^#[0-9a-fA-F]{6}$/.test(obj.doorFrameColor||'')) obj.doorFrameColor='#e6eaf0';
      }else{
        if(!/^#[0-9a-fA-F]{6}$/.test(obj.doorColor||'')) obj.doorColor='#b28c62';
        if(!/^#[0-9a-fA-F]{6}$/.test(obj.doorFrameColor||'')) obj.doorFrameColor='#787f8b';
      }
    }
    if(p.key==='opening'){
      obj.openAngle=0;
      if(!/^#[0-9a-fA-F]{6}$/.test(obj.doorFrameColor||'')) obj.doorFrameColor='#787f8b';
    }
    if(!obj.name||WIN_PRESETS.some(w=>w.name===obj.name)) obj.name=p.name;
    renderEditCanvas(); openProp(kind,id); saveConfig(true); toast('已切换为「'+p.name+'」');
  });
  if($('p_furnkey')) $('p_furnkey').addEventListener('change',()=>{
    if(kind!=='furn')return;
    const p=presetOf($('p_furnkey').value);
    obj.key=p.key; obj.w=p.w; obj.d=p.d; obj.h=p.h; obj.c1=p.c1; obj.c2=p.c2;
    obj.z0=+p.z0||0;                        // 油烟机等吊挂家具带上默认离地高度，地板家具归零
    if(!obj.name||FURN_PRESETS.some(f=>f.name===obj.name)) obj.name=p.name;
    renderEditCanvas(); openProp(kind,id); saveConfig(true); toast('已切换家具类型');
  });
  if($('p_addv')) $('p_addv').addEventListener('click',()=>{
    if(kind!=='room')return;
    setAddVtxMode(!addVtxMode);
    openProp(kind,id);
  });
  if($('p_vtx')){
    $('p_vtx').addEventListener('change',()=>{
      selVtx=+$('p_vtx').value;
      renderEditCanvas(); syncVtxProp();
    });
    const applyVtx=()=>{
      if(kind!=='room'||!obj.pts[selVtx])return;
      const nx=Math.max(0,Math.min(1000,parseInt($('p_vx').value)||0));
      const ny=Math.max(0,Math.min(880,parseInt($('p_vy').value)||0));
      const oldStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
      obj.pts[selVtx]=[nx,ny]; syncRoomBox(obj); migrateWallStyles(oldStyles); renderPlan();
      renderEditCanvas(); syncVtxProp(); saveConfig(true);
    };
    $('p_vx').addEventListener('change',applyVtx);
    $('p_vy').addEventListener('change',applyVtx);
    [$('p_vx'),$('p_vy')].forEach(inp=>inp&&inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); inp.blur(); } }));
  }
  if($('p_delv')) $('p_delv').addEventListener('click',()=>{
    if(kind!=='room')return;
    if(obj.pts.length<=3){ toast('房间至少保留 3 个顶点'); return; }
    const oldStyles=JSON.parse(JSON.stringify(CFG.wallStyles||{}));
    obj.pts.splice(selVtx,1); selVtx=Math.max(0,Math.min(selVtx,obj.pts.length-1));
    syncRoomBox(obj); migrateWallStyles(oldStyles); renderPlan(); renderEditCanvas(); openProp(kind,id); saveConfig(true); toast('已删除该顶点');
  });
  if($('p_delwall')) $('p_delwall').addEventListener('click',()=>{
    if(kind!=='wall')return;
    const sg=collectWallSegs().find(x=>x.k===id||x.sid===id); if(sg) setWallStyle(sg,{type:'none'});
    saveConfig(true); renderPlan(); renderEditCanvas(); openProp('wall',sg?sg.sid:id); toast('已设为无墙；重新设为玻璃/实墙可恢复');
  });
  if($('p_del')) $('p_del').addEventListener('click',()=>{
    if(kind==='room') CFG.rooms=CFG.rooms.filter(r=>r.id!==id);
    else if(kind==='device') CFG.devices=CFG.devices.filter(d=>d.id!==id);
    else if(kind==='furn') CFG.furn=(CFG.furn||[]).filter(f=>f.id!==id);
    else if(kind==='window') CFG.windows=(CFG.windows||[]).filter(w=>w.id!==id);
    else CFG.badges=(CFG.badges||[]).filter(b=>b.id!==id);
    selEdit=null; selVtx=-1; closeProp(); renderEditCanvas(); saveConfig(true); toast('已删除');
  });
}
function syncPropPos(obj){ if($('p_x'))$('p_x').value=obj.x; if($('p_y'))$('p_y').value=obj.y; if($('p_w'))$('p_w').value=obj.w; if($('p_d'))$('p_d').value=obj.d; if($('p_h'))$('p_h').value=obj.h; if($('p_rot'))$('p_rot').value=obj.rot||0; }
function closeProp(){ $('propPanel').classList.remove('open'); }
$('closeProp').addEventListener('click',()=>{ closeProp(); selEdit=null; renderEditCanvas(); });

/* 选择实体后同步按钮上的显示文字（隐藏 select 已经通过 change 事件把值写进 CFG） */
$('propBody').addEventListener('change',e=>{
  const selEl=e.target.closest('select.ent-native[data-type]'); if(!selEl) return;
  entFieldLabel(selEl.id);
});

$('editbar').addEventListener('click',e=>{
  const b=e.target.closest('[data-op]'); if(!b)return;
  const op=b.dataset.op;
  if(op==='done'){ exitEdit(); }
  else if(op==='image'){ $('imgInput').click(); }
  else if(op==='import'){ $('cfgInput').click(); }
  else if(op==='export'){ exportCfg(); }
  else if(op==='save'){ saveConfig(); }
  else if(op==='resetCfg'){ if(confirm('恢复默认布局？当前编辑将被覆盖（建议先导出备份）')){ CFG=defaultConfig(); saveConfig(true); renderEditCanvas(); toast('已恢复默认'); } }
  else if(op==='addvtx'){ setAddVtxMode(!addVtxMode); }
  else if(op==='snap'){ CFG.snap=CFG.snap===false; syncModeBtns(); saveConfig(true); toast(CFG.snap?'吸附已开启：顶点自动对齐网格与相邻房间':'吸附已关闭：顶点可放在任意位置'); }
  else if(op==='dims'){ CFG.showDims=CFG.showDims===false; syncModeBtns(); renderEditCanvas(); saveConfig(true); }
  else if(op==='labels'){ CFG.showLabels=CFG.showLabels===false; syncModeBtns(); renderEditCanvas(); saveConfig(true); }
  else if(op==='room'){ const r={id:uid('r'),name:'新房间',x:400,y:400,w:180,h:140,pts:[[400,400],[580,400],[580,540],[400,540]],color:'#7cc4ff'}; CFG.rooms.push(r); selEdit={type:'room',id:r.id}; selVtx=0; renderEditCanvas(); openProp('room',r.id); saveConfig(true); toast('双击房间任意位置可加顶点，或在右侧输入 X/Y 精确定位'); }
  else if(op==='device'){ const d={id:uid('d'),name:'新设备',x:500,y:450,icon:'light',type:'switch',cat:'light',entity:''}; CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true); }
  else if(op==='ceiling'){
    const r=(selEdit&&selEdit.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null)||CFG.rooms.find(x=>pointInPoly(500,450,x.pts));
    const cc=r?polyCenter(r.pts):{x:500,y:450};
    const d={id:uid('d'),name:'吸顶灯',x:Math.round(cc.x),y:Math.round(cc.y),icon:'ceiling-light',type:'ceiling',cat:'light',entity:'',lampW:52,lampD:52,lampShape:'round',lampColor:'#ffffff',lampBodyColor:'#33405a'};
    CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true);
    toast('已添加吸顶灯：拖动可改位置，右侧可调长宽 / 形状 / 颜色');
  }
  else if(op==='cac'){
    const r=(selEdit&&selEdit.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null)||CFG.rooms.find(x=>pointInPoly(500,450,x.pts));
    const cc=r?polyCenter(r.pts):{x:500,y:450};
    const rot=r&&r.pts?longestWallAngle(r.pts):0;
    const d={id:uid('d'),name:'中央空调',x:Math.round(cc.x),y:Math.round(cc.y),icon:'cac',type:'cac',cat:'env',entity:'',lampW:110,lampD:30,rot,lampColor:'#9fd8ff',lampBodyColor:'#f4f7fc'};
    CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true);
    toast('已添加中央空调：白色吸顶风管板，绑定 climate 实体后可开关/调温');
  }
  else if(op==='hood'){
    const r=(selEdit&&selEdit.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null)||CFG.rooms.find(x=>pointInPoly(500,450,x.pts));
    const cc=r?polyCenter(r.pts):{x:500,y:450};
    const rot=r&&r.pts?longestWallAngle(r.pts):0;
    const d={id:uid('d'),name:'吸油烟机',x:Math.round(cc.x),y:Math.round(cc.y),icon:'hood',type:'hood',cat:'env',entity:'',lampW:72,lampD:44,z0:150,rot};
    CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true);
    toast('已添加吸油烟机（设备）：绑定 switch 后可直接开关，右侧可调宽度/深度/挂高');
  }
  else if(op==='plug'){
    const r=(selEdit&&selEdit.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null)||CFG.rooms.find(x=>pointInPoly(500,450,x.pts));
    const cc=r?polyCenter(r.pts):{x:500,y:450};
    const d={id:uid('d'),name:'插座',x:Math.round(cc.x+40),y:Math.round(cc.y+40),icon:'plug',type:'plug',cat:'other',entity:''};
    CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true);
    toast('已添加插座：右侧绑定 switch 实体后可直接开关');
  }
  else if(op==='heater'){
    const r=(selEdit&&selEdit.type==='room'?CFG.rooms.find(x=>x.id===selEdit.id):null)||CFG.rooms.find(x=>pointInPoly(500,450,x.pts));
    const cc=r?polyCenter(r.pts):{x:500,y:450};
    const rot=r&&r.pts?longestWallAngle(r.pts):0;
    const d={id:uid('d'),name:'浴霸',x:Math.round(cc.x),y:Math.round(cc.y),icon:'heater',type:'heater',cat:'env',entity:'',lampW:60,lampD:30,rot,lampColor:'#fff2d8',lampBodyColor:'#e8ebef'};
    CFG.devices.push(d); selEdit={type:'device',id:d.id}; renderPlan(); renderEditCanvas(); openProp('device',d.id); saveConfig(true);
    toast('已添加浴霸：板面朝向按房间长墙对齐 '+rot+'°，右侧可再微调');
  }
  else if(op==='badge'){ CFG.badges=CFG.badges||[]; const b2={id:uid('b'),name:'新徽章',x:150,y:250,icon:'sun',entity:'',unit:''}; CFG.badges.push(b2); selEdit={type:'badge',id:b2.id}; renderEditCanvas(); openProp('badge',b2.id); saveConfig(true); }
  else if(op==='furn'){
    CFG.furn=CFG.furn||[]; const p=presetOf('sofa');
    const f={id:uid('f'),key:p.key,name:p.name,x:460,y:420,w:p.w,d:p.d,h:p.h,z0:(+p.z0||0),rot:0,c1:p.c1,c2:p.c2};
    CFG.furn.push(f); selEdit={type:'furn',id:f.id}; renderEditCanvas(); openProp('furn',f.id); saveConfig(true);
    toast('已添加家具，可拖动位置、在右侧改类型和尺寸');
  }
  else if(op==='window'||op==='door'||op==='aludoor'||op==='opening'){
    CFG.windows=CFG.windows||[];
    const p=winPreset(op==='door'?'door':(op==='aludoor'?'aludoor':(op==='opening'?'opening':'normal')));
    const isAlu=p.key==='aludoor';
    const w={id:uid('win'),type:p.key,name:p.name,x:420,y:360,w:p.w,d:6,h:p.h,z0:p.z0,rot:0,
      openAngle:(p.key==='door'||isAlu)?70:0,hinge:'left',
      doorColor:isAlu?'#f5f7fa':'#b28c62',doorFrameColor:isAlu?'#e6eaf0':'#787f8b'};
    CFG.windows.push(w); selEdit={type:'window',id:w.id}; renderEditCanvas(); openProp('window',w.id); saveConfig(true);
    toast(op==='door'?'已添加房门；可拖动到墙上并旋转':(op==='aludoor'?'已添加铝塑门（白色型材+整片玻璃）':(op==='opening'?'已添加门洞（无门扇），拖到墙上即可开孔':'已添加窗户；可在右侧切换类型')));
  }
  else if(op==='badgeReset'){
    if(!(CFG.badges||[]).length) return toast('还没有徽章，先在「+徽章」里添加');
    CFG.badges.forEach(b=>{ delete b.bx; delete b.by; delete b._clamp; });
    badgeEditSnap=null;            // 明确归位：退出编辑时不要再还原
    saveConfig(true); paintBadges(); renderEditCanvas();
    toast('徽章已放回顶部一行，可在 3D 视图里按住拖动');
  }
  else if(op==='del'){ deleteSelected(); }
});
function deleteSelected(){
  if(!selEdit) return toast('请先选中要删除的房间 / 家具 / 设备 / 窗户 / 徽章');
  const {kind,id}=selEdit;
  if(kind==='room') CFG.rooms=CFG.rooms.filter(r=>r.id!==id);
  else if(kind==='device') CFG.devices=CFG.devices.filter(d=>d.id!==id);
  else if(kind==='furn') CFG.furn=(CFG.furn||[]).filter(f=>f.id!==id);
  else if(kind==='wall'){ const sg=collectWallSegs().find(x=>x.k===id||x.sid===id); if(sg) setWallStyle(sg,{type:'none'}); renderPlan(); }
  else if(kind==='window') CFG.windows=(CFG.windows||[]).filter(w=>w.id!==id);
  else CFG.badges=(CFG.badges||[]).filter(b=>b.id!==id);
  selEdit=null; selVtx=-1; closeProp(); renderEditCanvas(); saveConfig(true); toast('已删除选中元素');
}
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&addVtxMode){ setAddVtxMode(false); return; }
  if((e.key==='Delete'||e.key==='Backspace')&&selEdit&&editing){
    const tag=document.activeElement?.tagName;
    if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA') return;
    e.preventDefault(); deleteSelected();
  }
});
$('imgInput').addEventListener('change',e=>{
  const file=e.target.files[0]; if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const maxW=1400, scale=Math.min(1,maxW/img.width);
      const cv=document.createElement('canvas'); cv.width=Math.round(img.width*scale); cv.height=Math.round(img.height*scale);
      cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
      CFG.image=cv.toDataURL('image/jpeg',0.82);
      saveConfig(true); renderEditCanvas(); toast('户型图已导入，可拖动元素对齐');
    };
    img.src=reader.result;
  };
  reader.readAsDataURL(file); e.target.value='';
});
function exportCfg(){
  const blob=new Blob([JSON.stringify(CFG,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download=(CFG.title||'我的家')+'.plan3d.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000); toast('项目已导出');
}
$('cfgInput').addEventListener('change',e=>{
  const file=e.target.files[0]; if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{
    try{ CFG=normalize(JSON.parse(reader.result)); saveConfig(true); renderEditCanvas(); toast('项目已导入'); }
    catch(err){ toast('导入失败：JSON 格式错误'); }
  };
  reader.readAsText(file); e.target.value='';
});

/* ---------- HA WebSocket 实时状态推送 ---------- */
let ws=null, wsRetry=0, wsSubId=1, liveTimer=null, fallbackTimer=null;
function setConn(ok,label){
  const el=$('connStatus'); if(!el)return;
  el.classList.toggle('off',!ok);
  const sp=el.querySelector('span'); if(sp) sp.textContent=label||(ok?'已连接':'连接异常');
}
/* 收到单个实体状态变化后，做增量 UI 更新（不重建整个场景，避免打断拖动/编辑） */
/* 拖动/缩放过程中不跟着 WebSocket 刷新：applyLiveState 要重算每个房间的地板颜色、
   房间标签、空调气流，几十次 DOM 查询 + 样式写入，插在拖动帧里就是卡顿尖峰。
   拖动期间只记一个标记，松手后补一次。 */
let livePending=false;
function gestureBusy(){ return dragging || !!lampDragId || !!dragMode || !!bdrag; }
function flushLive(){ if(livePending){ livePending=false; try{ applyLiveState(); }catch(e){} } }
function applyLiveState(){
  if(gestureBusy()){ livePending=true; return; }
  // 房间地板颜色 + 标签灯 + 吸顶灯
  CFG.rooms.forEach(r=>{
    const tint=roomLightTint(r), on=tint.on, lcol=tint.color;
    const ls=lightState(r);
    const poly=$('plan').querySelector(`polygon.room-floor[data-room="${r.id}"]`);
    if(poly){
      poly.setAttribute('class',`room-floor ${on?'lit':''}`);
      poly.style.setProperty('--fc',hexA(lcol,.55));
      poly.style.fill=on?hexA(lcol,.26):'transparent';
      poly.style.stroke=on?hexA(lcol,.55):'transparent';
    }
    const el=$('lab-'+r.id);
    if(el){
      const info=roomInfo(r);
      const dot=el.querySelector('.rm-dot'); if(dot) dot.className='rm-dot '+(info.active?'':'idle');
      const small=el.querySelector('small'); if(small) small.textContent=(info.temp?info.temp+' · ':'')+(info.total?info.active+'/'+info.total:'');
      el.classList.toggle('lit',ls.on);
      const btn=el.querySelector('.room-light-btn');
      if(btn){ btn.classList.toggle('on',ls.on); btn.title=ls.on?'关灯':'开灯'; }
    }
    // 空调设备气流随状态更新（.on 管指示灯，.blow 管送风）
    $('plan').querySelectorAll(`.ac3d[data-room-id="${r.id}"]`).forEach(ac=>{
      const d=CFG.devices.find(x=>x.id===ac.dataset.dev);
      if(!d) return;
      const st=devState(d);
      ac.classList.toggle('on',st.on);
      ac.classList.toggle('blow',!!st.air);
    });
  });
  // 设备型吸顶灯：按 HA 状态实时亮灭，颜色使用设备自定义灯色
  (CFG.devices||[]).filter(d=>d.type==='ceiling').forEach(d=>{
    const lamp=$('plan').querySelector(`.lamp3d[data-dev="${d.id}"]`);
    if(!lamp)return;
    const on=devState(d).on;
    lamp.classList.toggle('on',on);
    lamp.style.setProperty('--lcol',/^#[0-9a-fA-F]{6}$/.test(d.lampColor||'')?d.lampColor:'#ffffff');
    lamp.title=esc(d.name||'吸顶灯')+' · '+(on?'点击关灯':'点击开灯');
  });
  // 浴霸：跟着 HA 的启停实时亮灭（面板 + 格栅 + 地面光斑挂在 .on 上，送风动画挂在 .blow 上）
  (CFG.devices||[]).filter(d=>isBathHeater(d)||isCeilAC(d)).forEach(d=>{
    const hv=$('plan').querySelector(`.heater3d[data-dev="${d.id}"]`);
    if(!hv)return;
    const st=devState(d), on=st.on;
    const cac=isCeilAC(d);
    hv.classList.toggle('on',on);
    hv.classList.toggle('lit',!!st.lit);    // 照明单独一路：配对灯亮就点亮面板
    hv.classList.toggle('blow',!!st.air);   // 只开照明时 on=true 但 air=false → 不吹风
    hv.style.setProperty('--hcol',/^#[0-9a-fA-F]{6}$/.test(d.lampColor||'')?d.lampColor:(cac?'#9fd8ff':'#fff2d8'));
    hv.style.setProperty('--hair',airTint(d));   // 制热暖 / 吹风换气冷，随 preset 实时变
    hv.title=esc(d.name||(cac?'中央空调':'浴霸'))+' · '+st.label;
  });
  // 设备 marker / 徽章 / 列表 / 详情 / HUD 重建（这些不在 3D 拖动路径上）
  renderMarkersInto();
  renderBadgesInto();
  renderDevList(); renderDetail(); updateHud();
}
/* 只替换 marker 与徽章的容器内容，保留 plan 的视角变换 */
function renderMarkersInto(){
  const wrap=$('markersWrap'); if(wrap) wrap.innerHTML=renderMarkers();
  bbInvalidate();
}
function renderBadgesInto(){
  paintBadges();
}
/* 徽章重绘：卡片位置由数据（bx/by）决定，编辑态顺带重算画布顶部让位 */
function paintBadges(){
  const bl=$('badgeLayer'); if(!bl) return;
  if(bdrag) return;              // 正在拖：别把拖动中的元素重建成新的
  bl.innerHTML=renderBadges3D();
  if(badgePutBack()) bl.innerHTML=renderBadges3D();   // 有徽章越界/被面板挡住时拖回可放范围，重排一次
  if(document.body.classList.contains('editing')) syncEditTop();
}
/* 合并短时间内的多次状态变化，避免频繁重绘 */
function scheduleLive(){
  clearTimeout(liveTimer);
  liveTimer=setTimeout(()=>{ try{applyLiveState();}catch(e){console.error(e);} },60);
}
function connectWS(){
  try{
    if(ws && (ws.readyState===0||ws.readyState===1)) return;
    const proto=location.protocol==='https:'?'wss:':'ws:';
    const sock=new WebSocket(proto+'//'+location.host+'/api/websocket');
    ws=sock;
    let authed=false;
    sock.onmessage=ev=>{
      let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
      if(m.type==='auth_required'){
        sock.send(JSON.stringify({type:'auth',access_token:getToken()}));
      }else if(m.type==='auth_ok'){
        authed=true; wsRetry=0; setConn(true,'实时已连接');
        sock.send(JSON.stringify({id:wsSubId,type:'subscribe_events',event_type:'state_changed'}));
      }else if(m.type==='auth_invalid'){
        setConn(false,'认证失败'); try{sock.close();}catch(e){}
      }else if(m.type==='event' && m.event && m.event.event_type==='state_changed'){
        const d=m.event.data||{}, eid=d.entity_id;
        const ns=d.new_state;
        if(ns){ states[eid]=ns; const i=entityList.findIndex(x=>x.id===eid); if(i>=0) entityList[i].state=ns.state; }
        else { delete states[eid]; }
        scheduleLive();
      }
    };
    sock.onclose=()=>{
      if(ws===sock) ws=null;
      setConn(false,'重连中…');
      const delay=Math.min(1000*Math.pow(1.6,wsRetry++),15000);
      setTimeout(connectWS,delay);
    };
    sock.onerror=()=>{ /* onclose 会处理重连 */ };
  }catch(e){ setConn(false,'连接异常'); setTimeout(connectWS,3000); }
}

/* ---------- 刷新 / 初始化 ---------- */
async function refresh(){
  try{
    await fetchStates();
    renderPlan(); renderDevList(); renderDetail(); updateHud();
    if(editing) renderEditCanvas();
    if(!ws || ws.readyState>1) setConn(true,'已连接');
  }catch(e){ if(!ws || ws.readyState>1) setConn(false,'连接异常'); console.error(e); }
}
function init(){
  renderScenes(); renderPlan(); calcBase(); renderDevList(); refresh();   // 先出户型再算缩放：校正要量真实内容
  connectWS();
  // 低频兜底：WebSocket 意外断开且重连失败时，仍能最终同步（不影响实时性）
  fallbackTimer=setInterval(()=>{ if(!ws||ws.readyState>1) refresh(); },30000);
  setTimeout(()=>$('hint').classList.add('hide'),8000);
}
init();
