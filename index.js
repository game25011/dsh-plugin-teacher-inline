import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import {createStudyService} from './study-host.mjs';
import {pendingRetractionRuns,revisionPlan,withdrawnBranchIds} from './protocol.mjs';
import {listStyles,readStyleId,writeStyleId} from './style-state.mjs';
export const name='dsh-plugin-teacher-inline';
export const inject=['commands','sessionQuery','sessions'];
export function apply(ctx) {
 let study;
 ctx.commands.register({
  name:'teacher-study',description:'教材节点、相关学习记录与接续',recordInput:false,
  handler:async({agent,rawInput,signal})=>{
   const request=JSON.parse(rawInput.trim());
   if(typeof request.requestId!=='string'||! /^[a-zA-Z0-9-]{8,80}$/.test(request.requestId))throw Error('请求标识无效');
   let result,error;
   try{
    if(agent.status!=='idle')throw Error('请待教师回答结束后再准备材料。');
    if(!study){
     const configFile=process.env.SMZ_TEACHER_STUDY_CONFIG||new URL('./study.local.json',import.meta.url);
     if(!fs.existsSync(configFile))throw Error('教材接入尚未配置，请核对本机study.local.json。');
     study=createStudyService(JSON.parse(fs.readFileSync(configFile,'utf8')));
    }
    if(!['catalog','preview','save','resume','calibrate','validate'].includes(request.operation))throw Error('教材操作无效。');
    result=await study[request.operation](request);
   }catch(e){error=e.message??String(e);}
   // Command outcomes are outside model messages and work before the first turn.
   return {kind:error?'error':'success',text:JSON.stringify({teacherStudy:{version:1,requestId:request.requestId,operation:request.operation,...(error?{error}:{result})}})};
  }
 });

 async function currentPreset(ctx,agent,signal){
  let preset=agent?.session?.header?.agentPreset;
  try{
   const lease=await ctx.sessionQuery.observeSession(agent.session.id,{signal,projectionMode:'none'});
   try{for(const event of lease.events)if(event.type==='agent-preset/selected'&&event.data?.agentPreset)preset=event.data.agentPreset;}
   finally{lease[Symbol.dispose]();}
  }catch{}
  return preset;
 }
 ctx.commands.register({
  name:'teacher-style',description:'教师模式教学风格',recordInput:false,
  handler:async({agent,rawInput,signal})=>{
   const request=JSON.parse((rawInput||'').trim()||'{}');
   if(typeof request.requestId!=='string'||! /^[a-zA-Z0-9-]{8,80}$/.test(request.requestId))throw Error('请求标识无效');
   const preset=await currentPreset(ctx,agent,signal);
   if(preset!=='teacher')throw Error('教学风格只用于教师模式。');
   let result,error;
   try{
    if(request.action==='list')result={styles:listStyles(),current:readStyleId()};
    else if(request.action==='set')result=writeStyleId(request.styleId);
    else throw Error('教学风格操作无效');
   }catch(e){error=e.message??String(e);}
   return {kind:error?'error':'success',text:JSON.stringify({teacherStyle:{version:1,requestId:request.requestId,...(error?{error}:result)}})};
  }
 });

 const replacementMessage=(turn,step,branchIds)=>({
  turn,step,
  message:{id:randomUUID(),role:'developer',source:{kind:'plugin:teacher-inline'},content:[]},
  teacherInline:{version:1,operation:'replacement',branchIds}
 });
 const requestHooks=new WeakMap();
 function scheduleRetraction(agent){
  if(requestHooks.has(agent))return;
  const dispose=agent.ctx.on('agent/request',({turn,step,signal},next)=>{
   requestHooks.delete(agent);
   try{
    if(!signal?.aborted&&Number.isSafeInteger(turn)&&turn>0&&Number.isSafeInteger(step)&&step>0){
     const pending=pendingRetractionRuns(agent.session.snapshotEvents(),[...agent.session.surface.nodes]);
     for(const run of pending.runs)agent.session.append('developer/message',replacementMessage(turn,step,pending.branchIds),{
      surfaceOp:{op:'replace',startSeq:run[0],endSeq:run.at(-1)},sourceEventSeqs:run
     });
    }
   }finally{dispose();}
   return next();
  },{prepend:true});
  requestHooks.set(agent,dispose);
 }

 for(const operation of ['retract','state'])ctx.commands.register({
  name:'teacher-inline-'+operation,description:operation==='retract'?'撤销教师补答':'读取教师补答状态',recordInput:false,
  handler:async({agent,rawInput,signal})=>{
   const request=operation==='retract'?JSON.parse(rawInput.trim()):{};
   if(operation==='retract'&&(typeof request.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(request.id)))throw new Error('追问标识无效');
   const lease=await ctx.sessionQuery.observeSession(agent.session.id,{signal,projectionMode:'none'});
   try{
    const events=lease.events;
    let ids=[...withdrawnBranchIds(events)];
    if(operation==='state'){
     if(!ids.length)return {kind:'success',text:'无已撤销补答'};
     if(pendingRetractionRuns(events,[...agent.session.surface.nodes]).runs.length)scheduleRetraction(agent);
     return {kind:'success',text:JSON.stringify({teacherInline:{version:1,operation:'state',branchIds:ids}})};
    }
    if(agent.status!=='idle'||agent.session.seq!==lease.cursor+1)throw new Error('会话正在变化，请在回答结束后重试。');
    const plan=revisionPlan(events,[...agent.session.surface.nodes],request.id);
    ids=[...new Set([...ids,...plan.branchIds])];
    scheduleRetraction(agent);
    return {kind:'success',text:JSON.stringify({teacherInline:{version:1,operation:'retract',requestId:request.id,branchIds:ids}})};
   }finally{lease[Symbol.dispose]();}
  }
 });
}
