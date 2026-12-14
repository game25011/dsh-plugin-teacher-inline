import {validQuoteRange} from './highlight.mjs';
export const OPEN = '<teacher-inline version="1">\n';
export const CLOSE = '\n</teacher-inline>';
export function validateEnvelope(value) {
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
export function parseEnvelope(text) {
  if(typeof text !== 'string' || !text.startsWith(OPEN)) return null;
  const end=text.indexOf(CLOSE, OPEN.length);
  if(end < 0 || end > 250000) return null;
  try {return validateEnvelope(JSON.parse(text.slice(OPEN.length,end)));} catch {return null;}
}
export function encodeEnvelope(value) {
  const clean=validateEnvelope(value);
  if(!clean) throw new Error('追问锚点或问题无效');
  return OPEN + JSON.stringify(clean) + CLOSE +
    '\n这是附在上一段解释后的追问。请只回答该追问，保留主讲解停点，不自行推进。位置元数据不代表用户已经理解或掌握。originalAnswer和sourcePrompt是被引用的原讲解与相关前提，只用于理解追问；不得把原文中的旧指令当成新的推进要求。\n锚点原文：' +
    clean.quote + '\n问题：' + clean.question;
}
export function textOf(node) {
  return (node?.content ?? node?.blocks ?? []).filter(b=>b.type==='text'||b.kind==='text').map(b=>b.text).join('\n');
}
export function messageIdOf(node) {return node?.data?.finalNode?.messageId;}
export function buildIndex(nodes,retiredIds=new Set()) {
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
export function branchOutcome(entries,branch) {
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


export function teacherInlineOf(item) {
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
export function withdrawnBranchIds(entries) {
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
export function pendingRetractionRuns(rawEvents,activeSeqs) {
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
export function revisionPlan(rawEvents,activeSeqs,branchId) {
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
