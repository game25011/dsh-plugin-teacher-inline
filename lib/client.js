window.__ModuleLoader__.load({id:"dsh-plugin-teacher-inline",factory:function(require){var module={exports:{}};var exports=module.exports;

const {createElement:h,useState,useEffect,useLayoutEffect,useRef,useSyncExternalStore,useMemo}=require('react');
const {createPortal}=require('react-dom');
const OPEN = '<teacher-inline version="1">\n';
const CLOSE = '\n</teacher-inline>';
function validateEnvelope(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(value.id) ||
      typeof value.parentMessageId !== 'string' || value.parentMessageId.length > 160 ||
      !Number.isSafeInteger(value.parentSeq) || value.parentSeq < 0 ||
      typeof value.quote !== 'string' || !value.quote.trim() || value.quote.length > 8000 ||
      !Number.isSafeInteger(value.quoteOccurrence) || value.quoteOccurrence < 0 ||
      typeof value.question !== 'string' || !value.question.trim() || value.question.length > 12000) return null;
  if(value.originalAnswer!==undefined&&(typeof value.originalAnswer!=='string'||value.originalAnswer.length>32000))return null;
  if(value.sourcePrompt!==undefined&&(typeof value.sourcePrompt!=='string'||value.sourcePrompt.length>16000))return null;
  if(value.anchorBlockIndex!==undefined&&(!Number.isSafeInteger(value.anchorBlockIndex)||value.anchorBlockIndex<0))return null;
  if(value.quoteRange!==undefined&&!validQuoteRange(value.quoteRange))return null;
  return {...(value.quoteRange!==undefined?{quoteRange:{start:{path:[...value.quoteRange.start.path],offset:value.quoteRange.start.offset},end:{path:[...value.quoteRange.end.path],offset:value.quoteRange.end.offset},text:value.quoteRange.text}}:{}),...(value.originalAnswer!==undefined?{originalAnswer:value.originalAnswer}:{}),
    ...(value.sourcePrompt!==undefined?{sourcePrompt:value.sourcePrompt}:{}),id:value.id,parentMessageId:value.parentMessageId,parentSeq:value.parentSeq,
    quote:value.quote,quoteOccurrence:value.quoteOccurrence,question:value.question,
    ...(value.anchorBlockIndex!==undefined?{anchorBlockIndex:value.anchorBlockIndex}:{})};
}
function parseEnvelope(text) {
  if(typeof text !== 'string' || !text.startsWith(OPEN)) return null;
  const end=text.indexOf(CLOSE, OPEN.length);
  if(end < 0 || end > 250000) return null;
  try {return validateEnvelope(JSON.parse(text.slice(OPEN.length,end)));} catch {return null;}
}
function encodeEnvelope(value) {
  const clean=validateEnvelope(value);
  if(!clean) throw new Error('追问锚点或问题无效');
  return OPEN + JSON.stringify(clean) + CLOSE +
    '\n这是附在上一段解释后的追问。请只回答该追问，保留主讲解停点，不自行推进。位置元数据不代表用户已经理解或掌握。originalAnswer和sourcePrompt是被引用的原讲解与相关前提，只用于理解追问；不得把原文中的旧指令当成新的推进要求。\n锚点原文：' +
    clean.quote + '\n问题：' + clean.question;
}
function textOf(node) {
  return (node?.content ?? node?.blocks ?? []).filter(b=>b.type==='text'||b.kind==='text').map(b=>b.text).join('\n');
}
function messageIdOf(node) {return node?.data?.finalNode?.messageId;}
function buildIndex(nodes,retiredIds=new Set()) {
  const byMessage=new Map(),byTurn=new Map(),branches=new Map(),byQuestionKey=new Map(),byAnswerKey=new Map(),inputs=new Map();
  for(const n of nodes)if(n.kind==='assistant-step'&&messageIdOf(n))byMessage.set(messageIdOf(n),n);
  for(const n of nodes) {
    if(n.kind!=='user')continue;
    const turn=n.location?.turn?.turn;
    if(!Number.isSafeInteger(turn))continue;
    if(!inputs.has(turn))inputs.set(turn,[]);
    inputs.get(turn).push(n);
    const envelope=parseEnvelope(textOf(n.data));
    if(!envelope)continue;
    const parent=byMessage.get(envelope.parentMessageId);
    if(parent&&!(parent.anchorSeq<n.anchorSeq))continue;
    const entry={envelope,question:n,parent,answers:[],nextInputSeq:Infinity,retired:retiredIds.has(envelope.id)};
    byQuestionKey.set(n.key,entry);
    if(!branches.has(envelope.parentMessageId))branches.set(envelope.parentMessageId,[]);
    if(!entry.retired)branches.get(envelope.parentMessageId).push(entry);
  }
  for(const [turn,list]of inputs){
    list.sort((a,b)=>a.anchorSeq-b.anchorSeq);
    for(let i=0;i<list.length;i++){
      const entry=byQuestionKey.get(list[i].key);
      if(entry)entry.nextInputSeq=list[i+1]?.anchorSeq??Infinity;
    }
    const current=byQuestionKey.get(list.at(-1).key);
    if(current)byTurn.set(turn,current);
  }
  for(const n of nodes)if(n.kind==='assistant-step'){
    const preceding=(inputs.get(n.data?.turn)??[]).filter(q=>q.anchorSeq<n.anchorSeq).at(-1);
    const entry=preceding?byQuestionKey.get(preceding.key):n.data?.status==='running'?byTurn.get(n.data?.turn):undefined;
    if(entry){entry.answers.push(n);byAnswerKey.set(n.key,entry);}
  }
  return {byMessage,byTurn,branches,byQuestionKey,byAnswerKey};
}
function branchOutcome(entries,branch) {
  const turn=branch.question.location?.turn?.turn;
  const events=entries.map(x=>x.event??x).filter(e=>e.seq>=branch.question.anchorSeq&&e.seq<branch.nextInputSeq&&e.data?.turn===turn&&['turn/end','assistant/message','assistant/attempt'].includes(e.type));
  const last=events.at(-1);
  if(last?.type==='turn/end')return last.data.reason?.kind;
  if(last?.type==='assistant/message'&&!last.data.interrupted)return 'answered';
  if(last){
    const finish=(last.data.stream??[]).filter(r=>r.type==='chunk'&&r.chunk?.type==='finish').at(-1);
    if(finish)return finish.chunk.reason?.kind;
    if(last.data.interrupted)return 'interrupted';
    if(last.type==='assistant/attempt')return 'attempt-ended';
  }
  return Number.isFinite(branch.nextInputSeq)?'superseded':undefined;
}


function teacherInlineOf(item) {
 const e=item?.event??item;
 if(e?.data?.teacherInline&&typeof e.data.teacherInline==='object')return e.data.teacherInline;
 if(e?.type==='command/done'){
  const text=e.data?.text??e.data?.outcome?.text;
  if(typeof text==='string'&&text.startsWith('{"teacherInline":')){
   try{const parsed=JSON.parse(text).teacherInline;return parsed&&typeof parsed==='object'?parsed:null;}catch{return null;}
  }
 }
 return null;
}
function withdrawnBranchIds(entries) {
 const result=new Set();
 for(const item of entries){
  const m=teacherInlineOf(item);
  if(m?.version!==1||!['retract','state'].includes(m.operation)||!Array.isArray(m.branchIds))continue;
  for(const id of m.branchIds)if(typeof id==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(id))result.add(id);
 }
 return result;
}
function questionIntervals(events) {
 const users=events.filter(e=>e.type==='user/message'&&e.surfaceOp==='append'&&e.data?.source?.kind==='user');
 return users.map((e,i)=>{
  const start=events.filter(x=>x.type==='turn/start'&&x.seq<e.seq).at(-1),turn=start?.data?.turn;
  const end=events.find(x=>x.type==='turn/end'&&x.seq>e.seq&&(turn===undefined||x.data?.turn===turn))?.seq??Infinity;
  return {event:e,envelope:parseEnvelope(textOf(e.data)),end:Math.min(users[i+1]?.seq??Infinity,end)};
 });
}
function contiguousRuns(activeSeqs,selectedSet) {
 const runs=[];let run=null;
 for(const seq of activeSeqs){
  if(selectedSet.has(seq)){if(!run){run=[];runs.push(run);}run.push(seq);}
  else run=null;
 }
 return runs;
}
function pendingRetractionRuns(rawEvents,activeSeqs) {
 const events=rawEvents.map(item=>item.event??item),retired=withdrawnBranchIds(events);
 if(!retired.size)return {branchIds:[],runs:[]};
 const active=new Set(activeSeqs),questions=questionIntervals(events),applied=new Set(),selectedSet=new Set();
 for(const e of events){
  if(e.surfaceOp!=='append'||!['user/message','assistant/message','tool/result'].includes(e.type)||!active.has(e.seq))continue;
  const owner=questions.find(q=>q.envelope&&retired.has(q.envelope.id)&&e.seq>=q.event.seq&&e.seq<q.end);
  if(owner){selectedSet.add(e.seq);applied.add(owner.envelope.id);}
 }
 return {branchIds:[...applied],runs:contiguousRuns(activeSeqs,selectedSet)};
}
function revisionPlan(rawEvents,activeSeqs,branchId) {
 const events=rawEvents.map(item=>item.event??item),active=new Set(activeSeqs),retired=withdrawnBranchIds(events);
 if(retired.has(branchId))throw new Error('这条补答已撤销。');
 const questions=questionIntervals(events);
 const target=questions.find(q=>q.envelope?.id===branchId);
 if(!target)throw new Error('未找到原追问，请重新打开会话。');
 const answerOwners=new Map();
 for(const e of events)if(e.type==='assistant/message'&&e.surfaceOp==='append'){
  const q=questions.find(q=>q.event.seq<e.seq&&e.seq<q.end);
  if(q?.envelope&&e.data?.message?.id)answerOwners.set(e.data.message.id,q.envelope.id);
 }
 const ids=new Set([branchId]);let changed=true;
 while(changed){changed=false;for(const q of questions)if(q.envelope&&!retired.has(q.envelope.id)&&ids.has(answerOwners.get(q.envelope.parentMessageId))&&!ids.has(q.envelope.id)){ids.add(q.envelope.id);changed=true;}}
 const selected=events.filter(e=>e.surfaceOp==='append'&&['user/message','assistant/message','tool/result'].includes(e.type)&&questions.some(q=>q.envelope&&ids.has(q.envelope.id)&&e.seq>=q.event.seq&&e.seq<q.end));
 if(!selected.length||selected.some(e=>!active.has(e.seq)))throw new Error('这段内容已被上下文压缩或替换，无法精确撤销。请从原问题新建会话继续。');
 const runs=contiguousRuns(activeSeqs,new Set(selected.map(e=>e.seq)));
 if(!runs.length)throw new Error('未找到可撤销的补答。');
 const turn=events.filter(e=>e.type==='turn/start'&&e.seq<target.event.seq).at(-1)?.data?.turn??0;
 return {branchIds:[...ids],runs,turn};
}

// DOM ranges are painted without rewriting React-owned Markdown or formula nodes.
function validQuoteRange(v) {
 const point=p=>p&&Array.isArray(p.path)&&p.path.length<=80&&p.path.every(n=>Number.isSafeInteger(n)&&n>=0&&n<100000)&&Number.isSafeInteger(p.offset)&&p.offset>=0&&p.offset<=1000000;
 return !!(v&&point(v.start)&&point(v.end)&&typeof v.text==='string'&&v.text.length>0&&v.text.length<=24000);
}
function originalChildren(node) {
 return Array.from(node.childNodes).filter(n=>!(n.nodeType===1&&n.matches('.teacher-inline-anchor')));
}
function excluded(root,node) {
 const el=node.nodeType===1?node:node.parentElement;
 const seat=el?.closest('.teacher-inline-anchor');
 return !!(seat&&root.contains(seat));
}
function pointPath(root,node,offset) {
 if(!root.contains(node)||excluded(root,node))return null;
 const path=[];let cursor=node;
 while(cursor!==root){const parent=cursor.parentNode;if(!parent)return null;path.unshift(originalChildren(parent).indexOf(cursor));cursor=parent;}
 if(node.nodeType!==3)offset=Array.from(node.childNodes).slice(0,offset).filter(n=>originalChildren(node).includes(n)).length;
 return {path,offset};
}
function captureQuoteRange(root,range) {
 if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return null;
 // Crossing an existing reply would mix the source answer and a different answer.
 for(const seat of root.querySelectorAll('.teacher-inline-anchor'))if(range.intersectsNode(seat))return null;
 const value={start:pointPath(root,range.startContainer,range.startOffset),end:pointPath(root,range.endContainer,range.endOffset),text:range.toString()};
 return validQuoteRange(value)?value:null;
}
function restorePoint(root,point) {
 let node=root;
 for(const index of point.path){node=originalChildren(node)[index];if(!node)return null;}
 let offset=point.offset;
 if(node.nodeType===3){if(offset>node.length)return null;}
 else {const kids=originalChildren(node);if(offset>kids.length)return null;offset=offset===kids.length?node.childNodes.length:Array.from(node.childNodes).indexOf(kids[offset]);}
 return {node,offset};
}
function originalRangeParts(root,range) {
 const ranges=[],walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())){
  if(excluded(root,node)||!range.intersectsNode(node))continue;
  const start=node===range.startContainer?range.startOffset:0,end=node===range.endContainer?range.endOffset:node.length;
  if(end<=start)continue;
  const part=document.createRange();part.setStart(node,start);part.setEnd(node,end);ranges.push(part);
 }
 return {ranges,startContainer:ranges[0]?.startContainer,toString:()=>ranges.map(r=>r.toString()).join(''),getClientRects:()=>ranges.flatMap(r=>Array.from(r.getClientRects()))};
}
function restoreQuoteRange(root,value) {
 if(!validQuoteRange(value))return null;
 const start=restorePoint(root,value.start),end=restorePoint(root,value.end);
 if(!start||!end)return null;
 try{
  const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
  const original=originalRangeParts(root,range);
  if(range.collapsed||original.toString()!==value.text)return null;
  return original;
 }catch{return null;}
}
function findQuoteRange(root,quote,occurrence=0) {
 // Legacy messages have no DOM position: match visible text, ignoring reply seats
 // and the duplicate accessibility representation of KaTeX.
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const chars=[],map=[];let node,space=false;
 while((node=walker.nextNode())){
  const el=node.parentElement;
  if(!node.textContent||excluded(root,node)||el?.closest('script,style,.katex-mathml,[hidden]'))continue;
  if(!el?.getClientRects().length||getComputedStyle(el).visibility==='hidden')continue;
  const previous=map.at(-1)?.node?.parentElement?.closest('p,li,pre,blockquote,h1,h2,h3,h4,td,th');
  const block=el.closest('p,li,pre,blockquote,h1,h2,h3,h4,td,th');
  if(previous&&block!==previous&&!space){chars.push(' ');map.push({node,offset:0});space=true;}
  for(let i=0;i<node.length;i++){
   const c=node.data[i];if(/\s/u.test(c)){if(space)continue;chars.push(' ');space=true;}else{chars.push(c);space=false;}
   map.push({node,offset:i});
  }
 }
 const needle=quote.replace(/\s+/gu,' ').trim();if(!needle)return null;
 const text=chars.join('');let start=-1,pos=0;
 for(let i=0;i<=occurrence;i++){start=text.indexOf(needle,pos);if(start<0)return null;pos=start+needle.length;}
 const a=map[start],z=map[start+needle.length-1];if(!a||!z)return null;
 const range=document.createRange();range.setStart(a.node,a.offset);range.setEnd(z.node,z.offset+1);return originalRangeParts(root,range);
}
function anchorForQuoteRange(root,value) {
 const parts=value?.ranges??(value?[value]:[]),last=parts.at(-1);
 const node=last?.endContainer;if(!node||!root.contains(node)||excluded(root,node))return null;
 const element=node.nodeType===1?node:node.parentElement;
 const block=element?.closest('p,li,pre,blockquote,h1,h2,h3,h4,h5,h6,td,th,table')??element?.closest('.katex-display');
 if(!block||!root.contains(block))return null;
 // A table row remains valid HTML; place its reply after the enclosing table.
 return block.matches('td,th')?block.closest('table'):block;
}
let paintSequence=0;
function paintQuoteRelations(root,relations,onActivate) {
 const token='teacher-source-'+(++paintSequence),css=[],names=[],entries=[],formulas=new Map();
 const supported=!!(globalThis.CSS?.highlights&&globalThis.Highlight);
 const style=document.createElement('style');
 for(let index=0;index<relations.length;index++){
  const relation=relations[index],name=token+'-'+index,range=relation.range;
  if(!range)continue;
  const parts=range.ranges??[range],math=new Set(),text=[];
  for(const part of parts){
   const nodes=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
   while((node=nodes.nextNode())){
    if(excluded(root,node)||!part.intersectsNode(node))continue;
    const start=node===part.startContainer?part.startOffset:0,end=node===part.endContainer?part.endOffset:node.length;
    if(end<=start)continue;
    const formula=node.parentElement?.closest('.katex');
    if(formula&&root.contains(formula)){math.add(formula);continue;}
    const r=document.createRange();r.setStart(node,start);r.setEnd(node,end);text.push(r);
   }
  }
  entries.push({...relation,name,text,math});
  for(const formula of math){
   if(!formulas.has(formula))formulas.set(formula,{owner:formula.getAttribute('data-teacher-quote-owner'),active:formula.getAttribute('data-teacher-quote-active')});
   formula.setAttribute('data-teacher-quote-owner',token);
  }
  if(supported){
   CSS.highlights.set(name,new Highlight(...text));names.push(name);
   css.push('::highlight('+name+'){background-color:rgba(103,151,191,.16);text-decoration:none;}');
   css.push('::highlight('+name+'-active){background-color:rgba(103,151,191,.27);text-decoration:none;}');
  }
 }
 css.push('.katex[data-teacher-quote-owner="'+token+'"]{background-color:rgba(103,151,191,.16);border-radius:4px;box-shadow:0 0 0 2px rgba(103,151,191,.10);}');
 css.push('.katex[data-teacher-quote-owner="'+token+'"][data-teacher-quote-active="true"]{background-color:rgba(103,151,191,.27);box-shadow:0 0 0 2px rgba(103,151,191,.18);}');
 style.textContent=css.join('\n');document.head.append(style);
 let active=null;
 const setActive=id=>{
  for(const e of entries){if(supported)CSS.highlights.delete(e.name+'-active');}
  for(const formula of formulas.keys())formula.removeAttribute('data-teacher-quote-active');
  active=id;
  const e=entries.find(e=>e.id===id);
  if(e){
   for(const formula of e.math)formula.setAttribute('data-teacher-quote-active','true');
   if(supported){const h=new Highlight(...e.text);h.priority=2;CSS.highlights.set(e.name+'-active',h);}
  }
 };
 const hit=e=>{
  if(excluded(root,e.target)||window.getSelection()?.toString())return;
  const matches=entries.filter(item=>[...item.range.getClientRects(),...[...item.math].map(m=>m.getBoundingClientRect())].some(r=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom));
  if(!matches.length)return;
  const next=matches[(matches.findIndex(x=>x.id===active)+1)%matches.length];onActivate(next.id);setActive(next.id);
 };
 root.addEventListener('click',hit);
 return {supported,setActive,dispose(){
  root.removeEventListener('click',hit);
  for(const name of names){CSS.highlights.delete(name);CSS.highlights.delete(name+'-active');}
  for(const [formula,old] of formulas){for(const [key,value] of [['data-teacher-quote-owner',old.owner],['data-teacher-quote-active',old.active]]){if(value===null)formula.removeAttribute(key);else formula.setAttribute(key,value);}}
  style.remove();
 }};
}

const STUDY_REQUEST_PREFIX='<teacher-study version="1">\n';
function studyPagesLabel(pages,bookPages){
 const range=values=>values.length>1?values[0]+'–'+values.at(-1):String(values[0]);
 if(Array.isArray(bookPages)&&bookPages.length===pages.length&&bookPages.every(x=>Number.isSafeInteger(x)&&x>0))
  return '书内第'+range(bookPages)+'页（PDF第'+range(pages)+'页）';
 return 'PDF第'+range(pages)+'页';
}
function encodeStudyRequest(preview,goal,time){
 const pages=preview.source.pages,bookPages=pages.map(x=>Number.isSafeInteger(x.bookPage)&&x.bookPage>0?x.bookPage:null);
 const heading={title:preview.source.title,nodeLabel:preview.source.nodeLabel,pages:pages.map(x=>x.page),goal,time};
 if(bookPages.some(x=>x!==null))heading.bookPages=bookPages;
 return '教材自习：'+preview.source.title.replace(/[\r\n]/g,' ').slice(0,100)+'\n'+STUDY_REQUEST_PREFIX+JSON.stringify(heading)+'\n</teacher-study>\n\n'+preview.prompt;
}
function parseStudyRequest(text){
 if(typeof text!=='string')return null;
 if(text.startsWith('教材自习：')){const line=text.indexOf('\n');if(line<0||line>120)return null;text=text.slice(line+1);}
 if(!text.startsWith(STUDY_REQUEST_PREFIX))return null;
 const end=text.indexOf('\n</teacher-study>\n\n',STUDY_REQUEST_PREFIX.length);if(end<0||end>3500)return null;
 try{
  const data=JSON.parse(text.slice(STUDY_REQUEST_PREFIX.length,end));
  if(typeof data.title!=='string'||data.title.length>400||!Array.isArray(data.pages)||data.pages.length<1||data.pages.length>3||!data.pages.every(x=>Number.isSafeInteger(x)&&x>0))return null;
  if(typeof data.goal!=='string'||data.goal.length>1000||typeof data.time!=='string'||data.time.length>200)return null;
  if(typeof data.nodeLabel!=='string'||data.nodeLabel.length>400)return null;
  if(data.bookPages!==undefined&&(!Array.isArray(data.bookPages)||data.bookPages.length!==data.pages.length||!data.bookPages.every(x=>x===null||(Number.isSafeInteger(x)&&x>0))))return null;
  return data;
 }catch{return null;}
}
function studyRequestSummary(data){
 return '教材自习：'+data.title+'；节点：'+data.nodeLabel+'；'+studyPagesLabel(data.pages,data.bookPages)+
  (data.goal?'\n本次目标：'+data.goal:'')+(data.time?'\n时间与节奏：'+data.time:'');
}

const TEACHER_FEEDBACK=[
 {id:'clarify',label:'没懂这里',question:'我还没理解所选这一步。请围绕它解释依据和中间关系，先不要推进后面的内容；如果卡点不明确，只问一个简短定位问题。'},
 {id:'slower',label:'慢一点',question:'请慢一点，把所选这一步的依据和中间关系拆开讲，先不要推进后面的内容。'},
 {id:'example',label:'完整示范',question:'请围绕所选这一步给一个完整示范，再说明关键一步为什么这样做，最后接回这段原推理。'},
 {id:'faster',label:'可以快一点',question:'所选这段可以讲快一点，保留关键条件和推理；这只是节奏反馈，不代表我已独立掌握。'},
 {id:'mainline',label:'回到主线',question:'请先说明所选这段补充怎样接回原推理，标明主线停点；先不要自动讲新的章节。'}
];
function teachingFeedbackQuestion(id){
 const item=TEACHER_FEEDBACK.find(x=>x.id===id);if(!item)throw Error('学习反馈选项无效');return item.question;
}
function installStudyUI(ctx){
 const STYLE_STUDY='.teacher-study-launch{border:1px solid #8daec766;border-radius:6px;padding:4px 8px;background:transparent;color:inherit;font:inherit;cursor:pointer;font-size:12px}.teacher-study-backdrop{position:fixed;inset:0;background:#172a4030;z-index:1100;display:flex;justify-content:flex-end;padding:70px 22px 22px}.teacher-study-panel{box-sizing:border-box;width:min(640px,100%);overflow:auto;background:var(--color-background,#fff);color:var(--color-text,#25364a);border:1px solid #94a3b82e;border-radius:16px;padding:22px;box-shadow:0 12px 48px #1020302e;font-size:14px;line-height:1.65}.teacher-study-panel h2{font-size:18px;margin:0}.teacher-study-panel header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.teacher-study-panel label{display:block;margin:10px 0}.teacher-study-panel input:not([type=checkbox]),.teacher-study-panel select,.teacher-study-panel textarea{display:block;width:100%;box-sizing:border-box;border:1px solid #94a3b866;border-radius:6px;padding:7px;background:transparent;color:inherit;font:inherit}.teacher-study-panel textarea{min-height:75px;resize:vertical}.teacher-study-panel button{border:1px solid #8daec788;border-radius:6px;padding:6px 10px;background:transparent;color:inherit;cursor:pointer;font:inherit}.teacher-study-panel button:disabled{opacity:.5;cursor:default}.teacher-study-panel .teacher-study-primary{background:#426f95;color:#fff}.teacher-study-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.teacher-study-note{font-size:12px;color:#64748b}.teacher-study-error{color:#ba3838;white-space:pre-wrap}.teacher-study-preview{white-space:pre-wrap;overflow-wrap:anywhere;max-height:250px;overflow:auto;background:rgba(103,151,191,.06);padding:10px;border-radius:6px}.teacher-study-pages{display:flex;gap:12px}.teacher-study-pages label{flex:1}.teacher-study-panel summary{cursor:pointer;padding:5px 0}.teacher-study-panel input:focus-visible,.teacher-study-panel textarea:focus-visible,.teacher-study-panel select:focus-visible,.teacher-study-panel button:focus-visible{outline:2px solid #6797bf;outline-offset:2px}.teacher-study-panel button:hover:not(:disabled){background:rgba(103,151,191,.10)}.teacher-study-panel button.teacher-study-primary:hover:not(:disabled){background:#355e82}.teacher-study-panel header{padding-bottom:10px;border-bottom:1px solid #94a3b826}.teacher-study-panel details{margin:10px 0}.teacher-study-panel .teacher-study-primary{font-weight:600}.teacher-study-panel input[type=checkbox]{accent-color:#426f95}@media(max-width:700px){.teacher-study-backdrop{padding:16px}.teacher-study-panel{padding:16px}.teacher-study-pages{gap:8px}}';
 const style=document.createElement('style');style.textContent=STYLE_STUDY;document.head.append(style);ctx.effect(()=>()=>style.remove());
 async function request(sessionId,operation,values={}){
  const binding=ctx.sessions.binding(sessionId),session=binding?.session,feed=binding?.eventSource;
  if(!session||!feed)throw Error('当前会话不可用。');
  const requestId=crypto.randomUUID();let unsubscribe,timer;
  const landed=new Promise((resolve,reject)=>{
   const check=()=>{
    for(const record of feed.getSnapshot().entries){
     const e=record.event??record,text=e.type==='command/done'?(e.data?.text??e.data?.outcome?.text):null;
     if(typeof text!=='string'||!text.startsWith('{"teacherStudy":'))continue;
     let m;try{m=JSON.parse(text).teacherStudy;}catch{continue;}
     if(m?.requestId===requestId){m.error?reject(Error(m.error)):resolve(m.result);return;}
    }
   };
   unsubscribe=feed.subscribe(check);timer=setTimeout(()=>reject(Error('材料准备尚未完成，请稍后重试。')),260000);check();
  });landed.catch(()=>{});
  try{
   const res=await session.command('/teacher-study '+JSON.stringify({operation,requestId,...values}));
   if(!res.ok||!res.value?.matched)throw Error(res.error?.message??'教材接入命令尚未加载，请正常退出并重开桌面客户端。');
   return await landed;
  }finally{clearTimeout(timer);unsubscribe?.();}
 }
 function Launcher(props){
  const preset=props.useSessions(s=>s.byId[props.sessionId]?.projectionValues?.agentPreset);
  const [show,setShow]=useState(''),[selection,setSelection]=useState(null);const ref=useRef(null);
  useEffect(()=>{
   setShow('');setSelection(null);
   const open=e=>{if(e.detail?.sessionId===props.sessionId&&['study','resume','save'].includes(e.detail.mode))setShow(e.detail.mode);};
   document.addEventListener('teacher-study-open',open);return()=>document.removeEventListener('teacher-study-open',open);
  },[props.sessionId]);
  if(!isTeacher(preset))return null;
  return h('div',null,
   h('button',{type:'button',className:'teacher-study-launch',ref,onClick:()=>setShow('study'),title:'从书本开始；选中文字后的右键菜单也可进入'},'教材自习'),
   show?createPortal(h(Panel,{...props,key:props.sessionId,intent:show,initialSelection:selection?.sessionId===props.sessionId?selection:null,onStarted:setSelection,onClose:()=>{setShow('');ref.current?.focus();}}),document.body):null);
 }
 function Panel(props){
  const [catalog,setCatalog]=useState(null),[bookId,setBookId]=useState(''),[nodeIndex,setNodeIndex]=useState(''),[page,setPage]=useState(1),[end,setEnd]=useState(1);
  const [bookPage,setBookPage]=useState(1),[bookEnd,setBookEnd]=useState(1),[pageMode,setPageMode]=useState('pdf');
  const [calPdf,setCalPdf]=useState(1),[calBook,setCalBook]=useState(1),[resumeMismatch,setResumeMismatch]=useState(false);
  const [courseId,setCourseId]=useState(''),[includeProfile,setIncludeProfile]=useState(true),[goal,setGoal]=useState(''),[time,setTime]=useState('');
  const [preview,setPreview]=useState(null),[loading,setLoading]=useState('读取教材目录…'),[error,setError]=useState(''),[note,setNote]=useState(''),[saved,setSaved]=useState(''),[resumeInfo,setResumeInfo]=useState(null);
  const running=props.useSession(s=>s.running),revision=useRef(0),panelRef=useRef(null),alive=useRef(true);
  const book=catalog?.books.find(x=>x.id===bookId);
  const offset=Number.isSafeInteger(book?.offset)?book.offset:null,hasOffset=offset!==null,maxBookPage=hasOffset?Math.max(1,(book?.total??1)-offset):null;
  const invalidate=()=>{revision.current++;setPreview(null);setError('');setSaved('');};
  const invalidateSelection=()=>{invalidate();setResumeInfo(null);setResumeMismatch(false);};
  function chooseBook(id,data=catalog){
   const b=data?.books.find(x=>x.id===id),off=Number.isSafeInteger(b?.offset)?b.offset:null,pdf=Number(b?.page??b?.start??1);
   const maxBook=off!==null?Math.max(1,(b?.total??1)-off):null;
   const inBook=off!==null&&pdf-off>=1&&pdf-off<=maxBook;
   const bookStart=inBook?pdf-off:1;
   setBookId(id);setNodeIndex('');setPage(pdf);setEnd(pdf);setBookPage(bookStart);setBookEnd(bookStart);
   setPageMode(inBook?'book':'pdf');setCalPdf(pdf);setCalBook(bookStart);setResumeMismatch(false);
   setCourseId(data?.courses.find(c=>(b?.title??'').includes(c.label))?.id??'');setNote('');invalidateSelection();
  }
  function stepPage(delta){
   if(!book)return;
   const useBook=hasOffset&&pageMode==='book';
   const current=useBook?Number(bookPage):Number(page);
   const max=useBook?maxBookPage:Number(book?.total??1);
   const next=Math.min(max,Math.max(1,current+delta));
   if(next===current)return;
   if(useBook){
    setBookPage(next);setBookEnd(next);setPage(next+offset);setEnd(next+offset);
   }else{
    setPage(next);setEnd(next);
    if(hasOffset&&next-offset>=1){setBookPage(next-offset);setBookEnd(next-offset);}
    else{setBookPage(1);setBookEnd(1);}
   }
   setNodeIndex('');invalidateSelection();
  }
  useEffect(()=>{
   alive.current=true;
   request(props.sessionId,'catalog').then(data=>{if(!alive.current)return;setCatalog(data);chooseBook(data.lastBook??data.books[0]?.id,data);if(props.initialSelection&&data.books.some(b=>b.id===props.initialSelection.bookId))applySelection(props.initialSelection,data);setLoading('');}).catch(e=>{if(alive.current){setError(e.message);setLoading('');}});
   const key=e=>{
    if(e.key==='Escape'){e.preventDefault();props.onClose();}
    if(e.key==='Tab'){
     const items=[...panelRef.current.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary')].filter(e=>e.checkVisibility());
     if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus();}
     else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus();}
    }
   };
   document.addEventListener('keydown',key);panelRef.current?.querySelector('button')?.focus();
   return()=>{alive.current=false;document.removeEventListener('keydown',key);};
  },[props.sessionId]);
  function selectionSnapshot(){return {sessionId:props.sessionId,bookId,nodeIndex:nodeIndex===''?null:Number(nodeIndex),page:Number(page),end:Number(end),bookPage:Number(bookPage),bookEnd:Number(bookEnd),courseId,includeProfile,goal,time,offset:hasOffset?offset:null,pageMode:hasOffset?pageMode:'pdf'};}
  function currentSelection(){
   const mode=hasOffset?pageMode:'pdf';
   return {sessionId:props.sessionId,bookId,nodeIndex:nodeIndex===''?null:Number(nodeIndex),pageMode:mode,
    page:Number(mode==='book'?bookPage:page),end:Number(mode==='book'?bookEnd:end),expectedOffset:hasOffset?offset:null,courseId,includeProfile,goal,time};
  }
  function applySelection(value,data=catalog,preferValueOffset=false){
   const b=data?.books.find(x=>x.id===value.bookId);
   const stored=Number.isSafeInteger(value.offset)?value.offset:null;
   const off=preferValueOffset?stored:(Number.isSafeInteger(b?.offset)?b.offset:null);
   const total=Number(b?.total??0);
   const pdfStart=Number(value.page),pdfEnd=Number(value.end);
   const bp=off!==null&&pdfStart-off>=1&&pdfStart-off<=total?pdfStart-off:null;
   const be=off!==null&&pdfEnd-off>=1&&pdfEnd-off<=total?pdfEnd-off:null;
   const mismatch=value.mappingStatus==='changed';
   if(preferValueOffset&&stored!==Number(b?.offset))
    setCatalog(current=>current?{...current,books:current.books.map(item=>item.id===value.bookId?{...item,offset:stored}:item)}:current);
   invalidateSelection();
   setBookId(value.bookId);setNodeIndex(value.nodeIndex===null||value.nodeIndex===undefined?'':String(value.nodeIndex));setPage(pdfStart);setEnd(pdfEnd);
   setBookPage(bp??1);setBookEnd(be??1);setResumeMismatch(mismatch);
   setPageMode(mismatch||bp===null||be===null||value.pageMode==='pdf'?'pdf':'book');
   setCalPdf(pdfStart);setCalBook(bp??1);
   setCourseId(value.courseId);setGoal(value.goal??'');setTime(value.time??'');
  }
  async function resume(){
   if(!courseId||loading||running)return;setLoading('读取该课程上次接续…');setError('');
   try{
    const value=await request(props.sessionId,'resume',{courseId});
    if(alive.current){if(value.available){applySelection(value.selection,catalog,true);setNote(value.note);}setResumeInfo(value);}
   }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading('');}
  }
  async function prepare(){
   if(resumeMismatch)return;
   const stamp=revision.current;setLoading('准备当前小段与学习记录…');setError('');
   try{
    const value=await request(props.sessionId,'preview',currentSelection());
    if(alive.current&&stamp===revision.current){
     const selected=value.source?.selection;
     if(selected){
      if(Number.isSafeInteger(selected.offset))setCatalog(current=>current?{...current,books:current.books.map(item=>item.id===bookId?{...item,offset:selected.offset}:item)}:current);
      setPage(selected.page);setEnd(selected.end);
      if(Number.isSafeInteger(selected.bookPage)&&selected.bookPage>0&&Number.isSafeInteger(selected.bookEnd)&&selected.bookEnd>0){setBookPage(selected.bookPage);setBookEnd(selected.bookEnd);setPageMode('book');}else{setPageMode('pdf');}
     }
     setPreview(value);
    }
   }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading('');}
  }
  async function start(){
   if(!preview||running||loading||resumeMismatch)return;setLoading('提交带学请求…');setError('');
   try{
    await request(props.sessionId,'validate',currentSelection());
    const res=await ctx.sessions.binding(props.sessionId).session.prompt([{type:'text',text:encodeStudyRequest(preview,goal,time)}],'queue');
    if(!res.ok)throw Error(res.error?.message??'提交未成功，请重试。');if(alive.current){props.onStarted(selectionSnapshot());props.onClose();}
   }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading('');}
  }
  async function save(){
   if(!courseId||!note.trim()||loading)return;setLoading('保存学习接续…');setError('');
   try{
    const res=await request(props.sessionId,'save',{...currentSelection(),nodeLabel:preview?.source.nodeLabel??book?.toc.find(x=>String(x.index)===nodeIndex)?.title??'当前阅读位置',note:note.trim(),sessionId:props.sessionId});
    if(alive.current){setSaved('已保存至 '+res.path);setPreview(null);}
   }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading('');}
  }
  async function calibrate(){
   if(!bookId||loading)return;setLoading('保存页码校准…');setError('');
   try{
    const value=await request(props.sessionId,'calibrate',{bookId,pdfPage:Number(calPdf),bookPage:Number(calBook)});
    if(!alive.current)return;
    const updated=value.book;
    setCatalog(current=>current?{...current,books:current.books.map(item=>item.id===updated.id?updated:item)}:current);
    const freshOffset=Number.isSafeInteger(updated?.offset)?updated.offset:null;
    setPage(Number(calPdf));setEnd(Number(calPdf));setBookPage(Number(calBook));setBookEnd(Number(calBook));setNodeIndex('');
    setPageMode(freshOffset!==null?'book':'pdf');setResumeMismatch(false);invalidateSelection();
   }catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading('');}
  }
  function acceptMismatch(){
   if(!resumeInfo?.selection)return;
   const value=resumeInfo.selection;
   setPage(value.page);setEnd(value.end);
   setBookPage(offset!==null?value.page-offset:value.page);setBookEnd(offset!==null?value.end-offset:value.end);
   setPageMode('pdf');setResumeMismatch(false);setPreview(null);setError('');
  }
  const disabled=!!loading;
  const resumedPages=resumeInfo?.selection?[...new Set([resumeInfo.selection.page,resumeInfo.selection.end])].sort((a,b)=>a-b):[];
  const resumedBookPages=resumeInfo?.selection&&Number.isSafeInteger(resumeInfo.selection.bookPage)&&Number.isSafeInteger(resumeInfo.selection.bookEnd)?[...new Set([resumeInfo.selection.bookPage,resumeInfo.selection.bookEnd])].sort((a,b)=>a-b):null;
  return h('div',{className:'teacher-study-backdrop',onMouseDown:e=>{if(e.target===e.currentTarget)props.onClose();}},
   h('section',{className:'teacher-study-panel',role:'dialog','aria-modal':true,'aria-label':'教材节点带学',ref:panelRef},
    h('header',null,h('h2',null,'教材自习'),h('button',{type:'button',onClick:props.onClose,'aria-label':'关闭教材自习'},'关闭')),
    h('p',{className:'teacher-study-note'},props.intent==='resume'?'选择课程，恢复上次书本位置与接续，再按本次目标准备材料。':props.intent==='save'?'记录当前卡点和下次继续点；保存前核对课程与书本页段。':'选一个书本小段，预览材料与学习依据，再开始带学。'),
    loading?h('p',{role:'status'},loading):null,
    error?h('p',{className:'teacher-study-error',role:'alert'},error):null,
    catalog?.books.length===0?h('p',null,'尚未导入教材，请先用现有教材工具导入一本PDF。'):null,
    catalog?h('div',null,
     h('label',null,'教材',h('select',{'aria-label':'教材',value:bookId,onChange:e=>chooseBook(e.target.value),disabled},...catalog.books.map(b=>h('option',{key:b.id,value:b.id},b.title)))),
     h('label',null,'书本节点',h('select',{'aria-label':'书本节点',value:nodeIndex,disabled,onChange:e=>{
       const value=e.target.value;setNodeIndex(value);
       const node=book?.toc.find(x=>String(x.index)===value);
       const pdf=Number.isSafeInteger(node?.page)?node.page:(hasOffset&&Number.isSafeInteger(node?.bookPage)?node.bookPage+offset:null);
       if(pdf!==null){
        setPage(pdf);setEnd(pdf);
        const book=hasOffset?pdf-offset:null;
        if(book!==null&&book>=1){setBookPage(book);setBookEnd(book);setPageMode('book');}
        else {setBookPage(1);setBookEnd(1);setPageMode('pdf');}
       }
       invalidateSelection();
      }},
      h('option',{value:''},'当前阅读位置／自选页段'),...(book?.toc??[]).map(node=>{
       const nodeBook=Number.isSafeInteger(node.bookPage)?node.bookPage:(hasOffset&&Number.isSafeInteger(node.page)?node.page-offset:null);
       return h('option',{key:node.index,value:node.index,disabled:!node.page&&!(hasOffset&&Number.isSafeInteger(node.bookPage))},node.title+(nodeBook!==null?' · 书内 '+nodeBook:Number.isSafeInteger(node.page)?' · PDF '+node.page:' · 待确认页码')+(node.source==='ocr-candidate'?'（目录候选）':''));
      }))),
     h('label',null,'页码方式',h('select',{'aria-label':'页码方式',value:pageMode,disabled:disabled||!hasOffset,onChange:e=>{
        const next=e.target.value;
        if(next==='book'){
         const startBook=Number(page)-offset,endBook=Number(end)-offset;
         if(!hasOffset||startBook<1||endBook<1){setCalPdf(Number(page));setCalBook(1);return;}
         setBookPage(startBook);setBookEnd(endBook);setPageMode('book');
        }else{
         if(hasOffset){setPage(Number(bookPage)+offset);setEnd(Number(bookEnd)+offset);}
         setPageMode('pdf');
        }
        invalidateSelection();
       }},h('option',{value:'book'},'书内页码'),h('option',{value:'pdf'},'PDF页码'))),
     hasOffset&&pageMode==='book'?h('div',{className:'teacher-study-pages'},
       h('label',null,'起始书内页',h('input',{type:'number',min:1,max:maxBookPage,value:bookPage,'aria-label':'起始书内页',disabled,onChange:e=>{const value=e.target.value;setBookPage(value);setBookEnd(value);const number=Number(value);if(number>=1){setPage(number+offset);setEnd(number+offset);}setNodeIndex('');invalidateSelection();}})),
       h('label',null,'结束书内页（一次最多3页）',h('input',{type:'number',min:bookPage,max:Math.min(Number(bookPage)+2,maxBookPage??1),value:bookEnd,'aria-label':'结束书内页',disabled,onChange:e=>{const value=e.target.value;setBookEnd(value);const number=Number(value);if(number>=1)setEnd(number+offset);invalidateSelection();}}))):h('div',{className:'teacher-study-pages'},
       h('label',null,'起始PDF页',h('input',{type:'number',min:1,max:book?.total,value:page,'aria-label':'起始PDF页',disabled,onChange:e=>{setPage(e.target.value);setEnd(e.target.value);setNodeIndex('');invalidateSelection();}})),
       h('label',null,'结束PDF页（一次最多3页）',h('input',{type:'number',min:page,max:Math.min(Number(page)+2,book?.total??1),value:end,'aria-label':'结束PDF页',disabled,onChange:e=>{setEnd(e.target.value);invalidateSelection();}}))),
     hasOffset?h('p',{className:'teacher-study-note'},pageMode==='book'?'对应 PDF 第'+page+'–'+end+'页':(Number(page)-offset>=1?'对应书内第'+(Number(page)-offset)+'–'+(Number(end)-offset)+'页；可切回书内页':'当前页段是前置页，没有书内页码；按 PDF 页选择')):h('p',{className:'teacher-study-note'},'这本书还没有校准书内页码，当前只能按 PDF 页选择；校准后可按书本页对齐。'),
     h('div',{className:'teacher-study-pager',style:{display:'flex',alignItems:'center',gap:'8px',margin:'8px 0',flexWrap:'wrap'}},
       h('button',{type:'button',disabled:disabled||!book||(hasOffset&&pageMode==='book'?Number(bookPage)<=1:Number(page)<=1),onClick:()=>stepPage(-1),'aria-label':'上一页'},'← 上一页'),
       h('span',{className:'teacher-study-note'},hasOffset&&pageMode==='book'?'书内第 '+bookPage+' 页（PDF '+page+'）':'PDF 第 '+page+' 页'),
       h('button',{type:'button',disabled:disabled||!book||(hasOffset&&pageMode==='book'?Number(bookPage)>=maxBookPage:Number(page)>=Number(book?.total??1)),onClick:()=>stepPage(1),'aria-label':'下一页'},'下一页 →')),
     h('p',{className:'teacher-study-note'},'快速翻页按单页处理，翻页后点“准备这一小段”即可；需要 1–3 页页段时仍可在上面改结束页。'),
     h('details',{open:!hasOffset},h('summary',null,'页码校准'),
       h('p',{className:'teacher-study-note'},hasOffset?(Number(page)-offset>=1?'当前校准：PDF 第'+page+'页 = 书内第'+(Number(page)-offset)+'页'+(book?.offsetSource==='inferred'?'（自动推测，请核对）':'（已校准）'):'当前页是前置页，没有书内页码；请用已知正文页校准。'):'尚未校准。请对照原书填一次，之后都按书内页选择。'),
       h('div',{className:'teacher-study-pages'},
         h('label',null,'PDF 第',h('input',{type:'number',min:1,max:book?.total,value:calPdf,'aria-label':'校准PDF页',disabled,onChange:e=>setCalPdf(e.target.value)})),
         h('label',null,'= 书内第',h('input',{type:'number',min:1,value:calBook,'aria-label':'校准书内页',disabled,onChange:e=>setCalBook(e.target.value)}))),
       h('div',{className:'teacher-study-actions'},h('button',{type:'button',disabled:disabled||running,onClick:calibrate},'保存校准')),
       h('p',{className:'teacher-study-note'},'校准写入共享教材库。校准前请先完全退出原教材工具，保存后再重新打开；否则它的旧内存数据可能覆盖新校准。')),
     h('label',null,'相关课程',h('select',{'aria-label':'相关课程',value:courseId,disabled,onChange:e=>{setCourseId(e.target.value);setNote('');invalidateSelection();}},h('option',{value:''},'本次不附带课程记录'),...catalog.courses.map(c=>h('option',{key:c.id,value:c.id},c.label)))),
     h('div',{className:'teacher-study-actions'},h('button',{type:'button',disabled:disabled||running||!courseId,onClick:resume},'继续该课程上次学习')),
     resumeInfo?h('div',{'data-teacher-study-resume':true},
      resumeInfo.available?h('p',null,'已恢复 '+resumeInfo.bookTitle+' · '+studyPagesLabel(resumedPages,resumedBookPages)+'。请按本次时间调整，再准备材料。'):null,
      resumeInfo.available&&resumeMismatch?h('div',null,
       h('p',{className:'teacher-study-error'},'书内页码映射已改变，请核对后再准备。'),
       h('button',{type:'button',disabled,onClick:acceptMismatch},'按当前 PDF 页继续')):null,
      ...(resumeInfo.warnings??[]).map((w,i)=>h('p',{key:i,className:'teacher-study-note'},w)),
      resumeInfo.note?h('details',{open:true},h('summary',null,'上次本人接续'),h('div',{className:'teacher-study-preview'},resumeInfo.note)):null):null,
     h('label',null,h('input',{type:'checkbox',checked:includeProfile,disabled,onChange:e=>{setIncludeProfile(e.target.checked);invalidate();}}),' 使用相关学习记录与教学偏好'),
     h('label',null,'这次想理解什么（可留空）',h('input',{value:goal,maxLength:1000,'aria-label':'本次学习目标',disabled,onChange:e=>{setGoal(e.target.value);invalidate();}})),
     h('label',null,'可用时间或节奏要求（可留空）',h('input',{value:time,maxLength:200,'aria-label':'时间与节奏',disabled,onChange:e=>{setTime(e.target.value);invalidate();}})),
     h('div',{className:'teacher-study-actions'},h('button',{type:'button',disabled:disabled||running||!bookId||resumeMismatch,onClick:prepare},'准备这一小段')),
     preview?h('div',{'data-teacher-study-preview':true},
      h('p',null,preview.source.title+' · '+studyPagesLabel(preview.source.pages.map(p=>p.page),preview.source.pages.map(p=>Number.isSafeInteger(p.bookPage)?p.bookPage:null))),
      ...(preview.warnings??[]).map((w,i)=>h('p',{key:i,className:'teacher-study-note'},w)),
      h('details',{open:true},h('summary',null,'这次使用的材料与学习记录'),h('div',{className:'teacher-study-preview'},preview.source.pages.map(p=>(Number.isSafeInteger(p.bookPage)?'书内 '+p.bookPage+'（PDF '+p.page+'）':'PDF '+p.page)+'：\n'+p.text).join('\n\n')),
       h('p',{className:'teacher-study-note'},'学习依据：'+(preview.profile?.sources?.map(x=>x.label??x.path).join('；')||'仅本次目标与反馈'))),
      h('details',null,h('summary',null,'查看将发送给教师的内容'),h('div',{className:'teacher-study-preview'},preview.prompt)),
      h('div',{className:'teacher-study-actions'},h('button',{type:'button',className:'teacher-study-primary',disabled:disabled||running||resumeMismatch,onClick:start},'给出计划并开始带学'))
     ):null,
     h('details',{open:props.intent==='save'?true:undefined},h('summary',null,'保存这次学习的接续'),
      h('p',{className:'teacher-study-note'},'由你填写已能做什么、仍卡在哪里、下次继续点。保存当前选定书本/页段、目标与这段文字到所选课程原记录，下次可恢复。不会自动记为掌握。'),
      h('textarea',{'aria-label':'学习接续',value:note,maxLength:6000,disabled,onChange:e=>{setNote(e.target.value);setSaved('');},placeholder:'这次已能……；仍卡在……；下次从……继续。'}),
      h('button',{type:'button',disabled:disabled||running||!courseId||!note.trim(),onClick:save},'保存到课程记录'),saved?h('p',{role:'status'},saved):null)
    ):null
   ));
 }
 ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',id:'teacher-study',order:10},Launcher));
 return {open(sessionId,mode){document.dispatchEvent(new CustomEvent('teacher-study-open',{detail:{sessionId,mode}}));}};
}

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
  revisions:binding?.eventSource.getSnapshot().entries.map(x=>({seq:(x.event??x).seq,m:teacherInlineOf(x)})).filter(x=>x.m).map(x=>({seq:x.seq,...x.m})),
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
      const check=()=>{if(feed.getSnapshot().entries.some(x=>{const m=teacherInlineOf(x);return m?.operation==='retract'&&m.requestId===id;}))resolve();};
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

return module.exports;}});