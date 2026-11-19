import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {parseDocument,isSeq,isMap,isScalar} from 'yaml';

// ASAR is read as data. YAML !!js expressions stay tagged strings; none are evaluated.
export function parseRows(text) {
  const doc=parseDocument(text,{customTags:[{tag:'tag:yaml.org,2002:js',resolve:value=>value}]});
  if(doc.errors.length||doc.warnings.length)throw new Error([...doc.errors,...doc.warnings].map(x=>x.message).join('\n'));
  if(!isSeq(doc.contents))throw new Error('Expected a YAML row list');
  return doc;
}
export function composeModes({standardPatch,core,style,skillDir}) {
  if(!core.trim()||!style.trim())throw new Error('Both teacher personas must be nonempty');
  const base=parseRows(standardPatch);
  const rows=base.getIn([0,'insert'],true);
  if(!isSeq(rows))throw new Error('Standard preset declaration has no insert list');
  const candidates=rows.items.filter(x=>isMap(x)&&x.get('id')==='preset-standard');
  if(candidates.length!==1)throw new Error('Expected one preset-standard declaration');
  const declaration=candidates[0];
  if(declaration.get('name')!=='@deepseek-ai/dsh-agent-preset')throw new Error('Unsupported standard preset provider');
  const children=declaration.getIn(['config','plugins'],true);
  if(!isSeq(children))throw new Error('Standard preset plugins must be a row list');
  const standard=children.toJSON(),result=parseRows('- insert: []\n'),inserts=result.getIn([0,'insert'],true);
  const variants=[
    {id:'teacher',name:'教师模式',description:'认真处理追问，保留主线，按当前理解证据与反馈推进。',order:24,persona:core.trim()},
    {id:'teacher-physical-meaning',name:'教师·公式拆解与物理含义',description:'共享教师核心，叠加符号释义、公式拆解与含义连接的可选教法。',order:25,persona:core.trim()+'\n\n'+style.trim()}
  ];
  const checks=[];
  for(const variant of variants){
    const plugins=children.clone(),pluginDoc=parseRows('[]');pluginDoc.contents=plugins;
    const get=(id,name)=>{
      const matches=plugins.items.filter(x=>isMap(x)&&x.get('id')===id);
      if(matches.length!==1||matches[0].get('name')!==name)throw new Error('Unsupported standard plugin '+id);
      return matches[0];
    };
    const persona=get('persona','@deepseek-ai/dsh-persona'),personaConfig=persona.get('config',true);
    if(!isMap(personaConfig)||personaConfig.get('complete')===true||personaConfig.get('includeRuntimeContext')===false)
      throw new Error('Teacher mode requires the standard prompt and runtime context');
    personaConfig.set('prefix',variant.persona);
    const skills=get('skill-filesystem','@deepseek-ai/dsh-skill-filesystem');
    let skillConfig=skills.get('config',true);
    if(!skillConfig){skillConfig=pluginDoc.createNode({});skills.set('config',skillConfig);}
    if(!isMap(skillConfig))throw new Error('Invalid standard skill provider config');
    const existing=skillConfig.get('customSkillDirs',true);
    if(existing&&!isSeq(existing))throw new Error('Invalid standard skill roots');
    const rootNodes=existing?existing.clone():pluginDoc.createNode([]);
    if(!rootNodes.items.some(item=>isScalar(item)&&item.tag===undefined&&item.value===skillDir))rootNodes.add(skillDir);
    skillConfig.set('customSkillDirs',rootNodes);
    const roots=rootNodes.toJSON();
    const expected=structuredClone(standard);
    expected.find(x=>x.id==='persona').config.prefix=variant.persona;
    const expectedSkills=expected.find(x=>x.id==='skill-filesystem');
    expectedSkills.config={...expectedSkills.config,customSkillDirs:roots};
    const reparsed=parseRows(pluginDoc.toString({lineWidth:100})).toJS();
    assert.deepEqual(reparsed,expected,'Unexpected changes to standard plugins or tagged runtime expressions');
    const row=declaration.clone(),config=row.get('config',true);
    row.set('id','preset-'+variant.id);
    for(const key of ['id','name','description','order'])config.set(key,variant[key]);
    config.set('plugins',plugins);
    inserts.add(row);
    checks.push({id:variant.id,standardRows:standard.length,rows:reparsed.length,onlyPersonaAndSkillChanged:true});
  }
  const text=result.toString({lineWidth:100}),final=parseRows(text).toJS();
  assert.equal(final[0].insert.length,2);
  assert.deepEqual(final[0].insert.map(x=>x.config.id),['teacher','teacher-physical-meaning']);
  return {text,checks};
}
export function readAsar(archive) {
  const fd=fs.openSync(archive,'r'),total=fs.fstatSync(fd).size;
  const read=(position,size)=>{
    if(!Number.isSafeInteger(position)||!Number.isSafeInteger(size)||position<0||size<0||position+size>total)
      throw new Error('ASAR entry is outside the archive');
    const buf=Buffer.alloc(size);
    if(fs.readSync(fd,buf,0,size,position)!==size)throw new Error('Incomplete ASAR read');
    return buf;
  };
  try{
    const first=read(0,16),headerSize=first.readUInt32LE(4),jsonSize=first.readUInt32LE(12);
    if(headerSize>50000000||jsonSize>headerSize||jsonSize<2)throw new Error('Invalid ASAR header');
    const header=JSON.parse(read(16,jsonSize).toString('utf8'));
    function entry(file){
      const parts=file.split('/');
      if(parts.some(x=>!x||x==='.'||x==='..'))throw new Error('Invalid archive entry path');
      let node=header;for(const segment of parts)node=node.files?.[segment];
      if(!node||!Number.isSafeInteger(node.size)||node.size>16000000)throw new Error('Missing or unsupported ASAR entry '+file);
      if(node.unpacked){
        const unpacked=path.resolve(archive+'.unpacked',...parts),root=path.resolve(archive+'.unpacked')+path.sep;
        if(!unpacked.startsWith(root))throw new Error('Invalid unpacked ASAR path');
        return fs.readFileSync(unpacked,'utf8');
      }
      return read(8+headerSize+Number(node.offset),node.size).toString('utf8');
    }
    return {version:JSON.parse(entry('package.json')).version,
      standardPatch:entry('dsh/node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml')};
  }finally{fs.closeSync(fd);}
}
export function main(argv) {
  const args={};
  for(let i=0;i<argv.length;i+=2){
    if(!['--asar','--teacher-source','--output'].includes(argv[i])||!argv[i+1]||args[argv[i]])throw new Error('Use --asar FILE --teacher-source DIRECTORY --output EMPTY_DIRECTORY');
    args[argv[i]]=argv[i+1];
  }
  for(const key of ['--asar','--teacher-source','--output'])if(!args[key])throw new Error(key+' is required');
  const source=fs.realpathSync(args['--teacher-source']),output=path.resolve(args['--output']);
  if(output===source||source.startsWith(output+path.sep)||output.startsWith(source+path.sep))throw new Error('Output must be separate from teacher sources');
  if(fs.existsSync(output)&&(fs.lstatSync(output).isSymbolicLink()||!fs.statSync(output).isDirectory()||fs.readdirSync(output).length))
    throw new Error('Output must be an absent or empty real directory; nothing will be overwritten');
  const skillDir=path.join(source,'skills');
  if(!fs.statSync(skillDir).isDirectory())throw new Error('Teacher source requires a skills directory');
  const core=fs.readFileSync(path.join(source,'persona.txt'),'utf8');
  const style=fs.readFileSync(path.join(source,'styles/formula-meaning/persona.txt'),'utf8');
  const archive=readAsar(path.resolve(args['--asar']));
  const modes=composeModes({standardPatch:archive.standardPatch,core,style,skillDir});
  const pkg={name:'dsh-plugin-teacher-desktop',version:'0.1.0',private:true,license:'UNLICENSED',
    type:'module',main:'index.js',exports:{'.':'./index.js','./package.json':'./package.json','./cordis.patch.yml':'./cordis.patch.yml'},
    dsh:{bundle:{patch:'./cordis.patch.yml'}},files:['index.js','cordis.patch.yml','README.md']};
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'package.json'),JSON.stringify(pkg,null,2)+'\n');
  fs.writeFileSync(path.join(output,'index.js'),"export const name='dsh-plugin-teacher-desktop';\nexport function apply(){}\n");
  fs.writeFileSync(path.join(output,'cordis.patch.yml'),modes.text);
  fs.writeFileSync(path.join(output,'README.md'),'# Generated local teacher modes\n\nInstall this local bundle through your desktop plugin manager, alongside teacher-inline. Keep the teacher source directory in place: the generated skill roots point to its local absolute location. Rebuild after moving sources or updating the desktop application. This generated directory is local configuration and must not be added to the public source export.\n');
  fs.writeFileSync(path.join(output,'composition.json'),JSON.stringify({desktopVersion:archive.version,checks:modes.checks,sharedCore:true},null,2)+'\n');
  console.log(JSON.stringify({desktopVersion:archive.version,checks:modes.checks,output},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}
}
