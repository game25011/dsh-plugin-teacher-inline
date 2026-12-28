import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const PUBLIC_CORE=[
  'package.json','package-lock.json','build.mjs','client-source.cjs','style-client.cjs','style.mjs','style-state.mjs','protocol.mjs','highlight.mjs',
  'index.js','study-client.cjs','study-host.mjs','study-materials.py','study.example.json','test/study-host.test.mjs','test/study-client.test.mjs','test/test_study_materials.py','cordis.patch.yml','dsh-plugin.json','test/protocol.test.mjs','test/portable-desktop.test.mjs','test/highlight-browser.py','test/requirements-browser.txt',
  'desktop/build.mjs','scripts/check-public.mjs','README.md','CONTRIBUTING.md','LICENSE','LICENSE-NOTICE.md',
  '.gitignore','export-manifest.json'
];
export const PUBLIC_TEACHER=[
  'teacher/persona.txt','teacher/styles/manifest.json','teacher/styles/formula-meaning/persona.txt',
  'teacher/skills/teacher-guidance/SKILL.md',
  'teacher/skills/teacher-guidance/references/derivative-and-ode.md',
  'teacher/skills/teacher-guidance/references/root-locus.md'
];
export const GENERATED=['lib/client.js'];
const ALLOWED_IGNORED_DIRS=new Set(['node_modules','.git','local-generated']);
export function checkPublic(root) {
  root=fs.realpathSync(root);
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'export-manifest.json'),'utf8'));
  const expected=[...PUBLIC_CORE,...(manifest.includesTeacherSources?PUBLIC_TEACHER:[]),...GENERATED].sort();
  if(JSON.stringify(manifest.files)!==JSON.stringify(expected))throw new Error('Export manifest differs from the explicit public allowlist');
  const discovered=[],problems=[];
  function walk(dir,prefix=''){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(!prefix&&ALLOWED_IGNORED_DIRS.has(item.name)){
        if(item.isSymbolicLink())problems.push('Ignored directory must not be a symlink: '+item.name);
        continue;
      }
      const rel=prefix+item.name,full=path.join(dir,item.name),stat=fs.lstatSync(full);
      if(stat.isSymbolicLink()){problems.push('Symlink not allowed: '+rel);continue;}
      if(stat.isDirectory())walk(full,rel+'/');
      else if(stat.isFile())discovered.push(rel);
      else problems.push('Unsupported entry '+rel);
    }
  }
  walk(root);
  if(JSON.stringify(discovered.sort())!==JSON.stringify(expected))problems.push('Candidate has missing or unexpected files');
  const rules=[
    [/\b[A-Za-z]:[\\/]/g,'absolute Windows path'],
    [/[\u005c]{2}(?:[^\s\u005c]+)[\u005c]/g,'UNC machine path'],
    [/(?:\/Users\/|\/home\/)[^\s/]+\//g,'personal home directory'],
    [/(?:[?&](?:token|api_key|access_token)=)[^\s"'<>]+/gi,'credential URL query'],
    [/\bsk-[A-Za-z0-9_-]{12,}\b/g,'possible API credential'],
    [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'concrete IP address'],
    [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,'concrete session/message UUID']
  ];
  for(const rel of discovered){
    if(!expected.includes(rel))continue;
    const text=fs.readFileSync(path.join(root,rel),'utf8');
    for(const [pattern,label]of rules){pattern.lastIndex=0;if(pattern.test(text))problems.push(rel+': '+label);}
    if(/course\x2dsource|qa\x2doutput|\.qa\x2f|native\x2dintegration|DeepSeek Harness\.lnk/.test(text))
      problems.push(rel+': local material reference requires review');
  }
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const hold=pkg.private===true&&pkg.license==='UNLICENSED',published=pkg.private===false&&pkg.license==='MIT';
  if(!hold&&!published)problems.push('Package must be an UNLICENSED pre-publication candidate or an MIT-published source');
  if(manifest.includesTeacherSources&&!(pkg.files??[]).some(entry=>entry==='teacher'||entry==='teacher/'))
    problems.push('package.json files must include teacher/ (teacher sources are runtime assets)');
  if(JSON.stringify(pkg.dependencies??{})!=='{}'||JSON.stringify(pkg.devDependencies)!==JSON.stringify({yaml:'2.9.0'}))
    problems.push('Unexpected runtime or build dependency');
  for(const name of ['prepare','preinstall','install','postinstall','prepublishOnly'])
    if(pkg.scripts?.[name])problems.push('Unexpected automatic lifecycle script '+name);
  const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
  if(lock.packages?.['']?.devDependencies?.yaml!=='2.9.0'||lock.packages?.['node_modules/yaml']?.version!=='2.9.0'
      ||!lock.packages?.['node_modules/yaml']?.integrity)problems.push('YAML dependency is not locked to 2.9.0');
  if(problems.length)throw new Error(problems.join('\n'));
  return {files:expected.length,teacherSources:manifest.includesTeacherSources,private:pkg.private,license:pkg.license,dependencies:{yaml:'2.9.0'}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2);
    if(args.length&&!(args.length===2&&args[0]==='--root'))throw new Error('Use --root CANDIDATE_DIRECTORY');
    const root=args.length?path.resolve(args[1]):path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
    console.log(JSON.stringify(checkPublic(root),null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
