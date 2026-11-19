// DOM ranges are painted without rewriting React-owned Markdown or formula nodes.
export function validQuoteRange(v) {
 const point=p=>p&&Array.isArray(p.path)&&p.path.length<=80&&p.path.every(n=>Number.isSafeInteger(n)&&n>=0&&n<100000)&&Number.isSafeInteger(p.offset)&&p.offset>=0&&p.offset<=1000000;
 return !!(v&&point(v.start)&&point(v.end)&&typeof v.text==='string'&&v.text.length>0&&v.text.length<=24000);
}
export function originalChildren(node) {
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
export function captureQuoteRange(root,range) {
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
export function restoreQuoteRange(root,value) {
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
export function findQuoteRange(root,quote,occurrence=0) {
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
export function anchorForQuoteRange(root,value) {
 const parts=value?.ranges??(value?[value]:[]),last=parts.at(-1);
 const node=last?.endContainer;if(!node||!root.contains(node)||excluded(root,node))return null;
 const element=node.nodeType===1?node:node.parentElement;
 const block=element?.closest('p,li,pre,blockquote,h1,h2,h3,h4,h5,h6,td,th,table')??element?.closest('.katex-display');
 if(!block||!root.contains(block))return null;
 // A table row remains valid HTML; place its reply after the enclosing table.
 return block.matches('td,th')?block.closest('table'):block;
}
let paintSequence=0;
export function paintQuoteRelations(root,relations,onActivate) {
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
