function installStyleUI(ctx){
 const CSS='.teacher-style-launch{border:1px solid #8daec766;border-radius:6px;padding:4px 8px;background:transparent;color:inherit;font:inherit;cursor:pointer;font-size:12px}.teacher-style-backdrop{position:fixed;inset:0;background:#172a4030;z-index:1100;display:flex;justify-content:flex-end;padding:70px 22px 22px}.teacher-style-panel{box-sizing:border-box;width:min(460px,100%);overflow:auto;background:var(--color-background,#fff);color:var(--color-text,#25364a);border:1px solid #94a3b82e;border-radius:16px;padding:22px;box-shadow:0 12px 48px #1020302e;font-size:14px;line-height:1.65}.teacher-style-panel h2{font-size:18px;margin:0}.teacher-style-panel header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.teacher-style-panel button{border:1px solid #8daec788;border-radius:6px;padding:6px 10px;background:transparent;color:inherit;cursor:pointer;font:inherit}.teacher-style-panel button:disabled{opacity:.5;cursor:default}.teacher-style-option{display:flex;gap:9px;align-items:flex-start;width:100%;box-sizing:border-box;text-align:left;margin:10px 0;padding:10px;border:1px solid #94a3b82e;border-radius:8px;cursor:pointer;background:transparent;font:inherit}.teacher-style-option.checked{border-color:#6797bf;background:rgba(103,151,191,.08)}.teacher-style-dot{width:14px;height:14px;border-radius:50%;border:1px solid #8daec7;flex:none;margin-top:3px;box-sizing:border-box}.teacher-style-option.checked .teacher-style-dot{border:4px solid #426f95}.teacher-style-option strong{display:block;font-size:14px}.teacher-style-option small{display:block;color:#64748b;font-size:12px;margin-top:2px}.teacher-style-note{font-size:12px;color:#64748b}.teacher-style-error{color:#ba3838;white-space:pre-wrap}';
 const style=document.createElement('style');style.textContent=CSS;document.head.append(style);ctx.effect(()=>()=>style.remove());
 async function request(sessionId,payload){
  const binding=ctx.sessions.binding(sessionId),session=binding?.session,feed=binding?.eventSource;
  if(!session||!feed)throw Error('当前会话不可用。');
  const requestId=crypto.randomUUID();let unsubscribe,timer;
  const landed=new Promise((resolve,reject)=>{
   const check=()=>{
    for(const record of feed.getSnapshot().entries){
     const e=record.event??record,text=e.type==='command/done'?(e.data?.text??e.data?.outcome?.text):null;
     if(typeof text!=='string'||!text.startsWith('{"teacherStyle":'))continue;
     let m;try{m=JSON.parse(text).teacherStyle;}catch{continue;}
     if(m?.requestId===requestId){m.error?reject(Error(m.error)):resolve(m);return;}
    }
   };
   unsubscribe=feed.subscribe(check);timer=setTimeout(()=>reject(Error('教学风格设置未完成，请稍后重试。')),20000);check();
  });landed.catch(()=>{});
  try{
   const res=await session.command('/teacher-style '+JSON.stringify({...payload,requestId}));
   if(!res.ok||!res.value?.matched)throw Error(res.error?.message??'教学风格命令尚未加载，请正常退出并重开桌面客户端。');
   return await landed;
  }finally{clearTimeout(timer);unsubscribe?.();}
 }
 function Launcher(props){
  const preset=props.useSessions(s=>s.byId[props.sessionId]?.projectionValues?.agentPreset);
  const [open,setOpen]=useState(false),[styles,setStyles]=useState([]),[current,setCurrent]=useState('default'),[loadError,setLoadError]=useState('');
  function refresh(){
   return request(props.sessionId,{action:'list'}).then(value=>{setStyles(value.styles??[]);setCurrent(value.current??'default');setLoadError('');}).catch(e=>{setLoadError(e.message??String(e));});
  }
  useEffect(()=>{
   if(!isTeacher(preset))return;
   let alive=true;
   request(props.sessionId,{action:'list'}).then(value=>{if(!alive)return;setStyles(value.styles??[]);setCurrent(value.current??'default');setLoadError('');}).catch(e=>{if(alive)setLoadError(e.message??String(e));});
   return()=>{alive=false;};
  },[props.sessionId,preset]);
  if(!isTeacher(preset))return null;
  const label=styles.find(x=>x.id===current)?.label??'标准教师';
  async function change(styleId){
   const value=await request(props.sessionId,{action:'set',styleId});
   setStyles(value.styles??styles);setCurrent(value.current??styleId);setLoadError('');
  }
  return h('div',null,
   h('button',{type:'button',className:'teacher-style-launch',onClick:()=>{setOpen(true);refresh();},title:'教师模式教学风格；对本机所有教师会话生效'},'风格：'+label),
   open?createPortal(h(Panel,{...props,styles,current,change,loadError,onClose:()=>setOpen(false)}),document.body):null);
 }
 function Panel(props){
  const [saving,setSaving]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
   const key=e=>{if(e.key==='Escape'){e.preventDefault();props.onClose();}};
   document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[props.onClose]);
  async function choose(styleId){
   if(saving)return;
   setSaving(styleId);setError('');
   try{await props.change(styleId);}catch(e){setError(e.message??String(e));}finally{setSaving('');}
  }
  return h('div',{className:'teacher-style-backdrop',onMouseDown:e=>{if(e.target===e.currentTarget)props.onClose();}},
   h('section',{className:'teacher-style-panel',role:'dialog','aria-modal':true,'aria-label':'教师模式教学风格'},
    h('header',null,h('h2',null,'教学风格'),h('button',{type:'button',onClick:props.onClose,'aria-label':'关闭教学风格'},'关闭')),
    h('p',{className:'teacher-style-note'},'对本机所有教师会话生效；切换后下一条回答生效。核心教师规则、知识核对和当轮要求不受风格覆盖。'),
    props.loadError?h('p',{className:'teacher-style-error',role:'alert'},props.loadError):null,
    error?h('p',{className:'teacher-style-error',role:'alert'},error):null,
    ...props.styles.map(item=>h('button',{key:item.id,type:'button',className:'teacher-style-option'+(props.current===item.id?' checked':''),disabled:!!saving,onClick:()=>choose(item.id),'aria-pressed':props.current===item.id},
     h('span',{className:'teacher-style-dot','aria-hidden':true}),
     h('span',null,h('strong',null,item.label),item.description?h('small',null,item.description):null))),
    saving?h('p',{className:'teacher-style-note',role:'status'},'正在保存…'):null
   ));
 }
 ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',id:'teacher-style',order:11},Launcher));
 return {};
}
