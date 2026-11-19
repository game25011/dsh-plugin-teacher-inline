
const {createElement:h,useState,useEffect,useLayoutEffect,useRef,useSyncExternalStore,useMemo}=require('react');
const {createPortal}=require('react-dom');
__PROTOCOL__
__HIGHLIGHT__
__STUDY_CLIENT__
__STYLE_CLIENT__
const STYLE=`
.teacher-inline-root {position:relative}
.teacher-inline-bail{position:fixed;left:16px;bottom:16px;z-index:1300;max-width:min(420px,calc(100vw - 32px));padding:8px 12px;border:1px solid #c9a22766;border-radius:10px;background:#fffbe8;color:#5a4600;font-size:12px;line-height:1.5;box-shadow:0 6px 20px #142b4520}
.teacher-inline-selection{position:fixed;z-index:1200;display:flex;flex-direction:column;align-items:stretch;width:230px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;gap:2px;padding:6px;border:1px solid #94a3b83d;border-radius:12px;background:var(--color-background,#fff);color:var(--color-text,#25364a);box-shadow:0 8px 28px #142b4526;font-size:13px;line-height:1.4}
.teacher-inline-selection button{display:flex;align-items:center;gap:10px;min-height:34px;padding:7px 10px;text-align:left;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer;font:inherit}.teacher-inline-selection button span{flex:1}.teacher-inline-selection kbd,.teacher-inline-selection small{color:var(--color-text-muted,#64748b);font-size:11px;font-family:inherit}.teacher-menu-icon{width:16px;height:16px;flex:none;color:var(--color-text-muted,#64748b)}.teacher-menu-heading{padding:8px 10px 4px;color:var(--color-text-muted,#64748b);font-size:11px}.teacher-menu-separator{height:1px;background:#94a3b82e;margin:4px 6px}
.teacher-inline-selection button:hover{background:rgba(103,151,191,.13)}
.teacher-inline-selection button:focus-visible{outline:2px solid #6797bf}
.teacher-inline-tools {display:flex;gap:8px;align-items:center;color:var(--color-text-muted,#64748b);font-size:13px}
.teacher-inline-tools button,.teacher-inline-card button {cursor:pointer;padding:5px 10px;border-radius:7px;border:1px solid #8ca0b566;background:transparent;color:inherit}
.teacher-inline-card{border:1px solid #8daec733;border-left:3px solid #8daec7;margin:12px 0;padding:12px 14px;background:rgba(90,148,193,.045);border-radius:10px;font-size:inherit;line-height:1.65;overflow-wrap:anywhere}.teacher-inline-composer{box-shadow:0 3px 14px #142b450a}.teacher-inline-composer-heading{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:13px;color:var(--color-text-muted,#64748b)}
.teacher-inline-card blockquote{font-size:13px;color:var(--color-text-muted,#64748b);margin:5px 0 10px;padding-left:10px;border-left:2px solid #94a3b855}
.teacher-inline-card textarea{display:block;width:100%;min-height:72px;margin:8px 0;padding:8px;border:1px solid #94a3b888;border-radius:7px;background:transparent;color:inherit;resize:vertical}
.teacher-inline-question{font-weight:600;margin-bottom:10px;white-space:pre-wrap}
.teacher-inline-error{color:#ba3838;white-space:pre-wrap}
.teacher-inline-status{font-size:12px;color:#64748b}
.teacher-inline-card .teacher-inline-card{margin-left:3px}
.teacher-inline-anchor{scroll-margin-top:80px}
.teacher-inline-source-link{display:inline-flex;align-items:center;gap:5px;margin:3px 0;padding:3px 8px;border:1px solid #8daec766;border-radius:5px;background:rgba(103,151,191,.08);color:inherit;cursor:pointer;font:inherit;font-size:12px}
.teacher-inline-source-link:focus-visible,.teacher-inline-card:focus-visible{outline:2px solid #6797bf;outline-offset:3px}
.teacher-inline-card[data-teacher-active="true"]{border-left-color:#6797bf;background:rgba(103,151,191,.09)}
.teacher-inline-relation{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;margin-bottom:7px;color:inherit}
.teacher-inline-card .teacher-inline-toggle{display:inline-flex;gap:7px;align-items:center;padding:4px 3px;border:0;color:inherit}
.teacher-inline-toggle:focus-visible{outline:2px solid #6797bf;outline-offset:2px}
.teacher-inline-chevron{display:inline-block;width:0;height:0;border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:6px solid currentColor;transform:rotate(0deg);transition:transform 150ms ease;flex:none}
.teacher-inline-toggle[aria-expanded="true"] .teacher-inline-chevron{transform:rotate(90deg)}
.teacher-inline-answer[hidden]{display:none!important}
@media(prefers-reduced-motion:reduce){.teacher-inline-chevron{transition:none}}
.teacher-inline-quote{max-height:5.5em;overflow:auto;font-size:12px;white-space:pre-wrap}
.teacher-inline-source-link:hover{background:rgba(103,151,191,.17)}
.teacher-inline-card summary{cursor:pointer;font-size:12px;color:#64748b}
@media(max-width:600px){.teacher-inline-card{padding:8px;margin:10px 0}.teacher-inline-tools{flex-wrap:wrap}}
`;
const bailNotes=new WeakMap(),bailFlushed=new WeakSet();
let lastSelectionAt=0,lastSelectionText='';
function noteBail(event,reason,inside){
 if(!inside)return;
 const list=bailNotes.get(event)??[];list.push(reason);bailNotes.set(event,list);
}
function showBailBadge(text){
 let el=document.querySelector('.teacher-inline-bail');
 if(!el){el=document.createElement('div');el.className='teacher-inline-bail';el.setAttribute('role','status');document.body.append(el);}
 el.textContent=text;
 clearTimeout(showBailBadge.timer);
 showBailBadge.timer=setTimeout(()=>{el.remove();},12000);
}
function flushBail(event,inTeacherSession){
 if(bailFlushed.has(event))return;bailFlushed.add(event);
 const list=bailNotes.get(event)??[];
 if(list.includes('claimed'))return;
 if(!list.length){
  if(!inTeacherSession())return;
  const selection=getSelection(),target=event.target instanceof Element?event.target:null;
  const live=!!selection&&selection.rangeCount>0&&!selection.isCollapsed&&!!selection.toString().trim();
  const recent=Date.now()-lastSelectionAt<5000&&!!lastSelectionText;
  if(!(live||recent))return;
  if(!target?.closest('[data-conversation-scroll],[data-slot="conversation.chat.flow"],[data-chat-group-part]'))return;
  const anchorEl=selection?.anchorNode?(selection.anchorNode.nodeType===1?selection.anchorNode:selection.anchorNode.parentElement):null;
  const wrapped=anchorEl?!!anchorEl.closest('[data-teacher-message-id]'):!!target.closest('[data-teacher-message-id]');
  showBailBadge(wrapped?'teacher-inline 诊断：右键落在回答容器内，但没有回答接管（no-claim）':'teacher-inline 诊断：选区不在任何回答容器内（no-wrapper）');
  return;
 }
 const order=['error','capture','too-long','empty','no-range','draft'];
 const reason=order.find(r=>list.includes(r))??list[0];
 const label={error:'右键处理抛异常（error）',capture:'选区结构取不到位置（capture）','too-long':'选中超过 8000 字（too-long）',empty:'选区文本为空（empty）','no-range':'右键时选区已丢失（no-range）',draft:'已有打开的追问框（draft）'}[reason]??reason;
 showBailBadge('teacher-inline 诊断：'+label);
}
function teacherMenuIcon(kind){
 const paths={copy:'M6 6h10v12H6z M9 3h10v12',ask:'M3 3h18v13H8l-5 5z M8 7h8 M8 11h5',clarify:'M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 17h.01',slower:'M7 5v14 M17 5v14',example:'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h4',faster:'M5 5l7 7-7 7 M12 5l7 7-7 7',mainline:'M19 7H8l4-4 M8 7l4 4 M8 7v12',back:'M15 5l-7 7 7 7',study:'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3z M12 6v16',resume:'M5 6a8 8 0 1 1-1 10 M5 2v5H1 M12 7v5l3 2',save:'M4 3h14l3 3v15H3V3z M7 3v6h10V3 M7 21v-8h10v8'};
 return h('svg',{className:'teacher-menu-icon',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[kind]??paths.ask}));
}
const isTeacher=(v)=>v==='teacher';
const inject=['slots','sessions','uiSession','uiConversation'];
function apply(ctx) {
const currentSessionId=list=>list.current??Object.values(list.byId).find(row=>(row.retainedBy?.mainView??0)>0)?.id;
const inTeacherSession=()=>{
  const list=ctx.sessions.list.getSnapshot();
  return isTeacher(list.byId[currentSessionId(list)]?.projectionValues?.agentPreset);
};
const inspectQa=()=>{
 const list=ctx.sessions.list.getSnapshot(),current=currentSessionId(list),binding=current?ctx.sessions.binding(current):null;
 const chat=binding?ctx.uiConversation.binding(binding).target('chat').getSnapshot():null;
 return {current,preset:list.byId[current]?.projectionValues?.agentPreset,running:binding?.session.getSnapshot().running,
  errors:qaErrors,commands:chat?.nodes.values().filter(n=>n.kind==='command'&&n.data?.name?.startsWith('teacher-inline-')).map(n=>n.data),
  revisions:binding?.eventSource.getSnapshot().entries.map(x=>x.event??x).filter(e=>e.data?.teacherInline).map(e=>({seq:e.seq,...e.data.teacherInline})),
  surfaceEvents:binding?.eventSource.getSnapshot().entries.map(x=>x.event??x).filter(e=>['user/message','assistant/message','developer/message','tool/result'].includes(e.type)).map(e=>({seq:e.seq,type:e.type,surfaceOp:e.surfaceOp,sourceEventSeqs:e.sourceEventSeqs,messageId:e.type==='user/message'?e.data.id:e.data.message?.id})),

  entries:ctx.slots.entries('conversation.chat.node').filter(e=>['user','assistant-step','turn-process','turn-tail','system-prompt','context'].includes(e.options.key)).map(e=>({options:e.options,componentName:e.component?.displayName??e.component?.name})),
  winners:ctx.slots.entriesOfSlot('conversation.chat.node').filter(e=>['user','assistant-step','turn-process','turn-tail','system-prompt','context'].includes(e.options.key)).map(e=>({options:e.options,componentName:e.component?.displayName??e.component?.name})),
  nodes:chat?.nodes.values().map(n=>({key:n.key,kind:n.kind,locationShape:{kind:n.location?.kind,turnType:typeof n.location?.turn,turn:n.location?.turn?{turn:n.location.turn.turn,status:n.location.turn.status}:null},visibility:n.visibility,anchorSeq:n.anchorSeq,data:{turn:n.data?.turn,status:n.data?.status,finalNode:n.data?.finalNode?{messageId:n.data.finalNode.messageId,seq:n.data.finalNode.seq}:null,blocks:n.data?.blocks?.map(b=>({kind:b.kind,length:b.text?.length}))}}))};
 };
  if(new URLSearchParams(location.search).get('teacher-inline-debug')==='1') {
    window.__TEACHER_INLINE_QA__=inspectQa;
    ctx.effect(()=>()=>{if(window.__TEACHER_INLINE_QA__===inspectQa)delete window.__TEACHER_INLINE_QA__;});
  }
  const style=document.createElement('style');style.textContent=STYLE;document.head.append(style);ctx.effect(()=>()=>style.remove());
  // A native event can run microtasks between capture listeners.
  const bailListener=event=>{setTimeout(()=>flushBail(event,inTeacherSession),0);};
  window.addEventListener('contextmenu',bailListener,true);ctx.effect(()=>()=>window.removeEventListener('contextmenu',bailListener,true));
  const selectionWatch=()=>{const current=getSelection();if(!current?.rangeCount||current.isCollapsed)return;const text=current.toString().trim();if(!text)return;lastSelectionText=text;lastSelectionAt=Date.now();};
  document.addEventListener('selectionchange',selectionWatch);ctx.effect(()=>()=>document.removeEventListener('selectionchange',selectionWatch));
  const original=new Map();
  const studyUI=installStudyUI(ctx);
  installStyleUI(ctx);
  const qaErrors=[];ctx.effect(()=>ctx.slots.onEntryError((key,entry,error,info)=>{if(entry.registrant==='dsh-plugin-teacher-inline')qaErrors.push({key,message:String(error),stack:error?.stack,abdicated:info.abdicated});if(qaErrors.length>20)qaErrors.shift();}));
  ctx.slots.inject('conversation.chat.node',()=>{
    for(const key of ['assistant-step','user','turn-process','system-prompt','context','command']) {
      const entry=ctx.slots.entriesOfSlot('conversation.chat.node').find(e=>e.options.key===key);
      if(!entry) throw new Error('teacher-inline: missing original renderer '+key);
      original.set(key,entry);
    }
    const disposers=[];
    for(const key of ['assistant-step','user','turn-process','system-prompt','context','command']) {
      const entry=original.get(key);
      const component=key==='assistant-step'?TeacherAssistant:key==='user'?TeacherUser:TeacherChrome;
      disposers.push(registerChatRenderer('conversation.chat.node',entry,component,{priority:-50,registrant:'dsh-plugin-teacher-inline'}));
    }
    return ()=>disposers.reverse().forEach(fn=>fn());
  });
  // The renderer binds renderSlot and renderSlotChain to the children declared
  // by this registration. Forward the host's child slots under our own names.
  function registerChatRenderer(name,entry,component,overrides) {
    const aliases=new Map(Object.keys(entry.children??{}).map(key=>[key,'teacher-inline.'+key]));
    const options={...entry.options,name,locale:entry.locale,inject:entry.inject,
      select:entry.select,store:entry.store,registrant:entry.registrant,...overrides};
    if(!aliases.size)return ctx.slots.register(options,component);

    options.children=Object.fromEntries([...aliases].map(([key,alias])=>[alias,entry.children[key]]));
    function WithChildSlots(props) {
      const {renderSlot,renderSlotChain}=props;
      const forward=useMemo(()=>{
        const aliasRender=render=>render&&((key,...args)=>render(aliases.get(key)??key,...args));
        return {renderSlot:aliasRender(renderSlot),renderSlotChain:aliasRender(renderSlotChain)};
      },[renderSlot,renderSlotChain]);
      return h(component,{...props,...forward});
    }
    WithChildSlots.displayName=component.displayName??component.name;
    const disposers=[ctx.slots.register(options,WithChildSlots)];
    const safeDispose=dispose=>{if(typeof dispose!=='function')return;try{dispose();}catch(error){warnChildSlot('','dispose',error);}};
    // A child slot that cannot be mirrored degrades to a warning: losing the whole
    // teacher UI over one auxiliary slot is worse than rendering that slot as before.
    for(const [key,alias] of aliases) {
      const mirrored=new Map();
      const sync=()=>{
        const active=new Set(ctx.slots.entriesOfSlot(key));
        for(const [child,dispose] of [...mirrored]) {
          if(active.has(child))continue;
          safeDispose(dispose);
          mirrored.delete(child);
        }
        for(const child of active) {
          if(mirrored.has(child))continue;
          mirrored.set(child,null);
          try{mirrored.set(child,registerChatRenderer(alias,child,child.component,{registrant:'dsh-plugin-teacher-inline'}));}
          catch(error){mirrored.delete(child);warnChildSlot(alias,key,error);}
        }
      };
      try {
        const unsubscribe=ctx.slots.subscribe(key,sync);
        disposers.push(()=>{
          if(typeof unsubscribe==='function')unsubscribe();
          for(const dispose of mirrored.values())safeDispose(dispose);
        });
        sync();
      } catch(error) {
        warnChildSlot(alias,key,error);
      }
    }
    return ()=>disposers.reverse().forEach(safeDispose);
  }
  function warnChildSlot(alias,key,error) {
    const message='teacher-inline: 子槽位 '+key+' → '+alias+' 未镜像（'+(error?.message??error)+'）';
    qaErrors.push({key:alias||key,message:String(error?.message??error),skipped:true});
    if(qaErrors.length>20)qaErrors.shift();
    warnChildSlot.seen=warnChildSlot.seen??new Set();
    if(warnChildSlot.seen.has(key))return;
    warnChildSlot.seen.add(key);
    console.warn(message);
  }
  const stateSynced=new Set(),branchDisclosure=new Map();
  ctx.effect(()=>()=>branchDisclosure.clear());
  function revealBranchAncestors(element){
    for(let card=element?.closest('[data-teacher-branch]');card;card=card.parentElement?.closest('[data-teacher-branch]'))card.dispatchEvent(new Event('teacher-inline-expand'));
  }
  async function retractBranch(sessionId,id){
    const binding=ctx.sessions.binding(sessionId),session=binding?.session,feed=binding?.eventSource;
    if(!session||!feed)throw new Error('当前会话不可用。');
    let unsubscribe,timer;
    const landed=new Promise((resolve,reject)=>{
      const check=()=>{if(feed.getSnapshot().entries.some(x=>{const m=(x.event??x).data?.teacherInline;return m?.operation==='retract'&&m.requestId===id;}))resolve();};
      unsubscribe=feed.subscribe(check);timer=setTimeout(()=>reject(new Error('撤销未完成，请刷新会话后重试；原历史保留。')),12000);check();
    });
    landed.catch(()=>{});
    try{
      const result=await session.command('/teacher-inline-retract '+JSON.stringify({id}));
      if(!result.ok||!result.value?.matched)throw new Error(result.error?.message??'宿主未加载新版撤销功能，请重新打开客户端。');
      await landed;
    }finally{clearTimeout(timer);unsubscribe?.();landed.catch(()=>{});}
  }
  function useData(props) {
    const enabled=props.useSessions(s=>isTeacher(s.byId[props.sessionId]?.projectionValues?.agentPreset));
    const chat=props.useChat(s=>s);
    const nodes=chat.nodes.values(),feed=ctx.sessions.binding(props.sessionId)?.eventSource;
    const eventFeed=useMemo(()=>feed?{subscribe:feed.subscribe.bind(feed),getSnapshot:feed.getSnapshot.bind(feed)}:emptyEventFeed,[feed]);
    const eventWindow=useSyncExternalStore(eventFeed.subscribe,eventFeed.getSnapshot);
    const retiredRef=useRef(new Set());
    for(const id of withdrawnBranchIds(eventWindow.entries))retiredRef.current.add(id);
    useEffect(()=>{
      if(!enabled||stateSynced.has(props.sessionId))return;
      const session=ctx.sessions.binding(props.sessionId)?.session;if(!session||session.getSnapshot().running)return;
      stateSynced.add(props.sessionId);
      session.command('/teacher-inline-state').then(result=>{if(!result.ok||!result.value?.matched)stateSynced.delete(props.sessionId);}).catch(()=>stateSynced.delete(props.sessionId));
    },[enabled,props.sessionId,chat]);
    return {enabled,chat,retiredIds:retiredRef.current,index:buildIndex(nodes,retiredRef.current)};
  }
  function TeacherChrome(props) {
    const {enabled,index}=useData(props),turn=props.node.location?.turn?.turn;
    const event=ctx.sessions.binding(props.sessionId)?.eventSource.getSnapshot().entries.map(x=>x.event??x).find(e=>e.seq===props.node.anchorSeq);
    if(enabled&&(event?.data?.teacherInline||event?.data?.teacherStudy||props.node.kind==='command'&&(props.node.data?.name?.startsWith('teacher-inline-')||props.node.data?.name==='teacher-study'||props.node.data?.name==='teacher-style')))return null;
    const branch=index.byTurn.get(turn);
    if(enabled&&(branch?.retired||branch?.parent?.visibility==='visible'))return null;
    return h(original.get(props.node.kind).component,props);
  }
  function TeacherUser(props) {
    const {enabled,index}=useData(props);
    const branch=index.byQuestionKey.get(props.node.key);
    const study=enabled?parseStudyRequest(textOf(props.node.data)):null;
    if(study)return h('div',{className:'teacher-inline-card','data-teacher-study-request':true},
      h('strong',null,'教材自习 · '+study.title),
      h('p',null,(study.nodeLabel||'当前小段')+' · '+studyPagesLabel(study.pages,study.bookPages)),
      study.goal?h('p',null,'本次目标：'+study.goal):null,study.time?h('p',null,'时间与节奏：'+study.time):null,
      h('details',null,h('summary',null,'所用材料与学习依据'),h('div',{className:'teacher-study-preview'},textOf(props.node.data))));
    if(enabled&&(branch?.retired||branch?.parent?.visibility==='visible')) return null;
    if(enabled&&branch) return h('div',{className:'teacher-inline-card'},h('div',null,'追问：'+branch.envelope.question),h('blockquote',null,branch.envelope.quote),h('div',{className:'teacher-inline-status'},branch.parent?'原讲解当前未显示；追问与补答保留在此。':'正在载入原讲解；载入后追问会回到原位置。'));
    return h(original.get('user').component,props);
  }
  function TeacherAssistant(props) {
    const {enabled,chat,index,retiredIds}=useData(props);
    const node=props.node;
    const originalProps=props.inlineEmbedded?{...props,turnProcess:undefined,useTurnData:function useInlineTurnData(key){
      const source=node.location?.turn?.data?.source(key);
      return useSyncExternalStore(source?.subscribe??(()=>()=>{}),source?.getSnapshot??(()=>undefined));
    }}:props;
    const answerBranch=index.byAnswerKey.get(node.key);
    const id=messageIdOf(node);
    const children=index.branches.get(id)??[];
    const firstMain=[...index.byMessage.values()].find(n=>n.visibility==='visible'&&!index.byAnswerKey.has(n.key));
    const ownsTailStyle=enabled&&!props.inlineEmbedded&&firstMain?.key===node.key;
    const tailStyle=ownsTailStyle?[...index.byTurn.values()].filter(b=>b.parent?.visibility==='visible').map(b=>'[data-teacher-chat="'+CSS.escape(props.sessionId)+'"] [data-turn-tail="'+b.question.location.turn.turn+'"]{display:none!important}').join('\n'):'';
    const rootRef=useRef(null),hostRef=useRef(null),loadedRef=useRef(new Set()),submittedRef=useRef(null);
    const [draft,setDraft]=useState(null),[question,setQuestion]=useState(''),[error,setError]=useState(''),[sending,setSending]=useState(false);
    const [portals,setPortals]=useState([]),[selectionTool,setSelectionTool]=useState(null),[composerSeat,setComposerSeat]=useState(null);
    const relationRef=useRef(null),relationsRef=useRef([]);
    function activateRelation(branchId,direction){
      relationRef.current?.setActive(branchId);
      const row=relationsRef.current.find(x=>x.branchId===branchId);
      for(const x of relationsRef.current){const card=x.seat.querySelector('[data-teacher-branch]');if(card)card.dataset.teacherActive=String(x.branchId===branchId);}
      if(!row)return;
      if(direction==='source'){const target=row.range?.startContainer;const element=target?(target.nodeType===1?target:target.parentElement):row.anchor;element?.scrollIntoView({block:'center',behavior:'smooth'});row.button.focus({preventScroll:true});}
      else if(direction==='answer'){
        const card=row.seat.querySelector('[data-teacher-branch]');revealBranchAncestors(card);
        requestAnimationFrame(()=>{if(card?.isConnected){card.scrollIntoView({block:'center',behavior:'smooth'});card.focus({preventScroll:true});}});
      }
    }
    const running=props.useSession(s=>s.running);
    useLayoutEffect(()=>{
      if(!ownsTailStyle)return;
      const container=rootRef.current?.closest('[data-conversation-scroll]');
      if(!container)return;
      container.dataset.teacherChat=props.sessionId;
      return()=>{if(container.dataset.teacherChat===props.sessionId)delete container.dataset.teacherChat;};
    },[ownsTailStyle,props.sessionId]);
    useEffect(()=>{
      if(!enabled) return;
      const session=ctx.sessions.binding(props.sessionId)?.session;
      if(!session) return;
      for(const b of index.byQuestionKey.values()) if(!b.parent&&!loadedRef.current.has(b.envelope.parentSeq)){
        loadedRef.current.add(b.envelope.parentSeq);
        session.loadThrough(b.envelope.parentSeq).catch(()=>{loadedRef.current.delete(b.envelope.parentSeq);});
      }
    },[enabled,chat,props.sessionId]);
    useLayoutEffect(()=>{
      if(!enabled||!hostRef.current) {setPortals([]);return;}
      const containers=[],tails=new Map();
      for(const [relationIndex,branch] of children.entries()) {
        const range=branch.envelope.quoteRange?restoreQuoteRange(hostRef.current,branch.envelope.quoteRange):findQuoteRange(hostRef.current,branch.envelope.quote,branch.envelope.quoteOccurrence);
        const anchor=anchorElement(hostRef.current,branch.envelope.quote,branch.envelope.quoteOccurrence,branch.envelope.anchorBlockIndex,range);
        if(!anchor) continue;
        const seat=document.createElement('div');seat.className='teacher-inline-anchor';seat.dataset.teacherInlineId=branch.envelope.id;
        const button=document.createElement('button');button.type='button';button.className='teacher-inline-source-link';button.textContent='追问 '+(relationIndex+1)+' · 查看补答';
        button.setAttribute('aria-label','查看追问 '+(relationIndex+1)+' 的补答');button.onclick=()=>activateRelation(branch.envelope.id,'answer');seat.append(button);
        const content=document.createElement('div');seat.append(content);
        (tails.get(anchor)??anchor).after(seat);tails.set(anchor,seat); containers.push({branchId:branch.envelope.id,seat,content,button,range,anchor,number:relationIndex+1});
      }
      relationsRef.current=containers;
      relationRef.current=paintQuoteRelations(hostRef.current,containers.map(x=>({id:x.branchId,range:x.range})),id=>activateRelation(id,'answer'));
      setPortals(containers);
      const pending=containers.find(p=>p.branchId===submittedRef.current);
      if(pending){requestAnimationFrame(()=>requestAnimationFrame(()=>pending.seat.isConnected&&pending.seat.scrollIntoView({block:'center',behavior:'instant'})));}
      return ()=>{relationRef.current?.dispose();relationRef.current=null;relationsRef.current=[];containers.forEach(p=>p.seat.remove());};
    },[enabled,id,children.map(b=>b.envelope.id).join('|'),node.data.status,node.data.blocks]);
    useEffect(()=>{
      const active=children.find(b=>b.envelope.id===submittedRef.current);
      if(active?.question.location?.turn?.status==='closed'&&!running) submittedRef.current=null;
    },[chat,running]);
    useEffect(()=>{
      if(!enabled||node.data.status==='running'||!id||running){setSelectionTool(null);return;}
      let remembered=null;
      const insideHost=range=>{const host=hostRef.current;return !!range&&!!host&&range.startContainer.isConnected&&range.endContainer.isConnected&&host.contains(range.startContainer)&&host.contains(range.endContainer);};
      const remember=()=>{
        const selection=getSelection();
        if(!selection?.rangeCount||selection.isCollapsed)return;
        const range=selection.getRangeAt(0);
        if(insideHost(range)&&range.toString().trim())remembered=range.cloneRange();
      };
      const open=e=>{
        const host=hostRef.current;
        const inside=!!host&&host.contains(e.target);
        try{
          if(draft){noteBail(e,'draft',inside);return;}
          if(!host)return;
          let r=null;
          const selection=getSelection();
          if(selection?.rangeCount&&!selection.isCollapsed){
            const live=selection.getRangeAt(0);
            if(inside&&insideHost(live))r=live;
          }
          if(!r&&inside&&remembered&&insideHost(remembered))r=remembered;
          const text=(r?r.toString():'').trim();
          const quoteRange=r&&text&&text.length<=8000?captureQuoteRange(host,r):null;
          if(!r||!text||text.length>8000||!quoteRange){
            noteBail(e,!r?'no-range':!text?'empty':text.length>8000?'too-long':'capture',inside);
            return;
          }
          noteBail(e,'claimed',inside);
          e.preventDefault();e.stopPropagation();
          const rect=r.getBoundingClientRect();
          setSelectionTool({range:r.cloneRange(),text,left:Math.max(8,Math.min(e.clientX||rect.right,innerWidth-180)),top:Math.max(8,Math.min(e.clientY||rect.bottom,innerHeight-350)),view:'main'});
        }catch(err){noteBail(e,'error',inside);}
      };
      const close=e=>{if(e.type==='keydown'&&e.key!=='Escape')return;if(e.target.closest?.('.teacher-inline-selection'))return;setSelectionTool(null);};
      window.addEventListener('contextmenu',open,true);document.addEventListener('pointerdown',close);document.addEventListener('selectionchange',remember);window.addEventListener('pointerup',remember,true);window.addEventListener('keyup',remember,true);window.addEventListener('wheel',close,{passive:true});window.addEventListener('touchmove',close,{passive:true});window.addEventListener('resize',close);window.addEventListener('keydown',close);
      return()=>{window.removeEventListener('contextmenu',open,true);document.removeEventListener('pointerdown',close);document.removeEventListener('selectionchange',remember);window.removeEventListener('pointerup',remember,true);window.removeEventListener('keyup',remember,true);window.removeEventListener('wheel',close);window.removeEventListener('touchmove',close);window.removeEventListener('resize',close);window.removeEventListener('keydown',close);};
    },[enabled,id,node.data.status,running,draft]);
    useLayoutEffect(()=>{
      if(!draft||!hostRef.current){setComposerSeat(null);return;}
      const range=draft.quoteRange?restoreQuoteRange(hostRef.current,draft.quoteRange):findQuoteRange(hostRef.current,draft.quote,draft.quoteOccurrence);
      const anchor=anchorElement(hostRef.current,draft.quote,draft.quoteOccurrence,draft.anchorBlockIndex,range);
      if(!anchor){setComposerSeat(null);setDraft(null);setError('原文位置已变化，请重新选择需要追问的文字。');return;}
      const seat=document.createElement('div');seat.className='teacher-inline-anchor';seat.dataset.teacherDraft='true';anchor.after(seat);setComposerSeat(seat);
      return()=>seat.remove();
    },[draft,id]);
    if(!enabled) return h(original.get('assistant-step').component,props);
    if(answerBranch?.retired||answerBranch?.parent?.visibility==='visible'&&!props.inlineEmbedded) return null;
    const settled=node.data.status!=='running'&&id;
    function chooseAnchor(selected,prefill='') {
      const selection=window.getSelection();
      if(selected){selection.removeAllRanges();selection.addRange(selected.range);}
      const text=selection?.toString()?.trim();
      if(!text||!hostRef.current?.contains(selection.anchorNode)||!hostRef.current.contains(selection.focusNode)){
        setError('请先在这段回答中选中需要追问的文字。');return;
      }
      if(text.length>8000){setError('选中文字过长，请缩小到一个问题所涉及的段落。');return;}
      const ownerElement=selection.anchorNode?.parentElement?.closest('[data-teacher-message-id]');
      if(ownerElement&&ownerElement!==rootRef.current&&!rootRef.current?.contains(ownerElement)){setError('请在这条回答内选中文字，或在对应补答内选中内容后右键追问。');return;}
      // Count identical quotations before the exact selected text.
      const range=selection.getRangeAt(0).cloneRange();range.selectNodeContents(hostRef.current);range.setEnd(selection.getRangeAt(0).startContainer,selection.getRangeAt(0).startOffset);
      const clone=range.cloneContents();clone.querySelectorAll('[data-teacher-branch]').forEach(el=>el.remove());
      const before=clone.textContent??'';
      const occurrence=Math.max(0,before.split(text).length-1);
      const anchorBlockIndex=eligibleOriginalBlocks(hostRef.current).findIndex(block=>block.contains(selection.getRangeAt(0).endContainer));
      const quoteRange=captureQuoteRange(hostRef.current,selection.getRangeAt(0));
      if(!quoteRange){setError('请选择这条原回答内的连续内容，选区不要穿过已有补答。');return;}
      setDraft({quote:text,quoteOccurrence:occurrence,quoteRange,...(anchorBlockIndex>=0?{anchorBlockIndex}:{})});setQuestion(prefill);setError('');setSelectionTool(null);
    }
    async function withdraw(branch){
      if(running||sending)return;
      setSending(true);setError('');
      try{await retractBranch(props.sessionId,branch.envelope.id);}catch(e){setError(e.message??String(e));}finally{setSending(false);}
    }
    function rewrite(branch){
      if(running||sending)return;
      setDraft({...branch.envelope,reviseId:branch.envelope.id});setQuestion(branch.envelope.question);setError('');setSelectionTool(null);
    }
    async function send() {
      if(!draft||!question.trim()||sending||running) return;
      setSending(true);setError('');
      const session=ctx.sessions.binding(props.sessionId)?.session;
      const captured={id:crypto.randomUUID(),parentMessageId:id,parentSeq:node.anchorSeq,quote:draft.quote,
        quoteOccurrence:draft.quoteOccurrence,quoteRange:draft.quoteRange,question:question.trim(),originalAnswer:textOf(node.data),
        ...(draft.anchorBlockIndex!==undefined?{anchorBlockIndex:draft.anchorBlockIndex}:{})};
      const sourceUser=chat.nodes.values().filter(n=>n.kind==='user'&&n.location?.turn?.turn===node.data.turn&&n.anchorSeq<node.anchorSeq).sort((a,b)=>a.anchorSeq-b.anchorSeq).at(-1);
      const sourceText=textOf(sourceUser?.data), sourceEnvelope=parseEnvelope(sourceText);
      const studySource=parseStudyRequest(sourceText);
      captured.sourcePrompt=studySource?studyRequestSummary(studySource):sourceEnvelope?.sourcePrompt??sourceEnvelope?.question??sourceText;
      submittedRef.current=captured.id;
      try {
        if(captured.originalAnswer.length>32000||captured.sourcePrompt.length>16000) throw new Error('原讲解或相关前提过长，超过当前就地追问可携带范围。请在主输入框明确引用问题，以避免缺上下文回答。');
        if(!session||!isTeacher(ctx.sessions.list.getSnapshot().byId[props.sessionId]?.projectionValues?.agentPreset))
          throw new Error('当前教师会话不可用，请返回原会话后重试。');
        if(draft.reviseId&&!retiredIds.has(draft.reviseId))await retractBranch(props.sessionId,draft.reviseId);
        const result=await session.prompt([{type:'text',text:encodeEnvelope(captured)}],'queue');
        if(!result.ok) throw new Error(result.error?.message??JSON.stringify(result.error));
        setDraft(null);setQuestion('');
      }catch(e){submittedRef.current=null;setError(e.message??String(e));}finally{setSending(false);}
    }
    const fallback=children.filter(b=>!portals.some(p=>p.branchId===b.envelope.id));
    return h('div',{className:'teacher-inline-root',ref:rootRef,'data-teacher-message-id':id??'', 'data-teacher-embedded':props.inlineEmbedded?'true':'false'},
      tailStyle?h('style',{'data-teacher-tail-style':props.sessionId},tailStyle):null,
      h('div',{ref:hostRef},h(original.get('assistant-step').component,originalProps)),
      selectionTool&&!draft?createPortal(h('div',{className:'teacher-inline-selection',role:'menu','aria-label':'选中文字右键菜单',style:{left:selectionTool.left,top:selectionTool.top},
        ref:element=>{if(element){const box=element.getBoundingClientRect();element.style.left=Math.max(8,Math.min(selectionTool.left,innerWidth-box.width-8))+'px';element.style.top=Math.max(8,Math.min(selectionTool.top,innerHeight-box.height-8))+'px';}},
        onMouseDown:e=>e.preventDefault(),onContextMenu:e=>{e.preventDefault();e.stopPropagation();},onKeyDown:e=>{
         const items=[...e.currentTarget.querySelectorAll('[role="menuitem"]')],i=items.indexOf(document.activeElement);
         if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?(i+1)%items.length:(i-1+items.length)%items.length;items[next]?.focus({preventScroll:true});}
         if(e.key==='ArrowRight'&&document.activeElement?.getAttribute('aria-haspopup')==='menu'){e.preventDefault();setSelectionTool({...selectionTool,view:'feedback'});}
         if(e.key==='ArrowLeft'&&selectionTool.view==='feedback'){e.preventDefault();setSelectionTool({...selectionTool,view:'main'});}
         if(e.key==='Escape'||e.key==='Tab'){setSelectionTool(null);if(e.key==='Escape')e.preventDefault();}
        }},selectionTool.view==='feedback'?[
         h('button',{key:'back',type:'button',role:'menuitem',autoFocus:true,onClick:()=>setSelectionTool({...selectionTool,view:'main'})},teacherMenuIcon('back'),h('span',null,'返回')),
         h('div',{key:'heading',className:'teacher-menu-heading'},'针对所选原文调整讲解'),
         ...TEACHER_FEEDBACK.map(item=>h('button',{key:item.id,type:'button',role:'menuitem',onClick:()=>chooseAnchor(selectionTool,teachingFeedbackQuestion(item.id))},teacherMenuIcon(item.id),h('span',null,item.label)))
        ]:[
         h('button',{key:'copy',type:'button',role:'menuitem','aria-label':'复制','aria-keyshortcuts':'Control+C',autoFocus:true,onClick:async()=>{try{await navigator.clipboard.writeText(selectionTool.text);setSelectionTool(null);}catch{setError('复制失败，请使用系统复制。');}}},teacherMenuIcon('copy'),h('span',null,'复制'),h('kbd',null,'Ctrl C')),
         h('button',{key:'ask',type:'button',role:'menuitem',onClick:()=>chooseAnchor(selectionTool),'aria-label':'追问'},teacherMenuIcon('ask'),h('span',null,'追问'),h('small',null,'原文内')),
         h('div',{key:'sep',className:'teacher-menu-separator',role:'separator'}),
         h('button',{key:'feedback',type:'button',role:'menuitem','aria-label':'调整讲解','aria-haspopup':'menu',onClick:()=>setSelectionTool({...selectionTool,view:'feedback'})},teacherMenuIcon('clarify'),h('span',null,'调整讲解'),h('small',null,'›')),
         h('div',{key:'title',className:'teacher-menu-heading'},'教材与学习接续'),
         ...[['study','教材自习'],['resume','继续上次学习'],['save','保存学习接续']].map(([mode,label])=>h('button',{key:mode,type:'button',role:'menuitem',onClick:()=>{setSelectionTool(null);studyUI.open(props.sessionId,mode);}},teacherMenuIcon(mode),h('span',null,label)))
        ]),document.body):null,
      error?h('p',{className:'teacher-inline-error',role:'alert'},error):null,
      draft&&composerSeat?createPortal(h('div',{className:'teacher-inline-card teacher-inline-composer','data-teacher-inline-composer':'true'},
        h('div',{className:'teacher-inline-composer-heading'},teacherMenuIcon('ask'),h('strong',null,draft.reviseId?'重写这条补答':'在原文这里追问')),
        h('blockquote',null,draft.quote),
        h('label',null,'针对这里的问题',h('textarea',{value:question,onChange:e=>setQuestion(e.target.value),placeholder:'写下你卡住的具体问题','aria-label':'追问问题',disabled:sending,autoFocus:true})),
        h('button',{type:'button',onClick:send,disabled:sending||running||!question.trim()},sending?'正在提交…':draft.reviseId?'重写补答':'提交追问'),
        h('button',{type:'button',onClick:()=>{setDraft(null);setQuestion('');setError('');},disabled:sending},'取消')),composerSeat):null,
      ...portals.map(({branchId,content,number,range})=>{const branch=children.find(b=>b.envelope.id===branchId);return branch?createPortal(h(Branch,{branch,props,index,number,exact:!!range,onWithdraw:()=>withdraw(branch),onRewrite:()=>rewrite(branch),disabled:sending||running,onSource:()=>activateRelation(branchId,'source'),onActivate:()=>activateRelation(branchId),focus:branch.envelope.id===submittedRef.current}),content,branchId):null;}),
      ...fallback.map(branch=>h(Branch,{key:branch.envelope.id,branch,props,index,fallback:true,onWithdraw:()=>withdraw(branch),onRewrite:()=>rewrite(branch),disabled:sending||running,focus:branch.envelope.id===submittedRef.current}))
    );
  }
  const emptyEventWindow={entries:[]};
  const emptyEventFeed={subscribe:()=>()=>{},getSnapshot:()=>emptyEventWindow};
  function Branch({branch,props,fallback=false,focus=false,number,exact=false,onSource,onActivate,onWithdraw,onRewrite,disabled=false}) {
    const feed=ctx.sessions.binding(props.sessionId)?.eventSource;
    const eventFeed=useMemo(()=>feed?{subscribe:feed.subscribe.bind(feed),getSnapshot:feed.getSnapshot.bind(feed)}:emptyEventFeed,[feed]);
    const eventWindow=useSyncExternalStore(eventFeed.subscribe,eventFeed.getSnapshot);
    const outcome=branchOutcome(eventWindow.entries,branch);
    const stopped=outcome==='aborted'||outcome==='interrupted';
    const failed=outcome==='error'||outcome==='max-tokens';
    const running=props.useSession(s=>s.running);
    const noMessage=outcome==='attempt-ended'&&!running;
    const sectionRef=useRef(null),userMovedRef=useRef(false);
    const disclosureKey=JSON.stringify([props.sessionId,branch.envelope.id]);
    const [open,setOpen]=useState(()=>branchDisclosure.get(disclosureKey)??true);
    const contentId='teacher-inline-answer-'+props.sessionId+'-'+branch.envelope.id;
    function changeOpen(next){branchDisclosure.set(disclosureKey,next);setOpen(next);}
    useEffect(()=>{
      const card=sectionRef.current,expand=()=>changeOpen(true);
      card?.addEventListener('teacher-inline-expand',expand);
      return()=>card?.removeEventListener('teacher-inline-expand',expand);
    },[disclosureKey]);
    const phase=branch.question.location?.turn?.status==='closed'?'closed':branch.answers.some(a=>(a.data.blocks??[]).some(b=>b.kind==='text'&&b.text?.length))?'answer':'submitted';
    useEffect(()=>{
      if(!focus)return;
      const move=()=>{userMovedRef.current=true;};
      const key=e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))move();};
      window.addEventListener('wheel',move,{passive:true});window.addEventListener('touchmove',move,{passive:true});window.addEventListener('keydown',key);
      return()=>{window.removeEventListener('wheel',move);window.removeEventListener('touchmove',move);window.removeEventListener('keydown',key);};
    },[focus]);
    useLayoutEffect(()=>{
      if(!focus||userMovedRef.current)return;
      let second;const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{if(!userMovedRef.current)sectionRef.current?.scrollIntoView({block:'center',behavior:'instant'});});});
      return()=>{cancelAnimationFrame(first);if(second)cancelAnimationFrame(second);};
    },[focus,phase]);
    const errorNode=props.useChat(s=>s.nodes.values().find(n=>n.location?.turn?.turn===branch.question.location?.turn?.turn&&
      n.anchorSeq>=branch.question.anchorSeq&&n.anchorSeq<branch.nextInputSeq&&(n.kind==='turn-error'||n.kind==='turn-max-tokens')));
    const question=branch.envelope.question;
    return h('section',{className:'teacher-inline-card',ref:sectionRef,tabIndex:-1,onFocus:e=>{if(e.target.closest('[data-teacher-branch]')===sectionRef.current)onActivate?.();},'data-teacher-branch':branch.envelope.id},
      h('div',{className:'teacher-inline-relation'},
        h('button',{type:'button',className:'teacher-inline-toggle','aria-expanded':open,'aria-controls':contentId,'aria-label':(open?'收起':'展开')+(number?'补答 '+number:'补答'),onClick:()=>changeOpen(!open)},
          h('span',{className:'teacher-inline-chevron','aria-hidden':true}),
          h('span',null,number?'补答 '+number:'补答')),
        onSource?h('button',{type:'button',onClick:onSource},exact?'定位原句':'定位原段落'):null,
        onRewrite?h('button',{type:'button',onClick:onRewrite,disabled},'重写'):null,
        onWithdraw?h('button',{type:'button',onClick:onWithdraw,disabled,title:'撤回这条补答及其嵌套追问，保留原文、其他内容和历史记录'},'撤销'):null),
      fallback?h('p',{className:'teacher-inline-status'},'原文位置暂不可恢复；所问引用和补答保留在此，原讲解仍保留。'):null,
      h('div',{className:'teacher-inline-question'},'追问：'+question),
      h('div',{className:'teacher-inline-answer',id:contentId,hidden:!open},
      h('details',null,h('summary',null,'所问原文'),h('blockquote',{className:'teacher-inline-quote'},branch.envelope.quote)),
      ...branch.answers.map(answer=>h(TeacherAssistant,{...props,key:answer.key,node:answer,inlineEmbedded:true})),
      stopped?h('div',{className:'teacher-inline-status'},'本次已停止；问题和已有内容保留，可继续追问。'):branch.answers.length===0?h('div',{className:'teacher-inline-status'},(errorNode||failed)?'本次回答失败，请重试；问题已保留。':branch.question.location?.turn?.status==='closed'||outcome==='superseded'||noMessage?'本次未生成回答；问题已保留，可在主输入框重试。':'问题已提交，等待回答。'):null,
      (errorNode||failed)?h('div',{className:'teacher-inline-error',role:'alert'},'本次回答未完成；主会话中的错误信息仍保留。'):null)
    );
  }
}
function eligibleOriginalBlocks(root) {
  return Array.from(root.querySelectorAll('p,li,pre,blockquote,h1,h2,h3,h4,table')).filter(block=>{
    const enclosing=block.closest('[data-teacher-branch]');
    return !(enclosing&&root.contains(enclosing))&&!Array.from(block.children).some(c=>['P','LI','PRE','BLOCKQUOTE','TABLE'].includes(c.tagName));
  });
}
function anchorElement(root,quote,occurrence,blockIndex,range) {
  const exact=anchorForQuoteRange(root,range);if(exact)return exact;
  const blocks=eligibleOriginalBlocks(root);
  if(Number.isSafeInteger(blockIndex)&&blockIndex>=0&&blockIndex<blocks.length)return blocks[blockIndex];
  let seen=0;
  for(const block of blocks) {
    // Eligible blocks exclude nested replies and enclosing list wrappers.
    let pos=0,text=block.innerText||block.textContent||'';
    if(!text.includes(quote)&&(block.textContent??'').includes(quote))text=block.textContent;
    while((pos=text.indexOf(quote,pos))!==-1){if(seen++===occurrence)return block;pos+=Math.max(1,quote.length);}
  }
  // Selection spanning several blocks anchors after its ending block.
  const normalized=quote.replace(/\s+/g,' ').trim();
  for(const block of blocks) {
    const text=(block.innerText||block.textContent||'').replace(/\s+/g,' ').trim();
    if(text&&normalized.endsWith(text))return block;
  }
  return null;
}
exports.inject=inject;exports.apply=apply;
