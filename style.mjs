import {styleSectionText} from './style-state.mjs';

export const name='dsh-plugin-teacher-inline-style';
export const inject=['systemPrompt'];

export function apply(ctx){
 try{
  ctx.effect(()=>ctx.systemPrompt.section({
   name:'teacher-style-preference',
   order:10150,
   text:()=>styleSectionText(),
  }),'teacher-style: prompt section');
 }catch{}
}
