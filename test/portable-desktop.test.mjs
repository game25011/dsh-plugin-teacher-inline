import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {composeModes,parseRows,readAsar,main} from '../desktop/build.mjs';
const standardPatch=`- insert:
    - id: preset-standard
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: standard
        name: Standard
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: Original
              suffix: '{{cwd}}'
          - id: skill-filesystem
            name: '@deepseek-ai/dsh-skill-filesystem'
          - id: tools
            name: '@deepseek-ai/dsh-tools'
            config:
              enabled: !!js process.platform !== 'unsupported'
`;
test('two modes preserve every standard component except persona and added skill root',()=>{
  const result=composeModes({standardPatch,core:'Teacher core',style:'Optional style',skillDir:'/synthetic/teacher/skills'});
  const rows=parseRows(result.text).toJS()[0].insert;
  assert.equal(rows.length,2);assert.equal(rows[1].config.plugins[0].config.prefix,'Teacher core\n\nOptional style');
  assert.equal(rows[0].config.plugins[0].config.suffix,'{{cwd}}');
  assert.equal(rows[0].config.plugins[2].config.enabled,"process.platform !== 'unsupported'");
  assert.match(result.text,/!!js/);assert.ok(result.checks.every(x=>x.rows===3&&x.onlyPersonaAndSkillChanged));
});
test('existing skill roots retained and unsafe prompt composition rejected',()=>{
  const withRoots=standardPatch.replace("name: '@deepseek-ai/dsh-skill-filesystem'","name: '@deepseek-ai/dsh-skill-filesystem'\n            config:\n              customSkillDirs: [relative-existing]");
  const result=composeModes({standardPatch:withRoots,core:'Core',style:'Style',skillDir:'relative-new'});
  assert.deepEqual(parseRows(result.text).toJS()[0].insert[0].config.plugins[1].config.customSkillDirs,['relative-existing','relative-new']);
  assert.throws(()=>composeModes({standardPatch:standardPatch.replace('prefix: Original','prefix: Original\n              complete: true'),core:'Core',style:'Style',skillDir:'relative-new'}),/runtime context/);
});
test('existing tagged roots retain their tag and do not deduplicate a literal path by expression text',()=>{
  const withRoots=standardPatch.replace("name: '@deepseek-ai/dsh-skill-filesystem'","name: '@deepseek-ai/dsh-skill-filesystem'\n            config:\n              customSkillDirs: [!!js process.env.EXAMPLE_SKILL_ROOT]");
  const result=composeModes({standardPatch:withRoots,core:'Core',style:'Style',skillDir:'process.env.EXAMPLE_SKILL_ROOT'});
  const doc=parseRows(result.text),roots=doc.getIn([0,'insert',0,'config','plugins',1,'config','customSkillDirs'],true);
  assert.equal(roots.items.length,2);
  assert.equal(roots.items[0].tag,'tag:yaml.org,2002:js');
  assert.equal(roots.items[1].tag,undefined);
  assert.equal(roots.items[1].value,'process.env.EXAMPLE_SKILL_ROOT');
});
test('unknown standard declarations and empty teaching sources are rejected',()=>{
  assert.throws(()=>composeModes({standardPatch:standardPatch.replace('preset-standard','unexpected'),core:'Core',style:'Style',skillDir:'skills'}),/preset-standard/);
  assert.throws(()=>composeModes({standardPatch,core:'',style:'Style',skillDir:'skills'}),/nonempty/);
});
function fixtureAsar(file){
  const sources={'package.json':JSON.stringify({version:'fixture-0.2'}),'dsh/node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml':standardPatch};
  const header={files:{}},parts=[],buffers=[];let offset=0;
  for(const [name,text]of Object.entries(sources)){
    const data=Buffer.from(text);buffers.push(data);parts.push(name);let node=header;
    for(const segment of name.split('/').slice(0,-1)){node.files[segment]??={files:{}};node=node.files[segment];}
    node.files[name.split('/').at(-1)]={size:data.length,offset:String(offset)};offset+=data.length;
  }
  const json=Buffer.from(JSON.stringify(header)),prefix=Buffer.alloc(16);prefix.writeUInt32LE(4,0);prefix.writeUInt32LE(json.length+8,4);prefix.writeUInt32LE(json.length,12);
  fs.writeFileSync(file,Buffer.concat([prefix,json,...buffers]));
}
test('archive reads are bounded and fixture declaration can produce a complete local bundle',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'teacher-public-fixture-'));
  try{
    const asar=path.join(temp,'fixture.asar');fixtureAsar(asar);const archive=readAsar(asar);assert.equal(archive.version,'fixture-0.2');
    const source=path.join(temp,'teacher');fs.mkdirSync(path.join(source,'skills'),{recursive:true});fs.mkdirSync(path.join(source,'styles/formula-meaning'),{recursive:true});
    fs.writeFileSync(path.join(source,'persona.txt'),'Core');fs.writeFileSync(path.join(source,'styles/formula-meaning/persona.txt'),'Style');
    const output=path.join(temp,'generated');main(['--asar',asar,'--teacher-source',source,'--output',output]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(output,'package.json'))).private,true);
    assert.equal(parseRows(fs.readFileSync(path.join(output,'cordis.patch.yml'),'utf8')).toJS()[0].insert.length,2);
    assert.throws(()=>main(['--asar',asar,'--teacher-source',source,'--output',output]),/empty/);
    const invalid=path.join(temp,'invalid.asar');fs.writeFileSync(invalid,Buffer.alloc(8));assert.throws(()=>readAsar(invalid),/outside/);
  }finally{for(const file of fs.readdirSync(temp,{recursive:true}).map(x=>path.join(temp,x)).sort((a,b)=>b.length-a.length)){
    if(fs.lstatSync(file).isDirectory())fs.rmdirSync(file);else fs.unlinkSync(file);
  }fs.rmdirSync(temp);}
});
