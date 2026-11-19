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
