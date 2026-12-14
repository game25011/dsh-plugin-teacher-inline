import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createStudyService} from '../study-host.mjs';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
const pluginRoot=fileURLToPath(new URL('../',import.meta.url));
let materialToolDir=process.env.SMZ_STUDY_TOOL_DIR;
if(!materialToolDir){
  try{materialToolDir=JSON.parse(await fs.readFile(path.join(pluginRoot,'study.local.json'),'utf8')).materialToolDir;}
  catch(error){if(error.code!=='ENOENT')throw error;}
}
if(materialToolDir)materialToolDir=path.resolve(pluginRoot,materialToolDir);
const skipReason=materialToolDir?false:'教材整合测试未配置：请设置SMZ_STUDY_TOOL_DIR或study.local.json的materialToolDir';
const studyTest=(name,body)=>test(name,{skip:skipReason},body);
let root,config,service,books;
before(async()=>{
  if(!materialToolDir)return;
  root=await fs.mkdtemp(path.join(os.tmpdir(),'teacher-study-host-test-'));
  const vault=path.join(root,'vault'),materialRoot=path.join(root,'materials');await fs.mkdir(vault);await fs.mkdir(materialRoot);
  await fs.mkdir(path.join(vault,'学习工程'));await fs.mkdir(path.join(vault,'courses'));
  await fs.writeFile(path.join(vault,'学习工程/学习方法论.md'),'本人偏好：先解释关系，追问要认真回答。');
  await fs.writeFile(path.join(vault,'courses/control.md'),'# 自控课程（第八版）\n\n现有正文必须保留。\n');
  await fs.writeFile(path.join(vault,'courses/context.md'),'本课程接续：导数含义仍需补。');
  await fs.writeFile(path.join(vault,'courses/other.md'),'另一课程私有内容不能混入。');
  config={materialToolDir,materialRoot,vaultRoot:vault,
    preferences:'学习工程/学习方法论.md',courses:[{id:'control',label:'自动控制',record:'courses/control.md',context:['courses/context.md']},
      {id:'other',label:'别课',record:'courses/other.md',context:[]}]};
  const setup="import sys,json,pathlib;sys.path.insert(0,sys.argv[1]);from study_library import Library;import pymupdf;r=pathlib.Path(sys.argv[2]);lib=Library(r/'materials');out=[]\nfor title in ['自动控制原理（第七版）','Other-book']:\n p=r/(title+'.pdf');d=pymupdf.open()\n for i in range(4):\n  page=d.new_page();page.insert_text((30,50),'Synthetic '+str(i+1)+' page contains enough native text for exact textbook fixture reading.')\n d.save(p);d.close();out.append(lib.import_pdf(p))\nprint(json.dumps(out,ensure_ascii=False))";
  const {stdout}=await exec('python',['-X','utf8','-B','-c',setup,config.materialToolDir,root],{encoding:'utf8'});books=JSON.parse(stdout);
  service=createStudyService(config);
});
after(async()=>{if(root&&root.startsWith(os.tmpdir()+path.sep))await fs.rm(root,{recursive:true,force:true});});
studyTest('catalog exposes books and only configured course identities',async()=>{
  const data=await service.catalog();assert.equal(data.books.length,2);assert.deepEqual(data.courses,[{id:'control',label:'自动控制'},{id:'other',label:'别课'}]);
  assert.equal(data.books[0].total,4);assert.equal(data.books[0].source,undefined);
});
studyTest('book-page mode uses the library offset, calibrates explicitly and rejects stale mappings',async()=>{
  const book=books[1];
  const before=(await service.catalog()).books.find(item=>item.id===book.id);
  assert.equal(before.offset,null);assert.equal(before.bookPage,null);
  await assert.rejects(service.preview({bookId:book.id,pageMode:'book',page:1,end:1}),/校准/);
  const calibrated=await service.calibrate({bookId:book.id,pdfPage:3,bookPage:1});
  assert.equal(calibrated.book.offset,2);assert.equal(calibrated.book.offsetSource,'user');
  const data=await service.preview({bookId:book.id,pageMode:'book',page:1,end:2});
  assert.deepEqual(data.source.pages.map(page=>page.page),[3,4]);
  assert.deepEqual(data.source.pages.map(page=>page.bookPage),[1,2]);
  assert.match(data.prompt,/书内第1页（PDF第3页）/);
  assert.doesNotMatch(data.prompt,/还没有校准书内页码/);
  await assert.rejects(service.preview({bookId:book.id,pageMode:'book',page:1,end:1,expectedOffset:1}),/映射已改变/);
  await assert.rejects(service.preview({bookId:book.id,pageMode:'book',page:1,end:4}),/1至3/);
  await assert.rejects(service.calibrate({bookId:book.id,pdfPage:3,bookPage:0}),/正整数/);
});
studyTest('PDF-only front matter stays saveable and resumable without inventing a negative book page',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await service.calibrate({bookId:books[1].id,pdfPage:3,bookPage:1});
    const preview=await service.preview({bookId:books[1].id,pageMode:'pdf',page:1,end:1});
    assert.equal(preview.source.pages[0].bookPage,null);
    assert.equal(preview.source.selection.bookPage,null);
    await service.save({courseId:'control',bookId:books[1].id,pageMode:'pdf',page:1,end:1,note:'前置页按PDF保存',sessionId:'front-fixture'});
    const text=await fs.readFile(record,'utf8');
    assert.match(text,/"page":1/);assert.match(text,/"bookPage":null/);assert.doesNotMatch(text,/书内页码：第/);
    const resumed=await service.resume({courseId:'control'});
    assert.equal(resumed.available,true);assert.equal(resumed.selection.page,1);assert.equal(resumed.selection.bookPage,null);assert.equal(resumed.selection.pageMode,'pdf');
  }finally{await fs.writeFile(record,original);}
});
studyTest('v2 continuation stores book pages, resumes consistently and reports a later mapping change',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await service.calibrate({bookId:books[1].id,pdfPage:3,bookPage:1});
    await service.save({courseId:'control',bookId:books[1].id,pageMode:'book',page:1,end:2,nodeLabel:'书页段',goal:'',time:'',note:'按书内页保存',sessionId:'book-fixture'});
    const text=await fs.readFile(record,'utf8');
    assert.match(text,/"version":2/);assert.match(text,/"bookPage":1/);assert.match(text,/"bookEnd":2/);assert.match(text,/书内页码：第1–2页/);
    const resumed=await service.resume({courseId:'control'});
    assert.equal(resumed.available,true);assert.equal(resumed.selection.page,3);assert.equal(resumed.selection.end,4);
    assert.equal(resumed.selection.bookPage,1);assert.equal(resumed.selection.bookEnd,2);assert.equal(resumed.selection.mappingStatus,'consistent');
    await service.calibrate({bookId:books[1].id,pdfPage:2,bookPage:1});
    const changed=await service.resume({courseId:'control'});
    assert.equal(changed.selection.mappingStatus,'changed');
    assert.ok(changed.warnings.some(warning=>warning.includes('映射已改变')));
  }finally{await fs.writeFile(record,original);}
});
studyTest('preview uses selected material and relevant profile without inventing mastery or a deadline',async()=>{
  const data=await service.preview({bookId:books[0].id,page:1,end:2,courseId:'control',goal:'理解变化率'});
  assert.equal(data.source.pages.length,2);assert.equal(data.profile.sources.length,3);
  assert.match(data.prompt,/第七版/);assert.match(data.prompt,/第八版/);assert.match(data.prompt,/未知，不当作不会/);
  assert.match(data.prompt,/不编造截止时间/);assert.match(data.prompt,/先给接下来几个节点/);
  assert.match(data.prompt,/完整解答与图作全貌/);assert.match(data.prompt,/不设答题门禁或每轮测验/);assert.match(data.prompt,/追问完整回答且不自动推进/);assert.match(data.prompt,/逐笔或逐步示范/);
  assert.doesNotMatch(data.prompt,/另一课程私有/);assert.match(data.prompt,/现有正文必须保留/);
});
studyTest('includeProfile false reads no preference or course records even when they are invalid configured paths',async()=>{
  const isolated=createStudyService({...config,preferences:'../outside.md',courses:[{id:'control',label:'Control',record:'../outside.md'}]});
  const data=await isolated.preview({bookId:books[0].id,page:1,end:1,courseId:'control',includeProfile:false});
  assert.deepEqual(data.profile,{sources:[]});assert.doesNotMatch(data.prompt,/现有正文必须保留/);
  await assert.rejects(isolated.preview({bookId:books[0].id,page:1,end:1,courseId:'control'}),/越界/);
});
studyTest('invalid ranges, course identity and oversized user input are rejected',async()=>{
  for(const request of [{page:1,end:4},{page:0,end:1},{page:1.2,end:2},{page:1,end:1,courseId:'missing'},{page:1,end:1,goal:'x'.repeat(1001)}])
    await assert.rejects(service.preview({bookId:books[0].id,...request}));
});
studyTest('manual save replaces only bounded section while retaining existing course text',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),before=await fs.readFile(record,'utf8');
  const result=await service.save({courseId:'control',bookId:books[0].id,page:1,nodeLabel:'变化率',note:'本人仍卡在单位含义，下一次从这里继续。',sessionId:'fixture-session'});
  assert.equal(result.saved,true);let text=await fs.readFile(record,'utf8');
  assert.ok(text.startsWith(before));assert.match(text,/本人手工记录/);assert.match(text,/仍卡在单位含义/);
  await fs.appendFile(record,'\n## 其他正文\n必须继续保留。\n');
  await service.save({courseId:'control',bookId:books[0].id,page:2,nodeLabel:'小段二',note:'本人说明已替换，不代表自动掌握。',sessionId:'fixture-session'});
  text=await fs.readFile(record,'utf8');assert.match(text,/其他正文\n必须继续保留/);
  assert.equal(text.split('<!-- teacher-study:start -->').length-1,1);assert.doesNotMatch(text,/仍卡在单位含义/);
});
studyTest('save refuses unknown book, traversal, oversized or synthetic boundary notes',async()=>{
  const request={courseId:'control',bookId:books[0].id,page:1,note:'手工记录',sessionId:'fixture'};
  await assert.rejects(service.save({...request,bookId:'../bad'}));
  await assert.rejects(service.save({...request,note:'x'.repeat(6001)}));
  await assert.rejects(service.save({...request,note:'<!-- teacher-study:end -->'}));
  const escaped=createStudyService({...config,courses:[{id:'control',label:'Control',record:'../outside.md'}]});
  await assert.rejects(escaped.save(request),/越界/);
});

studyTest('latest short manual handoff survives a course body longer than the profile budget',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  const longBody='# 长课程正文\n'+'旧课程说明。'.repeat(1200)+'\n末尾仍要保留。\n';
  const note='本人这次仍卡在净加速度与外力项的区别；下次从两项抵消的条件接着讲。';
  try{
    await fs.writeFile(record,longBody);
    await service.save({courseId:'control',bookId:books[0].id,page:1,nodeLabel:'当前小段',note,sessionId:'fixture-long-course'});
    const result=await service.preview({bookId:books[0].id,page:1,end:1,courseId:'control'});
    const profile=result.profile.sources.find(source=>source.path===record);
    assert.ok(profile.text.startsWith('<!-- teacher-study:start -->'));
    assert.ok(profile.text.includes(note));assert.ok(result.prompt.includes(note));
    assert.equal(profile.text.split(note).length-1,1);
    assert.ok(profile.text.length<=5000);
    assert.ok(result.profile.sources.reduce((sum,source)=>sum+source.text.length,0)<=14000);
    assert.ok((await fs.readFile(record,'utf8')).startsWith(longBody));
    assert.ok(result.warnings.some(warning=>warning.includes('有限片段')));
  }finally{await fs.writeFile(record,original);}
});
studyTest('a handoff exceeding the profile budget is explicitly disclosed within the same total limit',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await fs.writeFile(record,'# 长接续测试\n');
    await service.save({courseId:'control',bookId:books[0].id,page:1,note:'手'.repeat(6000),sessionId:'fixture-long-note'});
    const result=await service.preview({bookId:books[0].id,page:1,end:1,courseId:'control'});
    const profile=result.profile.sources.find(source=>source.path===record);
    assert.ok(profile.text.length<=5000);
    assert.ok(result.warnings.some(warning=>warning.includes('当前手工接续超过本次档案预算')));
    assert.ok(result.prompt.includes('其余内容未附带'));
    assert.equal((await fs.readFile(record,'utf8')).split('手'.repeat(6000)).length-1,1);
  }finally{await fs.writeFile(record,original);}
});


studyTest('a fresh service restores the selected range and user intent from the original course record',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  const note='本人仍卡在净加速度的方向；下次先补这一项。';
  try{
    await service.save({courseId:'control',bookId:books[0].id,page:1,end:3,nodeIndex:null,nodeLabel:'',goal:'理解 <关系> --> 与前提',time:'本次放慢',note,sessionId:'resume-fixture'});
    const next=createStudyService(config),resumed=await next.resume({courseId:'control'});
    assert.equal(resumed.available,true);assert.equal(resumed.note,note);
    const {bookId,...rest}=resumed.selection;
    assert.equal(bookId,books[0].id);
    assert.deepEqual(rest,{page:1,end:3,bookPage:null,bookEnd:null,offset:null,pageMode:'pdf',mappingStatus:'unverifiable',storedBookPage:null,storedBookEnd:null,nodeIndex:null,nodeLabel:'',goal:'理解 <关系> --> 与前提',time:'本次放慢',courseId:'control'});
    const preview=await next.preview({...resumed.selection,includeProfile:true});
    const profile=preview.profile.sources.find(source=>source.path===record);
    assert.match(profile.text,/本人仍卡在/);assert.doesNotMatch(profile.text,/teacher-study:selection|resume-fixture.*bookId/);
    assert.equal(profile.text.includes(books[0].id),false);assert.match(preview.prompt,/理解 <关系>/);
    const outside=text=>text.replace(/<!-- teacher-study:start -->[\s\S]*?<!-- teacher-study:end -->/,'');
    assert.equal(outside(await fs.readFile(record,'utf8')),outside(original));
  }finally{await fs.writeFile(record,original);}
});
studyTest('legacy continuation resumes one exact book/page and reads only the explicitly requested course',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await fs.writeFile(record,'# 旧课程\n<!-- teacher-study:start -->\n## 教师带学接续（本人手工记录）\n\n教材：'+books[0].title+'；PDF第2页；节点：旧节点\n会话：old-fixture\n\n本人希望先解释条件。\n<!-- teacher-study:end -->\n');
    const isolated=createStudyService({...config,preferences:'../outside.md',courses:[config.courses[0],{id:'bad-other',label:'Other',record:'../outside.md'}]});
    const result=await isolated.resume({courseId:'control'});
    assert.equal(result.available,true);assert.equal(result.selection.page,2);assert.equal(result.selection.end,2);
    assert.equal(result.note,'本人希望先解释条件。');assert.equal(result.selection.goal,'');
    assert.ok(result.warnings.some(w=>w.includes('旧版')));
  }finally{await fs.writeFile(record,original);}
});
studyTest('unavailable continuation does not guess another book, read another course or change the record',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await fs.writeFile(record,'# 本课程尚无接续\n');
    const none=await service.resume({courseId:'control'});assert.equal(none.available,false);
    assert.equal(await fs.readFile(record,'utf8'),'# 本课程尚无接续\n');
    const orphan='<!-- teacher-study:start -->\n## 教师接续\n\n教材：不在库中的书；PDF第1页\n\n不能丢失的本人记录\n<!-- teacher-study:end -->';
    await fs.writeFile(record,orphan);assert.equal((await service.resume({courseId:'control'})).available,false);
    assert.equal(await fs.readFile(record,'utf8'),orphan);
    await assert.rejects(service.resume({courseId:'unconfigured'}),/允许列表/);
  }finally{await fs.writeFile(record,original);}
});
studyTest('invalid saved selection and damaged course boundaries cannot silently restore or overwrite',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await service.save({courseId:'control',bookId:books[0].id,page:1,end:2,note:'本人记录'});
    const valid=await fs.readFile(record,'utf8'),invalid=valid.replace('"end":2','"end":4');
    await fs.writeFile(record,invalid);await assert.rejects(service.resume({courseId:'control'}),/1至3/);
    assert.equal(await fs.readFile(record,'utf8'),invalid);
    await fs.writeFile(record,'# 正文\n<!-- teacher-study:start -->\n本人卡点');
    await assert.rejects(service.resume({courseId:'control'}),/边界不完整/);
    await assert.rejects(service.save({courseId:'control',bookId:books[0].id,page:1,note:'新笔记'}),/边界不完整/);
  }finally{await fs.writeFile(record,original);}
});
studyTest('a changed or missing table-of-contents candidate falls back to the saved pages without fabricating a node',async()=>{
  const record=path.join(config.vaultRoot,'courses/control.md'),original=await fs.readFile(record,'utf8');
  try{
    await service.save({courseId:'control',bookId:books[0].id,page:2,end:3,nodeIndex:999,nodeLabel:'旧目录位置',note:'本人仍需看原页'});
    const result=await service.resume({courseId:'control'});
    assert.equal(result.available,true);assert.equal(result.selection.nodeIndex,null);assert.equal(result.selection.page,2);assert.equal(result.selection.end,3);
    assert.ok(result.warnings.some(w=>w.includes('目录节点')));
    await assert.rejects(service.save({courseId:'control',bookId:books[0].id,page:1,note:'<!-- teacher-study:selection {} -->'}),/保留/);
  }finally{await fs.writeFile(record,original);}
});
