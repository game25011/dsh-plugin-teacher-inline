import {test} from 'node:test';import assert from 'node:assert/strict';import {parseEnvelope,encodeEnvelope,buildIndex,branchOutcome,revisionPlan,withdrawnBranchIds,teacherInlineOf,pendingRetractionRuns} from '../protocol.mjs';
const envelope={id:'12345678-test',parentMessageId:'m-original',parentSeq:3,quote:'原段落',quoteOccurrence:0,question:'为什么？'};
test('durable envelope round trip and ordinary message rejected',()=>{assert.deepEqual(parseEnvelope(encodeEnvelope(envelope)),envelope);assert.equal(parseEnvelope('普通问题'),null);});
test('invalid and malformed anchors remain ordinary text',()=>{for(const v of [{...envelope,parentSeq:-1},{...envelope,quote:''},{...envelope,question:''},{...envelope,quoteOccurrence:-1}]) assert.throws(()=>encodeEnvelope(v));assert.equal(parseEnvelope('<teacher-inline version="1">\n{broken\n</teacher-inline>'),null);});
const assistant=(key,id,seq,turn)=>({key,visibility:'visible',kind:'assistant-step',anchorSeq:seq,location:{kind:'step',turn:{turn,status:'closed'}},data:{turn,status:'settled',finalNode:{messageId:id},blocks:[{kind:'text',text:'原段落'}]}});
const user=(key,seq,turn,e)=>({key,kind:'user',anchorSeq:seq,location:{kind:'step',turn:{turn,status:'closed'}},data:{content:[{type:'text',text:encodeEnvelope(e)}]}});
test('question routes answer by its admitted turn, not currently active turn',()=>{const a=assistant('a','m-original',3,1),q=user('q',7,2,envelope),answer=assistant('b','m-answer',9,2),next=assistant('c','m-mainline',14,3);const i=buildIndex([a,q,answer,next]);assert.equal(i.byTurn.get(2).parent,a);assert.deepEqual(i.byTurn.get(2).answers,[answer]);assert.equal(i.byTurn.has(3),false);});
test('nested replies are restored entirely from durable nodes',()=>{const a=assistant('a','m-original',3,1),q=user('q',7,2,envelope),b=assistant('b','m-answer',9,2),q2=user('q2',12,3,{...envelope,id:'87654321-test',parentMessageId:'m-answer',parentSeq:9}),c=assistant('c','m-nested',15,3);const i=buildIndex(JSON.parse(JSON.stringify([a,q,b,q2,c])));assert.equal(i.branches.get('m-answer')[0].answers[0].data.finalNode.messageId,'m-nested');});
test('not-yet-loaded source stays available for paging, future or cyclic anchor rejected',()=>{const q=user('q',7,2,envelope);assert.equal(buildIndex([q]).byTurn.get(2).parent,undefined);const future=assistant('a','m-original',10,4);assert.equal(buildIndex([q,future]).byTurn.size,0);});
test('ordinary input resumes same logical turn without inheriting old inline routing',()=>{
 const a=assistant('a','m-original',3,1),q=user('q',7,2,envelope),b=assistant('b','m-answer',9,2);
 const ordinary={...user('normal',12,2,envelope),data:{content:[{type:'text',text:'现在回到主讲解'}]}},c=assistant('c','m-main',15,2);
 const i=buildIndex([a,q,b,ordinary,c]);assert.equal(i.byTurn.has(2),false);assert.equal(i.byAnswerKey.get('b').question.key,'q');assert.equal(i.byAnswerKey.has('c'),false);assert.equal(i.byQuestionKey.get('q').nextInputSeq,12);
});
test('two inline inputs in one logical turn keep separate reply intervals',()=>{
 const a=assistant('a','m-original',3,1),q=user('q',7,2,envelope),b=assistant('b','m-answer',9,2),q2=user('q2',12,2,{...envelope,id:'second-question'}),c=assistant('c','m-second',15,2);
 const i=buildIndex([a,q,b,q2,c]);assert.deepEqual(i.byQuestionKey.get('q').answers,[b]);assert.deepEqual(i.byQuestionKey.get('q2').answers,[c]);assert.equal(i.byTurn.get(2).question.key,'q2');
});
test('durable aborted attempt remains stopped after another input completes same turn',()=>{
 const q=user('q',7,2,envelope),normal={...user('normal',12,2,envelope),data:{content:[{type:'text',text:'继续主线'}]}};
 const branch=buildIndex([q,normal]).byQuestionKey.get('q');
 const events=[{event:{type:'assistant/attempt',seq:9,data:{turn:2,stream:[{type:'chunk',chunk:{type:'finish',reason:{kind:'aborted'}}}]}}},{event:{type:'turn/end',seq:18,data:{turn:2,reason:{kind:'completed'}}}}];
 assert.equal(branchOutcome(events,branch),'aborted');
});
test('actual error and max-tokens outcomes are distinct from idle, with missing settlement unknown',()=>{
 const branch=buildIndex([user('q',7,2,envelope)]).byQuestionKey.get('q');
 assert.equal(branchOutcome([],branch),undefined);
 for(const kind of ['error','max-tokens'])assert.equal(branchOutcome([{type:'assistant/attempt',seq:9,data:{turn:2,stream:[{type:'chunk',chunk:{type:'finish',reason:{kind}}}]}}],branch),kind);
});

test('a persisted no-message attempt without finish is settled without inventing its reason',()=>{const branch=buildIndex([user('q',7,2,envelope)]).byQuestionKey.get('q');assert.equal(branchOutcome([{type:'assistant/attempt',seq:9,data:{turn:2,stream:[]}}],branch),'attempt-ended');});

test('durable original block position supports formula and cross-paragraph selections without changing old envelopes',()=>{const e={...envelope,anchorBlockIndex:2};assert.deepEqual(parseEnvelope(encodeEnvelope(e)),e);for(const value of [-1,0.5,'2'])assert.throws(()=>encodeEnvelope({...e,anchorBlockIndex:value}));});

test('exact quote positions persist with bounded paths and legacy compatibility',()=>{const quoteRange={start:{path:[0,1],offset:2},end:{path:[0,3],offset:8},text:'所选内容'};const e={...envelope,quoteRange};assert.deepEqual(parseEnvelope(encodeEnvelope(e)),e);for(const q of [{...quoteRange,start:{path:[-1],offset:0}},{...quoteRange,end:{path:[],offset:NaN}},{...quoteRange,text:''},{...quoteRange,start:{path:Array(81).fill(0),offset:0}}])assert.throws(()=>encodeEnvelope({...e,quoteRange:q}));});


const logUser=(seq,id,parent='m-original')=>({type:'user/message',seq,surfaceOp:'append',data:{id:'u'+seq,role:'user',source:{kind:'user'},content:[{type:'text',text:encodeEnvelope({...envelope,id,parentMessageId:parent})}]}});
const logAnswer=(seq,id)=>({type:'assistant/message',seq,surfaceOp:'append',data:{message:{id,content:[{type:'text',text:'补答'}]}}});
test('withdraw target and descendants preserves a later mainline and sibling branch',()=>{
 const events=[{type:'turn/start',seq:1,data:{turn:1}},logUser(2,'target-123'),logAnswer(3,'a1'),
  {type:'user/message',seq:4,surfaceOp:'append',data:{source:{kind:'user'},content:[{type:'text',text:'继续主线'}]}},logAnswer(5,'main'),
  logUser(6,'nested-123','a1'),logAnswer(7,'nested'),logUser(8,'sibling-123'),logAnswer(9,'sibling')];
 const plan=revisionPlan(events,[2,3,4,5,6,7,8,9],'target-123');
 assert.deepEqual(plan.branchIds,['target-123','nested-123']);assert.deepEqual(plan.runs,[[2,3],[6,7]]);
});
test('withdraw compressed or replaced question refuses an incomplete context removal',()=>{
 const events=[logUser(2,'target-123'),logAnswer(3,'a1')];
 assert.throws(()=>revisionPlan(events,[3,10],'target-123'),/压缩或替换/);
});
test('retirement metadata restores removal from source and keeps routing of old nodes hidden',()=>{
 const retired=withdrawnBranchIds([{data:{teacherInline:{version:1,operation:'retract',branchIds:['12345678-test']}}}]);
 const a=assistant('a','m-original',3,1),q=user('q',7,2,envelope),b=assistant('b','m-answer',9,2);
 const i=buildIndex([a,q,b],retired);
 assert.equal(i.branches.get('m-original').length,0);assert.equal(i.byQuestionKey.get('q').retired,true);assert.equal(i.byAnswerKey.get('b').retired,true);
});
test('already retired descendants do not block withdrawing their remaining parent',()=>{
 const events=[logUser(2,'target-123'),logAnswer(3,'a1'),logUser(4,'nested-123','a1'),logAnswer(5,'a2'),
 {type:'developer/message',seq:6,data:{teacherInline:{version:1,operation:'retract',branchIds:['nested-123']}}}];
 assert.deepEqual(revisionPlan(events,[2,3,6],'target-123').runs,[[2,3]]);
});
test('command/done retract and state markers retire branches without turn-coupled events',()=>{
 const retractDone={type:'command/done',seq:6,data:{commandId:'c1',kind:'success',text:JSON.stringify({teacherInline:{version:1,operation:'retract',requestId:'nested-123',branchIds:['nested-123']}})}};
 const stateDone={type:'command/done',seq:7,data:{commandId:'c2',kind:'success',outcome:{text:JSON.stringify({teacherInline:{version:1,operation:'state',branchIds:['nested-123','other-456']}})}}};
 const legacyMarker={type:'plugin:teacher-inline/legacy-marker',seq:8,ignorable:true,data:{teacherInline:{version:1,operation:'retract',branchIds:['legacy-789']}}};
 assert.equal(teacherInlineOf(retractDone)?.requestId,'nested-123');
 assert.deepEqual([...withdrawnBranchIds([retractDone,stateDone,legacyMarker])].sort(),['legacy-789','nested-123','other-456']);
 const events=[logUser(2,'target-123'),logAnswer(3,'a1'),logUser(4,'nested-123','a1'),logAnswer(5,'a2'),retractDone];
 assert.deepEqual(revisionPlan(events,[2,3,4,5],'target-123').runs,[[2,3]]);
 assert.deepEqual(pendingRetractionRuns(events,[2,3,4,5]),{branchIds:['nested-123'],runs:[[4,5]]});
});
test('pendingRetractionRuns removes multiple retired branches while preserving mainline and stays idempotent',()=>{
 const retractDone={type:'command/done',seq:10,data:{commandId:'c1',kind:'success',text:JSON.stringify({teacherInline:{version:1,operation:'retract',requestId:'target-123',branchIds:['target-123','nested-123']}})}};
 const events=[{type:'turn/start',seq:1,data:{turn:1}},logUser(2,'target-123'),logAnswer(3,'a1'),
  {type:'user/message',seq:4,surfaceOp:'append',data:{source:{kind:'user'},content:[{type:'text',text:'继续主线'}]}},logAnswer(5,'main'),
  logUser(6,'nested-123','a1'),logAnswer(7,'nested'),logUser(8,'sibling-123'),logAnswer(9,'sibling'),retractDone];
 assert.deepEqual(pendingRetractionRuns(events,[0,2,3,4,5,6,7,8,9]),{branchIds:['target-123','nested-123'],runs:[[2,3],[6,7]]});
 // Already replaced on surface (or compacted away) becomes a no-op
 assert.deepEqual(pendingRetractionRuns(events,[0,11,4,5,12,8,9]),{branchIds:[],runs:[]});
});

test('tool or skill context does not cut the human question interval',()=>{
 const events=[logUser(2,'target-123'),{type:'user/message',seq:3,surfaceOp:'append',data:{source:{kind:'skill-invocation'},content:[{type:'text',text:'参考'}]}},logAnswer(4,'answer')];
 assert.deepEqual(revisionPlan(events,[2,3,4],'target-123').runs,[[2,3,4]]);
});

test('a later autonomous turn remains intact without another human input',()=>{
 const events=[{type:'turn/start',seq:0,data:{turn:1}},logUser(1,'target-123'),logAnswer(2,'a1'),{type:'turn/end',seq:3,data:{turn:1}},
 {type:'turn/start',seq:4,data:{turn:2}},{type:'user/message',seq:5,surfaceOp:'append',data:{source:{kind:'schedule'},content:[{type:'text',text:'独立事件'}]}},logAnswer(6,'main')];
 assert.deepEqual(revisionPlan(events,[1,2,5,6],'target-123').runs,[[1,2]]);
});
