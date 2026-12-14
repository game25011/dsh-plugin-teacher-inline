import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';

const DEFAULT_STYLES_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),'teacher','styles');
const DEFAULT_STYLE_ID='default';
const cache=new Map();

export function stylesRoot(){return path.resolve(process.env.SMZ_TEACHER_STYLES_DIR||DEFAULT_STYLES_DIR);}
export function stateFile(){return path.resolve(process.env.SMZ_TEACHER_STYLE_FILE||path.join(process.env.DSH_HOME||path.join(os.homedir(),'.dsh'),'teacher-style.json'));}

function readJson(file){
 try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}
}

export function listStyles(){
 const root=stylesRoot();
 const manifest=readJson(path.join(root,'manifest.json'));
 const entries=Array.isArray(manifest?.styles)?manifest.styles:[];
 const styles=[];
 for(const item of entries){
  if(!item||typeof item.id!=='string'||!/^[a-z0-9][a-z0-9-]*$/.test(item.id))continue;
  if(item.id!==DEFAULT_STYLE_ID){
   try{if(!fs.statSync(path.join(root,item.id,'persona.txt')).isFile())continue;}catch{continue;}
  }
  styles.push({id:item.id,label:String(item.label??item.id).slice(0,80),description:String(item.description??'').slice(0,300)});
 }
 if(!styles.some(item=>item.id===DEFAULT_STYLE_ID))styles.unshift({id:DEFAULT_STYLE_ID,label:'标准教师',description:'只使用教师核心规则，不叠加其他讲法。'});
 return styles;
}

export function readStyleId(){
 const value=readJson(stateFile())?.styleId;
 return listStyles().some(item=>item.id===value)?value:DEFAULT_STYLE_ID;
}

export function writeStyleId(id){
 const styles=listStyles();
 if(typeof id!=='string'||!styles.some(item=>item.id===id))throw new Error('教学风格不存在');
 const file=stateFile();
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const temp=file+'.tmp-'+process.pid+'-'+randomUUID();
 fs.writeFileSync(temp,JSON.stringify({version:1,styleId:id,updatedAt:new Date().toISOString()},null,2)+'\n','utf8');
 fs.renameSync(temp,file);
 return {styles,current:id};
}

export function readStyleText(id=readStyleId()){
 if(id===DEFAULT_STYLE_ID)return '';
 const file=path.join(stylesRoot(),id,'persona.txt');
 const stat=fs.statSync(file),hit=cache.get(file);
 if(hit&&hit.mtimeMs===stat.mtimeMs&&hit.size===stat.size)return hit.text;
 const text=fs.readFileSync(file,'utf8').trim();
 cache.set(file,{mtimeMs:stat.mtimeMs,size:stat.size,text});
 return text;
}

export function styleSectionText(){
 try{
  const styles=listStyles(),id=readStyleId();
  if(id===DEFAULT_STYLE_ID)return '';
  const text=readStyleText(id);
  if(!text)return '';
  const style=styles.find(item=>item.id===id);
  return '当前教学风格：'+(style?.label??id)+'。\n'+text+'\n本风格只调整讲法，不覆盖教师核心规则、知识核对和用户当轮要求。';
 }catch{return '';}
}
